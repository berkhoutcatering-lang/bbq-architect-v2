'use client';

/**
 * Staat de nieuwe binnenkomst aan voor deze gebruiker? Alleen de eigenaar
 * (rol Admin) krijgt hem; personeel houdt Vandaag en de gewone balk. Uit te
 * zetten bij Instellingen → Onderdelen, dan is alles weer zoals het was.
 * null = de instellingen zijn nog onderweg.
 */
import { useMemo } from 'react';
import { VOORDEUR, isMailZichtbaar, schermZichtbaar, toonbankTegel, MAIL, type ZichtbaarheidOpties } from '@/lib/navigation';
import { useOrg } from '@/lib/OrgContext';
import { useOnderdelen } from '@/lib/useOnderdelen';
import type { DeurId } from './voordeur';

export function useVoordeur(): boolean | null {
    const { isAdmin, loading } = useOrg();
    const { verborgen, loading: laadt } = useOnderdelen();
    if (loading) return null;
    if (!isAdmin) return false;
    return laadt ? null : !verborgen.includes('/kantoor') && !verborgen.includes(VOORDEUR.sleutel);
}

export interface Deur { id: DeurId; naam: string; href: string; nieuwTabblad: boolean }

/** De vaste deuren, op elke pagina dezelfde vier. Wat uit staat, valt weg. */
export function deurenVan(opties: ZichtbaarheidOpties): Deur[] {
    const kassa = toonbankTegel(opties);
    return [
        ...(schermZichtbaar('/verkoop/toonbank', opties) ? [{ id: 'toonbank' as const, naam: 'Toonbank', href: '/verkoop/toonbank', nieuwTabblad: false }] : []),
        { id: 'planning', naam: 'Planning', href: '/kantoor/planning', nieuwTabblad: false },
        ...(kassa ? [{ id: 'kassa' as const, naam: 'Kassa', href: kassa.href, nieuwTabblad: kassa.nieuwTabblad }] : []),
        ...(isMailZichtbaar(opties) ? [{ id: 'mail' as const, naam: MAIL.title, href: MAIL.href, nieuwTabblad: false }] : []),
    ];
}

export function useDeuren(): Deur[] {
    const { opties } = useOnderdelen();
    return useMemo(() => deurenVan(opties), [opties]);
}
