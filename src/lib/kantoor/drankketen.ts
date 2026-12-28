/**
 * De drankketen, stap 1: van factuurregels naar een plan per product (zuiver).
 *
 * Een factuur van een drankleverancier is al uitgelezen door de bonnenlezer
 * (mail_berichten.factuur_uitlezing). Hier bepalen we per regel: is het een
 * drank, statiegeld, een correctie of iets anders; staat het product al in de
 * winkel; wat is de stukprijs; welke verkoopprijs stellen we voor; en welke
 * vakjes van het paspoort moeten nog gevuld worden.
 *
 * Niets wordt hier verzonnen: wat niet uit de regel te halen is, komt op de
 * lijst "ontbreekt". Dezelfde invoer geeft altijd hetzelfde plan.
 */

import { inhoudUitRegel } from './dossier/lees';

export interface FactuurRegel {
    naam?: unknown;
    unit?: unknown;
    prijs?: unknown;
    aantal?: unknown;
    totaal?: unknown;
    btw_pct?: unknown;
}

export type RegelSoort = 'drank' | 'statiegeld' | 'correctie' | 'fust' | 'overig';

export interface Drankregel {
    origineel: string;
    soort: RegelSoort;
    /** De naam zonder stijl, inhoud en verpakking: "Kessemus Whisky Infused". */
    naam: string;
    stijl: string | null;
    alcoholPct: number | null;
    inhoudCl: number | null;
    verpakking: 'blik' | 'fles' | null;
    /** Null: er staat een doos of krat, maar niet hoeveel erin zit. Dan tellen bij het uitpakken; nooit gokken. */
    stuksPerDoos: number | null;
    /** Inkoop per stuk, excl. btw, in centen. */
    stukprijsExclCents: number | null;
    aantalStuks: number | null;
    btwPct: number | null;
}

export const getal = (v: unknown): number | null => {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(',', '.')) : NaN;
    return Number.isFinite(n) ? n : null;
};

const decimaal = (s: string): number => Number(s.replace(',', '.'));

/** Woorden die zeggen dat de regel een verpakking met meer stuks is. */
const VERPAKKING = /\b(doos|(?<!dirty )dozen|krat|kratten|tray|trays|colli|karton|kartons|omdoos)\b/i;
/** Hier staat zelf al dat het per fles of blik gaat, net als rekenOm in dossier/artikel.ts. */
const PER_STUK = /^(per )?(fles|flessen|flesjes?|fl|btl|blik|blikken|blikjes?)\.?$/i;
export const STUKS = /^(per )?(st|stk|stuks?)\.?$/i;
/** Andere schrijfwijzen van een verpakking: als eenheid, of in de naam ("24/33cl", "33cl x 24", "(24 stuks)", "6-pack"). */
const PAK_EENHEID = /^(ds|krt|kist|kisten|pak|pakken|packs?|collo|cases?|ve|omd|\d+-?pack)$/i;
const PAK_NAAM = /\b\d{1,3}\s*\/\s*\d+(?:[.,]\d+)?\s*(?:cl|ml)\b|(?:cl|ml)\s*[x×]\s*\d|\(\s*\d{1,2}\s*(?:st|stuks|flessen|flesjes|blikken|blikjes)?\s*\)|(?:cl|ml)\s+\d{1,3}\s*(?:st|stuks|flessen|flesjes|blikken|blikjes)\b|\b(?:\d+[ -]?|six)pack\b|\bpack\s+van\s+\d|\bkist(?:en)?\s+(?:van\s+|à\s+)?\d/i;
/** Gewicht of inhoud als eenheid zegt niets over het aantal stuks. */
const GEWICHT = /^(kg|kilo|g|gr|gram|l|liter|cl|ml)$/i;
/** Goedkoper dan dit per stuk kan niet: dan was de prijs al per stuk. Een grote fles wijn of sterke drank heeft een hogere bodem. */
const bodemCents = (naam: string, btwPct: number | null) => btwPct !== 9 && (inhoudUit(naam)?.cl ?? 0) >= 70 ? 200 : 30;
export const isVerpakking = (tekst: string) => VERPAKKING.test(tekst);
const MAAL = /(?<![\d.,])\d{1,3}\s*[x×]\s*\d+(?:[.,]\d+)?\s*(?:cl|ml|l|liter)\b/i;

/**
 * Hoeveel stuks zitten er in één factuureenheid? Dezelfde lezer als de leveringsketen (inhoudUitRegel).
 * Eén getal: dat. Een doos zonder getal, of met twee verschillende getallen: null. Geen doos: 1.
 */
function stuksUit(naam: string, eenheid: string, prijs: number | null, btwPct: number | null): number | null {
    if (GEWICHT.test(eenheid)) return null;
    /* inhoudUitRegel leest "doos van 24 stuks" en "24 x 33 cl"; "doos van 24" zonder woord erachter kent hij niet. */
    const kaal = [...naam.matchAll(/\b(?:doos|krat|tray|karton)\s+(?:van|à|a)\s+(\d{1,3})\b(?!\s*(?:[x×]\s*\d|(?:cl|ml|l|liter)\b)|[.,]\d)/gi)].map((m) => Number(m[1]));
    /* "4 x 6 x 0,33 liter" raden we niet, net als inhoudUitRegel. */
    const maal = [...naam.matchAll(/(?<![\d.,]|\d\s*[x×]\s*)(\d{1,3})\s*[x×]\s*\d+(?:[.,]\d+)?\s*liter\b/gi)].map((m) => Number(m[1]));
    const gelezen = inhoudUitRegel(naam);
    const perDoos = VERPAKKING.test(eenheid) || PAK_EENHEID.test(eenheid), perStuk = PER_STUK.test(eenheid);
    const doosInNaam = VERPAKKING.test(naam) || /\b(?:pak|pack|kist)\s+van\s+\d/i.test(naam);
    if (perStuk && !doosInNaam) return 1;
    const verpakt = gelezen !== null || doosInNaam || MAAL.test(naam) || perDoos || PAK_NAAM.test(naam);
    if (!verpakt) return 1;
    /* Twee getallen die elkaar tegenspreken geeft inhoudUitRegel als null terug: dan ook hier niet kiezen. */
    const los = new Set([...kaal, ...maal, ...(gelezen === null ? [] : [gelezen])]);
    if (gelezen === null && MAAL.test(naam) && kaal.length > 0) return null;
    const n = los.size === 1 ? [...los][0] : null;
    if (n === null || n <= 0) return perStuk ? 1 : null;
    /* Hoort de prijs bij de doos of bij de fles? Is hij per stuk onmogelijk laag, dan bij de fles. */
    const teLaag = prijs !== null && (prijs / n) * 100 < bodemCents(naam, btwPct);
    if (perStuk) return teLaag ? 1 : null;
    if (teLaag) return null;
    /* Alleen "6 x 75cl", zonder het woord doos: € 42 kan een doos zijn of één dure fles. Vragen, niet kiezen.
       Eén uitzondering: "24 x 33cl" vanaf € 20 is nooit één flesje. */
    if (perDoos || doosInNaam) return n;
    return n >= 20 && (inhoudUit(naam)?.cl ?? 99) <= 50 && prijs !== null && prijs >= 20 ? n : null;
}

/** De inhoud van één stuk in cl: 33 cl, 750 ml of 0,75 liter. Een losse l telt als laatste, en niet in "2022 L'Escale" of "2023 L. Moreau". */
function inhoudUit(naam: string): { cl: number; tekst: string } | null {
    const los = /(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(l)(?![\p{L}\d'’]|\.\s*\S)/iu.exec(naam);
    const m = /(\d+(?:[.,]\d+)?)\s*(cl|ml|liter)\b/i.exec(naam) ?? (los && decimaal(los[1]) <= 100 ? los : null);
    if (!m) return null;
    const n = decimaal(m[1]);
    const cl = { cl: n, ml: n / 10, l: n * 100, liter: n * 100 }[m[2].toLowerCase() as 'cl' | 'ml' | 'l' | 'liter'];
    return { cl: Math.round(cl * 10) / 10, tekst: m[0] };
}

/** Een fust: het woord zelf, of een inhoud van 5 liter of meer. Een fles van 0,75 of 1,5 liter is geen fust. */
function isFust(naam: string): boolean {
    if (/\bfust(en)?\b/i.test(naam)) return true;
    if (/bag.?in.?box|\bbib\b|party/i.test(naam)) return false;
    const cl = inhoudUit(naam)?.cl ?? 0;
    return cl >= 500;
}

/** Leest één factuurregel. Herkent "doos van 24 stuks", "6 x 75cl", "(Quadrupel 9,4%)", "33cl blik". */
export function leesRegel(r: FactuurRegel): Drankregel {
    const origineel = typeof r.naam === 'string' ? r.naam.trim() : '';
    const prijs = getal(r.prijs);
    const aantal = getal(r.aantal);
    const btwPct = getal(r.btw_pct);
    const laag = origineel.toLowerCase();

    const leeg: Drankregel = {
        origineel, soort: 'overig', naam: origineel, stijl: null, alcoholPct: null, inhoudCl: null,
        verpakking: null, stuksPerDoos: 1, stukprijsExclCents: null, aantalStuks: null, btwPct,
    };
    if (!origineel) return leeg;
    if (laag.includes('statiegeld')) return { ...leeg, soort: 'statiegeld' };
    if (laag.includes('correctie') || (prijs !== null && prijs < 0)) return { ...leeg, soort: 'correctie' };
    if (isFust(origineel)) return { ...leeg, soort: 'fust' };
    if (/verzend|vracht|transport|bezorg/.test(laag)) return { ...leeg, soort: 'overig' };

    const eenheid = typeof r.unit === 'string' ? r.unit.trim() : '';
    const doos = VERPAKKING.exec(origineel) ?? MAAL.exec(origineel) ?? /\bpak\s+van\s+\d/i.exec(origineel);
    let stuksPerDoos = stuksUit(origineel, eenheid, prijs, btwPct);
    /* Een halve doos van 24 is 12 stuks. Komt er geen heel aantal uit, dan klopt de lezing niet. */
    if (stuksPerDoos !== null && aantal !== null && Math.abs(aantal * stuksPerDoos - Math.round(aantal * stuksPerDoos)) > 0.001) stuksPerDoos = null;

    const haakjes = /\(([^)]*?)\s*(\d+(?:[.,]\d+)?)\s*%\s*\)/.exec(origineel);
    const stijl = haakjes && haakjes[1].trim() ? haakjes[1].trim() : null;
    const alcoholPct = haakjes ? decimaal(haakjes[2]) : null;

    const inhoud = inhoudUit(origineel);
    const inhoudCl = inhoud?.cl ?? null;
    const verpakking: Drankregel['verpakking'] = /\bblik\b/i.test(origineel) ? 'blik' : /\bfles\b/i.test(origineel) ? 'fles' : null;

    /* De naam: alles vóór het eerste haakje of de inhoud. */
    const knip = Math.min(
        ...[origineel.indexOf('('), inhoud ? origineel.indexOf(inhoud.tekst) : -1, doos ? origineel.indexOf(doos[0]) : -1]
            .filter((i) => i > 0),
        origineel.length,
    );
    const naam = origineel.slice(0, knip).trim().replace(/\s+/g, ' ');

    return {
        origineel,
        /* Btw 21% is alcohol; 9% kan een 0.0 zijn. Beide zijn drank zolang de regel een prijs per stuk of doos heeft. */
        soort: prijs !== null && prijs > 0 ? 'drank' : 'overig',
        naam,
        stijl,
        alcoholPct,
        inhoudCl,
        verpakking,
        stuksPerDoos,
        stukprijsExclCents: prijs !== null && stuksPerDoos !== null ? Math.round((prijs / stuksPerDoos) * 100) : null,
        aantalStuks: aantal !== null && stuksPerDoos !== null ? Math.round(aantal * stuksPerDoos) : null,
        btwPct,
    };
}

/** Voor vergelijken: kleine letters, geen leestekens of accenten, geen losse inhoud- of verpakkingswoorden. */
export function sleutel(naam: string): string {
    return naam
        .toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9 ]+/g, ' ')
        .replace(/\b\d+\s*cl\b|\bblik\b|\bfles\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export interface WinkelProduct { id: string; naam: string; type: string }

/**
 * Zoekt het product in de winkel. Een product heet vaak "Brouwerij · Bier":
 * dan telt het deel na de punt. Alleen een eenduidige treffer telt; bij twijfel geen koppeling.
 */
export function zoekProduct(naam: string, producten: WinkelProduct[]): WinkelProduct | null {
    const s = sleutel(naam);
    if (!s) return null;
    // De volle naam en het biernaamdeel na de punt; nooit alleen de brouwerij,
    // anders koppelt elk nieuw bier van De Kwint aan een bestaand bier van De Kwint.
    const delen = (p: WinkelProduct) => [p.naam, p.naam.split('·').pop()!.trim()].map(sleutel).filter(Boolean);
    const exact = producten.filter((p) => delen(p).includes(s));
    if (exact.length === 1) return exact[0];
    if (exact.length > 1) return null;
    // Een factuurnaam die alleen het begin van een productnaam is ("De Kwint") is de brouwerij: geen treffer.
    const bevat = producten.filter((p) => delen(p).some((d) => d.length >= 6 && ((d.includes(s) && !d.startsWith(`${s} `)) || s.includes(d))));
    return bevat.length === 1 ? bevat[0] : null;
}

/**
 * Prijsvoorstel per stuk, incl. btw: zo'n 40% marge op de prijs excl. btw,
 * afgerond naar boven op een kwartje. De mix over de hele bestelling mag
 * afwijken; dit is een voorstel, jij beslist.
 */
export function prijsVoorstel(stukprijsExclCents: number, btwPct: number, marge = 0.4): number {
    const verkoopExcl = stukprijsExclCents / (1 - marge);
    const incl = verkoopExcl * (1 + btwPct / 100);
    return Math.ceil(incl / 25) * 25;
}

/** De vakjes van het paspoort die de ketting nog moet vullen (of jij). */
export const PASPOORT_VAKJES = [
    'alcohol_en_stijl', 'smaakprofiel', 'lekker_bij', 'hop_and_bites_cijfer', 'foto', 'barcode',
    'kassa_artikel', 'sitepagina', 'schapkaartje', 'bierkaart', 'quizvragen', 'socialconcept',
] as const;
export type PaspoortVakje = (typeof PASPOORT_VAKJES)[number];

export interface PlanRegel {
    regel: Drankregel;
    actie: 'nieuw' | 'bekend' | 'overslaan';
    reden: string;
    productId: string | null;
    prijsVoorstelCents: number | null;
    /** Waarschuwingen voor jou: duurder dan €5, of iets niet te lezen. */
    let_op: string[];
    ontbreekt: PaspoortVakje[];
    /** Wijn krijgt geen prijsvoorstel tot Mathijs zijn wijnregel gaf: de grens van € 5 is voor bier. */
    wijn?: boolean;
}

export const DOOS_ONBEKEND = 'hoeveel stuks er in de doos zitten staat er niet: tel het bij het uitpakken';
export const WIJN_ZONDER_REGEL = 'wijn: nog geen prijsregel, kies de prijs zelf';
const WIJNWOORD = /\b(wijn|cava|champagne|prosecco|spumante|cr[ée]mant|rioja|chardonnay|merlot|primitivo|sauvignon|pinot|shiraz|syrah|verdejo|garnacha|grenache|riesling|ripasso|chianti|malbec|tempranillo|zinfandel|cabernet|sangiovese|montepulciano|nebbiolo|barolo|viognier|huiswijn|port|rose|bordeaux|(?<!duchesse de )bourgogne(?! des flandres))\b|\brosé(?!\p{L})/iu;
const STIJL = '(?:\\b(?:ale|stout|porter|saison|sour|gose|geuze|gueuze|kriek|lambic|lambiek|pils|pilsner|lager|weizen|bo[ck]k?|blonde?|dubbel|tripel|triple|quadrupel|barley ?wine|vlaams rood|oud bruin|beer)|bier|ipa)\\b';
const BIERSTIJL = new RegExp(STIJL, 'i');
/** Kleine flessen wijn: deze maten zeggen niets over bier. */
const KLEINE_WIJN_CL = [18.7, 18.8, 20, 37.5];
/** Een bier heet soms naar een druif of een wijnstreek. Wijst er iets op bier, dan telt het wijnwoord niet. */
const lijktWijn = (r: Drankregel) => WIJNWOORD.test(r.origineel) && !BIERSTIJL.test(r.origineel) && !/\bblik(ken|jes?)?\b/i.test(r.origineel) && !(r.inhoudCl !== null && r.inhoudCl <= 50 && !KLEINE_WIJN_CL.includes(r.inhoudCl));

const MAX_WINKELPRIJS_CENTS = 500;

/** Het plan voor één factuur. */
export function maakPlan(items: FactuurRegel[], producten: WinkelProduct[], opties: { wijnleverancier?: boolean } = {}): PlanRegel[] {
    return items.map((item) => {
        const regel = leesRegel(item);
        if (regel.soort !== 'drank') {
            const reden = { statiegeld: 'statiegeld', correctie: 'correctie op een eerdere factuur', fust: 'fust, niet voor het schap', overig: 'geen drank' }[regel.soort];
            return { regel, actie: 'overslaan' as const, reden, productId: null, prijsVoorstelCents: null, let_op: [], ontbreekt: [] };
        }
        const bestaand = zoekProduct(regel.naam, producten);
        const let_op: string[] = [];
        const wijn = opties.wijnleverancier === true || bestaand?.type === 'wijn' || (!bestaand && lijktWijn(regel));
        const prijs = !wijn && regel.stukprijsExclCents !== null && regel.btwPct !== null ? prijsVoorstel(regel.stukprijsExclCents, regel.btwPct) : null;
        if (regel.stuksPerDoos === null) let_op.push(DOOS_ONBEKEND);
        if (wijn) let_op.push(WIJN_ZONDER_REGEL);
        if (prijs === null) { if (regel.stuksPerDoos !== null && !wijn) let_op.push('stukprijs of btw niet te lezen'); }
        else if (prijs > MAX_WINKELPRIJS_CENTS) let_op.push(`voorstel ${(prijs / 100).toFixed(2).replace('.', ',')} is boven € 5`);
        if (bestaand) {
            return { regel, actie: 'bekend' as const, reden: `staat al in de winkel als ${bestaand.naam}`, productId: bestaand.id, prijsVoorstelCents: prijs, let_op, ontbreekt: [], ...(wijn ? { wijn } : {}) };
        }
        const ontbreekt = PASPOORT_VAKJES.filter((v) => !(v === 'alcohol_en_stijl' && regel.alcoholPct !== null && regel.stijl));
        return { regel, actie: 'nieuw' as const, reden: 'nieuw product', productId: null, prijsVoorstelCents: prijs, let_op, ontbreekt, ...(wijn ? { wijn } : {}) };
    });
}

/** Leveranciers waarvan een factuur de drankketen start. Op afzenderadres of naam. */
export const DRANKLEVERANCIERS: { naam: string; herken: RegExp }[] = [
    { naam: 'Elings', herken: /elings/i },
    { naam: 'De Meteoor', herken: /meteoor/i },
    { naam: 'De Smokkelaar', herken: /smokkelaar/i },
    { naam: 'Vrolijcke Joncker', herken: /joncker/i },
    { naam: 'De Kwint', herken: /kwint/i },
    { naam: 'Berghoeve', herken: /berghoeve/i },
    { naam: 'Mister Hop', herken: /mister\s*hop|misterhop|mr\.?\s*hop/i },
    { naam: 'Beer Republic', herken: /beer\s*republic|beerrepublic/i },
    { naam: 'Interbeer', herken: /interbeer/i },
    { naam: 'Well of Wine', herken: /well\s*of\s*wine|wellofwine/i },
];

export function drankLeverancier(vanNaam: string | null, vanEmail: string | null): string | null {
    const tekst = `${vanNaam ?? ''} ${vanEmail ?? ''}`;
    return DRANKLEVERANCIERS.find((l) => l.herken.test(tekst))?.naam ?? null;
}
