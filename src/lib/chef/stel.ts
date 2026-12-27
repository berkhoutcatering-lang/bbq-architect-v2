import type { SupabaseClient } from '@supabase/supabase-js';
import type { VraagKamer } from '@/lib/kantoor/kamers/claude';
import { maakBundel, type Bundel } from './bewijs';
import { beantwoord, CHEF_MODEL, CHEF_RAMING_EUR } from './chef';
import type { ChefAntwoord } from './keuring';
import { laadBeweringen, laadChef, laadPassages, type ChefData } from './laden';
import type { PassageMetBron } from './types';
import { grensAntwoord, VEILIGHEID, type VastAntwoord } from './vast';
import { productBij, vraagSoort } from './vraag';
import { zoekPassages } from './zoek';

export type StelUitkomst =
    | { status: 'veiligheid' | 'grens'; vast: VastAntwoord; id: string | null }
    /** `goed`: gekeurd antwoord. `afgekeurd`: twee keer niet door de keuring. `uit`: de AI staat uit, op of kapot; `reden` zegt welke. */
    | { status: 'goed' | 'afgekeurd' | 'uit'; antwoord: ChefAntwoord | null; bundel: Bundel; id: string | null; productId: string | null; reden: string | null };

export interface Wat {
    vraag: string; productId?: string | null; tegenlezen?: boolean;
    /** Null als de AI uit staat. */
    claude: VraagKamer | null;
    /** Mag er nog een aanroep van dit bedrag? Zegt null als het mag, anders waarom niet. */
    rem: (eur: number) => Promise<string | null>;
    model?: string; nu?: () => number;
    bronnen?: { data: () => Promise<ChefData>; passages: (zoek: string, productId: string | null) => Promise<PassageMetBron[]> };
}

/** Eén vraag van begin tot eind. Alleen lezen, behalve de vraag en het antwoord zelf. */
export async function stelVraag(sb: SupabaseClient, orgId: string, w: Wat): Promise<StelUitkomst> {
    const soort = vraagSoort(w.vraag);
    const bewaar = async (rij: Record<string, unknown>) => {
        const { data, error } = await sb.from('chef_vragen').insert({ organization_id: orgId, vraag: w.vraag, ...rij }).select('id').maybeSingle();
        if (error) console.error('[chef] vraag bewaren mislukt:', error.message);
        return (data?.id as string | undefined) ?? null;
    };
    // Onveiligheid gaat voor alles, ook als de database of de AI het niet doet.
    if (soort !== 'vak') {
        const vast = soort === 'veiligheid' ? VEILIGHEID : grensAntwoord(w.vraag);
        const id = await bewaar({ product_id: w.productId ?? null, status: soort, antwoord: vast }).catch(() => null);
        return { status: soort, vast, id };
    }
    const data = await (w.bronnen?.data ?? (() => laadChef(sb, orgId)))();
    const product = data.producten.find((p) => p.id === w.productId) ?? productBij(w.vraag, data.producten);
    const passages = await (w.bronnen?.passages ?? (async (zoek, productId) => {
        const [gevonden, eigen] = await Promise.all([zoekPassages(sb, orgId, zoek, 10), productId ? laadBeweringen(sb, orgId, productId) : []]);
        const al = new Set(gevonden.map((p) => p.id));
        return [...gevonden, ...(await laadPassages(sb, orgId, [...new Set(eigen.map((b) => b.passage_id))].filter((id) => !al.has(id)).slice(0, 6)))];
    }))(`${w.vraag} ${product?.naam ?? ''}`, product?.id ?? null);
    const bundel = maakBundel(w.vraag, product, data, passages);
    const uit = (reden: string): StelUitkomst => ({ status: 'uit', antwoord: null, bundel, id: null, productId: product?.id ?? null, reden });

    if (!w.claude) return uit('De chef geeft nog geen eigen oordeel. Hieronder staat wat er al vaststaat.');
    const dicht = await w.rem(CHEF_RAMING_EUR);
    if (dicht) return uit(dicht);
    const nu = w.nu ?? Date.now, begin = nu();
    try {
        const r = await beantwoord(bundel, w.claude, { model: w.model, tegenlezen: w.tegenlezen, mag: async () => (await w.rem(CHEF_RAMING_EUR)) === null });
        const id = await bewaar({ product_id: product?.id ?? null, status: r.status, bewijs: bundel, antwoord: r.antwoord, keuring: r.keuring, model: w.model ?? CHEF_MODEL, kosten_cent: r.kostenCents, seconden: Math.round((nu() - begin) / 100) / 10 });
        return { status: r.status, antwoord: r.antwoord, bundel, id, productId: product?.id ?? null, reden: null };
    } catch (e) {
        console.error('[chef] aanroep mislukt:', e instanceof Error ? e.message : e);
        return uit('De chef kon nu niet antwoorden. Probeer het straks nog eens. Dit staat al vast:');
    }
}
