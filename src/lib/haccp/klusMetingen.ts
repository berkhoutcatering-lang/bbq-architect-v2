/**
 * De metingen van één klus voor de klushub: ophalen, bewaren en op papier.
 * Gaat door dezelfde routes als /haccp, zodat hub en archief hetzelfde tonen.
 */
import { typeInfo } from '@/app/haccp/_data';
import { entryVan, isEchteMeting, type HaccpMeting } from './metingen';

/** Oudste eerst. Gooit bij een fout: een lege lijst betekent dat er niets gemeten is. */
export async function haalKlusMetingen(eventId: number): Promise<HaccpMeting[]> {
    const res = await fetch(`/api/haccp/archief?eventId=${eventId}`);
    if (!res.ok) throw new Error('de metingen zijn niet geladen.');
    return ((await res.json()) as { metingen: HaccpMeting[] }).metingen;
}

/** Bewaart een meting op naam van wie is ingelogd en geeft de opgeslagen rij terug. */
export async function bewaarMeting(m: { eventId: number; wat: string; temp: number; soort: string }): Promise<HaccpMeting> {
    const res = await fetch('/api/haccp/log-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventId: m.eventId, dishLabel: m.wat, checkType: m.soort, temp: m.temp }),
    });
    if (!res.ok) throw new Error(`API ${res.status}`);
    return ((await res.json()) as { meting: HaccpMeting }).meting;
}

/** Regels voor het HACCP-rapport. Zonder temperatuur blijft `temp` leeg, nooit 0. */
export function rapportRegels(metingen: HaccpMeting[], klusDag?: string) {
    return metingen.filter(isEchteMeting).map((m) => {
        const { at, status, by } = entryVan(m, klusDag);
        return {
            tijd: at,
            wat: m.wat?.trim() || 'Meting zonder omschrijving',
            type: typeInfo(m.check_type ?? '').label,
            temp: m.temp == null ? null : String(m.temp).replace('.', ','),
            status,
            chef: by,
            notitie: m.notitie?.trim() ?? '',
        };
    });
}
