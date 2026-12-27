import type { SupabaseClient } from '@supabase/supabase-js';
import type { VraagKamer } from '@/lib/kantoor/kamers/claude';
import { maakBundel, type Bundel } from './bewijs';
import { beantwoord, CHEF_MODEL, CHEF_RAMING_EUR } from './chef';
import { waaromDicht } from './dossier';
import type { ChefAntwoord } from './keuring';
import { laadBeweringen, laadChef, laadPassages, laadSleutel, type ChefData } from './laden';
import type { PassageMetBron, Product, Sleutel } from './types';
import { poortVraag, POORT_RAMING_EUR } from './poort';
import { GRENZEN, grensAntwoord, kiesProduct, openMelding, VEILIGHEID, type VastAntwoord } from './vast';
import { productenBij, vraagSoort } from './vraag';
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
    bronnen?: { data: () => Promise<ChefData>; passages: (zoek: string, productId: string | null) => Promise<PassageMetBron[]>; sleutel?: (proefId: string) => Promise<Sleutel[]> };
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
    // Het product in de vraag telt altijd mee, ook als hij op de bladzijde van een ander product staat.
    const genoemd = productenBij(w.vraag, data.producten), gekozen = data.producten.find((p) => p.id === w.productId) ?? null;
    const product = genoemd.length === 1 ? genoemd[0] : genoemd.length === 0 ? gekozen : null;
    // Een ingetrokken partij is zelf afgehandeld. Zit hij in een andere partij verwerkt, dan houdt dat het advies wel tegen.
    const dichtBij = (p: Product) => {
        const versies = new Set(data.versies.filter((v) => v.product_id === p.id).map((v) => v.id));
        return waaromDicht(data.runs.filter((r) => versies.has(r.versie_id) && !r.is_fictief && r.status !== 'ingetrokken').map((r) => r.id), data);
    };
    const bewaarVast = async (vast: VastAntwoord, id: string | null): Promise<StelUitkomst> => ({ status: 'veiligheid', vast, id: await bewaar({ product_id: id, status: 'veiligheid', antwoord: vast }).catch(() => null) });
    const over = [...new Set([...genoemd, ...(gekozen ? [gekozen] : [])])];
    for (const p of over) { const open = dichtBij(p); if (open) return bewaarVast(openMelding(p.naam, open), p.id); }
    if (over.length === 0) {
        const dicht = data.producten.filter(dichtBij);
        if (dicht.length) return bewaarVast(kiesProduct(dicht.map((p) => p.naam)), null);
    }
    const passages = await (w.bronnen?.passages ?? (async (zoek, productId) => {
        const [gevonden, eigen] = await Promise.all([zoekPassages(sb, orgId, zoek, 10), productId ? laadBeweringen(sb, orgId, productId) : []]);
        const al = new Set(gevonden.map((p) => p.id));
        return [...gevonden, ...(await laadPassages(sb, orgId, [...new Set(eigen.map((b) => b.passage_id))].filter((id) => !al.has(id)).slice(0, 6)))];
    }))(`${w.vraag} ${product?.naam ?? ''}`, product?.id ?? null);
    // De uitslag van zijn eigen proeven: dan pas is te zeggen welke variant welk cijfer kreeg.
    const klaar = data.proeven.filter((p) => p.product_id === product?.id && !p.is_fictief && (p.status === 'onthuld' || p.status === 'besloten'));
    const sleutels = Object.fromEntries(await Promise.all(klaar.map(async (p) => [p.id, await (w.bronnen ? w.bronnen.sleutel?.(p.id) ?? [] : laadSleutel(sb, p.id))] as const)));
    const bundel = maakBundel(w.vraag, product, data, passages, sleutels);
    const uit = (reden: string): StelUitkomst => ({ status: 'uit', antwoord: null, bundel, id: null, productId: product?.id ?? null, reden: `${reden} Twijfel je of iets nog goed is? Zet het apart en verkoop het niet.` });

    if (!w.claude) return uit('De chef geeft nog geen eigen oordeel. Hieronder staat wat er al vaststaat.');
    const dicht = await w.rem(CHEF_RAMING_EUR + 2 * POORT_RAMING_EUR);
    if (dicht) return uit(dicht);
    const nu = w.nu ?? Date.now, begin = nu();
    try {
        // De woordenlijst zag niets. De tweede controle kijkt mee voordat er advies komt; hij kan alleen tegenhouden.
        const p = await poortVraag(w.vraag, product?.naam ?? null, w.claude, w.model ?? CHEF_MODEL);
        if (p.soort !== 'vak') {
            const status = p.soort === 'veiligheid' ? 'veiligheid' as const : 'grens' as const, vast = p.soort === 'veiligheid' ? VEILIGHEID : GRENZEN[p.soort];
            return { status, vast, id: await bewaar({ product_id: product?.id ?? null, status, antwoord: vast, model: w.model ?? CHEF_MODEL, kosten_cent: p.kostenCents }).catch(() => null) };
        }
        const r = await beantwoord(bundel, w.claude, { model: w.model, tegenlezen: w.tegenlezen, mag: async (eur) => (await w.rem(eur)) === null });
        const id = await bewaar({ product_id: product?.id ?? null, status: r.status, bewijs: bundel, antwoord: r.antwoord, keuring: r.keuring, model: w.model ?? CHEF_MODEL, kosten_cent: r.kostenCents + p.kostenCents, seconden: Math.round((nu() - begin) / 100) / 10 });
        return { status: r.status, antwoord: r.antwoord, bundel, id, productId: product?.id ?? null, reden: null };
    } catch (e) {
        console.error('[chef] aanroep mislukt:', e instanceof Error ? e.message : e);
        return uit('De chef kon nu niet antwoorden. Probeer het straks nog eens. Dit staat al vast:');
    }
}
