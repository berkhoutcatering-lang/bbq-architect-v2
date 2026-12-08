// Facturen uit de mail: wat de bonnenlezer in de pdf las. Niet gelezen = leeg, nooit een schatting.
import type { Uitlezing } from '@/lib/souschef/bon';

export function factuurVelden(u: Uitlezing): { bedragCents: number | null; datum: string | null } {
    const bedrag = u.bon_preview?.totaal_bedrag;
    const datum = u.bon_preview?.datum ?? null;
    const m = datum ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(datum) : null;
    const echt = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
    const klopt = !!m && !!echt && echt.getUTCMonth() === +m[2] - 1 && echt.getUTCDate() === +m[3];
    return {
        bedragCents: typeof bedrag === 'number' && Number.isFinite(bedrag) && bedrag > 0 ? Math.round(bedrag * 100) : null,
        datum: klopt ? datum : null,
    };
}

/**
 * Welke bijlagen van een factuurmail naar de bonnenlezer gaan: alle pdf's (een mail kan twee facturen hebben,
 * of de factuur staat achter de algemene voorwaarden), hooguit vijf. Zonder pdf: de eerste foto.
 */
export function kiesFactuurBijlagen<T extends { soort: string }>(bijlagen: T[]): T[] {
    const pdfs = bijlagen.filter((b) => b.soort === 'application/pdf');
    if (pdfs.length) return pdfs.slice(0, 5);
    return bijlagen.filter((b) => ['image/jpeg', 'image/png', 'image/webp'].includes(b.soort)).slice(0, 1);
}

type KistjeStap = { soort: 'klaar'; kaart: { staat: string; nakijken: string[] } } | { soort: 'fout'; fout: string };
export type KistjeUitslag = { ok: true; alBewaard: boolean; nakijken: string[] } | { ok: false; fout: string };

/**
 * Eén uitkomst voor alle bestanden van een mail. Lukt er minstens één, dan telt dat (de factuur staat erin)
 * en staat bij nakijken wat niet lukte. Lukt er geen, dan blijft de mail open.
 */
export function vatKistjeSamen(uitslagen: { naam: string; uit: KistjeStap }[]): KistjeUitslag {
    if (!uitslagen.length) return { ok: false, fout: 'Ik vind geen pdf of foto bij deze mail.' };
    const gelukt = uitslagen.flatMap((u) => (u.uit.soort === 'klaar' ? [u.uit.kaart] : []));
    const mislukt = uitslagen.flatMap((u) => (u.uit.soort === 'fout' ? [{ naam: u.naam, fout: u.uit.fout }] : []));
    if (!gelukt.length) {
        return { ok: false, fout: uitslagen.length === 1 ? mislukt[0].fout : `Geen van de ${uitslagen.length} bestanden is bewaard. ${mislukt[0].naam}: ${mislukt[0].fout}` };
    }
    return {
        ok: true,
        alBewaard: !mislukt.length && gelukt.every((k) => k.staat === 'al_bewaard'),
        nakijken: [...gelukt.flatMap((k) => k.nakijken), ...mislukt.map((m) => `${m.naam} is niet bewaard: ${m.fout}`)],
    };
}
