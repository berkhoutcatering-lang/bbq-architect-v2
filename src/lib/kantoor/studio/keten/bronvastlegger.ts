/**
 * Bronvastlegger (software). Legt per bier één vaste bronfoto vast: in
 * brand-assets/studio/bron/ en in de tabel studio_bronnen. Eenmalig per bier;
 * daarna gebruikt de Studio altijd deze foto, zodat het etiket elke keer uit
 * dezelfde echte bron komt. Een foto van Mathijs zelf gaat altijd voor.
 */
import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { BronSoort, Gezocht } from './fotozoeker';

export interface Bron {
    /** null als de tabel studio_bronnen er (nog) niet is: dan staat de bron alleen in de opslag. */
    id: string | null; sleutel: string; brouwerij: string; naam: string; inhoud_cl: number; verpakking: 'blik' | 'fles';
    bron_soort: BronSoort; pagina_url: string | null; foto_url: string | null; foto_pad: string; sha256: string;
    cl_zichtbaar: boolean | null; status: 'concept' | 'goedgekeurd' | 'afgekeurd';
}

/** Vaste sleutel per bier: brouwerij, naam en inhoud, zonder hoofdletters of tekens. */
export function bronSleutel(g: Pick<Gezocht, 'brouwerij' | 'naam' | 'inhoudCl'>): string {
    const s = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return `${s(g.brouwerij)}--${s(g.naam)}--${String(g.inhoudCl).replace('.', '_')}cl`;
}

const EMMER = 'brand-assets';

export async function haalBron(sb: SupabaseClient, sleutel: string): Promise<{ bron: Bron; foto: Buffer } | null> {
    const { data, error: fout } = await sb.from('studio_bronnen').select('*').eq('sleutel', sleutel).neq('status', 'afgekeurd').maybeSingle();
    if ((fout && tabelOntbreekt(fout)) || (!fout && !data)) return haalUitOpslag(sb, sleutel);
    if (fout || !data) return null;
    const { data: blob, error } = await sb.storage.from(EMMER).download((data as Bron).foto_pad);
    if (error || !blob) return null;
    return { bron: data as Bron, foto: Buffer.from(await blob.arrayBuffer()) };
}

export interface Vastleggen {
    gezocht: Gezocht; soort: BronSoort; foto: Buffer; pagina?: string | null; fotoUrl?: string | null;
    clZichtbaar?: boolean | null; verslag?: unknown[]; organizationId?: string | null;
}

export async function legVast(sb: SupabaseClient, v: Vastleggen): Promise<Bron> {
    const sleutel = bronSleutel(v.gezocht);
    const sha256 = createHash('sha256').update(v.foto).digest('hex');
    const pad = `studio/bron/${sleutel}-${sha256.slice(0, 10)}.jpg`;
    const { error: e1 } = await sb.storage.from(EMMER).upload(pad, v.foto, { contentType: 'image/jpeg', upsert: true });
    if (e1) throw new Error(`bronfoto opslaan mislukt: ${e1.message}`);
    // Ook als kaartje naast de foto, zodat de bron vast ligt zolang de tabel er nog niet is.
    const kaart = { sleutel, brouwerij: v.gezocht.brouwerij, naam: v.gezocht.naam, inhoud_cl: v.gezocht.inhoudCl, verpakking: v.gezocht.verpakking, bron_soort: v.soort, pagina_url: v.pagina ?? null, foto_url: v.fotoUrl ?? null, foto_pad: pad, sha256, cl_zichtbaar: v.clZichtbaar ?? null };
    await sb.storage.from(EMMER).upload(`studio/bron/${sleutel}.json`, Buffer.from(JSON.stringify(kaart)), { contentType: 'application/json', upsert: true });
    const rij = {
        organization_id: v.organizationId ?? null, sleutel,
        brouwerij: v.gezocht.brouwerij, naam: v.gezocht.naam, inhoud_cl: v.gezocht.inhoudCl, verpakking: v.gezocht.verpakking,
        bron_soort: v.soort, pagina_url: v.pagina ?? null, foto_url: v.fotoUrl ?? null, foto_pad: pad, sha256,
        cl_zichtbaar: v.clZichtbaar ?? null, status: 'concept' as const, zoekverslag: v.verslag ?? [], updated_at: new Date().toISOString(),
    };
    const { data, error } = await sb.from('studio_bronnen').upsert(rij, { onConflict: 'sleutel' }).select('*').single();
    if (error) {
        // Tabel nog niet aangemaakt (migratie wacht op akkoord): de foto staat wel in de opslag.
        if (tabelOntbreekt(error)) return { ...rij, id: null } as Bron;
        throw new Error(`bron vastleggen mislukt: ${error.message}`);
    }
    return data as Bron;
}

/** Postgres 42P01 of PostgREST PGRST205: de tabel bestaat niet. */
export function tabelOntbreekt(e: { code?: string; message?: string }): boolean {
    return e.code === '42P01' || e.code === 'PGRST205' || /does not exist|could not find the table/i.test(e.message ?? '');
}

/** Zonder tabel: het kaartje studio/bron/<sleutel>.json en de foto ernaast. */
async function haalUitOpslag(sb: SupabaseClient, sleutel: string): Promise<{ bron: Bron; foto: Buffer } | null> {
    const { data: kaart } = await sb.storage.from(EMMER).download(`studio/bron/${sleutel}.json`);
    if (!kaart) return null;
    const k = JSON.parse(await kaart.text()) as Omit<Bron, 'id' | 'status'>;
    const { data: foto } = await sb.storage.from(EMMER).download(k.foto_pad);
    if (!foto) return null;
    return { bron: { ...k, id: null, status: 'concept' }, foto: Buffer.from(await foto.arrayBuffer()) };
}
