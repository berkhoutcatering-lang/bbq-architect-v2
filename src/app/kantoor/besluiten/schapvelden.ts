/** Van wat hij op de kaart "Naar het schap" intikt naar wat de server krijgt: alleen de vakken die echt anders zijn. Zuiver. */
import { leesBedrag } from '@/lib/kantoor/dossier/navraag';
import type { Schapregel } from '@/lib/kantoor/dossier/schap';

export type Vak = 'prijs_cents' | 'btw_pct' | 'statiegeld_cents' | 'afdeling_id' | 'alcohol_pct';
/** Per regelnummer de aangeraakte vakken, precies zoals ze in beeld staan. */
export type Tikken = Record<number, Partial<Record<Vak, string>>>;

/** Wat er in een vak staat zolang hij het niet aanraakt. */
export const beginwaarde = (r: Schapregel, vak: Vak): string => {
    const w = r[vak];
    if (w === null) return '';
    return vak === 'prijs_cents' || vak === 'statiegeld_cents' ? (Number(w) / 100).toFixed(2).replace('.', ',') : String(w).replace('.', ',');
};

/** Null: leeg. Undefined: dit kan niet. De server kijkt het nog een keer na. */
export function leesVak(vak: Vak, tekst: string): number | string | null | undefined {
    const t = tekst.trim();
    if (!t) return null;
    if (vak === 'afdeling_id') return t;
    if (vak === 'btw_pct') return t === '9' || t === '21' ? Number(t) : undefined;
    if (vak === 'alcohol_pct') return /^\d{1,2}([.,]\d{1,2})?$/.test(t.replace(/\s*%$/, '')) ? Number(t.replace(/\s*%$/, '').replace(',', '.')) : undefined;
    const c = leesBedrag(t);
    return c === null || c < (vak === 'prijs_cents' ? 1 : 0) ? undefined : c;
}

export interface Gelezen {
    wijzigingen: ({ regel: number } & Partial<Record<Vak, number | string | null>>)[];
    /** Er staat iets wat geen bedrag of percentage is. */
    fout: boolean;
    /** Door deze wijziging rekent het kantoor iets uit wat hij nog niet zag. Eerst narekenen, dan pas ja. */
    eerstNarekenen: boolean;
}
export function leesTikken(regels: Schapregel[], tikken: Tikken): Gelezen {
    const uit: Gelezen = { wijzigingen: [], fout: false, eerstNarekenen: false };
    for (const r of regels) {
        const w: Partial<Record<Vak, number | string | null>> = {};
        for (const [vak, tekst] of Object.entries(tikken[r.regel] ?? {}) as [Vak, string][]) {
            const nu = leesVak(vak, tekst);
            if (nu === undefined) uit.fout = true;
            /* Leegmaken haalt alleen iets weg wat hij eerder zelf koos. */
            else if (nu === null) { if (r.zelf?.[vak] !== undefined) w[vak] = null; }
            else if (nu !== r[vak]) w[vak] = nu;
        }
        if (!Object.keys(w).length) continue;
        uit.wijzigingen.push({ regel: r.regel, ...w });
        if (Object.values(w).includes(null) || (r.prijs_cents === null && w.prijs_cents === undefined && w.btw_pct !== undefined)) uit.eerstNarekenen = true;
    }
    return uit;
}

const OPEN: Record<string, string> = {
    barcode: 'Barcode: nog niet gescand. Dat kan bij Uitpakken, en na het boeken bij Winkel, Streepjescodes koppelen', foto: 'Geen goede foto', alcoholpercentage: 'Alcoholpercentage: onbekend', inkoopprijs: 'Inkoopprijs: onbekend',
    vracht: 'Vracht: onbekend', korting: 'Korting: blijft die?', verpakking: 'Verpakking: is het wel hetzelfde product?',
};
/** Wat leeg blijft maar niets tegenhoudt, per vak bij elkaar: bij tien bieren zonder foto is dat één regel. */
export function openPerVak(regels: Schapregel[], tekst: (r: Schapregel, i: number) => string): { vak: string; wat: string; namen: string }[] {
    return [...new Set(regels.flatMap((r) => r.open))].map((vak) => {
        const bij = regels.filter((r) => r.open.includes(vak));
        return { vak, wat: OPEN[vak] ?? `Nog open: ${tekst(bij[0], bij[0].open.indexOf(vak))}`, namen: regels.length === 1 ? '' : bij.length === regels.length ? `alle ${bij.length}` : bij.length > 3 ? `${bij.length} producten` : bij.map((r) => r.naam).join(', ') };
    });
}

/** De waarschuwing boven de kaart herhaalt wat al bij de producten staat. Hier blijft over wat daar niet staat. */
export function losseWaarschuwing(waarschuwing: string | null, regels: { naam: string; let_op: string[] }[]): string | null {
    let t = waarschuwing ?? '';
    for (const r of regels) for (const z of r.let_op) t = t.replace(`${r.naam}: ${z[0].toLowerCase()}${z.slice(1)}`, '');
    return t.replace(/\s+/g, ' ').trim() || null;
}
