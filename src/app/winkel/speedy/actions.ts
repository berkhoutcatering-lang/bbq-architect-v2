/**
 * Server Actions voor het Speedy System: grondstoffen, bouwstenen, producten,
 * het dagplan, de startset en de souschef die meedenkt.
 *
 * Huisregels (zoals src/app/winkel/actions.ts):
 *  - Zod op alle invoer; re-auth binnen de action.
 *  - De organisatie komt uit organization_members en gaat altijd expliciet mee.
 *  - Rekenwerk in code (src/lib/speedy/rekenen.ts); de souschef stelt alleen voor.
 */

'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { createServerSupabase } from '@/lib/supabase-server';
import { START_BOUWSTENEN, START_GRONDSTOFFEN, START_PRODUCTEN } from '@/lib/speedy/startset';
import { laadSpeedy, laadKoppelingen, leveranciersNamen, naarKoppeling, LEVERANCIER_KOLOMMEN, type LeverancierKoppeling, type LeverancierRij } from '@/lib/speedy/laden';
import { INSTELLING_GRENZEN, kiloprijsLeverancier } from '@/lib/speedy/rekenen';
import { werkToonbankPrijsBij, zetOpToonbank } from '@/lib/speedy/toonbank';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';
import { souschefDenktMee, type SouschefAntwoord } from '@/lib/ai/speedySouschef';

type ActionResult<T = unknown> = { data: T } | { error: string };

async function ingelogdMetOrg() {
    const supabase = await createServerSupabase();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;
    const { data } = await supabase
        .from('organization_members')
        .select('organization_id')
        .eq('user_id', user.id)
        .eq('status', 'active')
        .limit(1)
        .maybeSingle();
    if (!data?.organization_id) return null;
    return { supabase, user, orgId: data.organization_id as string };
}

const NIET_INGELOGD = { error: 'Je bent niet ingelogd.' };
const eersteFout = (e: z.ZodError) => e.issues[0]?.message ?? 'Controleer de velden';
const uuid = z.string().uuid('Onbekend id');
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum als JJJJ-MM-DD');
const naam = z.string().trim().min(1, 'Geef een naam').max(80, 'Naam is te lang');
const tekstOfNull = (max: number) => z.string().trim().max(max).nullable().optional().transform((s) => (s ? s : null));

function ververs() {
    revalidatePath('/winkel/speedy');
}

/** Er is iets aan het assortiment van de winkel veranderd (artikel erbij of prijs anders). */
function verversWinkel() {
    ververs();
    revalidatePath('/winkel');
    revalidatePath('/voorraad/winkel');
}

function dubbeleNaam(code: string | undefined): boolean {
    return code === '23505';
}

/* ── Startset ─────────────────────────────────────────────────────────────── */

export async function laadStartset(): Promise<ActionResult<{ producten: number }>> {
    const s = await ingelogdMetOrg();
    if (!s) return NIET_INGELOGD;
    const { count } = await s.supabase.from('speedy_grondstoffen').select('id', { count: 'exact', head: true }).eq('organization_id', s.orgId);
    if ((count ?? 0) > 0) return { error: 'Er staat al iets in het Speedy System; de startset wordt alleen in een lege lijst geladen.' };

    const g = await s.supabase.from('speedy_grondstoffen')
        .insert(START_GRONDSTOFFEN.map((r) => ({ ...r, organization_id: s.orgId })))
        .select('id, naam');
    if (g.error) return { error: 'De grondstoffen konden niet worden geladen.' };
    const b = await s.supabase.from('speedy_bouwstenen')
        .insert(START_BOUWSTENEN.map((r) => ({ ...r, notitie: r.notitie ?? null, organization_id: s.orgId })))
        .select('id, naam');
    if (b.error) return { error: 'De bouwstenen konden niet worden geladen.' };
    const gId = new Map((g.data ?? []).map((r) => [r.naam, r.id]));
    const bId = new Map((b.data ?? []).map((r) => [r.naam, r.id]));

    const p = await s.supabase.from('speedy_producten')
        .insert(START_PRODUCTEN.map((r) => ({
            organization_id: s.orgId, naam: r.naam, tak: r.tak, status: 'test', grondstof_id: gId.get(r.grondstof) ?? null,
            gram_rauw: r.gram_rauw, verpakking_cents: 5, prijs_incl_cents: r.prijs_incl_cents, btw_pct: 9,
            seconden_per_stuk: r.seconden, thuis_bereiden: r.thuis, bron: 'zelf',
        })))
        .select('id, naam');
    if (p.error) return { error: 'De producten konden niet worden geladen.' };
    const pId = new Map((p.data ?? []).map((r) => [r.naam, r.id]));
    const links = START_PRODUCTEN.flatMap((r) => r.bouwstenen
        .filter((n) => bId.has(n) && pId.has(r.naam))
        .map((n) => ({ organization_id: s.orgId, product_id: pId.get(r.naam)!, bouwsteen_id: bId.get(n)!, aantal: 1 })));
    if (links.length > 0) {
        const l = await s.supabase.from('speedy_product_bouwstenen').insert(links);
        if (l.error) return { error: 'De bouwstenen konden niet aan de producten gekoppeld worden.' };
    }
    ververs();
    return { data: { producten: p.data?.length ?? 0 } };
}

/* ── Grondstoffen ─────────────────────────────────────────────────────────── */

const GrondstofSchema = z.object({
    id: uuid.optional(),
    naam,
    leverancier: tekstOfNull(80),
    prijs_per_kg_cents: z.coerce.number().int('Prijs in centen').min(0).max(100000, 'Prijs per kg is te hoog'),
    prijs_datum: datum.nullable().optional().transform((s) => s ?? null),
    notitie: tekstOfNull(500),
    actief: z.boolean().default(true),
});

export async function bewaarGrondstof(input: unknown): Promise<ActionResult<{ id: string }>> {
    const parsed = GrondstofSchema.safeParse(input);
    if (!parsed.success) return { error: eersteFout(parsed.error) };
    const s = await ingelogdMetOrg();
    if (!s) return NIET_INGELOGD;
    const { id, ...velden } = parsed.data;
    const res = id
        ? await s.supabase.from('speedy_grondstoffen').update(velden).eq('id', id).eq('organization_id', s.orgId).select('id').maybeSingle()
        : await s.supabase.from('speedy_grondstoffen').insert({ ...velden, organization_id: s.orgId }).select('id').maybeSingle();
    if (res.error) return { error: dubbeleNaam(res.error.code) ? 'Er is al een grondstof met deze naam.' : 'De grondstof kon niet worden bewaard.' };
    if (!res.data) return { error: 'Deze grondstof bestaat niet (meer).' };
    ververs();
    return { data: { id: res.data.id } };
}

export async function verwijderGrondstof(input: unknown): Promise<ActionResult<{ ok: true }>> {
    const parsed = z.object({ id: uuid }).safeParse(input);
    if (!parsed.success) return { error: eersteFout(parsed.error) };
    const s = await ingelogdMetOrg();
    if (!s) return NIET_INGELOGD;
    const { error } = await s.supabase.from('speedy_grondstoffen').delete().eq('id', parsed.data.id).eq('organization_id', s.orgId);
    if (error) return { error: error.code === '23503' ? 'Deze grondstof zit nog in een product. Zet hem op niet actief, of pas eerst de producten aan.' : 'De grondstof kon niet worden verwijderd.' };
    ververs();
    return { data: { ok: true } };
}

/* ── Leverancier: koppelen en de prijs overnemen ──────────────────────────── */

/** Zoekt in de leverancierscatalogus (supplier_products). Producten waar een kiloprijs uit te halen is staan bovenaan. */
export async function zoekLeveranciersproduct(input: unknown): Promise<ActionResult<LeverancierKoppeling[]>> {
    const parsed = z.object({ zoek: z.string().trim().min(2, 'Typ minstens twee letters').max(60, 'Houd de zoekterm korter') }).safeParse(input);
    if (!parsed.success) return { error: eersteFout(parsed.error) };
    const s = await ingelogdMetOrg();
    if (!s) return NIET_INGELOGD;
    const woorden = parsed.data.zoek.replace(/[%_,()*[\]\\]/g, ' ').split(/\s+/).filter(Boolean);
    if (woorden.length === 0) return { error: 'Typ minstens twee letters' };
    const { data, error } = await s.supabase.from('supplier_products').select(LEVERANCIER_KOLOMMEN)
        .eq('organization_id', s.orgId).eq('active', true).ilike('name', `%${woorden.join('%')}%`).order('name').limit(60);
    if (error) return { error: 'De leverancierscatalogus kon niet worden doorzocht.' };
    const rijen = (data ?? []) as unknown as LeverancierRij[];
    const namen = await leveranciersNamen(s.supabase, rijen.map((r) => r.supplier_id), s.orgId);
    const treffers = rijen.map((r) => naarKoppeling(r, r.supplier_id == null ? null : namen.get(Number(r.supplier_id)) ?? null));
    /* Sorteren is stabiel: binnen elke groep blijft de volgorde op naam. */
    treffers.sort((a, b) => Number(b.kiloprijs_cents != null) - Number(a.kiloprijs_cents != null));
    return { data: treffers.slice(0, 25) };
}

/** Hangt een grondstof aan een leveranciersproduct (of haalt de koppeling weg met null). De prijs verandert hier niet. */
export async function koppelGrondstof(input: unknown): Promise<ActionResult<{ koppeling: LeverancierKoppeling | null }>> {
    const parsed = z.object({ grondstofId: uuid, supplierProductId: z.coerce.number().int().positive().nullable() }).safeParse(input);
    if (!parsed.success) return { error: eersteFout(parsed.error) };
    const s = await ingelogdMetOrg();
    if (!s) return NIET_INGELOGD;
    const { grondstofId, supplierProductId } = parsed.data;
    let koppeling: LeverancierKoppeling | null = null;
    if (supplierProductId != null) {
        koppeling = (await laadKoppelingen(s.supabase, [supplierProductId], s.orgId))[String(supplierProductId)] ?? null;
        if (!koppeling) return { error: 'Dit leveranciersproduct bestaat niet (meer).' };
    }
    const { data, error } = await s.supabase.from('speedy_grondstoffen')
        .update({ supplier_product_id: supplierProductId, gemelde_prijs_cents: null })
        .eq('id', grondstofId).eq('organization_id', s.orgId).select('id').maybeSingle();
    if (error) return { error: 'De koppeling kon niet worden bewaard.' };
    if (!data) return { error: 'Deze grondstof bestaat niet (meer).' };
    ververs();
    return { data: { koppeling } };
}

/** Zet de kiloprijs van de leverancier in de grondstof. Alleen op verzoek: er wordt nooit vanzelf een prijs overschreven. */
export async function neemLeveranciersprijsOver(input: unknown): Promise<ActionResult<{ prijs_per_kg_cents: number }>> {
    const parsed = z.object({ grondstofId: uuid }).safeParse(input);
    if (!parsed.success) return { error: eersteFout(parsed.error) };
    const s = await ingelogdMetOrg();
    if (!s) return NIET_INGELOGD;
    const { data: g } = await s.supabase.from('speedy_grondstoffen').select('id, supplier_product_id')
        .eq('id', parsed.data.grondstofId).eq('organization_id', s.orgId).maybeSingle();
    if (!g) return { error: 'Deze grondstof bestaat niet (meer).' };
    if (g.supplier_product_id == null) return { error: 'Deze grondstof hangt niet aan een leveranciersproduct.' };
    const { data: sp } = await s.supabase.from('supplier_products').select(LEVERANCIER_KOLOMMEN)
        .eq('id', g.supplier_product_id).eq('organization_id', s.orgId).maybeSingle();
    if (!sp) return { error: 'Het leveranciersproduct bestaat niet meer.' };
    const kilo = kiloprijsLeverancier(sp as unknown as LeverancierRij);
    if (kilo == null) return { error: 'Uit dit leveranciersproduct is geen kiloprijs te halen. Vul de prijs zelf in.' };
    const { error } = await s.supabase.from('speedy_grondstoffen')
        .update({ prijs_per_kg_cents: kilo, prijs_datum: amsterdamDag(new Date()), gemelde_prijs_cents: null })
        .eq('id', g.id).eq('organization_id', s.orgId);
    if (error) return { error: 'De prijs kon niet worden overgenomen.' };
    ververs();
    return { data: { prijs_per_kg_cents: kilo } };
}

/* ── Regels: uurloon en minimale marge ────────────────────────────────────── */

const margePct = z.coerce.number().int('Marge in hele procenten')
    .min(INSTELLING_GRENZEN.margePct.min, 'Marge kan niet onder de 0').max(INSTELLING_GRENZEN.margePct.max, `Marge is hooguit ${INSTELLING_GRENZEN.margePct.max} procent`);
const InstellingenSchema = z.object({
    uurloon_cents: z.coerce.number().int('Uurloon in centen')
        .min(INSTELLING_GRENZEN.uurloonCents.min, 'Uurloon kan niet onder de 0').max(INSTELLING_GRENZEN.uurloonCents.max, 'Uurloon is hooguit € 200'),
    min_marge_pct: z.object({ basis: margePct, plus: margePct, smoker: margePct, inkoop: margePct }),
});

export async function bewaarInstellingen(input: unknown): Promise<ActionResult<{ ok: true }>> {
    const parsed = InstellingenSchema.safeParse(input);
    if (!parsed.success) return { error: eersteFout(parsed.error) };
    const s = await ingelogdMetOrg();
    if (!s) return NIET_INGELOGD;
    const { uurloon_cents, min_marge_pct: m } = parsed.data;
    const { error } = await s.supabase.from('speedy_instellingen').upsert({
        organization_id: s.orgId, uurloon_cents,
        min_marge_basis_pct: m.basis, min_marge_plus_pct: m.plus, min_marge_smoker_pct: m.smoker, min_marge_inkoop_pct: m.inkoop,
    }, { onConflict: 'organization_id' });
    if (error) return { error: 'De regels konden niet worden bewaard.' };
    ververs();
    return { data: { ok: true } };
}

/* ── Bouwstenen ───────────────────────────────────────────────────────────── */

const BouwsteenSchema = z.object({
    id: uuid.optional(),
    naam,
    soort: z.enum(['smaak', 'vulling', 'wikkel', 'pekel', 'rub', 'korst', 'overig']),
    kosten_per_stuk_cents: z.coerce.number().int('Kosten in centen').min(0).max(10000),
    herkomst: z.enum(['zelf', 'inkoop']).default('zelf'),
    notitie: tekstOfNull(500),
    actief: z.boolean().default(true),
});

export async function bewaarBouwsteen(input: unknown): Promise<ActionResult<{ id: string }>> {
    const parsed = BouwsteenSchema.safeParse(input);
    if (!parsed.success) return { error: eersteFout(parsed.error) };
    const s = await ingelogdMetOrg();
    if (!s) return NIET_INGELOGD;
    const { id, ...velden } = parsed.data;
    const res = id
        ? await s.supabase.from('speedy_bouwstenen').update(velden).eq('id', id).eq('organization_id', s.orgId).select('id').maybeSingle()
        : await s.supabase.from('speedy_bouwstenen').insert({ ...velden, organization_id: s.orgId }).select('id').maybeSingle();
    if (res.error) return { error: dubbeleNaam(res.error.code) ? 'Er is al een bouwsteen met deze naam.' : 'De bouwsteen kon niet worden bewaard.' };
    if (!res.data) return { error: 'Deze bouwsteen bestaat niet (meer).' };
    ververs();
    return { data: { id: res.data.id } };
}

export async function verwijderBouwsteen(input: unknown): Promise<ActionResult<{ ok: true }>> {
    const parsed = z.object({ id: uuid }).safeParse(input);
    if (!parsed.success) return { error: eersteFout(parsed.error) };
    const s = await ingelogdMetOrg();
    if (!s) return NIET_INGELOGD;
    const { error } = await s.supabase.from('speedy_bouwstenen').delete().eq('id', parsed.data.id).eq('organization_id', s.orgId);
    if (error) return { error: error.code === '23503' ? 'Deze bouwsteen zit nog in een product. Zet hem op niet actief, of haal hem eerst uit de producten.' : 'De bouwsteen kon niet worden verwijderd.' };
    ververs();
    return { data: { ok: true } };
}

/* ── Producten ────────────────────────────────────────────────────────────── */

const ProductSchema = z.object({
    id: uuid.optional(),
    naam,
    tak: z.enum(['basis', 'plus', 'smoker', 'inkoop']),
    status: z.enum(['idee', 'test', 'actief', 'gestopt']).default('idee'),
    grondstof_id: uuid.nullable(),
    gram_rauw: z.coerce.number().int('Gram als heel getal').min(0).max(2000),
    verpakking_cents: z.coerce.number().int().min(0).max(1000).default(5),
    prijs_incl_cents: z.coerce.number().int().min(1, 'Geef een verkoopprijs').max(100000),
    btw_pct: z.coerce.number().refine((v) => v === 0 || v === 9 || v === 21, 'Btw is 0, 9 of 21').default(9),
    seconden_per_stuk: z.coerce.number().int().min(0).max(3600).default(15),
    thuis_bereiden: tekstOfNull(120),
    notitie: tekstOfNull(1000),
    bron: z.enum(['zelf', 'souschef']).default('zelf'),
    bouwstenen: z.array(z.object({ bouwsteen_id: uuid, aantal: z.coerce.number().min(0.25).max(20).default(1) })).max(12).default([]),
});

export async function bewaarProduct(input: unknown): Promise<ActionResult<{ id: string }>> {
    const parsed = ProductSchema.safeParse(input);
    if (!parsed.success) return { error: eersteFout(parsed.error) };
    const s = await ingelogdMetOrg();
    if (!s) return NIET_INGELOGD;
    const { id, bouwstenen, ...velden } = parsed.data;
    const uniek = [...new Map(bouwstenen.map((b) => [b.bouwsteen_id, b])).values()];

    const res = id
        ? await s.supabase.from('speedy_producten').update(velden).eq('id', id).eq('organization_id', s.orgId).select('id, artikel_id').maybeSingle()
        : await s.supabase.from('speedy_producten').insert({ ...velden, organization_id: s.orgId }).select('id, artikel_id').maybeSingle();
    if (res.error) return { error: dubbeleNaam(res.error.code) ? 'Er is al een product met deze naam.' : 'Het product kon niet worden bewaard.' };
    if (!res.data) return { error: 'Dit product bestaat niet (meer).' };
    const productId = res.data.id as string;
    const artikelId = (res.data.artikel_id as string | null) ?? null;

    const weg = await s.supabase.from('speedy_product_bouwstenen').delete().eq('product_id', productId).eq('organization_id', s.orgId);
    if (weg.error) return { error: 'De bouwstenen van het product konden niet worden bijgewerkt.' };
    if (uniek.length > 0) {
        const erbij = await s.supabase.from('speedy_product_bouwstenen')
            .insert(uniek.map((b) => ({ ...b, product_id: productId, organization_id: s.orgId })));
        if (erbij.error) return { error: 'De bouwstenen van het product konden niet worden bewaard.' };
    }
    /* Hangt het product aan de Toonbank, dan gaat de prijs mee naar de kassa. */
    if (artikelId) {
        const fout = await werkToonbankPrijsBij(s.supabase, s.orgId, artikelId, velden.prijs_incl_cents, velden.btw_pct);
        verversWinkel();
        if (fout) return { error: `Het product is bewaard, maar: ${fout}` };
        return { data: { id: productId } };
    }
    ververs();
    return { data: { id: productId } };
}

export async function verwijderProduct(input: unknown): Promise<ActionResult<{ ok: true }>> {
    const parsed = z.object({ id: uuid }).safeParse(input);
    if (!parsed.success) return { error: eersteFout(parsed.error) };
    const s = await ingelogdMetOrg();
    if (!s) return NIET_INGELOGD;
    const { error } = await s.supabase.from('speedy_producten').delete().eq('id', parsed.data.id).eq('organization_id', s.orgId);
    if (error) return { error: 'Het product kon niet worden verwijderd.' };
    ververs();
    return { data: { ok: true } };
}

/* ── Toonbank ─────────────────────────────────────────────────────────────── */

/**
 * Zet een product op de Toonbank: een nieuw artikel in de groep Vers vlees,
 * of (met artikelId) een bestaand artikel dat de prijs van Speedy overneemt.
 */
export async function zetProductOpToonbank(input: unknown): Promise<ActionResult<{ artikelId: string; nieuw: boolean }>> {
    const parsed = z.object({ productId: uuid, artikelId: uuid.nullable().default(null) }).safeParse(input);
    if (!parsed.success) return { error: eersteFout(parsed.error) };
    const s = await ingelogdMetOrg();
    if (!s) return NIET_INGELOGD;
    const { data: p } = await s.supabase.from('speedy_producten').select('id, naam, prijs_incl_cents, btw_pct, artikel_id')
        .eq('id', parsed.data.productId).eq('organization_id', s.orgId).maybeSingle();
    if (!p) return { error: 'Dit product bestaat niet (meer).' };
    if (p.artikel_id) return { error: 'Dit product staat al op de Toonbank.' };

    const uit = await zetOpToonbank(s.supabase, s.orgId,
        { id: p.id as string, naam: p.naam as string, prijs_incl_cents: Number(p.prijs_incl_cents), btw_pct: Number(p.btw_pct) }, parsed.data.artikelId);
    if (uit.ok === false) return { error: uit.fout };

    const { error } = await s.supabase.from('speedy_producten').update({ artikel_id: uit.artikelId, status: 'actief' }).eq('id', p.id).eq('organization_id', s.orgId);
    if (error) {
        /* Een nieuw artikel zonder koppeling zou los op de kassa blijven staan: weer weghalen. */
        if (uit.nieuw) {
            const { data: slots } = await s.supabase.from('winkel_artikel_slots').select('standaard_product_id').eq('artikel_id', uit.artikelId).eq('organization_id', s.orgId);
            await s.supabase.from('winkel_artikelen').delete().eq('id', uit.artikelId).eq('organization_id', s.orgId);
            const producten = ((slots ?? []) as { standaard_product_id: string | null }[]).map((r) => r.standaard_product_id).filter((id): id is string => !!id);
            if (producten.length > 0) await s.supabase.from('winkel_producten').delete().in('id', producten).eq('organization_id', s.orgId);
        }
        return { error: error.code === '23505' ? 'Dit artikel hangt al aan een ander product.' : 'Het product kon niet aan de Toonbank gekoppeld worden.' };
    }
    verversWinkel();
    return { data: { artikelId: uit.artikelId, nieuw: uit.nieuw } };
}

/** Haalt alleen de koppeling weg. Het artikel blijft op de Toonbank staan; uitzetten doe je in het assortiment. */
export async function ontkoppelVanToonbank(input: unknown): Promise<ActionResult<{ ok: true }>> {
    const parsed = z.object({ productId: uuid }).safeParse(input);
    if (!parsed.success) return { error: eersteFout(parsed.error) };
    const s = await ingelogdMetOrg();
    if (!s) return NIET_INGELOGD;
    const { data, error } = await s.supabase.from('speedy_producten').update({ artikel_id: null })
        .eq('id', parsed.data.productId).eq('organization_id', s.orgId).select('id').maybeSingle();
    if (error) return { error: 'De koppeling kon niet worden weggehaald.' };
    if (!data) return { error: 'Dit product bestaat niet (meer).' };
    ververs();
    return { data: { ok: true } };
}

/* ── Dagplan ──────────────────────────────────────────────────────────────── */

const PlanSchema = z.object({
    datum,
    regels: z.array(z.object({ product_id: uuid, stuks: z.coerce.number().int().min(0).max(5000) })).max(200),
});

export async function bewaarPlan(input: unknown): Promise<ActionResult<{ ok: true }>> {
    const parsed = PlanSchema.safeParse(input);
    if (!parsed.success) return { error: eersteFout(parsed.error) };
    const s = await ingelogdMetOrg();
    if (!s) return NIET_INGELOGD;
    const { datum: dag, regels } = parsed.data;
    const nul = regels.filter((r) => r.stuks === 0).map((r) => r.product_id);
    const wel = regels.filter((r) => r.stuks > 0);
    if (nul.length > 0) {
        const { error } = await s.supabase.from('speedy_plan').delete().eq('organization_id', s.orgId).eq('datum', dag).in('product_id', nul);
        if (error) return { error: 'Het plan kon niet worden bijgewerkt.' };
    }
    if (wel.length > 0) {
        const { error } = await s.supabase.from('speedy_plan')
            .upsert(wel.map((r) => ({ organization_id: s.orgId, datum: dag, product_id: r.product_id, stuks: r.stuks })), { onConflict: 'organization_id,datum,product_id' });
        if (error) return { error: 'Het plan kon niet worden bewaard.' };
    }
    ververs();
    return { data: { ok: true } };
}

/**
 * Aftikken: hoeveel er van een planregel gemaakt is. Alleen op de dag zelf;
 * het plan van morgen tik je morgen af.
 */
export async function tikAf(input: unknown): Promise<ActionResult<{ gemaakt: number }>> {
    const parsed = z.object({ planId: uuid, gemaakt: z.coerce.number().int('Heel aantal stuks').min(0).max(5000) }).safeParse(input);
    if (!parsed.success) return { error: eersteFout(parsed.error) };
    const s = await ingelogdMetOrg();
    if (!s) return NIET_INGELOGD;
    const { data: rij } = await s.supabase.from('speedy_plan').select('id, datum').eq('id', parsed.data.planId).eq('organization_id', s.orgId).maybeSingle();
    if (!rij) return { error: 'Deze regel staat niet (meer) in het plan.' };
    if (rij.datum !== amsterdamDag(new Date())) return { error: 'Aftikken kan alleen op de dag zelf.' };
    const { error } = await s.supabase.from('speedy_plan').update({ gemaakt: parsed.data.gemaakt }).eq('id', rij.id).eq('organization_id', s.orgId);
    if (error) return { error: 'Het aftikken is niet gelukt.' };
    ververs();
    return { data: { gemaakt: parsed.data.gemaakt } };
}

/* ── Souschef denkt mee ───────────────────────────────────────────────────── */

export async function vraagSouschef(input: unknown): Promise<ActionResult<SouschefAntwoord>> {
    const parsed = z.object({ vraag: z.string().trim().min(3, 'Stel een vraag of beschrijf je idee').max(1500, 'Houd het korter') }).safeParse(input);
    if (!parsed.success) return { error: eersteFout(parsed.error) };
    const s = await ingelogdMetOrg();
    if (!s) return NIET_INGELOGD;
    const vandaag = new Date().toISOString().slice(0, 10);
    const data = await laadSpeedy(s.supabase, vandaag, vandaag);
    if (data.ontbreekt) return { error: 'Het Speedy System staat nog niet in de database.' };
    if (data.grondstoffen.length === 0) return { error: 'Laad eerst de startset of voeg grondstoffen toe.' };
    const antwoord = await souschefDenktMee(s.orgId, s.user.id, parsed.data.vraag, data);
    if (antwoord.fout) return { error: antwoord.fout };
    return { data: antwoord };
}
