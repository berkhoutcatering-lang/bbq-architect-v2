/** Server-only: de stappen die al bij een gerecht staan, met die van zijn bouwstenen ervoor. Zelfde weg als het scherm "Zo maken we het". */
import type { SupabaseClient } from '@supabase/supabase-js';
import { alles, type Antwoord } from '@/lib/alles';

/** Eén kleine taak uit een gerecht. `minuten` leeg = die tijd staat nergens. `deel` = van welke bouwsteen; die staat ook vooraan in de tekst. */
export interface GerechtStap { tekst: string; minuten: number | null; deel: string | null }
interface StapRij { id: string; gerecht_id: string | null; component_id: number | null; step_order: number; tekst: string | null; prep_group: string | null; duur_actief_min: number | null; duur_passief_min: number | null }

/** Zoveel ids gaan er per vraag mee; meer past niet in het adres. */
const PER_VRAAG = 100;
export async function inStukken<T, I extends string | number>(ids: readonly I[], vraag: (deel: I[], van: number, tot: number) => Antwoord<T>): Promise<T[]> {
    const uit: T[] = [];
    for (let i = 0; i < ids.length; i += PER_VRAAG) {
        const deel = ids.slice(i, i + PER_VRAAG);
        const { data, error } = await alles<T>((a, b) => vraag(deel, a, b));
        if (error) throw new Error(error.message);
        uit.push(...data);
    }
    return uit;
}

/** Welke bouwstenen bij welk gerecht horen: uit het recept ontstaan (uit_gerecht_id) of er later aan gekoppeld. */
export async function bouwstenenVan(sb: SupabaseClient, orgId: string, gerechtIds: readonly string[]): Promise<Map<string, number[]>> {
    const [eigen, gekoppeld] = await Promise.all([
        inStukken<{ id: number; uit_gerecht_id: string }, string>(gerechtIds, (ids, a, b) => sb.from('components').select('id, uit_gerecht_id').eq('organization_id', orgId).in('uit_gerecht_id', ids).order('id').range(a, b) as unknown as Antwoord<{ id: number; uit_gerecht_id: string }>),
        inStukken<{ gerecht_id: string; component_id: number }, string>(gerechtIds, (ids, a, b) => sb.from('gerecht_components').select('gerecht_id, component_id').eq('organization_id', orgId).in('gerecht_id', ids).order('component_id').order('gerecht_id').range(a, b) as unknown as Antwoord<{ gerecht_id: string; component_id: number }>),
    ]);
    const uit = new Map<string, number[]>();
    for (const [gerecht, id] of [...eigen.map((c) => [c.uit_gerecht_id, c.id] as const), ...gekoppeld.map((c) => [c.gerecht_id, c.component_id] as const)]) {
        const al = uit.get(gerecht) ?? [];
        if (!al.includes(id)) uit.set(gerecht, [...al, id]);
    }
    return uit;
}

/** Per gerecht zijn stappen op volgorde: eerst de bouwstenen, dan het gerecht zelf. Een gerecht zonder stappen staat er niet in. Lukt het lezen niet, dan een fout en nooit "geen stappen". */
export async function laadGerechtStappen(sb: SupabaseClient, orgId: string, gerechtIds: readonly string[]): Promise<Map<string, GerechtStap[]>> {
    const ids = [...new Set(gerechtIds)], uit = new Map<string, GerechtStap[]>();
    if (!ids.length) return uit;
    const kolommen = 'id, gerecht_id, component_id, step_order, tekst, prep_group, duur_actief_min, duur_passief_min';
    const bouw = await bouwstenenVan(sb, orgId, ids), componenten = [...new Set([...bouw.values()].flat())];
    const [eigen, delen, namen] = await Promise.all([
        inStukken<StapRij, string>(ids, (d, a, b) => sb.from('recipe_steps').select(kolommen).eq('organization_id', orgId).in('gerecht_id', d).order('step_order').order('id').range(a, b) as unknown as Antwoord<StapRij>),
        inStukken<StapRij, number>(componenten, (d, a, b) => sb.from('recipe_steps').select(kolommen).eq('organization_id', orgId).in('component_id', d).order('step_order').order('id').range(a, b) as unknown as Antwoord<StapRij>),
        inStukken<{ id: number; name: string }, number>(componenten, (d, a, b) => sb.from('components').select('id, name').eq('organization_id', orgId).in('id', d).order('id').range(a, b) as unknown as Antwoord<{ id: number; name: string }>),
    ]);
    const naam = new Map(namen.map((c) => [c.id, c.name]));
    const stap = (r: StapRij, deel: string | null): GerechtStap[] => {
        const tekst = r.tekst?.trim();
        if (!tekst) return [];
        const minuten = r.duur_actief_min == null && r.duur_passief_min == null ? null : (r.duur_actief_min ?? 0) + (r.duur_passief_min ?? 0);
        return [{ tekst: deel ? `${deel}: ${tekst}` : tekst, minuten: minuten || null, deel }];
    };
    for (const id of ids) {
        const stappen = [
            ...(bouw.get(id) ?? []).flatMap((c) => delen.filter((r) => r.component_id === c).flatMap((r) => stap(r, naam.get(c) ?? null))),
            ...eigen.filter((r) => r.gerecht_id === id && r.component_id == null).flatMap((r) => stap(r, r.prep_group)),
        ];
        if (stappen.length) uit.set(id, stappen);
    }
    return uit;
}

/** Per winkelartikel het gerecht en zijn stappen. Een artikel zonder gerecht of zonder stappen staat er niet in. */
export type ArtikelStappen = Map<string, { gerechtId: string; stappen: GerechtStap[] }>;
export async function laadArtikelStappen(sb: SupabaseClient, orgId: string, artikelIds: readonly string[]): Promise<ArtikelStappen> {
    const artikelen = await inStukken<{ id: string; gerecht_id: string }, string>([...new Set(artikelIds)], (d, a, b) => sb.from('winkel_artikelen').select('id, gerecht_id').eq('organization_id', orgId).in('id', d).not('gerecht_id', 'is', null).order('id').range(a, b) as unknown as Antwoord<{ id: string; gerecht_id: string }>);
    const stappen = await laadGerechtStappen(sb, orgId, artikelen.map((a) => a.gerecht_id));
    return new Map(artikelen.flatMap((a) => { const s = stappen.get(a.gerecht_id); return s ? [[a.id, { gerechtId: a.gerecht_id, stappen: s }] as const] : []; }));
}
