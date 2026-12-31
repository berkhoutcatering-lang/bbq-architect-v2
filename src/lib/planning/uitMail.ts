/** Bestellingen uit de mail die nog op een Ja wachten, voor in de planning. Puur. */

export interface UitMailRij { id: string; naam: string; /** null = de klant noemde geen dag. */ dag: string | null; tijd: string | null; wat: string }

interface Velden { naam?: string; ophaaldag?: string | null; tijd?: string | null; regels?: { soort?: string; naam?: string; omschrijving?: string; aantal?: number; gram?: number }[] }

export function naarUitMail(rij: { id: string; velden: unknown }): UitMailRij {
    const v = (rij.velden ?? {}) as Velden;
    return {
        id: rij.id, naam: v.naam?.trim() || 'Naam onbekend', dag: v.ophaaldag ?? null, tijd: v.tijd ?? null,
        wat: (v.regels ?? []).map((r) => {
            const naam = r.naam ?? r.omschrijving ?? 'product';
            return r.gram ? `${naam} ${String(r.gram / 1000).replace('.', ',')} kg` : (r.aantal ?? 1) > 1 ? `${r.aantal}× ${naam}` : naam;
        }).join(', '),
    };
}
