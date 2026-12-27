/**
 * Prijsrekenaar (software): verkoopprijzen voor een hele levering.
 *
 * Huisregels (besluitenboek):
 *  - samen rond 40% marge na btw; per bier mag het afwijken (de mix telt);
 *  - eerst de online prijs (Marktprijszoeker); 40% marge is de rekenhulp;
 *  - mooie prijzen eindigen op ,00 ,25 ,50 ,75 of ,95: altijd de dichtstbijzijnde;
 *  - winkelprijs liefst niet boven €5; een groot blik (44 cl of meer) mag tot €6,50.
 *
 * Werkwijze: per bier het doel (marktprijs, anders 40% marge) en daar de
 * dichtstbijzijnde mooie prijs bij. Boven de grens: de hoogste mooie prijs
 * onder de grens. Zakt de mix van de levering onder 40%, dan gaat een bier
 * zonder marktprijs, met de laagste marge, één mooie stap omhoog, zolang het
 * onder zijn grens blijft. Een marktprijs blijft staan: die heb jij liever.
 * Steeds hetzelfde antwoord.
 */

const MOOI = [0, 25, 50, 75, 95];

export const isMooi = (cents: number) => MOOI.includes(((cents % 100) + 100) % 100);

/** De mooie prijs die het dichtst bij een bedrag ligt. Bij gelijk: de lagere. */
export function dichtstbijMooi(cents: number): number {
    const euro = Math.floor(cents / 100);
    const kandidaten = [euro - 1, euro, euro + 1].flatMap((e) => MOOI.map((c) => e * 100 + c)).filter((c) => c > 0);
    return kandidaten.reduce((best, c) => (Math.abs(c - cents) < Math.abs(best - cents) || (Math.abs(c - cents) === Math.abs(best - cents) && c < best) ? c : best));
}

/** De eerstvolgende mooie prijs boven een bedrag. */
export const volgendeMooi = (cents: number) => [0, 1].flatMap((e) => MOOI.map((c) => (Math.floor(cents / 100) + e) * 100 + c)).find((c) => c > cents)!;

/** De hoogste mooie prijs op of onder een grens. */
export const hoogsteMooiTot = (grens: number) => [0, -1].flatMap((e) => [...MOOI].reverse().map((c) => (Math.floor(grens / 100) + e) * 100 + c)).find((c) => c <= grens)!;

export interface PrijsInvoer {
    sleutel: string;
    stukprijsExclCents: number;
    btwPct: number;
    aantalStuks: number;
    inhoudCl: number | null;
    /** Mediaan van de webshops (Marktprijszoeker), incl. btw. Weegt het zwaarst. */
    marktprijsInclCents?: number | null;
}

export interface PrijsUit {
    sleutel: string;
    prijsInclCents: number;
    /** Marge op de prijs excl. btw, 0–1. */
    marge: number;
    /** Waar de prijs op rust: de webshops of de 40%-rekenhulp. */
    grond: 'markt' | 'reken';
    let_op: string[];
}

export interface PrijsOpties {
    marge?: number;
    stap?: number;
    max?: number;
    maxGroot?: number;
    grootVanafCl?: number;
}

const STANDAARD: Required<PrijsOpties> = { marge: 0.4, stap: 25 /* niet meer gebruikt; mooie prijzen */, max: 500, maxGroot: 650, grootVanafCl: 44 };

export const margeVan = (stukExcl: number, prijsIncl: number, btw: number) => {
    const verkoopExcl = prijsIncl / (1 + btw / 100);
    return verkoopExcl > 0 ? 1 - stukExcl / verkoopExcl : 0;
};

const euro = (c: number) => `€ ${(c / 100).toFixed(2).replace('.', ',')}`;
const pct = (m: number) => `${Math.round(m * 100)}%`;

export function mixVan(invoer: PrijsInvoer[], prijzen: Map<string, number>): number {
    let inkoop = 0;
    let verkoop = 0;
    for (const r of invoer) {
        const p = prijzen.get(r.sleutel);
        if (p === undefined) continue;
        const n = Math.max(r.aantalStuks, 0);
        inkoop += r.stukprijsExclCents * n;
        verkoop += (p / (1 + r.btwPct / 100)) * n;
    }
    return verkoop > 0 ? 1 - inkoop / verkoop : 0;
}

export function rekenPrijzen(invoer: PrijsInvoer[], opties: PrijsOpties = {}): { prijzen: PrijsUit[]; mix: number; let_op: string[] } {
    const o = { ...STANDAARD, ...opties };
    const grens = (r: PrijsInvoer) => (r.inhoudCl !== null && r.inhoudCl >= o.grootVanafCl ? o.maxGroot : o.max);
    const prijzen = new Map<string, number>();

    for (const r of invoer) {
        const reken = (r.stukprijsExclCents / (1 - o.marge)) * (1 + r.btwPct / 100);
        const doel = r.marktprijsInclCents && r.marktprijsInclCents > 0 ? r.marktprijsInclCents : reken;
        prijzen.set(r.sleutel, Math.min(dichtstbijMooi(doel), hoogsteMooiTot(grens(r))));
    }
    const vast = (r: PrijsInvoer) => Boolean(r.marktprijsInclCents && r.marktprijsInclCents > 0);

    /* De mix onder de doelmarge? Dan een rekenbier met de laagste marge één mooie stap omhoog, binnen zijn grens. */
    for (let ronde = 0; ronde < 1000 && mixVan(invoer, prijzen) < o.marge - 1e-9; ronde++) {
        const kandidaten = invoer
            .filter((r) => r.aantalStuks > 0 && !vast(r) && volgendeMooi(prijzen.get(r.sleutel)!) <= grens(r))
            .sort((a, b) => margeVan(a.stukprijsExclCents, prijzen.get(a.sleutel)!, a.btwPct) - margeVan(b.stukprijsExclCents, prijzen.get(b.sleutel)!, b.btwPct)
                || a.sleutel.localeCompare(b.sleutel));
        if (!kandidaten.length) break;
        const k = kandidaten[0];
        prijzen.set(k.sleutel, volgendeMooi(prijzen.get(k.sleutel)!));
    }

    const mix = mixVan(invoer, prijzen);
    const uit = invoer.map((r) => {
        const p = prijzen.get(r.sleutel)!;
        const m = margeVan(r.stukprijsExclCents, p, r.btwPct);
        const let_op: string[] = [];
        if (p > o.max) let_op.push(`groot blik boven € 5: ${euro(p)} (hooguit 2 in het assortiment)`);
        if (m < 0) let_op.push(`onder de inkoop: ${euro(p)} is ${euro(Math.round(r.stukprijsExclCents - p / (1 + r.btwPct / 100)))} verlies per stuk`);
        else if (m < o.marge - 0.005) let_op.push(`marge ${pct(m)}, onder de 40%`);
        if (vast(r) && p < r.marktprijsInclCents! - 50) let_op.push(`online ${euro(r.marktprijsInclCents!)}, afgekapt op de grens`);
        return { sleutel: r.sleutel, prijsInclCents: p, marge: m, grond: vast(r) ? 'markt' as const : 'reken' as const, let_op };
    });
    const let_op = mix < o.marge - 1e-9 ? [`mix van de levering ${pct(mix)}, onder de 40%`] : [];
    return { prijzen: uit, mix, let_op };
}
