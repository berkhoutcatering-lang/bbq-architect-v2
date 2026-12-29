/**
 * Schapkaartjes voor de bieren die al in de winkel staan (software, geen AI).
 *
 * Bij een levering maakt schapStukken.ts de kaartjes van die levering. Dit is het printvel erbij voor alle bieren, of voor
 * een paar: wat er op het kaartje komt staat bij het product, en de prijs is die van de kassa. Mist er iets, dan komt er
 * geen half kaartje maar een regel die zegt wat er mist.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { alles } from '@/lib/alles';
import { artikelVoorSiteSlug, siteFactor } from '@/lib/winkel/afhaaltas';
import { bierKenmerkenSchema, CATALOGUS_ARTIKEL_KOLOMMEN, type ArtikelRij } from '@/lib/winkel/productsoorten';
import { landcode, verhaalPast, type KaartBier } from './kaartje';

export interface BierRij {
    id: string; naam: string; slug: string | null; type: string; kenmerken: Record<string, unknown> | null; alcohol_pct: number | string | null;
    winkelprijs_incl_cents: number | null; actief: boolean; goedgekeurd: Record<string, { op?: string } | undefined> | null;
}
type Artikel = ArtikelRij & { website_slug: string | null; website_factor: number | null };
export type Kaartuitslag = { kaart: KaartBier } | { mist: string[] };

/** Zo veel hele zinnen over de brouwerij als er in drie regels passen; past zelfs de eerste niet, dan niets (het kaartje neemt dan de smaak). */
export function verhaalVoorKaartje(tekst: string): string {
    const zinnen = tekst.trim().split(/(?<=[.?])(?<!\b(?:Gebr|St|Co|Dr|ca|nr)\.)\s+(?=[A-ZÀ-Ý0-9])/);
    for (let n = zinnen.length; n > 0; n--) { const t = zinnen.slice(0, n).join(' '); if (verhaalPast(t)) return t; }
    return '';
}

export function bierkaartje(p: BierRij, artikelen: Artikel[]): Kaartuitslag {
    const k = bierKenmerkenSchema.safeParse(p.kenmerken ?? {}), kaart = k.success ? k.data.proefkaart : null, mist: string[] = [];
    const a = p.slug ? artikelVoorSiteSlug(artikelen, p.slug) : undefined;
    const prijs = a && a.prijs_cents !== null ? Math.round(a.prijs_cents * siteFactor(a)) : p.winkelprijs_incl_cents;
    if (!k.success || !k.data.brouwerij || !k.data.stijl) mist.push('brouwerij of stijl');
    if (!kaart) mist.push('het smaakpalet'); else if (!p.goedgekeurd?.proefkaart?.op) mist.push('een goedgekeurde proefkaart');
    if (!prijs) mist.push('de prijs');
    if (mist.length || !k.success || !kaart || !prijs) return { mist };
    const delen = p.naam.split('·').map((s) => s.trim());
    return { kaart: {
        naam: k.data.siteNaam ?? (delen.length > 1 ? delen.slice(1).join(' · ') : p.naam), brouwerij: k.data.brouwerij, land: landcode(kaart.land.replace(/\s*\(.*\)$/, '')), stijl: k.data.stijl,
        alc: p.alcohol_pct === null ? null : Number(p.alcohol_pct), inhoud: k.data.verpakking?.cl ?? null, prijs: prijs / 100, smaak: kaart.palet, verhaal: [kaart.brouwerij, kaart.smaak, kaart.oorsprong].map(verhaalVoorKaartje).find(Boolean) ?? '', sinds: null,
    } };
}

/** Alle bieren die verkocht worden, of alleen deze slugs. Op brouwerij en naam, zoals ze in het schap staan. */
export async function haalBierkaartjes(sb: SupabaseClient, orgId: string, slugs?: string[]): Promise<{ kaarten: (KaartBier & { slug: string })[]; mist: { naam: string; mist: string[] }[] }> {
    const [bieren, artikelen] = await Promise.all([
        alles<BierRij>((van, tot) => sb.from('winkel_producten').select('id, naam, slug, type, kenmerken, alcohol_pct, winkelprijs_incl_cents, actief, goedgekeurd').eq('organization_id', orgId).eq('type', 'bier').eq('actief', true).not('slug', 'is', null).order('id').range(van, tot)),
        alles<Artikel>((van, tot) => sb.from('winkel_artikelen').select(CATALOGUS_ARTIKEL_KOLOMMEN).eq('organization_id', orgId).order('id').range(van, tot)),
    ]);
    if (bieren.error || artikelen.error) throw new Error(`bieren lezen: ${(bieren.error ?? artikelen.error)!.message}`);
    const kaarten: (KaartBier & { slug: string })[] = [], mist: { naam: string; mist: string[] }[] = [];
    for (const p of bieren.data) {
        if (slugs && !slugs.includes(p.slug!)) continue;
        const u = bierkaartje(p, artikelen.data);
        if ('kaart' in u) kaarten.push({ ...u.kaart, slug: p.slug! }); else mist.push({ naam: p.naam, mist: u.mist });
    }
    return { kaarten: kaarten.sort((a, b) => a.brouwerij.localeCompare(b.brouwerij, 'nl') || a.naam.localeCompare(b.naam, 'nl')), mist: mist.sort((a, b) => a.naam.localeCompare(b.naam, 'nl')) };
}
