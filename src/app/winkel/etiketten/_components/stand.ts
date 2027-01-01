import type { LabelToon } from '@/components/werkblad/Werkblad';
import type { EtiketStand, Mist } from '@/lib/etiket/berekenen';

export const STAND: Record<EtiketStand, { label: string; toon: LabelToon }> = {
    fout: { label: 'Allergeen mist', toon: 'fout' },
    mist: { label: 'Nog niet compleet', toon: 'let' },
    klaar: { label: 'Klaar voor etiket', toon: 'info' },
    anders: { label: 'Zelf ingevuld', toon: 'merk' },
    klopt: { label: 'Klopt', toon: 'goed' },
    hand: { label: 'Zelf ingevuld', toon: 'merk' },
    geen_receptuur: { label: 'Nog leeg', toon: 'stil' },
};

export function mistZin(m: Mist): string {
    const waar = m.via ? ` (in ${m.via.toLowerCase()})` : '';
    if (m.waarom === 'geen_product') return `${m.naam}${waar}: kies welk product je gebruikt`;
    if (m.waarom === 'niet_bevestigd') return `${m.naam}${waar}: nog niet goedgekeurd`;
    if (m.waarom === 'kring') return `${m.naam}${waar}: dit recept zit in zichzelf`;
    return `${m.naam}${waar}: het recept is nog leeg`;
}
