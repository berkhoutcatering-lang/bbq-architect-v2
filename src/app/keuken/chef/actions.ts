/**
 * Alles wat Mathijs in het chefdossier vastlegt.
 *
 *  - Zod op alle invoer, opnieuw kijken wie het is, organisatie altijd expliciet mee.
 *  - Wat vastligt bewaakt de database (migratie chef); haar meldingen zijn gewoon Nederlands.
 *  - Een `sleutel` komt van het toestel. Twee keer versturen maakt één regel; dezelfde
 *    sleutel met andere inhoud is een conflict en de eerste waarde blijft staan.
 *  - De chef (AI) roept hier niets van aan.
 */
'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createServerSupabase } from '@/lib/supabase-server';
import { mijnOrg } from '@/lib/chef/laden';
import { dubbelzinnig, getal } from '@/lib/chef/rekenen';
import { zelfde } from '@/lib/chef/zelfde';
import { MOMENTEN, type Moment } from '@/lib/chef/types';

/** `later`: het lag niet aan de invoer. Die blijft dan op het toestel staan. */
export type Actie<T = null> = { data: T } | { error: string; later?: boolean };
type S = { sb: SupabaseClient; orgId: string; userId: string };

const NIET_INGELOGD = { error: 'Je bent niet ingelogd.', later: true };
const uuid = z.string().uuid('Onbekend nummer');
const tekst = (max = 500) => z.string().trim().max(max, 'Dit is te lang').nullish().transform((s) => s || null);
const verplicht = (melding: string, max = 500) => z.string({ error: melding }).trim().min(1, melding).max(max, 'Dit is te lang');
/** Een ingetikt getal. Leeg blijft leeg; onleesbaar is een fout en nooit nul. */
const getalVeld = z.string().trim().max(20).nullish().transform((s, ctx) => {
    if (!s) return null;
    const n = getal(s);
    if (n === null) { ctx.addIssue({ code: 'custom', message: `"${s}" is geen getal.` }); return z.NEVER; }
    if (n < 0) { ctx.addIssue({ code: 'custom', message: 'Dit kan niet onder nul zijn.' }); return z.NEVER; }
    return n;
});

type DbFout = { code?: string; message: string };
/** Alleen onze eigen meldingen (P0001) gaan door naar het scherm. */
const BEKEND: Record<string, string> = { 23505: 'Dit staat er al.', 23514: 'Er ontbreekt nog iets, of een waarde past niet.', 23503: 'Dit is niet gevonden.', 42501: 'Dit is niet gevonden.' };
function weiger(e: DbFout): { error: string; later?: boolean } {
    if (e.code === 'P0001') return { error: e.message };
    if (e.code && BEKEND[e.code]) return { error: BEKEND[e.code] };
    console.error('[chef]', e.code, e.message);
    return { error: 'Bewaren lukte niet. Probeer het nog een keer.', later: true };
}

async function doe<T extends z.ZodType, R>(schema: T, invoer: unknown, werk: (d: z.output<T>, s: S) => Promise<Actie<R>>): Promise<Actie<R>> {
    const p = schema.safeParse(invoer);
    if (!p.success) return { error: p.error.issues[0]?.message ?? 'Controleer de velden.' };
    const sb = await createServerSupabase();
    const wie = await mijnOrg(sb);
    if (!wie) return NIET_INGELOGD;
    const uit = await werk(p.data, { sb, ...wie });
    if ('data' in uit) revalidatePath('/keuken/chef', 'layout');
    return uit;
}
const klaar = (e: DbFout | null): Actie => (e ? weiger(e) : { data: null });

/** Een regel met een sleutel van het toestel erin: nog een keer hetzelfde is goed, iets anders is een conflict. */
async function eenmalig({ sb, orgId }: S, tabel: string, rij: Record<string, unknown> & { sleutel: string }): Promise<Actie<{ id: string }>> {
    const { data, error } = await sb.from(tabel).insert({ ...rij, organization_id: orgId }).select('id').single();
    if (!error) return { data: { id: data.id as string } };
    const { data: er } = await sb.from(tabel).select('*').eq('organization_id', orgId).eq('sleutel', rij.sleutel).maybeSingle();
    if (!er) return weiger(error);
    const bestaand = er as unknown as Record<string, unknown>;
    const gelijk = zelfde(rij, bestaand);
    return gelijk ? { data: { id: bestaand.id as string } } : { error: 'Hier stond al een andere waarde. De eerste is blijven staan.' };
}

/* ── Product en versie ───────────────────────────────────────────────────── */

const ProductSchema = z.object({
    id: uuid.nullish(), naam: verplicht('Geef het product een naam', 80), belofte: tekst(300), kanaal: tekst(80),
    component_id: z.number().int().nullish(), gerecht_id: uuid.nullish(), status: z.enum(['actief', 'later', 'gestopt']).default('actief'),
});
export async function bewaarProduct(invoer: z.input<typeof ProductSchema>) {
    return doe(ProductSchema, invoer, async ({ id, ...d }, { sb, orgId }): Promise<Actie<{ id: string }>> => {
        const rij = { ...d, component_id: d.component_id ?? null, gerecht_id: d.gerecht_id ?? null };
        const { data, error } = await (id ? sb.from('chef_producten').update(rij).eq('id', id).eq('organization_id', orgId) : sb.from('chef_producten').insert({ ...rij, organization_id: orgId })).select('id').maybeSingle();
        if (error) return error.code === '23505' ? { error: 'Er is al een product met deze naam.' } : weiger(error);
        return data ? { data: { id: data.id as string } } : { error: 'Dit product is niet gevonden.' };
    });
}

/** Een nieuw concept. Bestaat er al een versie, dan begint hij als kopie daarvan. */
export async function nieuweVersie(invoer: { product_id: string; reden?: string | null }) {
    return doe(z.object({ product_id: uuid, reden: tekst(300) }), invoer, async (d, { sb, orgId }): Promise<Actie<{ id: string }>> => {
        const { data: oud, error: leesFout } = await sb.from('chef_versies').select('*').eq('organization_id', orgId).eq('product_id', d.product_id).order('nummer', { ascending: false }).limit(1).maybeSingle();
        if (leesFout) return weiger(leesFout);
        const kopie = oud ? { basis_gram: oud.basis_gram, stappen: oud.stappen, verpakking: oud.verpakking, route: oud.route, kanaal: oud.kanaal, thuis: oud.thuis } : {};
        const { data, error } = await sb.from('chef_versies').insert({ ...kopie, organization_id: orgId, product_id: d.product_id, reden: d.reden }).select('id').single();
        if (error) return weiger(error);
        if (oud) {
            const { data: regels, error: regelLees } = await sb.from('chef_versieregels').select('*').eq('organization_id', orgId).eq('versie_id', oud.id).order('volgorde');
            const nieuw = (regels ?? []).map((r) => ({
                organization_id: orgId, versie_id: data.id, volgorde: r.volgorde, naam: r.naam, component_id: r.component_id, ruw: r.ruw, eenheid: r.eenheid, gram: r.gram, basis: r.basis,
                fase: r.fase, functie: r.functie, schaalregel: r.schaalregel, zout_per_100g: r.zout_per_100g, etiket_gelezen: r.etiket_gelezen, ontbreekt: r.ontbreekt,
            }));
            const fout = regelLees ?? (nieuw.length ? (await sb.from('chef_versieregels').insert(nieuw)).error : null);
            /* Een halve kopie is erger dan geen: dan het concept weer weg. */
            if (fout) { await sb.from('chef_versies').delete().eq('id', data.id).eq('organization_id', orgId); return weiger(fout); }
        }
        return { data: { id: data.id as string } };
    });
}

const VersieSchema = z.object({
    id: uuid, basis_gram: getalVeld, verpakking: tekst(200), route: tekst(200), kanaal: tekst(80), thuis: tekst(1500),
    stappen: z.array(z.object({ tekst: verplicht('Een stap is leeg', 600), apparaat: tekst(80), stand: tekst(80), klaar_als: tekst(200) })).max(40),
});
export async function bewaarVersie(invoer: z.input<typeof VersieSchema>) {
    return doe(VersieSchema, invoer, async ({ id, ...d }, { sb, orgId }) => klaar((await sb.from('chef_versies').update(d).eq('id', id).eq('organization_id', orgId)).error));
}

const RegelSchema = z.object({
    id: uuid.nullish(), versie_id: uuid, naam: verplicht('Welk ingrediënt?', 80), hoeveelheid: z.string().trim().max(20).nullish(), eenheid: z.enum(['g', 'kg']).default('g'),
    basis: z.enum(['rauw_vlees', 'totale_mix', 'saus', 'gaar_vlees', 'verkoopmassa']).default('rauw_vlees'), fase: tekst(60), functie: tekst(120),
    schaalregel: z.enum(['lineair', 'per_bak', 'per_oppervlakte', 'per_run', 'opnieuw_beproeven']).default('lineair'),
    zout_per_100g: getalVeld, etiket_gelezen: z.boolean().default(false),
    ontbreekt: z.enum(['niet_vermeld', 'nog_te_meten', 'onbekend_na_controle', 'niet_van_toepassing', 'ongeldig', 'geweigerd']).nullish(), volgorde: z.number().int().min(0).max(999).default(0),
});
export async function bewaarRegel(invoer: z.input<typeof RegelSchema>) {
    return doe(RegelSchema, invoer, async ({ id, hoeveelheid, ...d }, { sb, orgId }) => {
        const n = hoeveelheid ? getal(hoeveelheid) : null;
        const vaag = dubbelzinnig(hoeveelheid, d.eenheid);
        if (vaag) return { error: vaag };
        if (n !== null && n < 0) return { error: 'Een hoeveelheid kan niet onder nul zijn.' };
        if (hoeveelheid && n === null) return { error: `"${hoeveelheid}" is geen getal.` };
        if (n === null && !d.ontbreekt) return { error: 'Vul een hoeveelheid in, of zeg waarom die ontbreekt.' };
        const rij = { ...d, ruw: hoeveelheid || null, gram: n === null ? null : n * (d.eenheid === 'kg' ? 1000 : 1), ontbreekt: n === null ? d.ontbreekt : null };
        return klaar((await (id ? sb.from('chef_versieregels').update(rij).eq('id', id).eq('organization_id', orgId) : sb.from('chef_versieregels').insert({ ...rij, organization_id: orgId }))).error);
    });
}
export async function wisRegel(invoer: { id: string }) {
    return doe(z.object({ id: uuid }), invoer, async (d, { sb, orgId }) => klaar((await sb.from('chef_versieregels').delete().eq('id', d.id).eq('organization_id', orgId)).error));
}
export async function legVersieVast(invoer: { id: string }) {
    return doe(z.object({ id: uuid }), invoer, async (d, { sb, orgId }) => klaar((await sb.from('chef_versies').update({ status: 'vastgelegd' }).eq('id', d.id).eq('organization_id', orgId)).error));
}

/* ── Partij ──────────────────────────────────────────────────────────────── */

const MetingSchema = z.object({
    run_id: uuid, portie_id: uuid.nullish(), moment: z.enum(Object.keys(MOMENTEN) as [Moment, ...Moment[]]), waarde: verplicht('Vul een getal in', 20), eenheid: z.enum(['g', 'kg', 'C', 'stuks', 'euro']),
    bruto_netto: z.enum(['bruto', 'netto']).nullish(), tarra: getalVeld, methode: tekst(80), notitie: tekst(300),
    herstelt_id: uuid.nullish(), reden: tekst(200), seconden: z.number().int().min(0).max(86400).nullish(), gemeten_at: z.string().datetime().nullish(), sleutel: uuid,
});
export type MetingInvoer = z.input<typeof MetingSchema>;
async function schrijfMeting(d: z.output<typeof MetingSchema>, s: S): Promise<Actie<{ id: string }>> {
    const n = getal(d.waarde);
    if (n === null) return { error: `"${d.waarde}" is geen getal.` };
    const { grootheid } = MOMENTEN[d.moment], vaag = dubbelzinnig(d.waarde, d.eenheid);
    if (vaag) return { error: vaag };
    if (n < 0 && grootheid !== 'temperatuur') return { error: 'Dit kan niet onder nul zijn.' };
    if (grootheid === 'aantal' && !Number.isInteger(n)) return { error: 'Een aantal is een heel getal.' };
    return eenmalig(s, 'chef_metingen', {
        run_id: d.run_id, portie_id: d.portie_id ?? null, moment: d.moment, grootheid, ruw: d.waarde, getal: d.eenheid === 'euro' ? Math.round(n * 10000) / 100 : n, eenheid: d.eenheid === 'euro' ? 'cent' : d.eenheid,
        bruto_netto: grootheid === 'gewicht' ? d.bruto_netto ?? 'bruto' : null, tarra_gram: grootheid === 'gewicht' && d.bruto_netto !== 'netto' ? d.tarra : null,
        methode: d.methode, notitie: d.notitie, herstelt_id: d.herstelt_id ?? null, reden: d.reden, invoer_seconden: d.seconden ?? null, ...(d.gemeten_at ? { gemeten_at: d.gemeten_at } : {}), sleutel: d.sleutel,
    });
}
export async function bewaarMeting(invoer: MetingInvoer) { return doe(MetingSchema, invoer, schrijfMeting); }

const RunSchema = z.object({
    versie_id: uuid, is_fictief: z.boolean().default(false), dag: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Kies een dag'), materieel_id: z.number().int().nullish(), apparaat: tekst(80), stand: tekst(80),
    positie: tekst(80), belading: tekst(120), grondstof_partij: tekst(80), sleutel: uuid,
});
export async function startRun(invoer: z.input<typeof RunSchema>) {
    return doe(RunSchema, invoer, async (d, s) => eenmalig(s, 'chef_runs', { ...d, materieel_id: d.materieel_id ?? null }));
}
export async function zetRunStatus(invoer: { id: string; status: 'klaar' | 'ingetrokken'; reden?: string | null }) {
    return doe(z.object({ id: uuid, status: z.enum(['klaar', 'ingetrokken']), reden: tekst(300) }), invoer, async (d, { sb, orgId }) => {
        if (d.status === 'ingetrokken' && !d.reden) return { error: 'Zeg erbij waarom je de partij intrekt.' };
        return klaar((await sb.from('chef_runs').update({ status: d.status, ingetrokken_reden: d.status === 'ingetrokken' ? d.reden : null }).eq('id', d.id).eq('organization_id', orgId)).error);
    });
}

const PortiesSchema = z.object({
    run_id: uuid, proef_id: uuid.nullish(), sleutel: uuid,
    verdeling: z.array(z.object({ variant_id: uuid.nullish(), aantal: z.number().int('Een heel aantal').min(1, 'Minstens één bakje').max(300, 'Hooguit 300 bakjes') })).min(1).max(6),
});
export async function maakPorties(invoer: z.input<typeof PortiesSchema>) {
    return doe(PortiesSchema, invoer, async (d, { sb }): Promise<Actie<{ aantal: number }>> => {
        const { data, error } = await sb.rpc('chef_porties_maken', { p_run: d.run_id, p_proef: d.proef_id ?? null, p_verdeling: d.verdeling.map((v) => (v.variant_id ? v : { aantal: v.aantal })), p_sleutel: d.sleutel });
        return error ? weiger(error) : { data: { aantal: (data as unknown[]).length } };
    });
}
export async function zetBestemming(invoer: { portie_ids: string[]; bestemming: string }) {
    return doe(z.object({ portie_ids: z.array(uuid).min(1, 'Kies een bakje').max(300), bestemming: verplicht('Waar ging het heen?', 120) }), invoer, async (d, { sb, orgId }) =>
        klaar((await sb.from('chef_porties').update({ bestemming: d.bestemming }).in('id', d.portie_ids).eq('organization_id', orgId)).error));
}

const AfstamSchema = z.object({ van_run_id: uuid.nullish(), van_portie_id: uuid.nullish(), naar_run_id: uuid, gram: getalVeld, sleutel: uuid });
export async function bewaarAfstamming(invoer: z.input<typeof AfstamSchema>) {
    return doe(AfstamSchema, invoer, async (d, s) => (d.gram ? eenmalig(s, 'chef_afstamming', { ...d, gram: d.gram, van_run_id: d.van_run_id ?? null, van_portie_id: d.van_portie_id ?? null }) : { error: 'Hoeveel gram ging erin?' }));
}

const AfwijkingSchema = z.object({
    run_id: uuid, portie_id: uuid.nullish(), fase: verplicht('Wanneer gebeurde het?', 60), wat: verplicht('Wat ging er mis?', 600), verwacht: tekst(300),
    ernst: z.enum(['klein', 'groot']), veiligheid: z.boolean(), blokkeert: z.boolean(), sleutel: uuid,
});
export async function meldAfwijking(invoer: z.input<typeof AfwijkingSchema>) {
    /* Mogelijk onveilig houdt altijd tegen; dat is geen keuze. */
    return doe(AfwijkingSchema, invoer, async (d, s) => eenmalig(s, 'chef_afwijkingen', { ...d, portie_id: d.portie_id ?? null, blokkeert: d.blokkeert || d.veiligheid }));
}
const SluitSchema = z.object({
    id: uuid, oorzaken: z.array(z.object({ oorzaak: verplicht('Welke oorzaak?', 200), voor: z.string().trim().max(300).optional(), tegen: z.string().trim().max(300).optional() })).max(6),
    maatregel: tekst(500), sluiting: tekst(500), sluiten: z.boolean(),
});
export async function werkAfwijkingBij(invoer: z.input<typeof SluitSchema>) {
    return doe(SluitSchema, invoer, async ({ id, sluiten, ...d }, { sb, orgId }) => {
        if (sluiten && (!d.maatregel || !d.sluiting)) return { error: 'Schrijf op wat je deed en waarom het opgelost is.' };
        return klaar((await sb.from('chef_afwijkingen').update({ oorzaken: d.oorzaken, maatregel: d.maatregel, ...(sluiten ? { sluiting: d.sluiting, afgesloten_at: new Date().toISOString() } : {}) }).eq('id', id).eq('organization_id', orgId)).error);
    });
}

/* ── Proef ───────────────────────────────────────────────────────────────── */

const ProefSchema = z.object({
    id: uuid.nullish(), product_id: uuid, titel: verplicht('Geef de proef een naam', 100), vraag: verplicht('Wat wil je weten?', 400), beslissing: tekst(400), hoofdmaat: verplicht('Waar let je vooral op?', 120),
    gelijk_houden: tekst(400), stopregel: tekst(300), schaal: z.enum(['nul-zes@1', 'nul-vijf@1', 'een-vijf@1']).default('nul-zes@1'), is_fictief: z.boolean().default(false),
    varianten: z.array(z.object({ naam: verplicht('Elke variant heeft een naam', 100), is_referentie: z.boolean().default(false) })).min(2, 'Een vergelijking heeft minstens twee varianten').max(6),
});
export async function bewaarProef(invoer: z.input<typeof ProefSchema>) {
    return doe(ProefSchema, invoer, async ({ id, varianten, ...d }, { sb, orgId }): Promise<Actie<{ id: string }>> => {
        if (varianten.filter((v) => v.is_referentie).length > 1) return { error: 'Er is hooguit één referentie.' };
        let proefId = id ?? null;
        if (proefId) {
            const { is_fictief: _vast, product_id: _p, ...rest } = d;
            const { error } = await sb.from('chef_proeven').update(rest).eq('id', proefId).eq('organization_id', orgId);
            if (error) return weiger(error);
            const { data: oud } = await sb.from('chef_varianten').select('letter, naam, is_referentie').eq('proef_id', proefId).eq('organization_id', orgId).order('letter');
            /* Zelfde varianten: afblijven. Zijn de bakjes al verdeeld, dan weigert de database een wijziging. */
            if (JSON.stringify((oud ?? []).map((v) => [v.naam, v.is_referentie])) === JSON.stringify(varianten.map((v) => [v.naam, v.is_referentie]))) return { data: { id: proefId } };
            const weg = await sb.from('chef_varianten').delete().eq('proef_id', proefId).eq('organization_id', orgId);
            if (weg.error) return weiger(weg.error);
        } else {
            const { data, error } = await sb.from('chef_proeven').insert({ ...d, organization_id: orgId }).select('id').single();
            if (error) return weiger(error);
            proefId = data.id as string;
        }
        const { error } = await sb.from('chef_varianten').insert(varianten.map((v, i) => ({ ...v, letter: 'ABCDEF'[i], proef_id: proefId, organization_id: orgId })));
        return error ? weiger(error) : { data: { id: proefId } };
    });
}

const VoorspelSchema = z.object({ proef_id: uuid, variant_id: uuid.nullish(), verwachting: verplicht('Wat verwacht je?', 500), waarom: tekst(500), weerlegging: tekst(400), zeker_procent: z.number().int().min(0).max(100).nullish() });
export async function voorspel(invoer: z.input<typeof VoorspelSchema>) {
    return doe(VoorspelSchema, invoer, async (d, { sb, orgId }) => klaar((await sb.from('chef_voorspellingen').insert({ ...d, wie: 'mathijs', organization_id: orgId })).error));
}
export async function zetProefStatus(invoer: { id: string; status: 'bezig' | 'onthuld' | 'gestopt'; reden?: string | null }) {
    return doe(z.object({ id: uuid, status: z.enum(['bezig', 'onthuld', 'gestopt']), reden: tekst(300) }), invoer, async (d, { sb, orgId }) =>
        klaar((await sb.from('chef_proeven').update({ status: d.status, ...(d.reden ? { status_reden: d.reden } : {}) }).eq('id', d.id).eq('organization_id', orgId)).error));
}

/** De bakjes voor deze proever, in zijn volgorde. Alleen codes; de variant gaat niet mee. */
export async function haalPresentatie(invoer: { proef_id: string; proever: string }): Promise<Actie<{ portie_id: string; code: string; volgorde: number; gedaan: boolean }[]>> {
    const p = z.object({ proef_id: uuid, proever: verplicht('Kies een schuilnaam', 30) }).safeParse(invoer);
    if (!p.success) return { error: p.error.issues[0].message };
    const sb = await createServerSupabase();
    if (!(await mijnOrg(sb))) return NIET_INGELOGD;
    const { data, error } = await sb.rpc('chef_presentatie', { p_proef: p.data.proef_id, p_proever: p.data.proever });
    if (error) return weiger(error);
    return { data: (data as { portie_id: string; code: string; volgorde: number; gedaan: boolean }[]).map(({ portie_id, code, volgorde, gedaan }) => ({ portie_id, code, volgorde, gedaan })) };
}

const OordeelSchema = z.object({
    proef_id: uuid, portie_id: uuid, proever: verplicht('Kies een schuilnaam', 30), volgorde: z.number().int().min(1).max(20), score: z.number().int().min(0).max(6).nullable(), defect: tekst(80),
    tweede_hap: z.enum(['ja', 'nee', 'twijfel']).nullish(), herkend: z.boolean().default(false), profiel: z.record(z.string().max(30), z.number().int().min(0).max(6)).nullish(), geen_oordeel: tekst(200), sleutel: uuid,
});
export type OordeelInvoer = z.input<typeof OordeelSchema>;
export async function beoordeel(invoer: OordeelInvoer) {
    return doe(OordeelSchema, invoer, async (d, s) => {
        if (d.score === null && !d.geen_oordeel) return { error: 'Geef een cijfer, of zeg waarom dat niet kan.' };
        return eenmalig(s, 'chef_beoordelingen', { ...d, tweede_hap: d.tweede_hap ?? null, profiel: d.profiel ?? null, geen_oordeel: d.score === null ? d.geen_oordeel : null });
    });
}

const BesluitSchema = z.object({ product_id: uuid, proef_id: uuid.nullish(), uitkomst: z.enum(['door', 'aanpassen', 'alleen_vers', 'stoppen']), reden: verplicht('Waarom besluit je dit?', 600), volgende: tekst(400) });
export async function besluit(invoer: z.input<typeof BesluitSchema>) {
    return doe(BesluitSchema, invoer, async (d, { sb, orgId }) => klaar((await sb.from('chef_besluiten').insert({ ...d, proef_id: d.proef_id ?? null, organization_id: orgId })).error));
}

/* ── Stand en controles ──────────────────────────────────────────────────── */

const StandSchema = z.object({ product_id: uuid, onderdeel: z.enum(['grondstof', 'bereiding', 'verpakking', 'eindgebruik', 'foutcorrectie']), stand: z.number().int().min(0).max(3), reden: verplicht('Waar rust dit op?', 400) });
export async function zetStand(invoer: z.input<typeof StandSchema>) {
    return doe(StandSchema, invoer, async (d, { sb, orgId }) => klaar((await sb.from('chef_standen').insert({ ...d, organization_id: orgId })).error));
}
const ControleSchema = z.object({
    versie_id: uuid, soort: z.enum(['proces', 'houdbaarheid', 'allergenen', 'etiket', 'verpakking']), status: z.enum(['goed', 'afgekeurd', 'ingetrokken']),
    onderbouwing: z.string().trim().min(10, 'Zeg waar dit op rust: document, test of wie het beoordeelde.').max(600), beoordeeld_door: verplicht('Wie keek dit na?', 80),
});
export async function zetControle(invoer: z.input<typeof ControleSchema>) {
    return doe(ControleSchema, invoer, async (d, { sb, orgId }) => klaar((await sb.from('chef_controles').insert({ ...d, organization_id: orgId })).error));
}

/* ── Vragen ──────────────────────────────────────────────────────────────── */

const OordeelVraagSchema = z.object({ id: uuid, oordeel: z.enum(['goed', 'fout']), oordeel_tekst: tekst(600) });
/** Klopte het antwoord? Eén keer te zeggen. */
export async function oordeelVraag(invoer: z.input<typeof OordeelVraagSchema>) {
    return doe(OordeelVraagSchema, invoer, async ({ id, ...d }, { sb, orgId }) => klaar((await sb.from('chef_vragen').update(d).eq('id', id).eq('organization_id', orgId)).error));
}
