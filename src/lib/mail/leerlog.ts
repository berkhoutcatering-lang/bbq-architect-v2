// Wat veranderde er aan een conceptmail voordat hij wegging? Alleen vaste woorden, nooit tekst, bedragen of namen.
// Puur, op de deur na: die legt zich om het bestaande versturen heen en kan het nooit laten mislukken.
import { bedragenIn, OPEN_PLEK, type Keurstand, type Oordeel } from './controle';
import { zonderCitaat } from './tekst';
import type { MailDeur } from './versturen';

/**
 * ingevuld: alleen de open plekken zijn ingevuld, dat is geen fout van de AI.
 * niet_gebruikt: hij antwoordde in Gmail en daar zit niets van het concept in; misschien zag hij het nooit.
 * onbekend: zijn antwoord was niet meer te lezen.
 */
export type Verschil = 'ongewijzigd' | 'ingevuld' | 'bijgeschaafd' | 'herschreven' | 'niet_gebruikt' | 'onbekend';
export type Route = 'app' | 'gmail';
export interface Vergelijking { verschil: Verschil; geschrapt: string[]; toegevoegd: string[]; /** Een bedrag van de AI is weg of anders. Welk bedrag wordt niet bewaard. */ bedrag_anders: boolean }
export interface Leerregel extends Vergelijking { concept_id: string; route: Route; map: string; controle: Keurstand | 'niet_gedraaid'; oordeel: Oordeel | null }

const ONDERWERPEN: [string, RegExp][] = [
    ['korting', /\bkorting|\bgoedkoper|\bvan de prijs af\b|\d\s?(?:%|procent)\s+(?:af|eraf|minder|lager)\b/i],
    ['prijs', /€\s?\d|\beuro\b/i],
    ['beschikbaarheid', /\b(?:beschikbaar|nog vrij|gereserveerd|reserver)/i],
    ['allergie', /\b(?:allerg|notenvrij|glutenvrij)/i],
];
const GAT = '▢';
const GROET = /^(?:met\s+)?(?:(?:hartelijke|vriendelijke)\s+)?groet(?:en|jes)?\b.*$/i;

/** Zonder groet en handtekening: Gmail zet er een andere onder dan BBQ Architect. */
function zonderSlot(tekst: string, handtekening: string): string {
    let t = tekst.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').trim();
    const h = handtekening.replace(/\r\n?/g, '\n').trim();
    if (h && t.endsWith(h)) t = t.slice(0, -h.length).trim();
    t = t.split(/^-- ?$/m)[0];
    const regels = t.split('\n');
    const slot = regels.findLastIndex((r) => GROET.test(r.trim()));
    return (slot > 0 ? regels.slice(0, slot) : regels).join('\n').trim();
}
/** Gmail breekt lange regels af; pas een witregel is een nieuwe alinea. */
const zinnen = (t: string) => t.split(/\n\s*\n/).flatMap((a) => a.replace(/\s+/g, ' ').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').split(/(?<=[.!?])\s+/)).map((z) => z.trim().toLowerCase()).filter(Boolean);
/** Past `zin` op een zin met open plekken? Elke plek is minstens één teken. Stuk voor stuk van links naar rechts, dus ook bij veel plekken snel. */
function pastOp(metGaten: string, zin: string): boolean {
    const delen = metGaten.split(GAT), eind = delen.pop()!;
    if (!zin.startsWith(delen[0])) return false;
    let p = delen[0].length;
    for (const d of delen.slice(1)) {
        const i = zin.indexOf(d, p + 1);
        if (i < 0) return false;
        p = i + d.length;
    }
    return zin.endsWith(eind) && zin.length - eind.length >= p + 1;
}
/** De kopregel boven een citaat, ook als Gmail hem over twee regels breekt of Apple Mail hem schreef. */
const CITAATKOP = /^Op [^\n]{0,60}\d{4}[^\n]{0,12}\d{1,2}[:.]\d{2}[^\n]{0,200}(?:\n[^\n]{1,200})?:[ \t]*$/m;
export function eigenTekst(tekst: string): string {
    const t = tekst.replace(/\r\n?/g, '\n'), m = t.match(CITAATKOP);
    return zonderCitaat(m && /\b(?:schreef|geschreven)\b/.test(m[0]) ? t.slice(0, m.index) : t);
}

export function vergelijkConcept(concept: string, verstuurd: string, o: { route: Route; handtekening?: string }): Vergelijking {
    const h = o.handtekening ?? '';
    const was = zonderSlot(concept, h).replace(OPEN_PLEK, GAT), werd = zonderSlot(verstuurd, h);
    const a = zinnen(was);
    const over = zinnen(werd);
    const totaal = Math.max(a.length, over.length);
    const pak = (past: (z: string) => boolean) => { const i = over.findIndex(past); if (i >= 0) over.splice(i, 1); return i >= 0; };
    /* Eerst wat gelijk bleef, dan pas de open plekken: anders slokt een open plek een gewone zin op. */
    const gelijk: string[] = [], rest: string[] = [];
    for (const z of a) (!z.includes(GAT) && pak((x) => x === z) ? gelijk : rest).push(z);
    const gaten = rest.filter((z) => z.includes(GAT));
    const gevuld = gaten.filter((z) => pak((x) => pastOp(z, x)));
    const zelfde = gelijk.length + gevuld.length;

    /* Een aanhef telt niet als "gebruikt": die schrijft hij zelf ook. */
    const herkenbaar = [...gelijk, ...gevuld.filter((z) => z !== GAT)].some((z) => z.split(' ').length >= 4);
    const verschil: Verschil = !werd ? 'onbekend'
        : zelfde === a.length && over.length === 0 ? (gaten.length ? 'ingevuld' : 'ongewijzigd')
        : o.route === 'gmail' && !herkenbaar ? 'niet_gebruikt'
        : zelfde / totaal >= 0.5 ? 'bijgeschaafd' : 'herschreven';
    /* Over een mail die niets met het concept te maken heeft, valt niets te leren. */
    if (verschil === 'onbekend' || verschil === 'niet_gebruikt') return { verschil, geschrapt: [], toegevoegd: [], bedrag_anders: false };

    const over_ = (t: string) => ONDERWERPEN.filter(([, re]) => re.test(t)).map(([naam]) => naam);
    const oud = over_(was), nieuw = over_(werd), nu = new Set(bedragenIn(werd));
    return { verschil, geschrapt: oud.filter((x) => !nieuw.includes(x)), toegevoegd: nieuw.filter((x) => !oud.includes(x)), bedrag_anders: bedragenIn(was).some((b) => !nu.has(b)) };
}

/* ── Vastleggen bij versturen ──────────────────────────────────────────── */

export interface ConceptWas { id: string; tekst: string; map: string; handtekening: string }

const opTijd = <T>(f: () => Promise<T>, ms: number): Promise<T> => {
    let klok: ReturnType<typeof setTimeout>;
    return Promise.race([f(), new Promise<never>((_, nee) => { klok = setTimeout(() => nee(new Error('duurt te lang')), ms); })]).finally(() => clearTimeout(klok));
};
const meld = (e: unknown) => console.error('[mail/leerlog]', e instanceof Error ? e.message : e);

/**
 * Bij versturen wordt de tekst van de AI overschreven. Dus: eerst lezen, dan de gewone stap, dan pas de regel bewaren.
 * De mail is dan al weg. Lezen of bewaren mag mislukken of blijven hangen; dan is er alleen geen regel.
 * `lees` geeft precies het concept dat hij voor zich had, of null als er geen concept op zijn scherm stond.
 */
export function metLeerlog(deur: MailDeur, o: { lees(mailId: string): Promise<ConceptWas | null>; bewaar(r: Leerregel): Promise<void>; controle: Leerregel['controle']; oordeel: Oordeel | null; wachtMs?: number }): MailDeur {
    const ms = o.wachtMs ?? 1500;
    return {
        ...deur,
        async conceptVerstuurd(mailId, c) {
            const was = await opTijd(() => o.lees(mailId), ms).catch((e: unknown) => { meld(e); return null; });
            await deur.conceptVerstuurd(mailId, c);
            if (!was?.tekst.trim()) return;
            await opTijd(() => o.bewaar({ concept_id: was.id, route: 'app', map: was.map, controle: o.controle, oordeel: o.oordeel, ...vergelijkConcept(was.tekst, c.tekst, { route: 'app', handtekening: was.handtekening }) }), ms).catch(meld);
        },
    };
}

/* ── Antwoorden die hij in Gmail typte ─────────────────────────────────── */

export interface ConceptInGesprek { id: string; status: string; gesprek: string; geschreven: number; /** Het adres dat antwoord moet krijgen. */ klant: string }
export interface EigenAntwoord { gmailId: string; gesprek: string; verstuurd: number; aan: string }
/** Wanneer er in dit gesprek via de app iets wegging. */
export interface ViaApp { gesprek: string; op: number }
/** Zo ver mag het moment van afvinken van het moment van versturen af liggen. */
const SPELING = 3 * 60_000

/**
 * Bij welk concept hoort zijn antwoord? Het nieuwste van vóór dat antwoord, voor degene aan wie hij schreef, en alleen
 * zijn eerste antwoord daarna. In één gesprek kunnen meer klanten zitten. Wat via de app wegging telt daar al.
 */
export function koppelAntwoorden(concepten: ConceptInGesprek[], antwoorden: EigenAntwoord[], viaApp: ViaApp[] = []): { conceptId: string; gmailId: string; gesprek: string }[] {
    const uit = new Map<string, { conceptId: string; gmailId: string; gesprek: string }>();
    for (const a of [...antwoorden].sort((x, y) => x.verstuurd - y.verstuurd)) {
        if (viaApp.some((v) => v.gesprek === a.gesprek && Math.abs(v.op - a.verstuurd) <= SPELING)) continue;
        const adressen: string[] = a.aan.toLowerCase().match(/[^\s<>,;"]+@[^\s<>,;"]+/g) ?? [];
        const laatste = concepten.filter((c) => c.gesprek === a.gesprek && c.geschreven < a.verstuurd && adressen.includes(c.klant.toLowerCase())).sort((x, y) => y.geschreven - x.geschreven)[0];
        if (laatste?.status === 'klaar' && !uit.has(laatste.id)) uit.set(laatste.id, { conceptId: laatste.id, gmailId: a.gmailId, gesprek: a.gesprek });
    }
    return [...uit.values()];
}

/* ── De tussenstand ────────────────────────────────────────────────────── */

export interface Stand { beantwoord: number; zoGebruikt: number; aangepast: number; nietGebruikt: number; onbekend: number; bedragAnders: number; letOp: number; onterecht: number }
export function telStand(rijen: Pick<Leerregel, 'verschil' | 'bedrag_anders' | 'controle' | 'oordeel'>[]): Stand {
    const tel = (f: (r: (typeof rijen)[number]) => boolean) => rijen.filter(f).length;
    return {
        beantwoord: rijen.length,
        zoGebruikt: tel((r) => r.verschil === 'ongewijzigd' || r.verschil === 'ingevuld'),
        aangepast: tel((r) => r.verschil === 'bijgeschaafd' || r.verschil === 'herschreven'),
        nietGebruikt: tel((r) => r.verschil === 'niet_gebruikt'),
        onbekend: tel((r) => r.verschil === 'onbekend'),
        bedragAnders: tel((r) => r.bedrag_anders),
        letOp: tel((r) => r.controle === 'let_op'), onterecht: tel((r) => r.oordeel === 'onterecht'),
    };
}
