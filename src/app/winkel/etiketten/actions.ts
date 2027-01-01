/**
 * Server Actions voor Etiketten: een productkaart bewaren en bevestigen, de
 * receptuur van een winkelproduct of bouwsteen bewaren, en het etiket zetten.
 *
 *  - Allergenen komen van een mens, nooit van AI. Alleen wie op Bevestigen
 *    drukt zet zijn naam eronder.
 *  - Het etiket wordt hier opnieuw uitgerekend; wat het scherm stuurt telt niet.
 *  - Een etiket dat met de hand is veranderd blijft staan.
 */
'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { createServerSupabase } from '@/lib/supabase-server';
import { ALLERGEENWOORDEN, nietAangevinkt, ordenAllergenen } from '@/lib/etiket/allergenen';
import { maaktKring, type Onderdeel } from '@/lib/etiket/berekenen';
import { artikelSleutel, isArtikelnummer, zonderDubbele, type InkoopTreffer } from '@/lib/etiket/inkoop';
import { BRONNEN, bronnenVan, etiketRegels, laadEtiketten, meelopers, nogNietInDatabase, type EtiketRegel } from '@/lib/etiket/gegevens';
import { controleerEtiket } from '@/lib/winkel/opGewicht';

type ActionResult<T = unknown> = { data: T } | { error: string };
/** Wat er na een wijziging met de etiketten gebeurde. */
export interface Gevolg { mee: string[]; wacht: string[]; mislukt: string[] }

const NIET_INGELOGD = { error: 'Je bent niet ingelogd.' };
const NIET_KLAAR = { error: 'De database kent dit nog niet. Er is niets bewaard.' };
const AL_EEN_KAART = { error: 'Van dit product heb je al een kaart. Zoek hem op bij Ingekocht.' };
const eersteFout = (e: z.ZodError) => e.issues[0]?.message ?? 'Controleer de velden';

async function ingelogdMetOrg() {
    const supabase = await createServerSupabase();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;
    const { data } = await supabase.from('organization_members').select('organization_id').eq('user_id', user.id).eq('status', 'active').limit(1).maybeSingle();
    if (!data?.organization_id) return null;
    return { supabase, user, orgId: data.organization_id as string };
}
type Sessie = NonNullable<Awaited<ReturnType<typeof ingelogdMetOrg>>>;

function ververs() {
    revalidatePath('/winkel/etiketten');
    revalidatePath('/voorraad/winkel');
}

async function zet(s: Sessie, r: EtiketRegel): Promise<'gezet' | 'veranderd' | 'fout'> {
    if (controleerEtiket(r.uitkomst.etiket)) return 'fout';
    const { data, error } = await s.supabase.rpc('winkel_etiket_zetten', {
        p_winkel_product: r.product.id, p_ingredienten: r.uitkomst.etiket.ingredienten, p_allergenen: r.uitkomst.etiket.allergenen,
        p_oud_ingredienten: r.product.ingredienten, p_oud_allergenen: r.product.allergenen,
    });
    if (error) { console.error('[etiketten] zetten mislukt:', error.message); return 'fout'; }
    return data === true ? 'gezet' : 'veranderd';
}

/** Na een wijziging: de etiketten die nog precies uit de receptuur komen lopen mee. */
async function loopMee(s: Sessie): Promise<Gevolg> {
    try {
        const { zet: lijst, wacht } = meelopers(await laadEtiketten(s.supabase, s.orgId));
        const uit = await Promise.all(lijst.map(async (r) => ({ naam: r.product.naam, uitkomst: await zet(s, r) })));
        return { mee: uit.filter((u) => u.uitkomst === 'gezet').map((u) => u.naam), wacht, mislukt: uit.filter((u) => u.uitkomst !== 'gezet').map((u) => u.naam) };
    } catch (e) {
        console.error('[etiketten] meelopen mislukt:', e instanceof Error ? e.message : e);
        return { mee: [], wacht: [], mislukt: ['de etiketten'] };
    }
}

/* ── Productkaart ────────────────────────────────────────────────────────── */

const leeg = (max: number) => z.string().trim().max(max, `Hooguit ${max} tekens`).nullish().transform((v) => v || null);
const woorden = z.array(z.string().refine((w) => ALLERGEENWOORDEN.includes(w), 'Onbekend allergeen')).max(40).transform(ordenAllergenen);

const KaartInvoer = z.object({
    id: z.string().uuid().nullable(),
    naam: z.string().trim().min(1, 'Geef het product een naam').max(200),
    etiketnaam: z.string().trim().min(1, 'Vul in hoe het op je etiket heet').max(120),
    leverancier: leeg(120),
    artikelnummer: leeg(60),
    supplier_product_id: z.number().int().positive().nullable(),
    component_id: z.number().int().positive().nullable(),
    ingredienten: leeg(4000),
    bevat: woorden,
    kan_bevatten: woorden,
    bron_soort: z.enum(BRONNEN.map((b) => b.id) as [string, ...string[]]).nullable(),
    bron_url: leeg(1000).refine((v) => v == null || /^https:\/\/\S+$/.test(v), 'De link moet met https:// beginnen'),
    bevestig: z.boolean(),
    /** De tekst noemt een allergeen dat niet is aangevinkt, en jij zegt dat het klopt. */
    toch: z.boolean(),
});
export type KaartActieInvoer = z.input<typeof KaartInvoer>;

export async function bewaarKaart(input: unknown): Promise<ActionResult<{ id: string } & Gevolg>> {
    const parsed = KaartInvoer.safeParse(input);
    if (!parsed.success) return { error: eersteFout(parsed.error) };
    const { id, bevestig, toch, ...v } = parsed.data;
    if (bevestig) {
        if (!v.bron_soort) return { error: 'Kies eerst waar je dit gelezen hebt.' };
        const vergeten = nietAangevinkt(`${v.etiketnaam} ${v.ingredienten ?? ''}`, v.bevat);
        if (vergeten.length && !toch) return { error: `In de tekst staat ${vergeten.join(' en ')}, maar dat is niet aangevinkt.` };
    }
    const s = await ingelogdMetOrg();
    if (!s) return NIET_INGELOGD;
    /* De catalogus heeft sommige artikelen twee keer; het nummer is hetzelfde artikel. */
    const artikel = artikelSleutel(v);
    if (!id && artikel) {
        const { data: al } = await s.supabase.from('productkaarten').select('leverancier, artikelnummer').eq('organization_id', s.orgId).eq('artikelnummer', v.artikelnummer!).limit(20);
        if ((al ?? []).some((k) => artikelSleutel(k) === artikel)) return AL_EEN_KAART;
    }
    const rij = {
        ...v, kan_bevatten: v.kan_bevatten.filter((w) => !v.bevat.includes(w)),
        bevestigd_at: bevestig ? new Date().toISOString() : null, bevestigd_door: bevestig ? s.user.id : null, updated_at: new Date().toISOString(),
    };
    const { data, error } = id
        ? await s.supabase.from('productkaarten').update(rij).eq('id', id).eq('organization_id', s.orgId).select('id').maybeSingle()
        : await s.supabase.from('productkaarten').insert({ ...rij, organization_id: s.orgId }).select('id').maybeSingle();
    if (error) {
        if (nogNietInDatabase(error.code)) return NIET_KLAAR;
        if (error.code === '23505') return AL_EEN_KAART;
        console.error('[etiketten] kaart bewaren mislukt:', error.message);
        return { error: 'De productkaart kon niet bewaard worden.' };
    }
    if (!data) return { error: 'Deze productkaart bestaat niet (meer).' };
    const gevolg = id ? await loopMee(s) : { mee: [], wacht: [], mislukt: [] };
    ververs();
    return { data: { id: data.id as string, ...gevolg } };
}

/* ── Zoeken in wat je inkoopt ────────────────────────────────────────────── */

const TOON = 60;
const LEES = 150;
export interface InkoopUitslag { treffers: InkoopTreffer[]; /** Er zijn er meer dan we laten zien. */ meer: boolean }

export async function zoekInkoop(input: unknown): Promise<ActionResult<InkoopUitslag>> {
    const parsed = z.string().trim().min(2).max(80).safeParse(input);
    if (!parsed.success) return { data: { treffers: [], meer: false } };
    const s = await ingelogdMetOrg();
    if (!s) return NIET_INGELOGD;
    let q = s.supabase.from('supplier_products').select('id, name, supplier_sku, product_url, leveranciers(naam)').eq('organization_id', s.orgId);
    for (const w of parsed.data.split(/\s+/).slice(0, 6)) {
        q = isArtikelnummer(w) ? q.or(`name.ilike.%${w}%,supplier_sku.ilike.${w}%`) : q.ilike('name', `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    }
    const { data, error } = await q.order('name').order('id').limit(LEES);
    if (error) { console.error('[etiketten] zoeken mislukt:', error.message); return { error: 'Zoeken bij de groothandel lukt nu niet.' }; }
    const rijen = (data ?? []) as Record<string, unknown>[];
    const uniek = zonderDubbele(rijen.map((r): InkoopTreffer => {
        const l = r.leveranciers as { naam: string } | { naam: string }[] | null;
        const url = r.product_url as string | null;
        return { id: Number(r.id), naam: String(r.name), leverancier: (Array.isArray(l) ? l[0]?.naam : l?.naam) ?? null, artikelnummer: (r.supplier_sku as string | null) ?? null, url: url?.startsWith('https://') ? url : null };
    }));
    return { data: { treffers: uniek.slice(0, TOON), meer: uniek.length > TOON || rijen.length === LEES } };
}

/* ── Receptuur ───────────────────────────────────────────────────────────── */

const ReceptuurInvoer = z.object({
    product_id: z.string().uuid().nullable(),
    component_id: z.number().int().positive().nullable(),
    regels: z.array(z.object({
        naam: z.string().trim().min(1, 'Een regel heeft nog geen naam').max(200),
        gram: z.number().positive('Het gewicht moet meer dan 0 zijn').max(1_000_000).nullable(),
        kaart_id: z.string().uuid().nullable(),
        component_id: z.number().int().positive().nullable(),
    }).refine((r) => !(r.kaart_id && r.component_id), 'Een regel is een product of een eigen recept, niet allebei')).max(60, 'Hooguit 60 regels'),
    /** Meteen op het etiket zetten (alleen bij een winkelproduct). */
    zet: z.boolean(),
}).refine((v) => (v.product_id == null) !== (v.component_id == null), 'Kies een product');

export async function bewaarReceptuur(input: unknown): Promise<ActionResult<{ gezet: boolean; melding: string | null } & Gevolg>> {
    const parsed = ReceptuurInvoer.safeParse(input);
    if (!parsed.success) return { error: eersteFout(parsed.error) };
    const v = parsed.data;
    const regels: Onderdeel[] = v.regels.map((r) => ({ naam: r.naam, gram: r.gram ?? null, kaart_id: r.kaart_id ?? null, component_id: r.component_id ?? null }));
    const s = await ingelogdMetOrg();
    if (!s) return NIET_INGELOGD;
    if (v.component_id != null) {
        const d = await laadEtiketten(s.supabase, s.orgId).catch(() => null);
        if (!d) return { error: 'De recepturen konden niet gelezen worden. Er is niets bewaard.' };
        if (maaktKring(v.component_id, regels, bronnenVan(d).recepturen)) return { error: 'Zo zit dit recept in zichzelf. Haal die regel eruit.' };
    }
    const { error } = await s.supabase.rpc('etiket_onderdelen_zetten', { p_winkel_product: v.product_id, p_component: v.component_id, p_regels: regels });
    if (error) {
        if (nogNietInDatabase(error.code)) return NIET_KLAAR;
        console.error('[etiketten] receptuur bewaren mislukt:', error.message);
        return { error: 'De receptuur kon niet bewaard worden. De oude staat er nog.' };
    }
    /* Eerst het product zelf, daarna wie er nog meeloopt: anders zou het meelopen dit product al zetten. */
    const eigen = v.zet && v.product_id ? await zetNu(s, v.product_id) : null;
    const gevolg = await loopMee(s);
    ververs();
    return { data: { gezet: eigen === 'gezet', melding: eigen && eigen !== 'gezet' ? eigen : null, ...gevolg } };
}

async function zetNu(s: Sessie, productId: string): Promise<'gezet' | (string & {})> {
    const d = await laadEtiketten(s.supabase, s.orgId).catch(() => null);
    const r = d && etiketRegels(d).find((x) => x.product.id === productId);
    if (!r) return 'Het etiket is niet veranderd: dit product kon niet gelezen worden.';
    if (!r.uitkomst.compleet) return 'Het etiket is niet veranderd: er mist nog iets in de receptuur.';
    const uit = await zet(s, r);
    if (uit === 'gezet') return 'gezet';
    return uit === 'veranderd'
        ? 'Het etiket is intussen door iemand anders veranderd. Open het product opnieuw.'
        : 'Het etiket kon niet gezet worden. Wat er stond, staat er nog.';
}
