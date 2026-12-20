/**
 * Prijsrekenaar (software): verkoopprijzen voor een hele levering.
 *
 * Huisregels (besluitenboek):
 *  - samen rond 40% marge na btw; per bier mag het afwijken (de mix telt);
 *  - mooi afgerond: naar boven op een kwartje;
 *  - winkelprijs liefst niet boven €5; een groot blik (44 cl of meer) mag tot €6,50.
 *
 * Werkwijze: elk bier op 40% en dan omhoog naar een kwartje. Gaat dat boven
 * de grens, dan afkappen op de grens (dat bier krijgt minder marge). Zakt de
 * mix daardoor onder 40%, dan gaat het bier met de laagste marge een kwartje
 * omhoog, zolang het onder zijn grens blijft. Steeds hetzelfde antwoord.
 */

export interface PrijsInvoer {
    sleutel: string;
    stukprijsExclCents: number;
    btwPct: number;
    aantalStuks: number;
    inhoudCl: number | null;
}

export interface PrijsUit {
    sleutel: string;
    prijsInclCents: number;
    /** Marge op de prijs excl. btw, 0–1. */
    marge: number;
    let_op: string[];
}

export interface PrijsOpties {
    marge?: number;
    stap?: number;
    max?: number;
    maxGroot?: number;
    grootVanafCl?: number;
}

const STANDAARD: Required<PrijsOpties> = { marge: 0.4, stap: 25, max: 500, maxGroot: 650, grootVanafCl: 44 };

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
        const ideaal = Math.ceil(((r.stukprijsExclCents / (1 - o.marge)) * (1 + r.btwPct / 100)) / o.stap) * o.stap;
        prijzen.set(r.sleutel, Math.min(ideaal, Math.floor(grens(r) / o.stap) * o.stap));
    }

    /* De mix onder de doelmarge? Dan het bier met de laagste marge een kwartje omhoog, binnen zijn grens. */
    for (let ronde = 0; ronde < 1000 && mixVan(invoer, prijzen) < o.marge - 1e-9; ronde++) {
        const kandidaten = invoer
            .filter((r) => r.aantalStuks > 0 && prijzen.get(r.sleutel)! + o.stap <= grens(r))
            .sort((a, b) => margeVan(a.stukprijsExclCents, prijzen.get(a.sleutel)!, a.btwPct) - margeVan(b.stukprijsExclCents, prijzen.get(b.sleutel)!, b.btwPct)
                || a.sleutel.localeCompare(b.sleutel));
        if (!kandidaten.length) break;
        const k = kandidaten[0];
        prijzen.set(k.sleutel, prijzen.get(k.sleutel)! + o.stap);
    }

    const mix = mixVan(invoer, prijzen);
    const uit = invoer.map((r) => {
        const p = prijzen.get(r.sleutel)!;
        const m = margeVan(r.stukprijsExclCents, p, r.btwPct);
        const let_op: string[] = [];
        if (p > o.max) let_op.push(`groot blik boven € 5: ${euro(p)} (hooguit 2 in het assortiment)`);
        if (m < o.marge - 0.005) let_op.push(`marge ${pct(m)}, onder de 40%`);
        return { sleutel: r.sleutel, prijsInclCents: p, marge: m, let_op };
    });
    const let_op = mix < o.marge - 1e-9 ? [`mix van de levering ${pct(mix)}, onder de 40%`] : [];
    return { prijzen: uit, mix, let_op };
}
