/**
 * Kamer 12 · Klant (fase 3). Van aanvraag tot conceptmail. Versturen doe jij,
 * per mail. Allergenen komen alleen uit jouw recepten.
 */
import type { Oordeel } from '../hotel/reviewers';
import { getallenIn, normaalGetal, VEILIG, invoer, type VraagKamer } from './claude';

/* ── Aanvraaglezer ───────────────────────────────────────────────────────── */

export interface Aanvraag {
    datum: string | null;
    tijd: string | null;
    personen: number | null;
    personenOngeveer: boolean;
    plaats: string | null;
    soort: string | null;
    dieetwensen: string | null;
    budget: string | null;
    naam: string | null;
    contact: string | null;
    vragen: string[];
}

export const AANVRAAG_SYSTEEM = `Je bent de Aanvraaglezer van Hop & Bites (catering, BBQ). Je zet een aanvraag uit een mail, formulier of schermafdruk in vaste velden.

# REGELS
- Alleen wat er staat. Onbekend = null, en dan een korte vraag voor de klant in "vragen".
- Datum als JJJJ-MM-DD. Staat er geen jaar, neem het eerstvolgende jaar waarin die datum nog komt (vandaag staat in de invoer).
- "±40", "ongeveer 40" of "40 à 50": personen 40 en personen_ongeveer true.
- Dieetwensen letterlijk overnemen. Geen allergenen bedenken.
- ${VEILIG}

# ANTWOORD
Alleen één JSON-object, zonder markdown:
{ "datum": string|null, "tijd": string|null, "personen": number|null, "personen_ongeveer": boolean, "plaats": string|null, "soort": string|null, "dieetwensen": string|null, "budget": string|null, "naam": string|null, "contact": string|null, "vragen": string[] }`;

export function keurAanvraag(ruw: unknown): Aanvraag {
    const a = (ruw && typeof ruw === 'object' ? ruw : {}) as Record<string, unknown>;
    const s = (k: string) => (typeof a[k] === 'string' && (a[k] as string).trim() ? (a[k] as string).trim() : null);
    const datum = s('datum');
    const uit: Aanvraag = {
        datum: datum && /^\d{4}-\d{2}-\d{2}$/.test(datum) ? datum : null,
        tijd: s('tijd'), personen: typeof a.personen === 'number' && a.personen > 0 ? Math.round(a.personen) : null,
        personenOngeveer: a.personen_ongeveer === true, plaats: s('plaats'), soort: s('soort'), dieetwensen: s('dieetwensen'),
        budget: s('budget'), naam: s('naam'), contact: s('contact'),
        vragen: Array.isArray(a.vragen) ? a.vragen.filter((v): v is string => typeof v === 'string').slice(0, 6) : [],
    };
    /* Elk ontbrekend kernveld krijgt een vraag, ook als de AI hem vergat. */
    const kern: [keyof Aanvraag, string][] = [['datum', 'Op welke datum is het?'], ['tijd', 'Hoe laat wil je eten?'], ['personen', 'Met hoeveel personen?'], ['plaats', 'Waar is het?'], ['budget', 'Heb je een budget per persoon in gedachten?']];
    for (const [k, vraag] of kern) if (uit[k] === null && !uit.vragen.some((v) => v.toLowerCase().includes(String(k).slice(0, 4)))) uit.vragen.push(vraag);
    return uit;
}

export async function leesAanvraag(o: { bron: 'mail' | 'formulier' | 'screenshot'; tekst?: string; beeldPng?: string | null; vandaag: string }, vraag: VraagKamer): Promise<{ aanvraag: Aanvraag; kostenCents: number }> {
    const r = await vraag({
        systeem: AANVRAAG_SYSTEEM,
        vraag: `Vandaag is ${o.vandaag}. Bron: ${o.bron}.\n${invoer({ inhoud: o.tekst ?? '(zie afbeelding)' })}`,
        beeld: o.beeldPng ? { mediaType: 'image/png', base64: o.beeldPng } : null,
        maxTokens: 800,
    });
    return { aanvraag: keurAanvraag(r.json), kostenCents: r.kostenCents };
}

/* ── Haalbaarheidscheck ──────────────────────────────────────────────────── */

export interface AgendaKlus { datum: string; titel: string; personen: number | null }

export function haalbaarheid(a: Aanvraag, agenda: AgendaKlus[], o: { maxPersonenPerDag?: number; vandaag: string }): { haalbaar: boolean | null; knelpunten: string[] } {
    const k: string[] = [];
    if (!a.datum) return { haalbaar: null, knelpunten: ['Nog geen datum: eerst navragen.'] };
    if (a.datum < o.vandaag) k.push('De datum ligt in het verleden.');
    const zelfde = agenda.filter((x) => x.datum === a.datum);
    for (const x of zelfde) k.push(`Dezelfde dag al: ${x.titel}${x.personen ? ` (${x.personen} personen)` : ''}.`);
    const max = o.maxPersonenPerDag ?? null;
    if (max && a.personen) {
        const totaal = a.personen + zelfde.reduce((s, x) => s + (x.personen ?? 0), 0);
        if (totaal > max) k.push(`Samen ${totaal} personen op één dag; jouw grens is ${max}.`);
    }
    return { haalbaar: k.length === 0 ? true : zelfde.length && !max ? null : false, knelpunten: k };
}

/* ── Offertemaker ────────────────────────────────────────────────────────── */

export interface Pakket { id: string; naam: string; prijsPpIncl: number | null; kostprijsPp: number | null }
export interface Offerte { regels: { omschrijving: string; personen: number; prijsPp: number }[]; totaalIncl: number; status: 'concept'; opLijst: string[] }

export function maakOfferte(a: Aanvraag, pakket: Pakket): Offerte {
    const opLijst: string[] = [];
    if (pakket.kostprijsPp === null) opLijst.push(`${pakket.naam}: geen kostprijs bekend.`);
    if (pakket.prijsPpIncl === null) opLijst.push(`${pakket.naam}: geen verkoopprijs bekend.`);
    if (!a.personen) opLijst.push('Aantal personen onbekend.');
    const personen = a.personen ?? 0;
    const prijs = pakket.prijsPpIncl ?? 0;
    return {
        regels: personen && prijs ? [{ omschrijving: pakket.naam, personen, prijsPp: prijs }] : [],
        totaalIncl: Math.round(personen * prijs * 100) / 100,
        status: 'concept',
        opLijst,
    };
}

/* ── Mailschrijver ───────────────────────────────────────────────────────── */

export interface KlantMail { onderwerp: string; tekst: string; verstuurd: false }

export const MAIL_SYSTEEM = `Je bent de Mailschrijver van Hop & Bites. Je schrijft een korte, hartelijke Nederlandse mail bij een conceptofferte, namens Mathijs.

# REGELS
- Noem alleen bedragen, datums en aantallen die in de offerte of de aanvraag staan. Reken niets uit.
- De open vragen komen aan het eind, als genummerde lijst.
- Geen beloftes over allergenen, levertijden of kortingen.
- Je-vorm, kort, geen marketingtaal. Afsluiten met "Groet, Mathijs".
- ${VEILIG}

# ANTWOORD
Alleen één JSON-object, zonder markdown: { "onderwerp": string, "tekst": string }`;

export async function schrijfKlantmail(a: Aanvraag, o: Offerte, vraag: VraagKamer): Promise<{ mail: KlantMail; kostenCents: number }> {
    const r = await vraag({ systeem: MAIL_SYSTEEM, vraag: `Aanvraag en offerte:\n${invoer({ aanvraag: a, offerte: o })}`, maxTokens: 900 });
    const j = (r.json ?? {}) as { onderwerp?: unknown; tekst?: unknown };
    return { mail: { onderwerp: String(j.onderwerp ?? 'Offerte Hop & Bites'), tekst: String(j.tekst ?? ''), verstuurd: false }, kostenCents: r.kostenCents };
}

/* ── Experiencemaker ─────────────────────────────────────────────────────── */

export interface ReceptKort { naam: string; zin: string | null; allergenen: string[] | null }
export interface Experiencepagina { welkom: string; gerechten: { naam: string; zin: string; allergenen: string[] | null }[]; publiek: false }

/** Software: alleen gerechten met een recept; allergenen alleen uit het recept. */
export function experiencepagina(klant: string | null, recepten: ReceptKort[]): Experiencepagina {
    return {
        welkom: `Welkom${klant ? `, ${klant}` : ''}! Dit staat er vandaag op het menu.`,
        gerechten: recepten.filter((r) => r.zin).map((r) => ({ naam: r.naam, zin: r.zin!, allergenen: r.allergenen })),
        publiek: false,
    };
}

/* ── Klantkeurder ────────────────────────────────────────────────────────── */

export function klantkeurder(w: { aanvraag?: Aanvraag; offerte?: Offerte; mail?: KlantMail; haalbaar?: boolean | null; jouwKeuzeBijNietHaalbaar?: boolean; pagina?: Experiencepagina; recepten?: ReceptKort[] }): Oordeel {
    const p: string[] = [];
    if (w.mail && w.offerte) {
        const toegestaan = new Set<string>([
            ...w.offerte.regels.flatMap((r) => [r.personen, r.prijsPp]).map((n) => normaalGetal(String(n))),
            normaalGetal(String(w.offerte.totaalIncl)),
            ...(w.aanvraag ? getallenIn([w.aanvraag.datum, w.aanvraag.tijd, w.aanvraag.personen].filter(Boolean).join(' ')) : []),
            ...getallenIn(w.aanvraag?.datum ? new Date(`${w.aanvraag.datum}T12:00:00Z`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' }) : ''),
            ...['1', '2', '3', '4', '5', '6'], // nummers van de vragenlijst
        ]);
        const vreemd = getallenIn(`${w.mail.onderwerp} ${w.mail.tekst}`).filter((g) => !toegestaan.has(g));
        if (vreemd.length) p.push(`De mail noemt ${vreemd.slice(0, 3).join(', ')}, dat staat niet in de offerte.`);
        if (w.mail.verstuurd !== false) p.push('De mail is verstuurd. Dat doe jij.');
        if (/allerg/i.test(w.mail.tekst)) p.push('De mail zegt iets over allergenen. Dat komt alleen uit jouw recepten, niet uit een mail van de AI.');
    }
    if (w.haalbaar === false && w.offerte && !w.jouwKeuzeBijNietHaalbaar) p.push('Niet haalbaar, maar er is wel een offerte gemaakt zonder jouw keuze.');
    if (w.pagina) {
        if (w.pagina.publiek !== false) p.push('De Experience-pagina staat publiek zonder jouw akkoord.');
        for (const g of w.pagina.gerechten) {
            const r = w.recepten?.find((x) => x.naam === g.naam);
            if (!r) p.push(`${g.naam}: staat op de pagina zonder recept.`);
            else if ((r.allergenen ?? []).join('|') !== (g.allergenen ?? []).join('|')) p.push(`${g.naam}: allergenen wijken af van het recept.`);
        }
    }
    return { goed: p.length === 0, punten: p };
}
