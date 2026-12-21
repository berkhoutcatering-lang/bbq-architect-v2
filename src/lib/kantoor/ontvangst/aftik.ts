/**
 * Ontvangstboeker, de telefoonkant (software): één regel aftikken en
 * controleren of de levering klaar is om te boeken.
 *
 * ontvangen = wat goed binnen is en op het schap kan, in stuks.
 * Kapot telt dus niet mee in ontvangen.
 */

export type Afwijking = 'te_weinig' | 'kapot' | 'te_veel' | 'niet_geleverd';

export const AFWIJKING_TEKST: Record<Afwijking, string> = {
    te_weinig: 'te weinig',
    kapot: 'kapot',
    te_veel: 'te veel',
    niet_geleverd: 'niet geleverd',
};

export interface Aftik {
    ontvangen: number;
    afwijking: Afwijking | null;
    notitie: string | null;
}

export function aftikken(
    gefactureerd: number | null,
    invoer: { ontvangen: number; kapot?: boolean; notitie?: string | null },
): { ok: true; aftik: Aftik } | { ok: false; melding: string } {
    const n = invoer.ontvangen;
    if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) return { ok: false, melding: 'Vul een heel aantal in (0 of meer).' };
    const g = gefactureerd ?? null;
    if (g !== null && n > g * 3 + 24) return { ok: false, melding: `${n} is veel meer dan de ${g} op de factuur. Klopt dat?` };
    const notitie = invoer.notitie?.trim() ? invoer.notitie.trim().slice(0, 500) : null;

    let afwijking: Afwijking | null = null;
    if (invoer.kapot) afwijking = 'kapot';
    else if (g !== null && n === 0 && g > 0) afwijking = 'niet_geleverd';
    else if (g !== null && n < g) afwijking = 'te_weinig';
    else if (g !== null && n > g) afwijking = 'te_veel';
    if (invoer.kapot && g !== null && n >= g) return { ok: false, melding: 'Kapot aangevinkt, maar alles is goed binnen. Tel alleen wat heel is.' };
    return { ok: true, aftik: { ontvangen: n, afwijking, notitie } };
}

export interface KlaarRegel { overslaan: boolean; afgetikt: boolean }

export function klaarOmTeBoeken(regels: KlaarRegel[]): { ok: boolean; open: number; totaal: number } {
    const tellen = regels.filter((r) => !r.overslaan);
    const open = tellen.filter((r) => !r.afgetikt).length;
    return { ok: tellen.length > 0 && open === 0, open, totaal: tellen.length };
}
