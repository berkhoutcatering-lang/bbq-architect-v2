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
    stuksPerDoos: number;
    /** Inkoop per stuk, excl. btw, in centen. */
    stukprijsExclCents: number | null;
    aantalStuks: number | null;
    btwPct: number | null;
}

const getal = (v: unknown): number | null => {
    const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(',', '.')) : NaN;
    return Number.isFinite(n) ? n : null;
};

const decimaal = (s: string): number => Number(s.replace(',', '.'));

/** Leest één factuurregel. Herkent "doos van 24 stuks", "(Quadrupel 9,4%)", "33cl blik". */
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
    if (/\bfust\b|\bliter\b/.test(laag)) return { ...leeg, soort: 'fust' };
    if (/verzend|vracht|transport|bezorg/.test(laag)) return { ...leeg, soort: 'overig' };

    const doos = /doos\s+van\s+(\d+)/i.exec(origineel);
    const stuksPerDoos = doos ? Number(doos[1]) : 1;

    const haakjes = /\(([^)]*?)\s*(\d+(?:[.,]\d+)?)\s*%\s*\)/.exec(origineel);
    const stijl = haakjes && haakjes[1].trim() ? haakjes[1].trim() : null;
    const alcoholPct = haakjes ? decimaal(haakjes[2]) : null;

    const inhoud = /(\d+(?:[.,]\d+)?)\s*cl\b/i.exec(origineel);
    const inhoudCl = inhoud ? decimaal(inhoud[1]) : null;
    const verpakking: Drankregel['verpakking'] = /\bblik\b/i.test(origineel) ? 'blik' : /\bfles\b/i.test(origineel) ? 'fles' : null;

    /* De naam: alles vóór het eerste haakje of de inhoud. */
    const knip = Math.min(
        ...[origineel.indexOf('('), inhoud ? origineel.indexOf(inhoud[0]) : -1, doos ? origineel.indexOf(doos[0]) : -1]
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
        stukprijsExclCents: prijs !== null ? Math.round((prijs / stuksPerDoos) * 100) : null,
        aantalStuks: aantal !== null ? Math.round(aantal * stuksPerDoos * 100) / 100 : null,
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
}

const MAX_WINKELPRIJS_CENTS = 500;

/** Het plan voor één factuur. */
export function maakPlan(items: FactuurRegel[], producten: WinkelProduct[]): PlanRegel[] {
    return items.map((item) => {
        const regel = leesRegel(item);
        if (regel.soort !== 'drank') {
            const reden = { statiegeld: 'statiegeld', correctie: 'correctie op een eerdere factuur', fust: 'fust, niet voor het schap', overig: 'geen drank' }[regel.soort];
            return { regel, actie: 'overslaan' as const, reden, productId: null, prijsVoorstelCents: null, let_op: [], ontbreekt: [] };
        }
        const bestaand = zoekProduct(regel.naam, producten);
        const let_op: string[] = [];
        const prijs = regel.stukprijsExclCents !== null && regel.btwPct !== null ? prijsVoorstel(regel.stukprijsExclCents, regel.btwPct) : null;
        if (prijs === null) let_op.push('stukprijs of btw niet te lezen');
        else if (prijs > MAX_WINKELPRIJS_CENTS) let_op.push(`voorstel ${(prijs / 100).toFixed(2).replace('.', ',')} is boven € 5`);
        if (bestaand) {
            return { regel, actie: 'bekend' as const, reden: `staat al in de winkel als ${bestaand.naam}`, productId: bestaand.id, prijsVoorstelCents: prijs, let_op, ontbreekt: [] };
        }
        const ontbreekt = PASPOORT_VAKJES.filter((v) => !(v === 'alcohol_en_stijl' && regel.alcoholPct !== null && regel.stijl));
        return { regel, actie: 'nieuw' as const, reden: 'nieuw product', productId: null, prijsVoorstelCents: prijs, let_op, ontbreekt };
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
