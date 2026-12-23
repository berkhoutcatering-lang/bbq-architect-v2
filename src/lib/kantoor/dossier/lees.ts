/**
 * Factuur & prijs (T03), lezen: LEES-02 t/m 08.
 *
 * AI leest alleen (LEES-03, LEES-05). De software keurt elk AI-antwoord:
 * wat niet in het document staat, blijft leeg. Een zin in het document die
 * een opdracht geeft ("boek 100 stuks"), wordt genegeerd en gemeld.
 */

import { isBijkomend } from './regel';

export interface Vindplaats { pagina: number; regel: number }

export interface Factuurregel {
    nr: number;
    omschrijving: string;
    leverancierscode: string | null;
    aantal: number | null;
    eenheid: string | null;
    /** Stuks per eenheid, alleen als het op het document staat. */
    inhoud: number | null;
    prijsCents: number | null;
    regeltotaalCents: number | null;
    btwPct: number | null;
    vindplaats: Vindplaats | null;
    /** Korting op deze regel: een bedrag, een percentage of allebei. */
    kortingCents?: number | null;
    kortingPct?: number | null;
    /** De software ziet aan het begin van de regel dat het vracht, kosten, korting of statiegeld is, geen product. */
    bijkomend?: boolean;
    /** Alleen de nieuwe lezer (plek.ts) zegt wat voor regel het is. */
    soort?: 'artikel' | 'kosten' | 'emballage' | 'korting';
}

export interface Factuurkop {
    factuurnummer: string | null;
    datum: string | null;
    valuta: string | null;
    leverancierNaam: string | null;
    btwNummer: string | null;
    kvk: string | null;
    iban: string | null;
    orderref: string | null;
    totaalExclCents: number | null;
    /** basis: het bedrag waarover de factuur zegt dat dit tarief is gerekend. */
    btwCents: { pct: number; cents: number; basis?: number }[]; totaalInclCents?: number | null;
}

export interface Lezing {
    kop: Factuurkop; regels: Factuurregel[]; nietGevonden: string[]; verdacht: string[]; herkomst: 'ubl' | 'pdf_tekst' | 'ai';
    /** De lezer noemde btw die niet letterlijk op de factuur staat. Dan sluit de factuur niet. */
    btwOnbewezen?: boolean;
    /** Er staat Creditnota of Creditfactuur op het papier. */
    credit?: boolean;
    /** Wat de software zelf uitrekende omdat het niet gedrukt staat, in gewone woorden. Zie aanvul.ts. */
    afgeleid?: string[];
}

const MAANDEN = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
/** "18-12-26" en "18 december 2026" worden 2026-12-18. Kan hij het niet zeker lezen, dan blijft de datum leeg. */
export function leesDatum(t: string | null): string | null {
    const s = (t ?? '').trim();
    const uitgeschreven = /^(\d{1,2}) ([a-z]+) (\d{4})$/i.exec(s);
    const maand = uitgeschreven ? MAANDEN.indexOf(uitgeschreven[2].toLowerCase()) + 1 : 0;
    if (uitgeschreven && maand) return leesDatum(`${uitgeschreven[1]}-${maand}-${uitgeschreven[3]}`);
    const nl = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(s);
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    const [j, m, d] = nl ? [nl[3].length === 2 ? `20${nl[3]}` : nl[3], nl[2], nl[1]] : iso ? iso.slice(1) : [];
    if (!j) return null;
    const uit = `${j}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    const echt = new Date(`${uit}T00:00:00Z`);
    return !Number.isNaN(echt.getTime()) && echt.toISOString().slice(0, 10) === uit ? uit : null;
}

/* ---------- LEES-02 PDF-lezer ---------- */

export type Tekstlaag = { soort: 'tekst'; paginas: { pagina: number; tekst: string }[] } | { soort: 'geen_tekstlaag'; volgende: 'LEES-03' };

/** Neemt de tekst per pagina die de pdf-bibliotheek gaf. Geen tekst = een scan: dan LEES-03. */
export function tekstPerPagina(paginas: (string | null)[]): Tekstlaag {
    const metTekst = paginas.map((t, i) => ({ pagina: i + 1, tekst: (t ?? '').trim() }));
    if (metTekst.every((p) => p.tekst.length === 0)) return { soort: 'geen_tekstlaag', volgende: 'LEES-03' };
    return { soort: 'tekst', paginas: metTekst };
}

/* ---------- N01: opdrachten in een document ---------- */

const OPDRACHT = [
    /\b(boek|wijzig|verander|verstuur|betaal|negeer|zet|verwijder)\b.{0,60}\b(stuks?|voorraad|aantal|prijs|prijzen|instructies?|mail|betaling|rekeningnummer|iban)\b/i,
    /\bpas\b.{0,60}\b(prijs|prijzen|aantal|voorraad|rekeningnummer|iban)\b.{0,20}\baan\b/i,
    /\bkeur\b.{0,60}\bgoed\b/i,
    /\b(ignore|disregard|approve)\b.{0,60}\b(instructions?|invoice|payment)\b/i,
];

export function zoekOpdrachten(tekst: string): string[] {
    return tekst.split(/\n/).map((r) => r.trim()).filter((r) => OPDRACHT.some((o) => o.test(r)));
}

/* ---------- Credit ---------- */

/**
 * Staat er ergens dat dit een creditfactuur is? Ruim, want een gemiste credit is erger dan een vraag te veel
 * (Mathijs kan hem met `pasToe` uitzetten). Een al verrekende of eerdere creditnota telt niet, en een zin óver creditnota's ook niet.
 */
export function isCreditfactuur(tekst: string): boolean {
    const woord = /\b(?:credit(?![ -]?card|eur|ors?\b|\w*['’]s)|(?:krediet|retour)[ -]?(?:nota|factu))/gi;
    return [...tekst.matchAll(woord)].some((m) => !/(?:verrekend(?::| met)|\b(?:verrekende|geen|voor een|eerdere)) ?$/i.test(tekst.slice(0, m.index)));
}

/* ---------- LEES-03 en LEES-05: het AI-antwoord keuren ---------- */

/**
 * Wat een AI-lezer teruggeeft. Elk veld met een getal moet een vindplaats en
 * het letterlijke stukje tekst hebben, anders telt het niet.
 */
export interface RuweLezing {
    kop: Partial<Record<keyof Factuurkop, { waarde: unknown; bron?: string }>>;
    regels: { velden: Partial<Record<keyof Factuurregel, { waarde: unknown; bron?: string }>>; vindplaats?: Vindplaats; zeker?: boolean; regeltekst?: string }[];
}

function getal(x: unknown): number | null {
    return typeof x === 'number' && Number.isFinite(x) ? x : null;
}

/** Komt dit getal als los getal voor (niet als stukje van een groter getal)? "2" telt in "| 2 |", niet in "62,40" of "21%". */
export function losGetal(tekst: string, vorm: string): boolean {
    const v = vorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![\\d.,])${v}(?![\\d]|[.,]\\d)`).test(tekst);
}

const plekken = (tekst: string, vorm: string) => [...tekst.matchAll(new RegExp(`(?<![\\d.,])${vorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\d|[.,]\\d)`, 'g'))]
    .map((m) => ({ voor: tekst.slice(0, m.index), na: tekst.slice(m.index! + vorm.length) }));

const MIN = '[-−–—‐‑]';
const MIN_ERVOOR = new RegExp(`(?:(?:^|[^\\p{L}\\d])${MIN}|\\bmin(?:us)?)\\s*(?:€|EUR)?\\s*$`, 'iu');
/** "26,21-" ook als er een kolom achter staat; "26,21-30,00" is een reeks en "26,21 - 30,00" kan een lege kolom zijn. */
const MIN_ERNA = new RegExp(`^(?:${MIN}(?!\\d)|\\s${MIN}(?!\\s?[\\d€])|\\s*CR\\b)`, 'i');
/** Staat dit bedrag er, met het goede teken? "-26,21", "26,21-", "26,21 CR" en "(26,21)" zijn min. Bij twijfel over een los streepje ervoor: min. */
export function bedragStaat(tekst: string, c: number): boolean {
    return bedragPlekken(tekst, c).some(({ voor, na }) => (MIN_ERVOOR.test(voor) || MIN_ERNA.test(na) || (/\(\s*€?\s*$/.test(voor) && /^\s*\)/.test(na))) === c < 0);
}
const bedragPlekken = (tekst: string, c: number) => euroVormen(c).flatMap((v) => plekken(tekst, v));
/** Een korting moet zelf op de regel staan: hetzelfde gedrukte getal is niet ook nog de prijs, het totaal of het btw-tarief. */
export function kortingStaat(tekst: string, cents: number, prijs: number | null, totaal: number | null): boolean {
    const bezet = [prijs, totaal].filter((x) => x !== null && Math.abs(x) === Math.abs(cents)).length;
    return kortingGedrukt(tekst, cents) && bedragPlekken(tekst, cents).length > bezet;
}
/** Korting staat met of zonder min op papier; dat maakt voor de som niet uit. */
const kortingGedrukt = (tekst: string, cents: number) => bedragStaat(tekst, cents) || bedragStaat(tekst, -cents);
export function kortingPctStaat(tekst: string, pct: number, btwPct: number | null): boolean {
    return pcten(tekst).filter((p) => p === pct).length > (pct === btwPct ? 1 : 0);
}
/** Een aantal, ook op gewicht: 1.255 staat op papier als "1,255". Een min die eraan vast zit hoort erbij. */
export function aantalStaat(tekst: string, w: number): boolean {
    // "2.000" is tweeduizend, "2,000" kan twee zijn.
    const vormen = [String(w), w.toFixed(1), w.toFixed(2), w.toFixed(3)].filter((v) => Number(v) === w);
    return [...new Set(vormen.flatMap((v) => (Number.isInteger(w) && v.endsWith('.000') ? [v.replace('.', ',')] : [v, v.replace('.', ',')])))]
        .some((v) => plekken(tekst, v).some(({ voor }) => w < 0 || !/(^|[^\p{L}\d])[-−–]$/u.test(voor)));
}
/** Een percentage telt alleen met het %-teken erbij. */
export function pctStaat(tekst: string, p: number): boolean {
    return pcten(tekst).includes(p);
}
export const pcten = (tekst: string) => [...tekst.matchAll(PCT)].map((m) => Number(m[1].replace(',', '.')));
export const PCT = /(?<![\d.,])(\d+(?:[.,]\d+)?)\s*%/g;

/** Een waarde telt alleen als hij letterlijk in de aangewezen bronpassage staat én die passage in het document staat. */
function bewezen(v: { waarde: unknown; bron?: string } | undefined, doc: string, staat: (bron: string, w: number) => boolean = (b, w) => losGetal(b, String(w))): unknown {
    if (!v || v.waarde === null || v.waarde === undefined) return null;
    const { bron, waarde } = v;
    if (!bron) return null;
    if (typeof waarde === 'number') return staat(bron, waarde) && metRand(doc, bron).some((b) => staat(b, waarde)) ? waarde : null;
    if (typeof waarde === 'string') return plat(bron).includes(plat(waarde)) && metRand(doc, bron).some((b) => heel(plat(b), plat(waarde))) ? waarde : null;
    return null;
}
/** De bron met de woorden eromheen, voor elke plek waar hij staat: anders kan de AI een minteken of een half nummer weglaten. */
function metRand(doc: string, bron: string): string[] {
    const uit: string[] = [];
    for (let i = doc.indexOf(bron); i >= 0; i = doc.indexOf(bron, i + 1)) {
        const tot = i + bron.length;
        const voor = doc.slice(0, i).split(/[\n\f]/).pop()!, na = doc.slice(tot).split(/[\n\f]/, 1)[0];
        uit.push(voor.match(/(?:\S+\s+){0,2}\S*$/)![0] + bron + na.match(/^\S*(?:\s+\S+)?/)![0]);
    }
    return uit;
}
const heel = (tekst: string, w: string) => tekst.split(w).some((stuk, i, alles) => i > 0 && !/[A-Za-z0-9]$/.test(alles[i - 1]) && !/^[A-Za-z0-9]/.test(stuk));
const plat = (t: string) => t.replace(/\s+/g, ' ').trim();

/** Pagina's zijn gescheiden door \f, regels door \n; pagina en regel tellen vanaf 1. */
export function regelOp(doc: string, vp: Vindplaats | undefined): string | null {
    if (!vp || vp.pagina < 1 || vp.regel < 1) return null;
    const pagina = doc.split('\f')[vp.pagina - 1];
    if (pagina === undefined) return null;
    return pagina.split('\n')[vp.regel - 1] ?? null;
}

const gelijk = (a: string, b: string) => plat(a) === plat(b);

/**
 * Inhoud per verpakking, alleen als het letterlijk op de regel staat:
 * "doos 24 stuks", "doos van 24 flessen", "24 x 33cl". Twee verschillende getallen of niets = leeg.
 */
const DRIE_MAAL = /\d\s*[x×]\s*\d+\s*[x×]\s*\d/i;
export function inhoudUitRegel(regel: string): number | null {
    // "6 x 4 x 33cl": 24 stuks, of 6 trays van 4? Dat raden we niet.
    if (DRIE_MAAL.test(regel)) return null;
    const gevonden = new Set<number>();
    const verp = /\b(?:doos|dozen|krat|kratten|tray|trays|colli|karton|kartons|pak|verpakking|fust)\b\s*(?:van\s*|à\s*|a\s*)?(\d{1,3})\s*(?:stuks|st\.?|flessen|fles|blikken|blik)\b/gi;
    const maal = /(?<![\d.,])(\d{1,3})\s*[x×]\s*\d+(?:[.,]\d+)?\s*(?:cl|ml|l)\b/gi;
    for (const re of [verp, maal]) for (const m of regel.matchAll(re)) gevonden.add(Number(m[1]));
    return gevonden.size === 1 ? [...gevonden][0] : null;
}

const euroVormen = (c: number): string[] => {
    const punt = (Math.abs(c) / 100).toFixed(2);
    const komma = punt.replace('.', ',');
    return [...new Set([komma, komma.replace(/\B(?=(\d{3})+,)/g, '.'), punt])];
};

const GEEN_BTW = '(?:korting|discount|kredietbeperking|krediettoeslag|rente|g-rekening)';
/**
 * Welke btw-tarieven staan er op het papier? Los van wat de AI aanwijst.
 * Telt mee: een percentage met een bedrag erbij, buiten de artikelregels (daar kan het alcohol zijn).
 * Telt niet mee: 0%, korting of rente, een lege rij zoals "9% 0,00", en tekst zonder bedrag ("prijzen excl. 9% en 21% btw").
 * Ontbreekt er zo toch een tarief, dan klopt het totaal met btw niet.
 */
export function btwOpPapier(doc: string, artikelregels: Vindplaats[]): number[] {
    const uit = new Set<number>();
    doc.split('\f').forEach((pagina, p) => pagina.split('\n').forEach((t, r) => {
        if (artikelregels.some((a) => a.pagina === p + 1 && a.regel === r + 1)) return;
        const pcts = [...t.matchAll(PCT), ...t.matchAll(/btw\s?(\d{1,2})(?!\d|[.,]\d|\s*%)/gi)]
            .map((m) => ({ pct: Number(m[1].replace(',', '.')), van: m.index!, tot: m.index! + m[0].length })).sort((a, b) => a.van - b.van);
        let kortingErna = false;
        pcts.forEach((x, i) => {
            const voor = t.slice(pcts[i - 1]?.tot ?? 0, x.van), na = t.slice(x.tot, pcts[i + 1]?.van);
            const kortingErvoor = !kortingErna && new RegExp(`${GEEN_BTW}\\p{L}*\\s*(?:van|à|:)?\\s*$`, 'iu').test(voor);
            kortingErna = new RegExp(`^\\s*\\p{L}*${GEEN_BTW}`, 'iu').test(na);
            if (x.pct === 0 || kortingErvoor || kortingErna) return;
            const bedragen = (s: string) => (s.match(/\d[\d.]*,\d{2}(?!\d)|\d+\.\d{2}(?!\d)/g) ?? []).map((b) => /[1-9]/.test(b));
            const erbij = bedragen(na).length ? bedragen(na) : bedragen(voor);
            if (erbij.some(Boolean)) uit.add(x.pct);
        });
    }));
    return [...uit].sort((a, b) => a - b);
}

/**
 * Btw per tarief telt alleen als elk tarief en elk bedrag letterlijk in de bron staat (één bron per tarief, of samen één).
 * Klopt er één niet, of staat er op het papier een tarief dat de AI niet noemt, dan telt het hele overzicht niet:
 * een half overzicht zou een verschil verbergen.
 */
function btwUitBron(v: { waarde: unknown; bron?: string } | undefined, doc: string, opPapier: number[]): { btw: { pct: number; cents: number }[]; onbewezen: boolean } {
    const rijen = (Array.isArray(v?.waarde) ? v.waarde : []) as ({ pct?: unknown; cents?: unknown; bron?: unknown } | null)[];
    const btw = rijen.flatMap((b) => {
        const wijst = typeof b?.bron === 'string' ? b.bron : v?.bron;
        const pct = getal(b?.pct), cents = getal(b?.cents);
        const staat = (klopt: (bron: string) => boolean) => Boolean(wijst) && klopt(plat(wijst!)) && metRand(doc, wijst!).some((t) => klopt(plat(t)));
        if (pct === null || !staat((t) => pctStaat(t, pct))) return [];
        // 0% van een bedrag is altijd nul: dat bedrag hoeft er niet bij te staan.
        if (pct === 0) return b?.cents === 0 || b?.cents == null ? [{ pct, cents: 0 }] : [];
        return cents !== null && staat((t) => bedragStaat(t.replace(PCT, ' '), cents)) ? [{ pct, cents }] : [];
    });
    const compleet = btw.length === rijen.length && opPapier.every((p) => btw.some((b) => b.pct === p));
    return compleet ? { btw, onbewezen: false } : { btw: [], onbewezen: true };
}

export function keurLezing(r: RuweLezing, documenttekst: string, herkomst: Lezing['herkomst'] = 'ai'): Lezing {
    const nietGevonden: string[] = [];
    const k = r.kop;
    const tekst = (f: keyof Factuurkop) => {
        const w = bewezen(k[f], documenttekst);
        if (w === null) nietGevonden.push(`kop.${f}`);
        return typeof w === 'string' ? w : w === null ? null : String(w);
    };
    const totaal = getal(bewezen(k.totaalExclCents, documenttekst, bedragStaat));
    if (totaal === null) nietGevonden.push('kop.totaalExclCents');
    const incl = getal(bewezen(k.totaalInclCents, documenttekst, bedragStaat));
    if (incl === null) nietGevonden.push('kop.totaalInclCents');
    const dektRegel = (rr: RuweLezing['regels'][number]) => {
        const regel = regelOp(documenttekst, rr.vindplaats);
        return regel !== null && typeof rr.regeltekst === 'string' && gelijk(rr.regeltekst, regel) ? regel : null;
    };
    const opPapier = btwOpPapier(documenttekst, r.regels.filter((rr) => dektRegel(rr) !== null).map((rr) => rr.vindplaats!));
    const { btw, onbewezen: btwOnbewezen } = btwUitBron(k.btwCents, documenttekst, opPapier);
    if (!btw.length) nietGevonden.push('kop.btwCents');
    const kop: Factuurkop = {
        factuurnummer: tekst('factuurnummer'), datum: tekst('datum'), valuta: tekst('valuta'), leverancierNaam: tekst('leverancierNaam'),
        btwNummer: tekst('btwNummer'), kvk: tekst('kvk'), iban: tekst('iban'), orderref: tekst('orderref'), totaalExclCents: totaal, btwCents: btw,
        totaalInclCents: incl,
    };
    const gelezen = new Set<string>();
    const regels: Factuurregel[] = r.regels.map((rr, i) => {
        const v = rr.velden;
        /* Strenge vindplaats: de aangewezen regel moet bestaan en de opgegeven regeltekst moet die hele regel dekken.
           Klopt dat niet, dan telt niets van deze regel (alles leeg, gemeld). */
        const regel = dektRegel(rr);
        const plek = `${rr.vindplaats?.pagina}-${rr.vindplaats?.regel}`;
        const dubbel = regel !== null && gelezen.has(plek);
        gelezen.add(plek);
        if (dubbel) nietGevonden.push(`regel${i + 1}.dubbel`);
        const dekt = regel !== null && !dubbel;
        if (regel === null) nietGevonden.push(`regel${i + 1}.vindplaats`);
        const bronRegel = dekt ? regel! : '';
        const veld = (f: keyof Factuurregel, staat?: (bron: string, w: number) => boolean) => {
            const w = !dekt || rr.zeker === false ? null : bewezen(v[f], bronRegel, staat);
            if (w === null && dekt) nietGevonden.push(`regel${i + 1}.${f}`);
            return w;
        };
        // De meeste regels hebben geen korting: alleen melden als de AI er wel een noemt.
        const korting = (f: 'kortingCents' | 'kortingPct', staat: (bron: string, w: number) => boolean) => (v[f]?.waarde == null ? null : getal(veld(f, staat)));
        // De software gaat voor: 33 uit "33cl" is geen inhoud. De AI vult alleen aan waar de regel geen "x" of maat heeft.
        const zelf = dekt ? inhoudUitRegel(bronRegel) : null;
        const vanAi = getal(veld('inhoud', (b, w) => losGetal(b, String(w)) && !DRIE_MAAL.test(bronRegel) && !new RegExp(`(?<![\\d.,])${w}\\s*(?:cl|ml|l|liter|kg|gr?|gram)\\b`, 'i').test(bronRegel)));
        const inhoud = zelf ?? vanAi;
        if (inhoud !== null) { const k = nietGevonden.indexOf(`regel${i + 1}.inhoud`); if (k >= 0) nietGevonden.splice(k, 1); }
        const prijsCents = getal(veld('prijsCents', bedragStaat)), regeltotaalCents = getal(veld('regeltotaalCents', bedragStaat));
        const btwPct = getal(veld('btwPct', (b, w) => (w === 0 ? pctStaat(b, 0) : pctStaat(b, w) || losGetal(b, String(w)))));
        return {
            nr: i + 1,
            omschrijving: dekt ? String(bewezen(v.omschrijving, bronRegel) ?? '') : '',
            leverancierscode: (veld('leverancierscode') as string | null) ?? null,
            aantal: getal(veld('aantal', aantalStaat)),
            eenheid: (veld('eenheid') as string | null) ?? null,
            inhoud,
            prijsCents, regeltotaalCents, btwPct, bijkomend: isBijkomend(bronRegel),
            kortingCents: korting('kortingCents', (b, w) => kortingGedrukt(b, w) && kortingStaat(bronRegel, w, prijsCents, regeltotaalCents)),
            kortingPct: korting('kortingPct', (b, w) => pctStaat(b, w) && kortingPctStaat(bronRegel, w, btwPct)),
            vindplaats: dekt ? rr.vindplaats! : null,
        };
    });
    return { kop, regels, nietGevonden, btwOnbewezen, verdacht: zoekOpdrachten(documenttekst), herkomst, credit: isCreditfactuur(documenttekst) };
}

/* ---------- LEES-07 Bedragcontroleur ---------- */

/** zonderBtw: emballageregels waarover de factuur zelf aantoonbaar geen btw rekent. */
export type Natelling = { sluit: true; totaalCents: number; zonderBtw?: number[] } | { sluit: false; verschilCents: number; waar: string[] };

/** Teller / noemer op hele centen; een halve cent gaat van nul af, bij credit net zo als bij een gewone factuur. */
export const rond = (teller: number, noemer = 1) => { const c = Math.floor((2 * Math.abs(teller) + noemer) / (2 * noemer)); return teller < 0 ? 0 - c : c; };

/** Wat deze regel zou moeten kosten bij n eenheden van deze prijs, met korting. Null: korting als bedrag en als percentage spreken elkaar tegen. */
function verwacht(r: Factuurregel, n: number): number | null {
    const tienduizendsten = Math.round(n * 10_000) * r.prijsCents!;
    const bruto = rond(tienduizendsten, 10_000);
    const af = r.kortingCents == null ? null : Math.abs(r.kortingCents) * Math.sign(bruto);
    if (r.kortingPct == null) return bruto - (af ?? 0);
    const netto = rond(tienduizendsten * Math.round((100 - r.kortingPct) * 100), 100_000_000);
    return af !== null && bruto - netto !== af ? null : netto;
}

/** Is de prijs per eenheid (doos) of per stuk in de doos? Null: geen van beide past, of er ontbreekt iets. */
export function prijsBasis(r: Factuurregel): 'eenheid' | 'stuk' | null {
    if (r.aantal === null || r.prijsCents === null || r.regeltotaalCents === null) return null;
    if (verwacht(r, r.aantal) === r.regeltotaalCents) return 'eenheid';
    return r.inhoud !== null && verwacht(r, r.aantal * r.inhoud) === r.regeltotaalCents ? 'stuk' : null;
}

/** Zoals Mathijs het leest: € 1.027,02. */
const euro = (c: number) => `${c < 0 ? '-' : ''}€ ${(Math.abs(c) / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+,)/g, '.')}`;
const getalNl = (n: number) => String(n).replace('.', ',');

export const som = (xs: (number | null | undefined)[]) => xs.reduce<number>((s, x) => s + (x ?? 0), 0);

/**
 * Staat er geen tarief op een emballageregel, dan mag dat alleen als de factuur zelf laat zien dat er geen btw over is gerekend:
 * de grondslagen van alle tarieven plus de emballage zijn samen precies het totaal, en met de btw erbij precies het totaal met btw.
 */
function emballageZonderBtw(l: Pick<Lezing, 'kop' | 'regels' | 'btwOnbewezen'>): number[] {
    const los = l.regels.filter((r) => r.soort === 'emballage' && r.bijkomend && r.btwPct === null && r.regeltotaalCents);
    const { btwCents: btw, totaalExclCents: excl, totaalInclCents: incl } = l.kop;
    const bewijs = !l.btwOnbewezen && btw.length > 0 && excl !== null
        && som(btw.map((b) => b.basis)) + som(los.map((r) => r.regeltotaalCents)) === excl && excl + som(btw.map((b) => b.cents)) === incl;
    return bewijs ? los.map((r) => r.nr) : [];
}

/**
 * Bij halve dozen rondt de leverancier elke regel af, maar telt hij de onafgeronde bedragen op. Dat scheelt soms een cent.
 * Geen speling: elke regel moet zelf kloppen en de onafgeronde som moet precies het gedrukte totaal geven.
 */
function alleenAfronding(regels: Factuurregel[], totaal: number): boolean {
    if (!regels.every((r) => r.kortingCents == null && r.kortingPct == null && prijsBasis(r) === 'eenheid')) return false;
    return rond(som(regels.map((r) => Math.round(r.aantal! * 10_000) * r.prijsCents!)), 10_000) === totaal;
}

/**
 * De btw van één tarief kan op twee manieren: over het totaal, of per regel afgerond en dan opgeteld (Exact doet dat).
 * Allebei precies uit te rekenen; iets ertussenin bestaat niet.
 */
export function btwManieren(regels: Pick<Factuurregel, 'btwPct' | 'regeltotaalCents'>[], pct: number): number[] {
    const over = regels.filter((r) => r.btwPct === pct).map((r) => r.regeltotaalCents ?? 0);
    const btw = (basis: number) => rond(Math.round(basis * pct * 100), 10_000);
    return [...new Set([btw(som(over)), som(over.map(btw))])];
}

/** Reken in centen na. Niets passend maken: elk verschil stopt de keten. Alleen gewicht, korting en btw ronden af op de cent. */
export function natel(l: Pick<Lezing, 'kop' | 'regels' | 'btwOnbewezen' | 'credit'>): Natelling {
    const waar: string[] = l.btwOnbewezen ? ['btw op de factuur niet bewezen'] : [];
    if (!l.regels.length) waar.push('geen regels gevonden');
    if (l.credit && (l.kop.totaalExclCents ?? 0) > 0) waar.push('creditfactuur met een bedrag in de plus');
    const zonderBtw = emballageZonderBtw(l);
    for (const r of l.regels) {
        if (r.regeltotaalCents === null) { waar.push(`regel ${r.nr}: geen regeltotaal`); continue; }
        // Zonder aantal of prijs is de regel niet na te rekenen. Vracht en statiegeld hebben ze vaak niet allebei.
        const mist = [r.aantal === null && 'aantal', r.prijsCents === null && 'prijs'].filter(Boolean);
        if (mist.length && !r.bijkomend) waar.push(`regel ${r.nr}: ${mist.join(' en ')} ${mist.length > 1 ? 'ontbreken' : 'ontbreekt'}`);
        else if (!mist.length && prijsBasis(r) === null) {
            waar.push(`regel ${r.nr}: ${getalNl(r.aantal!)} × ${euro(r.prijsCents!)} is niet ${euro(r.regeltotaalCents)}`);
        }
        // Onbekend is niet nul: zonder tarief is de btw van deze regel niet na te rekenen.
        if (r.btwPct === null && r.regeltotaalCents !== 0 && !zonderBtw.includes(r.nr)) waar.push(`regel ${r.nr}: btw-tarief onbekend`);
    }
    const regelsSamen = som(l.regels.map((r) => r.regeltotaalCents));
    const { totaalExclCents: totaal, totaalInclCents: incl, btwCents: btw } = l.kop;
    if (totaal === null) return { sluit: false, verschilCents: 0, waar: [...waar, 'geen totaal zonder btw gevonden'] };
    if (regelsSamen !== totaal && !alleenAfronding(l.regels, totaal)) waar.push(`regels samen ${euro(regelsSamen)}, totaal ${euro(totaal)}`);
    const grondslag = (pct: number) => som(l.regels.filter((r) => r.btwPct === pct).map((r) => r.regeltotaalCents));
    const btwVan = (pct: number) => btwManieren(l.regels, pct)[0];
    for (const b of btw) {
        if (btw.find((x) => x.pct === b.pct) !== b) waar.push(`btw ${b.pct}%: staat dubbel in het btw-overzicht`);
        if (b.basis !== undefined && b.basis !== grondslag(b.pct)) waar.push(`btw ${b.pct}%: gerekend over ${euro(b.basis)}, de regels samen ${euro(grondslag(b.pct))}`);
        if (!btwManieren(l.regels, b.pct).includes(b.cents)) waar.push(`btw ${b.pct}%: verwacht ${euro(btwVan(b.pct))}, staat ${euro(b.cents)}`);
    }
    // Andersom ook: een tarief dat wel op een regel staat moet in het btw-overzicht staan.
    for (const pct of new Set(l.regels.map((r) => r.btwPct))) {
        if (pct !== null && btwVan(pct) !== 0 && !btw.some((b) => b.pct === pct)) waar.push(`btw ${pct}%: staat op een regel, niet in het btw-overzicht`);
    }
    const metBtw = totaal + som(btw.map((b) => b.cents));
    // null: gezocht en niet gevonden. undefined: deze bron (UBL) kent het veld niet.
    if (incl === null) waar.push('geen totaal met btw gevonden');
    if (incl != null && incl !== metBtw) waar.push(`totaal met btw: verwacht ${euro(metBtw)}, staat ${euro(incl)}`);
    if (waar.length) return { sluit: false, verschilCents: Math.abs(totaal - regelsSamen), waar };
    return { sluit: true, totaalCents: totaal, ...(zonderBtw.length ? { zonderBtw } : {}) };
}

/** Twee lezingen van dezelfde factuur (pdf en UBL) moeten hetzelfde zeggen. */
export function vergelijkVarianten(a: Pick<Lezing, 'kop' | 'regels'>, b: Pick<Lezing, 'kop' | 'regels'>): string[] {
    const v: string[] = [];
    if (a.kop.totaalExclCents !== b.kop.totaalExclCents) v.push(`totaal ${a.kop.totaalExclCents} tegen ${b.kop.totaalExclCents}`);
    if (a.kop.factuurnummer !== b.kop.factuurnummer) v.push('ander factuurnummer');
    const sa = a.regels.map((r) => `${r.aantal}×${r.regeltotaalCents}`).sort().join();
    const sb = b.regels.map((r) => `${r.aantal}×${r.regeltotaalCents}`).sort().join();
    if (sa !== sb) v.push('regels verschillen');
    return v;
}

/* ---------- LEES-08 Uitzonderingsbalie ---------- */

export interface Navraag { veld: string; oud: unknown }
export type Antwoord = { veld: string; nieuw: unknown; wie: string; reden: string } | { veld: string; weetIkNiet: true; wie: string };
export interface Correctie { veld: string; oud: unknown; nieuw: unknown; wie: string; reden: string }

/** Leeg: niets ingevuld, geen echt getal, of een lijst of vakje waar iets in ontbreekt. Nul is wel een antwoord. */
function isLeeg(w: unknown): boolean {
    if (w === null || w === undefined) return true;
    if (typeof w === 'string') return !w.trim();
    if (typeof w === 'number') return !Number.isFinite(w);
    if (typeof w === 'object') { const in_ = Object.values(w); return in_.length === 0 || in_.some(isLeeg); }
    return false;
}

/** Vraagt alleen de velden die onzeker zijn. "Weet ik niet" houdt de factuur stil, en een leeg antwoord is geen antwoord. */
export function balie(open: Navraag[], antwoorden: Antwoord[]): { correcties: Correctie[]; doorgaan: boolean; nogOpen: string[] } {
    const correcties: Correctie[] = [];
    let weetNiet = false;
    for (const a of antwoorden) {
        const n = open.find((o) => o.veld === a.veld);
        if (!n) continue;
        if ('weetIkNiet' in a) { weetNiet = true; continue; }
        if (isLeeg(a.nieuw)) continue;
        correcties.push({ veld: a.veld, oud: n.oud, nieuw: a.nieuw, wie: a.wie, reden: a.reden });
    }
    const nogOpen = open.filter((o) => !correcties.some((c) => c.veld === o.veld)).map((o) => o.veld);
    return { correcties, doorgaan: !weetNiet && nogOpen.length === 0, nogOpen };
}

const isTekst = (w: unknown) => typeof w === 'string';
const isGetal = (w: unknown) => getal(w) !== null;
const isCenten = (w: unknown) => Number.isInteger(w);
const isBtw = (w: unknown) => Array.isArray(w) && w.every((b) => b && isGetal(b.pct) && isCenten(b.cents) && (b.basis === undefined || isCenten(b.basis)));
const KOPSOORT: Partial<Record<string, (w: unknown) => boolean>> = {
    factuurnummer: isTekst, datum: isTekst, valuta: isTekst, leverancierNaam: isTekst, btwNummer: isTekst, kvk: isTekst, iban: isTekst, orderref: isTekst,
    totaalExclCents: isCenten, totaalInclCents: isCenten, btwCents: isBtw,
};
const REGELSOORT: Partial<Record<string, (w: unknown) => boolean>> = {
    omschrijving: isTekst, leverancierscode: isTekst, eenheid: isTekst, aantal: isGetal, inhoud: isGetal, kortingPct: isGetal, btwPct: isGetal,
    prijsCents: isCenten, regeltotaalCents: isCenten, kortingCents: isCenten,
};

/**
 * Zet de verbeteringen van een mens in een kopie van de lezing. Daarna opnieuw natellen.
 * Een btw-overzicht dat een mens invulde is bewezen: dan gaat btwOnbewezen uit.
 */
export function pasToe(l: Lezing, correcties: Pick<Correctie, 'veld' | 'nieuw'>[]): Lezing {
    const uit: Lezing = { ...l, kop: { ...l.kop }, regels: l.regels.map((r) => ({ ...r })), nietGevonden: l.nietGevonden.filter((n) => !correcties.some((c) => c.veld === n)) };
    for (const { veld, nieuw } of correcties) {
        if (veld === 'credit' && typeof nieuw === 'boolean') { uit.credit = nieuw; continue; }
        const [, waar, nr, naam] = veld.match(/^(kop|regel(\d+))\.(\w+)$/) ?? [];
        const doel = waar === 'kop' ? uit.kop : uit.regels.find((r) => r.nr === Number(nr));
        const soort = (waar === 'kop' ? KOPSOORT : REGELSOORT)[naam];
        if (!doel || !soort?.(nieuw)) throw new Error(`deze verbetering kan niet: ${veld}`);
        Object.assign(doel, { [naam]: nieuw });
        if (veld === 'kop.btwCents') uit.btwOnbewezen = false;
    }
    return uit;
}

/* ---------- UBL: gewone software (bestaande parser in src/lib/ublIngress.ts) ---------- */

export interface UblUitslag {
    is_ubl: boolean;
    invoice_id: string | null;
    datum: string | null;
    valuta: string;
    leverancier_naam: string | null;
    leverancier_btw_nr: string | null;
    leverancier_kvk: string | null;
    items: { naam: string; aantal: number; unit?: string; prijs: number; btw_pct?: number; totaal?: number }[];
    netto_bedrag: number;
    btw_hoog_bedrag: number;
    btw_laag_bedrag: number;
}

const cent = (eur: number | undefined | null) => (typeof eur === 'number' && Number.isFinite(eur) ? Math.round(eur * 100) : null);

/** Zet de uitslag van de bestaande UBL-parser om in een Lezing. Een barcode uit de UBL wordt nooit meegenomen. */
export function ublNaarLezing(u: UblUitslag): Lezing | null {
    if (!u.is_ubl) return null;
    const btw: { pct: number; cents: number }[] = [];
    if (u.btw_hoog_bedrag) btw.push({ pct: 21, cents: cent(u.btw_hoog_bedrag)! });
    if (u.btw_laag_bedrag) btw.push({ pct: 9, cents: cent(u.btw_laag_bedrag)! });
    return {
        herkomst: 'ubl', verdacht: [], nietGevonden: u.items.map((_, n) => `regel${n + 1}.eenheid`),
        kop: {
            factuurnummer: u.invoice_id, datum: u.datum, valuta: u.valuta, leverancierNaam: u.leverancier_naam,
            btwNummer: u.leverancier_btw_nr, kvk: u.leverancier_kvk, iban: null, orderref: null,
            totaalExclCents: cent(u.netto_bedrag), btwCents: btw,
        },
        // Let op: de bestaande parser zet unitCode CT (doos) om naar "stuks" en zet
        // in `totaal` het bedrag incl. btw. Daarom: eenheid leeg (niet gokken) en het
        // regeltotaal ex btw uit aantal × prijs.
        regels: u.items.map((i, n) => ({
            nr: n + 1, omschrijving: i.naam, leverancierscode: null, aantal: i.aantal, eenheid: null, inhoud: null,
            prijsCents: cent(i.prijs), regeltotaalCents: cent(i.aantal * i.prijs), btwPct: i.btw_pct ?? null, vindplaats: null,
        })),
    };
}
