/**
 * Twee kleine geheugensteuntjes waardoor de app sneller opent.
 *
 * 1. De organisatie van de gebruiker. Elke pagina wachtte bij openen eerst op
 *    de vraag "bij welke organisatie hoor ik?" voordat er iets geladen werd.
 *    Het antwoord verandert vrijwel nooit: we bewaren het op het toestel,
 *    beginnen daar direct mee en vragen het op de achtergrond opnieuw op.
 *    De database bewaakt zelf wat iemand mag zien (RLS); dit bepaalt alleen
 *    waar het scherm mee begint.
 * 2. Het vinkje "onboarding is af". De server vroeg dat bij elke pagina
 *    opnieuw op; eenmaal af blijft het af.
 */

export const ORG_CACHE_KEY = 'bbq_org_cache';
export const ONBOARDING_COOKIE = 'ba_onb';

const ROLLEN = ['Admin', 'Pitmaster', 'Medewerker'] as const;
export type OrgRol = (typeof ROLLEN)[number];

export interface OrgCache<O = unknown> { userId: string; orgId: string; role: OrgRol; organization: O | null }

export function orgCacheTekst(c: OrgCache): string {
    return JSON.stringify(c);
}

/** De bewaarde organisatie, alleen als hij van deze gebruiker is en heel is. */
export function leesOrgCache<O = unknown>(tekst: string | null, userId: string): OrgCache<O> | null {
    if (!tekst) return null;
    try {
        const c = JSON.parse(tekst) as Partial<OrgCache<O>> | null;
        if (!c || c.userId !== userId || typeof c.orgId !== 'string' || !c.orgId) return null;
        if (!ROLLEN.includes(c.role as OrgRol)) return null;
        return { userId, orgId: c.orgId, role: c.role as OrgRol, organization: c.organization ?? null };
    } catch {
        return null;
    }
}

/** Staat het vinkje van deze gebruiker er al, dan hoeft de server het niet opnieuw op te vragen. */
export function onboardingAlKlaar(cookie: string | undefined, userId: string): boolean {
    return !!userId && cookie === userId;
}

/**
 * 3. Dezelfde organisatie, maar als cookie: dan weet de server het bij het
 *    openen al en kan hij de app meteen tekenen, zonder laadscherm ertussen.
 *    Alleen id's en rol, geen namen. De database bewaakt nog steeds zelf wat
 *    iemand mag zien (RLS); dit bepaalt alleen waar het scherm mee begint.
 */
export const ORG_COOKIE = 'ba_org';

export function orgCookieTekst(c: { userId: string; orgId: string; role: OrgRol }): string {
    return `${c.userId}.${c.orgId}.${c.role}`;
}

/** De organisatie uit de cookie, alleen als hij van deze gebruiker is. */
export function leesOrgCookie(tekst: string | undefined, userId: string): { orgId: string; role: OrgRol } | null {
    if (!tekst || !userId) return null;
    const [u, orgId, role] = tekst.split('.');
    if (u !== userId || !orgId || !/^[0-9a-f-]{36}$/i.test(orgId)) return null;
    if (!ROLLEN.includes(role as OrgRol)) return null;
    return { orgId, role: role as OrgRol };
}
