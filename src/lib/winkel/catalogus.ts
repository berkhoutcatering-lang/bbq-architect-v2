/**
 * De catalogus naar buiten: wat live staat, en één concept via een
 * voorbeeldlink. Plus het sein naar de website als er iets verandert.
 * Plan: docs/OPDRACHT-BBQ-ARCHITECT-CATALOGUS.md (blokken C2 en C8).
 *
 * De website (hopbites.nl) haalt GET /api/public-winkel/{slug}/catalogus op
 * bij elke build. "Zet live" seint een nieuwe build (deploy hook, ±2 minuten);
 * gaat er iets mis, dan blijft de vorige versie gewoon staan. Een concept
 * bekijk je via een voorbeeldlink, die de website los en op aanvraag toont.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createServiceSupabase } from '@/lib/supabase-server';
import {
    CATALOGUS_ARTIKEL_KOLOMMEN,
    CATALOGUS_PRODUCT_KOLOMMEN,
    naarCatalogus,
    type ArtikelRij,
    type Catalogus,
    type CatalogusProduct,
    type ProductRij,
} from './productsoorten';
import { artikelVoorSiteSlug } from './afhaaltas';

/* ── De voorbeeldlink ─────────────────────────────────────────────────────── */

const VOORBEELD_GELDIG_MS = 24 * 60 * 60 * 1000;

function geheim(): string | null {
    return process.env.CATALOGUS_VOORBEELD_GEHEIM || null;
}

function b64(s: string): string {
    return Buffer.from(s).toString('base64url');
}

function handtekening(inhoud: string, sleutel: string): string {
    return createHmac('sha256', sleutel).update(inhoud).digest('base64url');
}

/** Een token dat één concept-product 24 uur laat zien. null zonder geheim. */
export function maakVoorbeeldToken(orgId: string, productId: string, nu = Date.now(), sleutel = geheim()): string | null {
    if (!sleutel) return null;
    const inhoud = b64(JSON.stringify({ o: orgId, p: productId, t: nu + VOORBEELD_GELDIG_MS }));
    return `${inhoud}.${handtekening(inhoud, sleutel)}`;
}

/** Het product-id uit een geldig token voor deze organisatie, anders null. */
export function leesVoorbeeldToken(token: string, orgId: string, nu = Date.now(), sleutel = geheim()): string | null {
    if (!sleutel || typeof token !== 'string' || token.length > 600) return null;
    const [inhoud, hand] = token.split('.');
    if (!inhoud || !hand) return null;
    const verwacht = Buffer.from(handtekening(inhoud, sleutel));
    const gekregen = Buffer.from(hand);
    if (verwacht.length !== gekregen.length || !timingSafeEqual(verwacht, gekregen)) return null;
    try {
        const d = JSON.parse(Buffer.from(inhoud, 'base64url').toString('utf8')) as { o?: string; p?: string; t?: number };
        if (d.o !== orgId || typeof d.p !== 'string' || typeof d.t !== 'number' || d.t < nu) return null;
        return d.p;
    } catch {
        return null;
    }
}

/* ── Ophalen ──────────────────────────────────────────────────────────────── */

export type CatalogusUitkomst = { status: 200; body: Catalogus } | { status: 404 | 503; body: { fout: string } };

/**
 * De catalogus van een organisatie: alles wat live staat en actief is, met
 * de prijs van het artikel dat de kassa voor die slug van de site rekent. Met een geldig voorbeeldtoken
 * komt dat ene concept-product erbij (concept: true). Lukt het lezen niet, dan
 * een 503: een lege lijst zou de site laten denken dat alles eraf is.
 */
export async function haalCatalogus(orgSlug: string, voorbeeld: string | null, client?: SupabaseClient): Promise<CatalogusUitkomst> {
    const sb = client ?? createServiceSupabase();
    const { data: org, error: orgFout } = await sb.from('organizations').select('id').eq('slug', orgSlug).maybeSingle();
    if (orgFout) return { status: 503, body: { fout: 'niet-beschikbaar' } };
    if (!org) return { status: 404, body: { fout: 'onbekend' } };

    const voorbeeldId = voorbeeld ? leesVoorbeeldToken(voorbeeld, org.id) : null;

    const [live, concept, artikelen, eraf] = await Promise.all([
        sb.from('winkel_producten').select(CATALOGUS_PRODUCT_KOLOMMEN).eq('organization_id', org.id).eq('pagina_status', 'live').eq('actief', true),
        voorbeeldId
            ? sb.from('winkel_producten').select(CATALOGUS_PRODUCT_KOLOMMEN).eq('organization_id', org.id).eq('id', voorbeeldId).maybeSingle()
            : Promise.resolve({ data: null, error: null }),
        sb.from('winkel_artikelen').select(CATALOGUS_ARTIKEL_KOLOMMEN).eq('organization_id', org.id),
        sb.from('winkel_producten').select('slug').eq('organization_id', org.id).not('slug', 'is', null).or('actief.is.false,and(pagina_status.neq.live,goedgekeurd->uit.not.is.null)'),
    ]);
    if (live.error || concept.error || artikelen.error || eraf.error) {
        console.error('[winkel] catalogus lezen faalde:', (live.error ?? concept.error ?? artikelen.error ?? eraf.error)?.message);
        return { status: 503, body: { fout: 'niet-beschikbaar' } };
    }

    const lijst = (artikelen.data ?? []).map((a) => ({ ...a, website_slug: a.website_slug ?? null })) as (ArtikelRij & { website_slug: string | null })[];
    const rijen = [...((live.data ?? []) as ProductRij[])];
    if (concept.data && !rijen.some((r) => r.id === (concept.data as ProductRij).id)) rijen.push(concept.data as ProductRij);

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
    const producten = rijen
        .map((r) => naarCatalogus(r, r.slug ? artikelVoorSiteSlug(lijst, r.slug) ?? null : null, url))
        .filter((p): p is CatalogusProduct => p !== null)
        .sort((a, b) => a.soort.localeCompare(b.soort) || a.volgorde - b.volgorde || a.naam.localeCompare(b.naam, 'nl'));

    const bekeken = voorbeeldId ? rijen.find((r) => r.id === voorbeeldId)?.slug : undefined;
    return { status: 200, body: { versie: 1, producten, uit: ((eraf.data ?? []) as { slug: string }[]).map((r) => r.slug).sort(), ...(bekeken ? { voorbeeld: bekeken } : {}) } };
}

/* ── Het sein naar de website ─────────────────────────────────────────────── */

export type SeinUitkomst = 'verstuurd' | 'geen-hook' | 'mislukt';

/**
 * Laat de website opnieuw bouwen, zodat hij de catalogus opnieuw ophaalt
 * (Vercel deploy hook; de URL zelf is het geheim). Twee pogingen. Mislukt
 * het, dan staat de vorige versie van de site er nog — niets kapot, alleen
 * nog niet bijgewerkt; de volgende wijziging of push neemt het mee.
 */
export async function seinWebsite(fetcher: typeof fetch = fetch): Promise<SeinUitkomst> {
    const hook = process.env.WEBSITE_DEPLOY_HOOK_URL;
    if (!hook) return 'geen-hook';
    for (let poging = 0; poging < 2; poging++) {
        try {
            const r = await fetcher(hook, { method: 'POST', signal: AbortSignal.timeout(5000) });
            if (r.ok) return 'verstuurd';
        } catch {
            /* volgende poging */
        }
    }
    return 'mislukt';
}
