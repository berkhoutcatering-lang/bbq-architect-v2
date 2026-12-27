import type { SupabaseClient } from '@supabase/supabase-js';
import { alles } from '@/lib/alles';
import { waaromDicht } from './dossier';
import type { Afstamming, Afwijking, Beoordeling, Besluit, Bewering, Bron, Controle, Meting, Passage, PassageMetBron, Portie, Product, Proef, Run, Sleutel, Stand, Variant, Versie, Versieregel, Voorspelling } from './types';

export interface ChefData {
    ontbreekt: boolean;
    producten: Product[]; versies: Versie[]; regels: Versieregel[]; runs: Run[]; porties: Portie[]; metingen: Meting[]; afstamming: Afstamming[];
    proeven: Proef[]; varianten: Variant[]; voorspellingen: Voorspelling[]; beoordelingen: Beoordeling[]; besluiten: Besluit[]; standen: Stand[];
    controles: Controle[]; afwijkingen: Afwijking[];
    /** Per proef wie er al proefde. Alleen de schuilnamen, dus ook tijdens het proeven te tonen. */
    geproefd: Record<string, string[]>;
    /** Per partij hoeveel bakjes er nu geproefd worden. Welke dat zijn blijft weg: uit de partij is de variant af te leiden. */
    verborgen: Record<string, number>;
    /** Per lopende proef hoeveel bakjes er zijn, en waarom er niet verder geproefd mag worden. */
    lopend: Record<string, { aantal: number; onveilig: string | null }>;
}
const LEEG: ChefData = { ontbreekt: false, producten: [], versies: [], regels: [], runs: [], porties: [], metingen: [], afstamming: [], proeven: [], varianten: [], voorspellingen: [], beoordelingen: [], besluiten: [], standen: [], controles: [], afwijkingen: [], geproefd: {}, verborgen: {}, lopend: {} };

const TABEL = {
    producten: 'chef_producten', versies: 'chef_versies', regels: 'chef_versieregels', runs: 'chef_runs', porties: 'chef_porties', metingen: 'chef_metingen', afstamming: 'chef_afstamming',
    proeven: 'chef_proeven', varianten: 'chef_varianten', voorspellingen: 'chef_voorspellingen', beoordelingen: 'chef_beoordelingen', besluiten: 'chef_besluiten', standen: 'chef_standen',
    controles: 'chef_controles', afwijkingen: 'chef_afwijkingen',
} as const;
type Deel = keyof typeof TABEL;

export const tabelOntbreekt = (code: string | undefined) => code === '42P01' || code === 'PGRST205';

/**
 * Het chefdossier van één organisatie. Alles tegelijk: het is één keuken, en intrekken moet
 * ook partijen van andere producten vinden. Staan de tabellen er nog niet, dan `ontbreekt`.
 *
 * Zolang een proef loopt gaan de losse scores niet mee: `beoordelingen` is dan leeg voor die
 * proef. Ook welk bakje uit welke partij komt blijft dan weg (`verberg`). De sleutel van de codes zit hier nooit in; die geeft alleen `laadSleutel`.
 */
export async function laadChef(sb: SupabaseClient, orgId: string): Promise<ChefData> {
    const delen = Object.keys(TABEL) as Deel[];
    const uit = await Promise.all(delen.map((d) =>
        alles<Record<string, unknown>>((van, tot) => sb.from(TABEL[d]).select('*').eq('organization_id', orgId).order('created_at').order('id').range(van, tot))));
    const fout = uit.find((u) => u.error)?.error;
    if (fout) {
        if (tabelOntbreekt(fout.code)) return { ...LEEG, ontbreekt: true };
        throw new Error(`Het chefdossier kon niet geladen worden: ${fout.message}`);
    }
    const data = { ontbreekt: false, ...Object.fromEntries(delen.map((d, i) => [d, uit[i].data])) } as unknown as ChefData;
    const geproefd: Record<string, string[]> = {};
    for (const b of data.beoordelingen) if (!(geproefd[b.proef_id] ??= []).some((n) => n.toLowerCase() === b.proever.toLowerCase())) geproefd[b.proef_id].push(b.proever);
    const dicht = new Set(data.proeven.filter((p) => p.status === 'bezig').map((p) => p.id));
    return verberg({
        ...data,
        geproefd, verborgen: {}, lopend: {},
        producten: data.producten.sort((a, b) => a.volgorde - b.volgorde || a.naam.localeCompare(b.naam, 'nl')),
        beoordelingen: data.beoordelingen.filter((b) => !dicht.has(b.proef_id)),
    });
}

/**
 * Zolang er blind geproefd wordt gaat niet mee welk bakje uit welke partij komt, ook niet via een weging,
 * een melding of de herkomst. Is er iets onveilig of ingetrokken, dan gaat dat voor: dan moet elk bakje te vinden zijn.
 */
export function verberg(data: ChefData): ChefData {
    const lopend: ChefData['lopend'] = {}, weg = new Map<string, string>(), verborgen: Record<string, number> = {};
    for (const p of data.proeven.filter((x) => x.status === 'bezig')) {
        const porties = data.porties.filter((x) => x.proef_id === p.id);
        const onveilig = waaromDicht(porties.map((x) => x.run_id), data);
        lopend[p.id] = { aantal: porties.length, onveilig };
        if (!onveilig) for (const x of porties) { weg.set(x.id, x.run_id); verborgen[x.run_id] = (verborgen[x.run_id] ?? 0) + 1; }
    }
    if (weg.size === 0) return { ...data, lopend, verborgen };
    return {
        ...data, lopend, verborgen, porties: data.porties.filter((p) => !weg.has(p.id)), metingen: data.metingen.filter((m) => !m.portie_id || !weg.has(m.portie_id)),
        afwijkingen: data.afwijkingen.map((a) => (a.portie_id && weg.has(a.portie_id) ? { ...a, portie_id: null } : a)),
        afstamming: data.afstamming.map((a) => (a.van_portie_id && weg.has(a.van_portie_id) ? { ...a, van_run_id: weg.get(a.van_portie_id)!, van_portie_id: null } : a)),
    };
}

/** Welke code welke variant is. De database geeft niets terug zolang er geproefd wordt. */
export async function laadSleutel(sb: SupabaseClient, proefId: string): Promise<Sleutel[]> {
    const { data, error } = await sb.rpc('chef_sleutel', { p_proef: proefId });
    if (error) throw new Error('De codes konden niet geladen worden.');
    return (data ?? []) as Sleutel[];
}

/** Passages met hun bron, op nummer. */
export async function laadPassages(sb: SupabaseClient, orgId: string, ids: string[]): Promise<PassageMetBron[]> {
    if (ids.length === 0) return [];
    const { data, error } = await sb.from('chef_passages').select('id, bron_id, nr, vindplaats, tekst, soort, sterkte, bevestigd, dier, bereiding, beperking, bron:chef_bronnen!inner(id, code, versie, soort, titel, auteur, url, geraadpleegd_op, familie)')
        .eq('organization_id', orgId).in('id', ids);
    if (error) throw new Error('De bronnen konden niet geladen worden.');
    return (data ?? []).map((r) => ({ ...(r as unknown as Passage), bron: (Array.isArray(r.bron) ? r.bron[0] : r.bron) as Bron }));
}

export async function laadBeweringen(sb: SupabaseClient, orgId: string, productId: string): Promise<Bewering[]> {
    const { data, error } = await sb.from('chef_beweringen').select('*').eq('organization_id', orgId).eq('product_id', productId).order('created_at');
    if (error) throw new Error('De kennis bij dit product kon niet geladen worden.');
    return (data ?? []) as Bewering[];
}

/** De organisatie van wie ingelogd is. */
export async function mijnOrg(sb: SupabaseClient): Promise<{ orgId: string; userId: string } | null> {
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return null;
    const { data } = await sb.from('organization_members').select('organization_id').eq('user_id', user.id).eq('status', 'active').limit(1).maybeSingle();
    return data?.organization_id ? { orgId: data.organization_id as string, userId: user.id } : null;
}
