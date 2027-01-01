'use client';

import { useEffect, useMemo } from 'react';
import { useAuth } from '@/lib/AuthContext';
import { useOrg } from '@/lib/OrgContext';
import { bewaarRustig, leesStand } from '@/lib/toestel';
import { useSettings } from '@/lib/useSupabase';
import { toonbankTegel, zichtbareWerkruimtes, type NavSection, type ToonbankTegel, type ZichtbaarheidOpties } from '@/lib/navigation';

/* Platformbeheerders staan in een e-mail-allowlist (zelfde bron als AppShell
   en de /api/admin-routes). Alleen zij zien "Platform Beheer". */
function platformAdminEmails(): string[] {
    return (process.env.NEXT_PUBLIC_PLATFORM_ADMIN_EMAILS || '')
        .split(',')
        .map(function (e) { return e.trim().toLowerCase(); })
        .filter(Boolean);
}

export function useIsPlatformAdmin(): boolean {
    const { user } = useAuth();
    const email = (user?.email || '').toLowerCase();
    return email !== '' && platformAdminEmails().includes(email);
}

/**
 * Welke onderdelen dit bedrijf uitzette (Instellingen → Onderdelen) en de
 * werkruimtes zoals deze gebruiker ze ziet. Leest de gedeelde instellingen-
 * rij, dus geen extra vraag aan de database. Ontbreekt de kolom nog (migratie
 * niet gedraaid), dan is alles zichtbaar.
 */
export function useOnderdelen(): {
    verborgen: string[];
    opties: ZichtbaarheidOpties;
    werkruimtes: NavSection[];
    /** De tegel "Winkel-kassa", of null (geen adres, of uitgezet). */
    toonbank: ToonbankTegel | null;
    loading: boolean;
} {
    /* Gedeelde kopie volstaat; niet bij elke mount opnieuw vragen. */
    const { settings, loading } = useSettings({ altijdVers: false });
    const isPlatformAdmin = useIsPlatformAdmin();
    const { orgId } = useOrg();
    /* Tot de instellingen er zijn, of als ze niet te lezen zijn: wat er de vorige keer uit stond. Alleen deze lijst wordt bewaard,
       niet de instellingen zelf (daar staan bankgegevens in). */
    const vorige = useMemo(function () { return settings ? null : leesStand<unknown>(orgId, 'onderdelen'); }, [settings, orgId]);
    const nu: unknown = settings?.verborgen_onderdelen;
    useEffect(function () { if (!loading && settings) bewaarRustig(orgId, 'onderdelen', Array.isArray(nu) ? nu : []); }, [loading, settings, nu, orgId]);
    const raw: unknown = vorige ? vorige.waarde : nu;
    const verborgen = useMemo(function () {
        return Array.isArray(raw) ? raw.filter(function (x): x is string { return typeof x === 'string'; }) : [];
    }, [raw]);
    const opties = useMemo(function () { return { verborgen, isPlatformAdmin }; }, [verborgen, isPlatformAdmin]);
    const werkruimtes = useMemo(function () { return zichtbareWerkruimtes(opties); }, [opties]);
    const toonbank = useMemo(function () { return toonbankTegel(opties); }, [opties]);
    return { verborgen, opties, werkruimtes, toonbank, loading: loading && !vorige };
}
