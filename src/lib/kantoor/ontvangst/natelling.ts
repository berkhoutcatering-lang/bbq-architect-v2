/**
 * Factuurlezer, stap 2 (software): tellen de gelezen regels op tot het
 * factuurtotaal? Zo niet, dan stopt de ketting. Geen AI, geen gok.
 *
 * Regels komen van de bonnenlezer: prijs per eenheid excl. btw, aantal en
 * btw_pct. Een regel zonder prijs of aantal maakt de factuur onleesbaar.
 * Kortingen en correcties zijn gewoon negatieve regels.
 */

export interface NatelRegel {
    naam?: unknown;
    prijs?: unknown;
    aantal?: unknown;
    btw_pct?: unknown;
}

export interface NatelUitslag {
    ok: boolean;
    /** Waarom de ketting stopt, in gewone taal. null als het klopt. */
    reden: string | null;
    somExclCents: number | null;
    somInclCents: number | null;
    factuurTotaalCents: number | null;
    verschilCents: number | null;
    /** Waartegen geteld is: incl. btw (voorkeur) of excl. btw. */
    vergeleken: 'incl' | 'excl' | null;
}

const getal = (v: unknown): number | null => {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(',', '.')) : NaN;
    return Number.isFinite(n) ? n : null;
};

/** Afronding per regel op de factuur: één cent per regel, minimaal 2 en hooguit 10 cent. */
export function marge(aantalRegels: number): number {
    return Math.min(10, Math.max(2, aantalRegels));
}

/**
 * @param totaalIncl factuurtotaal incl. btw in euro (bon_preview.totaal_bedrag)
 * @param nettoExcl  factuurtotaal excl. btw in euro (bon_preview.netto_bedrag), als dat er is
 */
export function telNa(regels: NatelRegel[], totaalIncl: unknown, nettoExcl?: unknown): NatelUitslag {
    const leeg: NatelUitslag = { ok: false, reden: null, somExclCents: null, somInclCents: null, factuurTotaalCents: null, verschilCents: null, vergeleken: null };
    if (!regels.length) return { ...leeg, reden: 'Er zijn geen regels gelezen.' };

    let excl = 0;
    let incl = 0;
    let btwOveral = true;
    for (const r of regels) {
        const prijs = getal(r.prijs);
        const aantal = getal(r.aantal);
        const naam = typeof r.naam === 'string' && r.naam.trim() ? r.naam.trim() : 'zonder naam';
        if (prijs === null || aantal === null) {
            return { ...leeg, reden: `Regel "${naam}" heeft geen prijs of aantal.` };
        }
        const regelExcl = prijs * aantal * 100;
        excl += regelExcl;
        const btw = getal(r.btw_pct);
        if (btw === null) btwOveral = false;
        else incl += regelExcl * (1 + btw / 100);
    }
    const somExclCents = Math.round(excl);
    const somInclCents = btwOveral ? Math.round(incl) : null;
    const tol = marge(regels.length);

    const totaal = getal(totaalIncl);
    if (totaal !== null && totaal > 0 && somInclCents !== null) {
        const t = Math.round(totaal * 100);
        const v = somInclCents - t;
        const ok = Math.abs(v) <= tol;
        return {
            ok, somExclCents, somInclCents, factuurTotaalCents: t, verschilCents: v, vergeleken: 'incl',
            reden: ok ? null : `De regels geven ${euro(somInclCents)}, de factuur zegt ${euro(t)} (verschil ${euro(v)}).`,
        };
    }
    const netto = getal(nettoExcl);
    if (netto !== null && netto > 0) {
        const t = Math.round(netto * 100);
        const v = somExclCents - t;
        const ok = Math.abs(v) <= tol;
        return {
            ok, somExclCents, somInclCents, factuurTotaalCents: t, verschilCents: v, vergeleken: 'excl',
            reden: ok ? null : `De regels geven ${euro(somExclCents)} excl. btw, de factuur zegt ${euro(t)} (verschil ${euro(v)}).`,
        };
    }
    return { ...leeg, somExclCents, somInclCents, reden: 'Geen factuurtotaal gevonden om tegen na te tellen.' };
}

export function euro(cents: number): string {
    const teken = cents < 0 ? '−' : '';
    return `${teken}€ ${(Math.abs(cents) / 100).toFixed(2).replace('.', ',')}`;
}
