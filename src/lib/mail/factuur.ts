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
