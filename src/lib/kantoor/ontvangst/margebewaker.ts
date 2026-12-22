/**
 * Margebewaker (software): een bon uit het bonnekistje geeft nieuwe
 * inkoopprijzen. Per product de marge op de huidige winkelprijs en een kleur.
 * Alleen bij rood komt er een keuze op de lijst; de prijs verandert nooit vanzelf.
 *
 * Grenzen (keuze 20 dec 2026): groen vanaf 38%, oranje vanaf 30%, daaronder rood.
 */

export type Kleur = 'groen' | 'oranje' | 'rood';

export const GRENS_GROEN = 0.38;
export const GRENS_ORANJE = 0.3;

export function kleurVan(marge: number): Kleur {
    if (marge >= GRENS_GROEN - 1e-9) return 'groen';
    if (marge >= GRENS_ORANJE - 1e-9) return 'oranje';
    return 'rood';
}

export interface BewaakInvoer {
    productId: string;
    naam: string;
    oudeInkoopExclCents: number | null;
    nieuweInkoopExclCents: number;
    winkelprijsInclCents: number | null;
    btwPct: number;
}

export interface BewaakUit {
    productId: string;
    naam: string;
    marge: number | null;
    kleur: Kleur | null;
    veranderd: boolean;
    /** Alleen bij rood: een keuze voor Mathijs. */
    keuze: boolean;
    tekst: string;
}

export function bewaak(regels: BewaakInvoer[]): BewaakUit[] {
    return regels.map((r) => {
        const veranderd = r.oudeInkoopExclCents !== r.nieuweInkoopExclCents;
        if (!r.winkelprijsInclCents || r.winkelprijsInclCents <= 0) {
            return { productId: r.productId, naam: r.naam, marge: null, kleur: null, veranderd, keuze: false, tekst: `${r.naam}: nog geen winkelprijs.` };
        }
        const verkoopExcl = r.winkelprijsInclCents / (1 + r.btwPct / 100);
        const marge = 1 - r.nieuweInkoopExclCents / verkoopExcl;
        const kleur = kleurVan(marge);
        const pct = `${Math.round(marge * 100)}%`;
        return {
            productId: r.productId, naam: r.naam, marge, kleur, veranderd, keuze: kleur === 'rood',
            tekst: kleur === 'rood' ? `${r.naam}: marge ${pct}. Prijs aanpassen?` : `${r.naam}: marge ${pct}.`,
        };
    });
}
