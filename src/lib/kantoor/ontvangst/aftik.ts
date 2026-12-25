/**
 * Ontvangstboeker, de telefoonkant (software): één regel aftikken en
 * controleren of de levering klaar is om te boeken.
 *
 * ontvangen = wat goed binnen is en op het schap kan, in stuks.
 * Kapot telt dus niet mee in ontvangen.
 */

import { schade } from '../dossier/ontvangst';

export type Afwijking = 'te_weinig' | 'kapot' | 'te_veel' | 'niet_geleverd';

export const AFWIJKING_TEKST: Record<Afwijking, string> = {
    te_weinig: 'te weinig',
    kapot: 'kapot',
    te_veel: 'te veel',
    niet_geleverd: 'niet geleverd',
};

/** Kapot en niet geleverd zijn twee dingen: voor kapot vraag je iets anders dan voor wat nooit kwam. In stuks. */
export function verschilDelen(gefactureerd: number | null, heel: number, kapot: number): string[] {
    const mist = gefactureerd === null ? 0 : gefactureerd - heel - kapot;
    return [...(kapot > 0 ? [`${kapot} kapot`] : []), ...(mist > 0 ? [`${mist} niet geleverd`] : mist < 0 ? [`${-mist} te veel`] : [])];
}

export interface Aftik {
    ontvangen: number;
    afwijking: Afwijking | null;
    notitie: string | null;
}

export interface Telinvoer { dozen: number; inhoud: number; los: number; kapot: number; foto: boolean; notitie?: string | null }

/** Heel binnen = dozen × inhoud + los − kapot. Bij kapot hoort een foto. Staat er geen aantal op de factuur, dan is er ook geen afwijking. */
export function aftikken(gefactureerd: number | null, i: Telinvoer): { ok: true; aftik: Aftik } | { ok: false; melding: string } {
    if (![i.dozen, i.inhoud, i.los, i.kapot].every((n) => Number.isInteger(n) && n >= 0)) return { ok: false, melding: 'Vul hele aantallen in (0 of meer).' };
    if (i.dozen > 0 && i.inhoud === 0) return { ok: false, melding: 'Hoeveel stuks zitten er in één doos?' };
    const s = schade({ aanwezig: i.dozen * i.inhoud + i.los, kapot: i.kapot, geweigerd: 0, foto: i.foto, verwacht: gefactureerd ?? 0 });
    if ('fout' in s) return { ok: false, melding: i.foto || i.kapot === 0 ? 'Er is meer kapot dan je telde.' : 'Maak een foto van wat er kapot is.' };
    const n = s.heel;
    const g = gefactureerd;
    if (g !== null && n > g * 3 + 24) return { ok: false, melding: `${n} is veel meer dan de ${g} op de factuur. Klopt dat?` };
    let afwijking: Afwijking | null = null;
    if (i.kapot > 0) afwijking = 'kapot';
    else if (g !== null && n === 0 && g > 0) afwijking = 'niet_geleverd';
    else if (g !== null && n < g) afwijking = 'te_weinig';
    else if (g !== null && n > g) afwijking = 'te_veel';
    return { ok: true, aftik: { ontvangen: n, afwijking, notitie: i.notitie?.trim().slice(0, 500) || null } };
}

export interface KlaarRegel { overslaan: boolean; afgetikt: boolean }

export function klaarOmTeBoeken(regels: KlaarRegel[]): { ok: boolean; open: number; totaal: number } {
    const tellen = regels.filter((r) => !r.overslaan);
    const open = tellen.filter((r) => !r.afgetikt).length;
    return { ok: tellen.length > 0 && open === 0, open, totaal: tellen.length };
}
