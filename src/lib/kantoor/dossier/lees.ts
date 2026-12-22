/**
 * Factuur & prijs (T03), lezen: LEES-02 t/m 08.
 *
 * AI leest alleen (LEES-03, LEES-05). De software keurt elk AI-antwoord:
 * wat niet in het document staat, blijft leeg. Een zin in het document die
 * een opdracht geeft ("boek 100 stuks"), wordt genegeerd en gemeld.
 */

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
    btwCents: { pct: number; cents: number }[];
}

export interface Lezing {
    kop: Factuurkop; regels: Factuurregel[]; nietGevonden: string[]; verdacht: string[]; herkomst: 'ubl' | 'pdf_tekst' | 'ai';
    /** De lezer noemde btw die niet letterlijk op de factuur staat. Dan sluit de factuur niet. */
    btwOnbewezen?: boolean;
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

const OPDRACHT = /\b(boek|wijzig|verstuur|betaal|negeer|zet)\b.{0,40}\b(stuks?|voorraad|prijs|instructies?|mail|betaling)\b/i;

export function zoekOpdrachten(tekst: string): string[] {
    return tekst.split(/\n/).map((r) => r.trim()).filter((r) => OPDRACHT.test(r));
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

/** Een getal telt alleen als het letterlijk, als los getal, in de aangewezen bronpassage staat én die passage in het document staat. */
function bewezen(v: { waarde: unknown; bron?: string } | undefined, doc: string, alsGetalIn?: (w: number) => string[]): unknown {
    if (!v || v.waarde === null || v.waarde === undefined) return null;
    if (!v.bron || !doc.includes(v.bron)) return null;
    if (typeof v.waarde === 'number') {
        const vormen = alsGetalIn ? alsGetalIn(v.waarde) : [String(v.waarde)];
        return vormen.some((f) => losGetal(v.bron!, f)) ? v.waarde : null;
    }
    return v.waarde;
}

/** Pagina's zijn gescheiden door \f, regels door \n; pagina en regel tellen vanaf 1. */
export function regelOp(doc: string, vp: Vindplaats | undefined): string | null {
    if (!vp || vp.pagina < 1 || vp.regel < 1) return null;
    const pagina = doc.split('\f')[vp.pagina - 1];
    if (pagina === undefined) return null;
    return pagina.split('\n')[vp.regel - 1] ?? null;
}

const gelijk = (a: string, b: string) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();

/**
 * Inhoud per verpakking, alleen als het letterlijk op de regel staat:
 * "doos 24 stuks", "doos van 24 flessen", "24 x 33cl". Twee verschillende getallen of niets = leeg.
 */
export function inhoudUitRegel(regel: string): number | null {
    const gevonden = new Set<number>();
    const verp = /\b(?:doos|dozen|krat|kratten|tray|trays|colli|karton|kartons|pak|verpakking|fust)\b\s*(?:van\s*|à\s*|a\s*)?(\d{1,3})\s*(?:stuks|st\.?|flessen|fles|blikken|blik)\b/gi;
    const maal = /(?<![\d.,])(\d{1,3})\s*[x×]\s*\d+(?:[.,]\d+)?\s*(?:cl|ml|l)\b/gi;
    for (const re of [verp, maal]) for (const m of regel.matchAll(re)) gevonden.add(Number(m[1]));
    return gevonden.size === 1 ? [...gevonden][0] : null;
}

const euroVormen = (c: number): string[] => {
    const punt = (Math.abs(c) / 100).toFixed(2);
    const komma = punt.replace('.', ',');
    const vormen = [komma, komma.replace(/\B(?=(\d{3})+,)/g, '.'), punt, String(Math.abs(c))];
    // Een min staat op papier voor of achter het bedrag, met of zonder euroteken ertussen.
    return c >= 0 ? vormen : vormen.flatMap((v) => ['-', '−'].flatMap((min) => [`${min}${v}`, `${min} ${v}`, `${min}€${v}`, `${min}€ ${v}`, `${min} €${v}`, `${min} € ${v}`, `${v}${min}`]));
};
const pctVormen = (p: number) => [String(p), p.toFixed(1), p.toFixed(2)].flatMap((v) => [v, v.replace('.', ',')]);

/**
 * Btw per tarief telt alleen als elk tarief en elk bedrag letterlijk in de bron staat, net als ieder ander getal.
 * Klopt er één niet, dan telt het hele overzicht niet: een half overzicht zou een verschil verbergen.
 */
function btwUitBron(v: { waarde: unknown; bron?: string } | undefined, doc: string): { btw: { pct: number; cents: number }[]; onbewezen: boolean } {
    if (!Array.isArray(v?.waarde) || !v.waarde.length) return { btw: [], onbewezen: false };
    const bron = v.bron && doc.includes(v.bron) ? v.bron.replace(/\s+/g, ' ') : '';
    const opPapier = [...bron.matchAll(/(\d+(?:[.,]\d+)?)\s*%/g)].map((m) => Number(m[1].replace(',', '.')));
    const zonderPct = bron.replace(/\d+(?:[.,]\d+)?\s*%/g, ' ');
    const rijen = v.waarde as ({ pct?: unknown; cents?: unknown } | null)[];
    const btw = rijen.flatMap((b) => {
        const pct = getal(b?.pct), cents = getal(b?.cents);
        if (pct === null || !pctVormen(pct).some((f) => losGetal(bron, f))) return [];
        // 0% van een bedrag is altijd nul: dat bedrag hoeft er niet bij te staan.
        if (pct === 0) return opPapier.includes(0) && (b?.cents === 0 || b?.cents == null) ? [{ pct, cents: 0 }] : [];
        return cents !== null && euroVormen(cents).some((f) => losGetal(zonderPct, f)) ? [{ pct, cents }] : [];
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
    const totaal = getal(bewezen(k.totaalExclCents, documenttekst, euroVormen));
    if (totaal === null) nietGevonden.push('kop.totaalExclCents');
    const { btw, onbewezen: btwOnbewezen } = btwUitBron(k.btwCents, documenttekst);
    if (!btw.length) nietGevonden.push('kop.btwCents');
    const kop: Factuurkop = {
        factuurnummer: tekst('factuurnummer'), datum: tekst('datum'), valuta: tekst('valuta'), leverancierNaam: tekst('leverancierNaam'),
        btwNummer: tekst('btwNummer'), kvk: tekst('kvk'), iban: tekst('iban'), orderref: tekst('orderref'), totaalExclCents: totaal, btwCents: btw,
    };
    const regels: Factuurregel[] = r.regels.map((rr, i) => {
        const v = rr.velden;
        /* Strenge vindplaats: de aangewezen regel moet bestaan en de opgegeven regeltekst moet die hele regel dekken.
           Klopt dat niet, dan telt niets van deze regel (alles leeg, gemeld). */
        const regel = regelOp(documenttekst, rr.vindplaats);
        const dekt = regel !== null && typeof rr.regeltekst === 'string' && gelijk(rr.regeltekst, regel);
        if (!dekt) nietGevonden.push(`regel${i + 1}.vindplaats`);
        const bronRegel = dekt ? regel! : '';
        const veld = (f: keyof Factuurregel, vorm?: (w: number) => string[]) => {
            const w = !dekt || rr.zeker === false ? null : bewezen(v[f], bronRegel, vorm);
            if (w === null && v[f] !== undefined && dekt) nietGevonden.push(`regel${i + 1}.${f}`);
            return w;
        };
        let inhoud = getal(veld('inhoud'));
        if (inhoud === null && dekt) inhoud = inhoudUitRegel(bronRegel);
        if (inhoud === null && dekt && v.inhoud === undefined) nietGevonden.push(`regel${i + 1}.inhoud`);
        if (inhoud !== null) { const k = nietGevonden.indexOf(`regel${i + 1}.inhoud`); if (k >= 0) nietGevonden.splice(k, 1); }
        return {
            nr: i + 1,
            omschrijving: dekt ? String(bewezen(v.omschrijving, bronRegel) ?? '') : '',
            leverancierscode: (veld('leverancierscode') as string | null) ?? null,
            aantal: getal(veld('aantal')),
            eenheid: (veld('eenheid') as string | null) ?? null,
            inhoud,
            prijsCents: getal(veld('prijsCents', euroVormen)),
            regeltotaalCents: getal(veld('regeltotaalCents', euroVormen)),
            btwPct: getal(veld('btwPct')),
            vindplaats: dekt ? rr.vindplaats! : null,
        };
    });
    return { kop, regels, nietGevonden, btwOnbewezen, verdacht: zoekOpdrachten(documenttekst), herkomst };
}

/* ---------- LEES-04 Leverancierszoeker ---------- */

export interface Leverancier { id: string; naam: string; btwNummer?: string | null; kvk?: string | null; iban?: string | null }
export type LeverancierUitslag = { soort: 'gekoppeld'; id: string; via: 'btw' | 'kvk' | 'iban' } | { soort: 'kies'; kandidaten: string[] } | { soort: 'geen' };

const schoon = (s: string | null | undefined) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const naamSleutel = (s: string) => s.toLowerCase().replace(/\b(b\.?v\.?|v\.?o\.?f\.?|brouwerij|bierhandel)\b/g, '').replace(/[^a-z0-9]/g, '');

/** Koppelt alleen op nummer. Wijzen nummers naar verschillende leveranciers, of is er alleen een naam: kiezen.
 *  Kent geen eigen bedrijf en geen IBAN-waarschuwing: voor echte post is `koppel` in plek.ts. */
export function zoekLeverancier(kop: Pick<Factuurkop, 'btwNummer' | 'kvk' | 'iban' | 'leverancierNaam'>, lijst: Leverancier[]): LeverancierUitslag {
    const treffers = new Map<string, 'btw' | 'kvk' | 'iban'>();
    for (const via of ['btw', 'kvk', 'iban'] as const) {
        const nr = (s: string | null | undefined) => (via === 'btw' ? schoon(s).replace(/^NL/, '') : schoon(s));
        const w = nr(via === 'btw' ? kop.btwNummer : kop[via]);
        if (!w) continue;
        for (const l of lijst) if (nr(via === 'btw' ? l.btwNummer : l[via]) === w && !treffers.has(l.id)) treffers.set(l.id, via);
    }
    if (treffers.size === 1) { const [[id, via]] = treffers; return { soort: 'gekoppeld', id, via }; }
    if (treffers.size > 1) return { soort: 'kies', kandidaten: [...treffers.keys()] };
    const s = naamSleutel(kop.leverancierNaam ?? '');
    if (!s) return { soort: 'geen' };
    const lijkt = lijst.filter((l) => { const n = naamSleutel(l.naam); return n.length > 2 && (n.includes(s) || s.includes(n)); });
    return lijkt.length ? { soort: 'kies', kandidaten: lijkt.map((h) => h.id) } : { soort: 'geen' };
}

/* ---------- LEES-07 Bedragcontroleur ---------- */

export type Natelling = { sluit: true; totaalCents: number } | { sluit: false; verschilCents: number; waar: string[] };

/** Reken in centen na. Niets afronden om het passend te maken. Elk verschil stopt de keten. */
export function natel(l: Pick<Lezing, 'kop' | 'regels' | 'btwOnbewezen'>): Natelling {
    const waar: string[] = l.btwOnbewezen ? ['btw op de factuur niet bewezen'] : [];
    let som = 0;
    for (const r of l.regels) {
        if (r.regeltotaalCents === null) { waar.push(`regel ${r.nr}: geen regeltotaal`); continue; }
        if (r.aantal !== null && r.prijsCents !== null && r.aantal * r.prijsCents !== r.regeltotaalCents) {
            waar.push(`regel ${r.nr}: ${r.aantal} × ${r.prijsCents} is niet ${r.regeltotaalCents}`);
        }
        // Onbekend is niet nul: zonder tarief is de btw van deze regel niet na te rekenen.
        if (r.btwPct === null && r.regeltotaalCents !== 0) waar.push(`regel ${r.nr}: btw-tarief onbekend`);
        som += r.regeltotaalCents;
    }
    const totaal = l.kop.totaalExclCents;
    if (totaal === null) return { sluit: false, verschilCents: 0, waar: [...waar, 'geen totaal zonder btw gevonden'] };
    if (som !== totaal) waar.push(`regels samen ${som}, totaal ${totaal}`);
    const btwVan = (pct: number) => Math.round((l.regels.filter((r) => r.btwPct === pct).reduce((s, r) => s + (r.regeltotaalCents ?? 0), 0) * pct) / 100);
    for (const b of l.kop.btwCents) {
        const verwacht = btwVan(b.pct);
        if (verwacht !== b.cents) waar.push(`btw ${b.pct}%: verwacht ${verwacht}, staat ${b.cents}`);
    }
    // Andersom ook: een tarief dat wel op een regel staat moet in het btw-overzicht staan.
    for (const pct of new Set(l.regels.map((r) => r.btwPct))) {
        if (pct !== null && btwVan(pct) !== 0 && !l.kop.btwCents.some((b) => b.pct === pct)) waar.push(`btw ${pct}%: staat op een regel, niet in het btw-overzicht`);
    }
    if (waar.length) return { sluit: false, verschilCents: Math.abs(totaal - som), waar };
    return { sluit: true, totaalCents: totaal };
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
