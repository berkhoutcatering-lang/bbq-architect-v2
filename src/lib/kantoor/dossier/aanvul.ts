/**
 * LEES-06: wat de AI liet liggen zoekt de software zelf op het papier. Zuiver, kost niets.
 *
 * Niets wordt geschat. Een bedrag telt pas als het gedrukt staat én precies uit de som van de regels komt.
 * Wat hier is aangevuld staat in `afgeleid`, zodat Mathijs het op de kaart ziet. Of de factuur sluit, zegt alleen `natel`.
 */
import { aantalStaat, bedragStaat, btwManieren, btwOpPapier, inhoudUitRegel, natel, prijsBasis, pctStaat, pcten, PCT, regelOp, rond, som, type Lezing, type Natelling } from './lees';
import { isBijkomend } from './regel';

/** Ophogen als het aanvullen of narekenen verandert: dan rekent de ronde facturen die niet klopten één keer opnieuw na. */
export const REKEN_VERSIE = 3;

const zonderPct = (t: string) => t.replace(PCT, ' ');
/** Elk bedrag met twee decimalen op de regel, in centen. */
export const bedragenOp = (t: string): number[] => [...zonderPct(t).matchAll(/(?<![\d.,])(\d{1,3}(?:\.\d{3})+|\d+),(\d{2})(?!\d|[.,]\d)/g)].map((m) => Number(m[1].replaceAll('.', '')) * 100 + Number(m[2]));

/** Eerst de duidelijke woorden; alleen "Subtotaal" of "Totaal" telt pas als die er niet zijn. */
const EXCL = [/\btotaal\b[^€\d]*\b(?:excl|exclusief)\b/i, /^subtotaal\b/i];
const INCL = [/\btotaal\b[^€\d]*\b(?:incl|inclusief)\b|\bte\s+(?:betalen|voldoen)\b/i, /^totaal\s*(?:€\s*)?[\d.]*\d,\d{2}$/i];
const BTW = /\bbtw|\bb\.t\.w/i;

/** Het ene bedrag achter deze woorden. Twee verschillende bedragen, of twee op één regel: dan weten we het niet. */
function totaalBij(regels: string[], woorden: RegExp[]): number | null {
    const gevonden = new Set<number>();
    const woord = woorden.find((w) => regels.some((t) => w.test(t) && bedragenOp(t).length));
    for (const t of woord ? regels.filter((x) => woord.test(x)) : []) {
        const b = bedragenOp(t);
        if (b.length > 1 || (b.length === 1 && !bedragStaat(t, b[0]))) return null;
        if (b.length === 1) gevonden.add(b[0]);
    }
    return gevonden.size === 1 ? [...gevonden][0] : null;
}

/** Staat er op deze regel naast de naam, de code, het totaal en het btw-tarief nog precies één getal, en is dat het aantal? */
function alleenAantal(t: string, r: Lezing['regels'][number]): boolean {
    let rest = zonderPct(t);
    for (const weg of [r.omschrijving, r.leverancierscode]) if (weg) rest = rest.replace(weg, ' ');
    const getallen = rest.match(/\d[\d.,]*/g) ?? [];
    return getallen.length === 2 && bedragenOp(rest).includes(r.regeltotaalCents!) && getallen.includes(String(r.aantal));
}

/** Zo meldt plek.ts een regel die wegviel omdat de omschrijving niet op die ene regel paste. */
const WEGGEVALLEN = /^p(\d+) r(\d+): geen artikelcode en geen omschrijving op de regel$/;
/** "0,5 x Testbier (Tripel 9%) 33cl blik doos € 57,00 € 28,50 21%": aantal, omschrijving, prijs, totaal en btw, en verder niets. */
const HELE_REGEL = /^(\d+(?:,\d+)?)\s*[x×]\s+(.*\p{L}{3}.*?)\s+€?\s*(\d[\d.]*,\d{2})\s+€?\s*(\d[\d.]*,\d{2})\s+(\d+(?:,\d+)?)\s*%$/u;

/** "van 24 stuks" of "stuks": alleen het vervolg van een doosinhoud. "Nalevering volgt: doos van 24" gaat over iets anders en telt niet. */
const VERVOLG = /^(?:(?:doos|tray|krat|pak)\s+)?(?:(?:van|à|á|a)\s+)?(?:\d+\s*)?(?:stuks?|st\.?|flessen|fles|blikken|blik|flesjes|blikjes)?$/i;

/**
 * Weggevallen regels zelf van het papier halen. Alleen als elke weggevallen regel helemaal te ontleden is, aantal keer prijs het
 * regeltotaal geeft, en alle regels samen daarna precies het gedrukte totaal zijn. Anders blijft alles zoals het was.
 */
function raapOp(l: Lezing, doc: string): string[] | null {
    const weg = l.nietGevonden.flatMap((n) => { const m = WEGGEVALLEN.exec(n); return m ? [{ melding: n, pagina: Number(m[1]), regel: Number(m[2]) }] : []; });
    if (!weg.length || l.kop.totaalExclCents == null) return null;
    const bezet = new Set(l.regels.map((r) => `${r.vindplaats?.pagina}-${r.vindplaats?.regel}`));
    let nr = Math.max(0, ...l.regels.map((r) => r.nr));
    const erbij: Lezing['regels'] = [];
    for (const { pagina, regel } of weg) {
        const t = regelOp(doc, { pagina, regel });
        const m = t === null || bezet.has(`${pagina}-${regel}`) ? null : HELE_REGEL.exec(t);
        if (!t || !m || bedragenOp(t).length !== 2) return null;
        const [prijsCents, regeltotaalCents] = bedragenOp(t);
        const onder = regelOp(doc, { pagina, regel: regel + 1 });
        const samen = onder && VERVOLG.test(onder.trim()) ? `${m[2]} ${onder}` : m[2];
        const bijkomend = isBijkomend(m[2]);
        const r: Lezing['regels'][number] = {
            nr: ++nr, soort: 'artikel', bijkomend, omschrijving: m[2], leverancierscode: null, aantal: Number(m[1].replace(',', '.')), eenheid: null,
            inhoud: bijkomend ? null : inhoudUitRegel(m[2]) ?? inhoudUitRegel(samen), prijsCents, regeltotaalCents, btwPct: Number(m[5].replace(',', '.')), vindplaats: { pagina, regel },
        };
        if (!aantalStaat(t, r.aantal!) || prijsBasis(r) !== 'eenheid') return null;
        erbij.push(r);
    }
    if (som([...l.regels, ...erbij].map((r) => r.regeltotaalCents)) !== l.kop.totaalExclCents) return null;
    l.regels.push(...erbij);
    return weg.map((w) => w.melding);
}

export function vulAan(l0: Lezing, doc: string): Lezing {
    const l: Lezing = { ...l0, kop: { ...l0.kop }, regels: l0.regels.map((r) => ({ ...r })) };
    const gevuld = new Set<string>(); const afgeleid: string[] = [];
    const buitenDeRegels = () => {
        const plekken = new Set(l.regels.flatMap((r) => (r.vindplaats ? [`${r.vindplaats.pagina}-${r.vindplaats.regel}`] : [])));
        return doc.split('\f').flatMap((p, i) => p.split('\n').filter((_, j) => !plekken.has(`${i + 1}-${j + 1}`)));
    };
    let los = buitenDeRegels();

    for (const [veld, woord] of [['totaalExclCents', EXCL], ['totaalInclCents', INCL]] as const) {
        if (l.kop[veld] != null) continue;
        const c = totaalBij(los, woord);
        if (c !== null) { l.kop[veld] = c; gevuld.add(`kop.${veld}`); }
    }
    const opgeraapt = raapOp(l, doc) ?? [];
    for (const melding of opgeraapt) { gevuld.add(melding); los = buitenDeRegels(); }
    if (opgeraapt.length) afgeleid.push(`${opgeraapt.length === 1 ? '1 regel was' : `${opgeraapt.length} regels waren`} bij het lezen weggevallen en ${opgeraapt.length === 1 ? 'is' : 'zijn'} daarna letterlijk van het papier gehaald: ${l.regels.slice(-opgeraapt.length).map((r) => r.omschrijving).join('; ')}.`);

    /* Geen stukprijs gedrukt, wel aantal en regeltotaal: delen mag, als het op de cent uitkomt en er niets anders op de regel staat. */
    for (const r of l.regels) {
        if (r.prijsCents !== null || r.bijkomend || !r.aantal || r.aantal < 0 || !Number.isInteger(r.aantal) || !r.regeltotaalCents || r.regeltotaalCents < 0 || r.regeltotaalCents % r.aantal !== 0) continue;
        const t = regelOp(doc, r.vindplaats ?? undefined);
        if (t === null || !alleenAantal(t, r)) continue;
        r.prijsCents = r.regeltotaalCents / r.aantal;
        gevuld.add(`regel${r.nr}.prijsCents`);
    }
    if (l.regels.some((r) => gevuld.has(`regel${r.nr}.prijsCents`))) afgeleid.push('De prijs per stuk staat niet op de factuur. Die is uitgerekend: regeltotaal gedeeld door aantal.');

    const { totaalExclCents: excl, totaalInclCents: incl } = l.kop;
    if (excl != null && incl != null) {
        /* Het btw-bedrag staat gedrukt op een regel over btw, en die regel noemt geen ander tarief. */
        const gedrukt = (pct: number, c: number) => los.some((t) => bedragStaat(zonderPct(t), c) && (pctStaat(t, pct) || (BTW.test(t) && pcten(t).length === 0)));
        const btwOver = (basis: number, pct: number) => rond(Math.round(basis * pct * 100), 10_000);
        const opPapier = btwOpPapier(doc, l.regels.flatMap((r) => (r.vindplaats ? [r.vindplaats] : [])));

        /* Eén tarief op het hele papier, en dat tarief over het hele totaal is precies de gedrukte btw: dan geldt het voor elke regel. */
        const zonder = l.regels.filter((r) => r.btwPct === null && r.regeltotaalCents);
        const [pct] = opPapier;
        if (zonder.length && opPapier.length === 1 && l.regels.every((r) => r.btwPct === null || r.btwPct === pct) && excl + btwOver(excl, pct) === incl && gedrukt(pct, btwOver(excl, pct))) {
            for (const r of l.regels.filter((x) => x.btwPct === null)) { r.btwPct = pct; gevuld.add(`regel${r.nr}.btwPct`); }
        }

        if ((l.btwOnbewezen || !l.kop.btwCents.length) && l.regels.every((r) => r.btwPct !== null || !r.regeltotaalCents)) {
            const btw = [...new Set(l.regels.map((r) => r.btwPct))].filter((p): p is number => p !== null && p !== 0)
                .flatMap((p) => { const m = btwManieren(l.regels, p); return m[0] === 0 ? [] : [{ pct: p, cents: m.find((c) => gedrukt(p, c)) ?? NaN }]; });
            if (btw.length && btw.every((b) => !Number.isNaN(b.cents)) && opPapier.every((p) => btw.some((b) => b.pct === p)) && excl + som(btw.map((b) => b.cents)) === incl) {
                l.kop.btwCents = btw; l.btwOnbewezen = false; gevuld.add('kop.btwCents');
            }
        }
    }
    if (!gevuld.size) return l0;
    return { ...l, nietGevonden: l.nietGevonden.filter((n) => !gevuld.has(n)), ...(afgeleid.length ? { afgeleid } : {}) };
}

/** De omschrijving staat op deze regel, of begint hier en eindigt op de regel eronder. */
function staatOp(t: string, onder: string | undefined, oms: string): boolean {
    if (t.includes(oms)) return true;
    const eronder = `${onder?.trim() ?? ''} `, woorden = oms.split(' ');
    /* Achter het vervolg mag nog iets anders staan: "van 24 stuks tht 02-2030". */
    /* Hele woorden, en geen begin van alleen een aantal: "1 doos" begint niet op "12 x iets anders". */
    const regel = ` ${t} `;
    return woorden.some((_, i) => i > 0 && /\p{L}{3}/u.test(woorden.slice(0, i).join(' ')) && eronder.startsWith(`${woorden.slice(i).join(' ')} `) && regel.includes(` ${woorden.slice(0, i).join(' ')} `));
}

/**
 * Een factuur die al betaald gelezen is nog eens narekenen met de tekst van nu. De regelnummers kunnen verschoven zijn:
 * elke regel moet terug te vinden zijn, anders null en blijft alles zoals het was.
 */
export function herreken(l: Lezing, doc: string): { lezing: Lezing; natelling: Natelling } | null {
    const paginas = doc.split('\f').map((p) => p.split('\n'));
    const bezet = new Set<string>();
    const regels: Lezing['regels'] = [];
    for (const r of l.regels) {
        const p = (r.vindplaats?.pagina ?? 0) - 1;
        /* Zonder omschrijving telt alleen dezelfde plek, met hetzelfde aantal en bedrag erop. */
        const vast = (r.vindplaats?.regel ?? 0) - 1, tv = paginas[p]?.[vast];
        const j = r.regeltotaalCents === null ? -1
            : !r.omschrijving ? (tv !== undefined && !bezet.has(`${p}-${vast}`) && r.aantal !== null && aantalStaat(tv, r.aantal) && bedragStaat(tv, r.regeltotaalCents) ? vast : -1)
            : (paginas[p] ?? []).findIndex((t, i, alle) => !bezet.has(`${p}-${i}`) && staatOp(t, alle[i + 1], r.omschrijving) && bedragStaat(t, r.regeltotaalCents!));
        if (j < 0) return null;
        bezet.add(`${p}-${j}`);
        regels.push({ ...r, vindplaats: { pagina: p + 1, regel: j + 1 } });
    }
    const lezing = vulAan({ ...l, regels }, doc);
    return { lezing, natelling: natel(lezing) };
}
