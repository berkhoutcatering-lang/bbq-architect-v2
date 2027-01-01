import type { useToast } from '@/components/Toast';
import type { Gevolg } from '../actions';

const rij = (n: string[]) => (n.length <= 3 ? n.join(', ') : `${n.slice(0, 3).join(', ')} en nog ${n.length - 3}`);

/** Zeg welke etiketten meeveranderden, en welke op jou wachten. */
export function meldGevolg(toast: ReturnType<typeof useToast>, g: Gevolg) {
    if (g.mee.length) toast(`Etiket mee veranderd: ${rij(g.mee)}. Stickers die al geplakt zijn houden hun oude tekst.`, 'info');
    if (g.wacht.length) toast(`Etiket niet veranderd, er mist nog iets: ${rij(g.wacht)}.`, 'warning');
    if (g.mislukt.length) toast(`Kon niet meeveranderen: ${rij(g.mislukt)}. Kijk die na.`, 'error');
}
