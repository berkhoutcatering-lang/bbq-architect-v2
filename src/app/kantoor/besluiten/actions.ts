/**
 * Tikken op de besluitenlijst. Alleen de eigenaar, en elk antwoord gaat met zijn
 * eigen login naar de database; die controleert het nog een keer. Voorraad verandert
 * hier maar op één manier: na "Goed" bij het laatste verschil van een echte, getelde levering.
 * De prijs op de kassa ook: na "Ja, zet klaar" op de kaart Naar het schap, als die levering geboekt is.
 */

'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { bewaarNummers, leesNummers } from '@/app/leveranciers/nummers';
import { boekLevering, boekzin, type Boekuitslag } from '@/lib/kantoor/dossier/boeken';
import { leesOpnieuw } from '@/lib/kantoor/dossier/levering';
import { allesZoalsGetoond, keurGoed, kiesBesluit, maakTaken } from '@/lib/kantoor/dossier/opslag';
import { normId } from '@/lib/kantoor/dossier/plek';
import { leesSchap, leveringenVan, sluitSchap, wijzigSchap, type Schapwijziging } from '@/lib/kantoor/dossier/schapServer';
import { zetTellingKlaar } from '@/lib/kantoor/dossier/telling';
import type { KetenRij } from '@/lib/kantoor/dossier/kaart';
import type { Lezing } from '@/lib/kantoor/dossier/lees';
import { MAX_VRAGEN, vulIn } from '@/lib/kantoor/dossier/navraag';
import { leesLeveranciers, leesStukken, magIneens, nieuweNummers, type Schapstuk } from './laad';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';

export type Uit = { ok: string } | { fout: string } | { /** Eerst antwoord van Mathijs nodig. */ vraag: string; ketenId: string; invoerId: string; bestelling?: true };
/** kijk: er is nog niets goedgekeurd. De kaart is ververst; hij kijkt nog een keer en zegt dan pas ja. */
export type SchapUit = { ok: string } | { fout: string } | { kijk: string };

const ONGELDIG = { fout: 'Dit klopt niet. Ververs de lijst.' };
const VERANDERD = 'Dit is intussen veranderd. Ververs de lijst.';
/** Fouten uit de database, in gewone taal. De rest komt in het logboek. */
const TEKST: Record<string, string> = {
    WV024: 'Precies deze factuur staat er al. Dit kan geen andere factuur zijn.',
    P0002: VERANDERD,
    22023: VERANDERD,
    42501: 'Alleen de eigenaar kan dit beslissen.',
    WV008: 'Deze levering is al geboekt.',
    WV010: 'Deze regel is intussen teruggezet. Tel hem eerst opnieuw.',
    WV021: 'Van deze regel is niet bekend hoeveel stuks er op de factuur staan. Vul dat eerst in bij Uitpakken, bij deze regel.',
    WV022: 'Er is meer geteld dan op de factuur staat. Het kantoor boekt nooit meer dan de factuur. Tel alleen wat op de factuur staat en vraag een factuur voor de rest.',
    WV058: 'De andere factuur staat op een andere leverancierskaart. Tik eerst op Verkeerde leverancier en kies dezelfde kaart. Dan zie ik dat het dezelfde is.',
    WV034: 'Dit kan niet meer terug: er is al op geboekt, er loopt nog iets, of er hangt nog een andere factuur aan deze levering.',
};

async function eigenaar() {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return null;
    const { data } = await sb.from('organization_members').select('organization_id, role').eq('user_id', user.id).eq('status', 'active').order('created_at').limit(1).maybeSingle();
    return data?.role === 'Admin' ? { sb, orgId: data.organization_id as string, wie: user.id } : null;
}
type Eigenaar = NonNullable<Awaited<ReturnType<typeof eigenaar>>>;

async function tik<T, U = Uit>(vorm: z.ZodType<T>, invoer: unknown, doe: (s: Eigenaar, v: T) => Promise<U>): Promise<U | { fout: string }> {
    const p = vorm.safeParse(invoer);
    if (!p.success) return ONGELDIG;
    const s = await eigenaar();
    if (!s) return { fout: TEKST[42501] };
    try {
        return await doe(s, p.data);
    } catch (e) {
        const code = (e as { code?: string | null }).code ?? '';
        if (!TEKST[code]) console.error('[besluiten]', e instanceof Error ? e.message : e);
        return { fout: TEKST[code] ?? 'Het is niet gelukt. Ververs de lijst en kijk of het toch gedaan is.' };
    } finally {
        revalidatePath('/kantoor/besluiten');
    }
}

async function roep<T>(s: Eigenaar, functie: string, invoer: Record<string, unknown>): Promise<T> {
    const { data, error } = await s.sb.rpc(functie, { p_org: s.orgId, ...invoer });
    if (error) throw error;
    return data as T;
}

type Plan = KetenRij['plan'];
/** De ketting van een gelezen factuur, altijd van de eigen organisatie. */
async function leesPlan(orgId: string, ketenId: string): Promise<{ plan: Plan; updated_at: string } | null> {
    const { data, error } = await createServiceSupabase().from('kantoor_ketens').select('plan, updated_at').eq('id', ketenId).eq('organization_id', orgId).eq('soort', 'levering').maybeSingle();
    if (error) throw error;
    return data as { plan: Plan; updated_at: string } | null;
}
/** Onwaar: er is intussen iets aan veranderd, en dat wint. */
async function zetPlan(orgId: string, ketenId: string, van: string, plan: Plan, op = new Date().toISOString()): Promise<boolean> {
    const { data, error } = await createServiceSupabase().from('kantoor_ketens').update({ plan, updated_at: op }).eq('id', ketenId).eq('organization_id', orgId).eq('updated_at', van).select('id');
    if (error) throw error;
    return Boolean(data?.length);
}
async function leesDossier(orgId: string, id: string | undefined) {
    if (!id) return null;
    const { data, error } = await createServiceSupabase().from('kantoor_dossiers').select('status, vraag, leverancier_id').eq('id', id).eq('organization_id', orgId).maybeSingle();
    if (error) throw error;
    return data as { status: string; vraag: string | null; leverancier_id: number | null } | null;
}

/** Een open dossier krijgt zijn taken. Mislukt dat, dan blijft het antwoord van Mathijs gewoon staan. Onwaar: het dossier is nog niet open. */
async function naOpen(orgId: string, dossierId: string): Promise<boolean> {
    try {
        const sb = createServiceSupabase();
        const { data, error } = await sb.from('kantoor_dossiers').select('status, soort').eq('id', dossierId).eq('organization_id', orgId).maybeSingle();
        if (error) throw error;
        if (data?.status !== 'open') return false;
        /* Een creditnota wordt niet uitgepakt: net als bij plaatsPost geen taken. */
        if (data.soort === 'inkoopfactuur') await maakTaken(sb, orgId, dossierId);
    } catch (e) { console.error('[besluiten] taken', e instanceof Error ? e.message : (e as { message?: string }).message); }
    return true;
}

export async function kiesLeverancier(invoer: unknown): Promise<Uit> {
    return tik(z.object({ dossierId: z.uuid(), leverancierId: z.number().int().positive() }), invoer, async (s, v) => {
        const r = await roep<{ ok: boolean; botst_met?: string; vraag?: string }>(s, 'kantoor_dossier_leverancier', { p_dossier_id: v.dossierId, p_leverancier_id: v.leverancierId });
        if (r.botst_met) return { fout: 'Deze factuur van deze leverancier staat er al. Er is niets dubbel gemaakt.' };
        if (r.vraag) return { ok: 'Leverancier bewaard. Er is nog één vraag.' };
        return { ok: (await naOpen(s.orgId, v.dossierId)) ? 'Leverancier bewaard.' : 'Leverancier bewaard. Zonder factuurnummer gaat deze factuur nog niet verder.' };
    });
}

/** van: wat er op het scherm stond. Leeg = de vraag is vervallen. */
export async function isAndere(invoer: unknown): Promise<Uit> {
    return tik(z.object({ dossierId: z.uuid(), van: z.array(z.uuid()).max(50) }), invoer, async (s, v) => {
        const r = await roep<{ ok: boolean }>(s, 'kantoor_dossier_los', { p_dossier: v.dossierId, p_van: v.van });
        if (!r.ok) return { ok: 'Bewaard. Er is nog een vraag.' };
        return { ok: (await naOpen(s.orgId, v.dossierId)) ? 'Bewaard als een aparte levering.' : 'Bewaard. Zonder factuurnummer gaat deze factuur nog niet verder.' };
    });
}

/** Wat Mathijs buiten het kantoor om bij de voorraad zette: een eigen ontvangst, of iets wat hij zelf binnen boekte. Alleen als het bij dit dossier kan horen. */
async function eigenLevering(orgId: string, id: string, dossierId: string | undefined): Promise<'ontvangst' | 'bestelling' | null> {
    const sb = createServiceSupabase();
    const { data: i, error } = await sb.from('voorraad_invoer').select('id').eq('id', id).eq('organization_id', orgId).is('dossier_id', null).maybeSingle();
    if (error) throw error;
    if (i) return 'ontvangst';
    if (!dossierId) return null;
    const { data: d, error: e2 } = await sb.from('kantoor_dossiers').select('leverancier_id').eq('id', dossierId).eq('organization_id', orgId).maybeSingle();
    if (e2) throw e2;
    if (!d) return null;
    const { data: z, error: e3 } = await sb.rpc('kantoor_zelf_binnen', { p_org: orgId, p_leverancier_id: d.leverancier_id, p_dossier: dossierId });
    if (e3) throw e3;
    return ((z ?? []) as { ontvangst: string }[]).some((x) => x.ontvangst === id) ? 'bestelling' : null;
}

/** "Dat is dezelfde levering." De database kijkt zelf welke van de twee al geboekt is; die blijft, de ander hangt eraan. */
export async function hoortBij(invoer: unknown): Promise<Uit> {
    return tik(z.object({ ketenId: z.uuid(), dossierId: z.uuid(), levering: z.uuid() }), invoer, async (s, v) => {
        /* Buiten het kantoor om geboekt: dan is er geen dossier om aan te hangen. */
        const eigen = await eigenLevering(s.orgId, v.levering, v.dossierId);
        if (eigen) {
            /* Staat de telling er al, dan gaat die er eerst af. Anders zou dezelfde levering nog een keer geteld en geboekt kunnen worden. */
            const { data: t, error: e2 } = await createServiceSupabase().from('voorraad_invoer').select('id').eq('organization_id', s.orgId).eq('dossier_id', v.dossierId).neq('status', 'verworpen').limit(1).maybeSingle();
            if (e2) throw e2;
            if (t) {
                if ((await leesPlan(s.orgId, v.ketenId))?.plan.dossier_id !== v.dossierId) return { fout: VERANDERD };
                await roep(s, 'kantoor_dossier_al_ingevoerd', { p_dossier: v.dossierId, p_invoer: v.levering });
                revalidatePath('/m/uitpakken');
            }
            return bewaarAlIngevoerd(s, v.ketenId, v.levering, eigen);
        }
        const r = await roep<{ factuur: string }>(s, 'kantoor_dossier_zelfde', { p_a: v.dossierId, p_b: v.levering });
        await naOpen(s.orgId, r.factuur);
        return { ok: 'Aan de levering gekoppeld. Er wordt niets dubbel geteld en de voorraad verandert niet.' };
    });
}

/** Dezelfde factuur kwam nog een keer binnen. Het stuk blijft bewaard en wordt niet nog eens geteld. */
export async function isDubbel(invoer: unknown): Promise<Uit> {
    return tik(z.object({ ketenId: z.uuid() }), invoer, async (s, v) => {
        const k = await leesPlan(s.orgId, v.ketenId);
        const d = await leesDossier(s.orgId, k?.plan.dossier_id);
        if (!k || k.plan.dubbel || !d?.vraag || !['wacht_op_leverancier', 'voorlopig'].includes(d.status)) return { fout: VERANDERD };
        return (await zetPlan(s.orgId, v.ketenId, k.updated_at, { ...k.plan, dubbel: { door: s.wie, op: new Date().toISOString() } })) ? { ok: 'Klaar. Deze telt niet dubbel mee.' } : { fout: VERANDERD };
    });
}

/** "Ja, dubbel" of "Ja, dezelfde levering" was een vergissing. De vraag komt terug; wat er eerst stond blijft bewaard. */
export async function tochNiet(invoer: unknown): Promise<Uit> {
    return tik(z.object({ ketenId: z.uuid() }), invoer, async (s, v) => {
        const k = await leesPlan(s.orgId, v.ketenId);
        const wat = k?.plan.dubbel ? 'dubbel' : k?.plan.al_ingevoerd ? 'al_ingevoerd' : null;
        if (!k || !wat) return { fout: VERANDERD };
        const { [wat]: was, ...rest } = k.plan;
        const plan: Plan = { ...rest, teruggedraaid: [...(k.plan.teruggedraaid ?? []), { wat, was, door: s.wie, op: new Date().toISOString() }] };
        return (await zetPlan(s.orgId, v.ketenId, k.updated_at, plan)) ? { ok: 'Teruggedraaid. De factuur staat weer in de lijst.' } : { fout: VERANDERD };
    });
}

/** De verkeerde leverancier gekozen. Alles wat daaruit volgde gaat mee terug: de telling, wat er onthouden is en de nummers. */
export async function leverancierTerug(invoer: unknown): Promise<Uit> {
    return tik(z.object({ dossierId: z.uuid() }), invoer, async (s, v) => {
        const r = await roep<{ leverancier_was: number; telling_weg: boolean }>(s, 'kantoor_dossier_terug', { p_dossier: v.dossierId });
        revalidatePath('/m/uitpakken');
        const nummers = await nummersWeg(s, v.dossierId, r.leverancier_was).catch((e) => { console.error('[besluiten] nummers weghalen', e instanceof Error ? e.message : (e as { message?: string }).message); return false; });
        return { ok: ['Teruggedraaid. Kies nu de goede leverancier.', r.telling_weg ? 'De telling is vervallen: zet de levering daarna opnieuw klaar.' : '',
            nummers ? '' : 'Let op: de nummers van deze factuur staan nog bij de verkeerde leverancier. Haal ze daar zelf weg.'].filter(Boolean).join(' ') };
    });
}

/** Haalt bij de verkeerde leverancier weer weg wat er van deze factuur bewaard was, als het daar nog precies zo staat. */
async function nummersWeg(s: Eigenaar, dossierId: string, leverancierId: number): Promise<boolean> {
    const { data, error } = await createServiceSupabase().from('kantoor_ketens').select('id, plan, updated_at').eq('organization_id', s.orgId).eq('soort', 'levering').eq('plan->>dossier_id', dossierId);
    if (error) throw error;
    let goed = true;
    for (const k of (data ?? []) as { id: string; plan: Plan; updated_at: string }[]) {
        const b = k.plan.nummers_bewaard;
        if (b?.leverancier_id !== leverancierId) continue;
        const nu = await leesNummers(leverancierId);
        if ('error' in nu) { goed = false; continue; }
        const blijft = (veld: 'kvk' | 'btw' | 'iban') => (b[veld] && normId(b[veld]) === normId(nu.data[veld]) ? '' : nu.data[veld]);
        const r = await bewaarNummers({ id: leverancierId, kvk: blijft('kvk'), btw: blijft('btw'), iban: blijft('iban'), ibanVan: nu.data.iban });
        if (!('data' in r)) { goed = false; continue; }
        const { nummers_bewaard: was, ...rest } = k.plan;
        await zetPlan(s.orgId, k.id, k.updated_at, { ...rest, teruggedraaid: [...(k.plan.teruggedraaid ?? []), { wat: 'leverancier', was, door: s.wie, op: new Date().toISOString() }] });
    }
    return goed;
}

/** Een factuur die mislukte na een storing nog één keer laten lezen. */
export async function opnieuwLezen(invoer: unknown): Promise<Uit> {
    return tik(z.object({ ketenId: z.uuid() }), invoer, async (s, v) => {
        const r = await leesOpnieuw(createServiceSupabase(), s.orgId, v.ketenId);
        return 'reden' in r ? { fout: r.reden } : { ok: 'Staat klaar. Het kantoor leest hem de volgende ochtend nog een keer. Dat kost hooguit een paar cent.' };
    });
}

/** Vult alleen lege vakjes bij de leverancier van dit dossier. Wat er al staat, blijft staan. */
export async function bewaarFactuurnummers(invoer: unknown): Promise<Uit> {
    return tik(z.object({ ketenId: z.uuid() }), invoer, async (s, v) => {
        const k = await leesPlan(s.orgId, v.ketenId);
        const id = (await leesDossier(s.orgId, k?.plan.dossier_id))?.leverancier_id;
        const kop = k?.plan.lezing?.kop;
        if (!k || !kop || !id) return { fout: VERANDERD };
        const { alle, eigen } = await leesLeveranciers(createServiceSupabase(), s.orgId);
        const l = alle.find((x) => x.id === id);
        const nieuw = l && nieuweNummers({ kvk: kop.kvk ?? null, btw: kop.btwNummer ?? null, iban: kop.iban ?? null }, l, alle, eigen);
        if (!nieuw) return { fout: VERANDERD };
        const nu = await leesNummers(id);
        if ('error' in nu) return { fout: nu.error };
        /* Eerst onthouden wat er bij komt. Bleek het de verkeerde leverancier, dan kan precies dit weer weg. */
        const erbij = { kvk: nu.data.kvk ? null : nieuw.kvk, btw: nu.data.btw ? null : nieuw.btw, iban: nu.data.iban ? null : nieuw.iban };
        const eerder = k.plan.nummers_bewaard?.leverancier_id === id ? k.plan.nummers_bewaard : null;
        const op = new Date().toISOString();
        const bewaard = { leverancier_id: id, kvk: erbij.kvk ?? eerder?.kvk ?? null, btw: erbij.btw ?? eerder?.btw ?? null, iban: erbij.iban ?? eerder?.iban ?? null };
        if (!(await zetPlan(s.orgId, v.ketenId, k.updated_at, { ...k.plan, nummers_bewaard: bewaard }, op))) return { fout: VERANDERD };
        const r = await bewaarNummers({ id, kvk: nu.data.kvk || (erbij.kvk ?? ''), btw: nu.data.btw || (erbij.btw ?? ''), iban: nu.data.iban || (erbij.iban ?? '') });
        if ('data' in r) return { ok: 'Nummers bewaard bij de leverancier.' };
        await zetPlan(s.orgId, v.ketenId, op, k.plan);
        if ('error' in r) return { fout: r.error };
        if ('fouten' in r) return { fout: Object.values(r.fouten).join(' ') };
        return { fout: VERANDERD };
    });
}

/** Mathijs leest een ontbrekend gegeven van het papier. De factuur wordt opnieuw nagerekend; het oude blijft in het plan staan. */
export async function vulFactuurIn(invoer: unknown): Promise<Uit> {
    const vorm = z.object({ ketenId: z.uuid(), antwoorden: z.array(z.object({ veld: z.string().max(40), waarde: z.string().max(40) })).min(1).max(MAX_VRAGEN) });
    return tik(vorm, invoer, async (s, v) => {
        const sb = createServiceSupabase();
        const { data: k, error } = await sb.from('kantoor_ketens').select('plan, updated_at').eq('id', v.ketenId).eq('organization_id', s.orgId).eq('soort', 'levering').maybeSingle();
        if (error) throw error;
        const plan = k?.plan as KetenRij['plan'] | undefined;
        if (!k || !plan?.lezing || plan.stap !== 'geplaatst' || plan.dubbel || plan.natelling?.sluit !== false) return { fout: VERANDERD };
        const r = vulIn(plan.lezing as Lezing, v.antwoorden, s.wie);
        if ('fout' in r) return r;
        const op = new Date().toISOString();
        const nieuw = { ...plan, lezing: r.lezing, natelling: r.natelling, verbeterd: [...(plan.verbeterd ?? []), ...r.correcties.map((c) => ({ ...c, op }))] };
        /* Alleen als er intussen niets aan veranderd is. */
        const { data: mijn, error: e2 } = await sb.from('kantoor_ketens').update({ plan: nieuw, updated_at: op }).eq('id', v.ketenId).eq('organization_id', s.orgId).eq('updated_at', k.updated_at).select('id');
        if (e2) throw e2;
        if (!mijn?.length) return { fout: VERANDERD };
        return { ok: r.natelling.sluit ? 'Bewaard. De factuur telt nu op.' : 'Bewaard. De factuur telt nog niet op. Kijk bij de punten.' };
    });
}

/**
 * Van gelezen factuur naar het uitpakscherm. De voorraad verandert niet.
 * apart: "nee, dat is een andere levering" over deze eigen ontvangst. Dat antwoord blijft bij het dossier, zodat het boeken het na het tellen niet nog eens vraagt.
 */
export async function zetKlaar(invoer: unknown): Promise<Uit> {
    return tik(z.object({ ketenId: z.uuid(), apart: z.uuid().optional() }), invoer, async (s, v) => {
        if (v.apart) {
            const dossier = (await leesPlan(s.orgId, v.ketenId))?.plan.dossier_id;
            if (!dossier) return { fout: VERANDERD };
            await roep(s, 'kantoor_dossier_apart', { p_dossier: dossier, p_invoer: v.apart });
        }
        const r = await zetTellingKlaar(createServiceSupabase(), s.orgId, v.ketenId);
        if ('misschienDezelfde' in r) return { ...r.misschienDezelfde, ketenId: v.ketenId };
        revalidatePath('/m/uitpakken');
        return 'reden' in r ? { fout: r.reden } : { ok: r.nieuw ? 'Staat klaar bij Uitpakken.' : 'Stond al klaar bij Uitpakken.' };
    });
}

/** Dezelfde levering, al met de hand ingevoerd. De factuur komt niet nog eens op het uitpakscherm. */
export async function wasAlIngevoerd(invoer: unknown): Promise<Uit> {
    return tik(z.object({ ketenId: z.uuid(), invoerId: z.uuid() }), invoer, (s, v) => bewaarAlIngevoerd(s, v.ketenId, v.invoerId));
}
/** eigen: al nagekeken. Is de telling er net af, dan is aan de producten niet meer te zien dat het bij elkaar hoort. */
async function bewaarAlIngevoerd(s: Eigenaar, ketenId: string, invoerId: string, eigen?: 'ontvangst' | 'bestelling'): Promise<Uit> {
    const sb = createServiceSupabase();
    const k = await leesPlan(s.orgId, ketenId);
    const wat = eigen ?? await eigenLevering(s.orgId, invoerId, k?.plan.dossier_id);
    /* Staat hij intussen toch klaar om te tellen, dan niet stil verbergen. Een teruggedraaide telling telt niet meer. */
    const { data: al, error: e3 } = await sb.from('voorraad_invoer').select('id').eq('organization_id', s.orgId).eq('dossier_id', k?.plan.dossier_id ?? ketenId).neq('status', 'verworpen').limit(1).maybeSingle();
    if (e3) throw e3;
    if (!k || !wat || al || k.plan.stap !== 'geplaatst') return { fout: VERANDERD };
    const bewaard = await zetPlan(s.orgId, ketenId, k.updated_at, { ...k.plan, al_ingevoerd: { door: s.wie, op: new Date().toISOString(), invoer_id: invoerId, ...(wat === 'bestelling' ? { bestelling: true as const } : {}) } });
    return bewaard ? { ok: 'Bewaard. Deze levering telt niet dubbel.' } : { fout: VERANDERD };
}

const Besluit = z.object({ id: z.uuid(), versie: z.number().int().positive() });
const TIK: Record<string, string> = { veranderd: 'Het voorstel is intussen veranderd. Ververs de lijst.', al_beslist: 'Dit is al beslist.', reden_nodig: 'Schrijf er kort bij waarom.' };

const MEEKIJKEN = 'Het kantoor kijkt nu alleen mee: er gaat niets naar de kassa.';
const BOEKEN_MISLUKT = 'Het boeken lukte nu niet. Je antwoord is bewaard: open de levering bij Uitpakken en tik op Klaar met tellen.';
/** Null: een storing. Het akkoord zelf staat dan al vast, en nog eens proberen is veilig. */
async function boek(orgId: string, invoerId: string): Promise<Boekuitslag | null> {
    try {
        return await boekLevering(createServiceSupabase(), orgId, invoerId);
    } catch (e) {
        console.error('[besluiten] boeken', e instanceof Error ? e.message : e);
        return null;
    } finally {
        revalidatePath(`/m/uitpakken/${invoerId}`);
    }
}
/** Na een akkoord op een echte levering: boeken als dit het laatste was. Een ja op het schap gaat daarna mee naar de kassa. */
async function boekNa(orgId: string, invoerIds: string[], bijSchaduw = ''): Promise<string> {
    const zinnen = new Set<string>();
    for (const id of invoerIds) { const b = await boek(orgId, id); zinnen.add(!b ? BOEKEN_MISLUKT : b.stand === 'schaduw' ? bijSchaduw : boekzin(b)); }
    return zin(...zinnen);
}
const zin = (...delen: string[]) => delen.filter(Boolean).join(' ');

export async function beslis(invoer: unknown): Promise<Uit> {
    return tik(Besluit.extend({ keuze: z.enum(['goedkeuren', 'terugsturen', 'afwijzen']), reden: z.string().trim().max(500).optional() }), invoer, async (s, v) => {
        if (v.keuze === 'goedkeuren') {
            const g = await keurGoed(s.sb, s.orgId, v.id, v.versie);
            return g.ok === false ? { fout: TIK[g.reden] } : { ok: zin('Goedgekeurd.', g.invoerId ? await boekNa(s.orgId, [g.invoerId]) : '') };
        }
        const r = await kiesBesluit(s.sb, s.orgId, v.id, v.versie, v.keuze, v.reden || undefined);
        if (r.ok === false) return { fout: TIK[r.reden] };
        return { ok: v.keuze === 'terugsturen' ? 'Teruggestuurd. Tel deze regel opnieuw bij Uitpakken.' : 'Afgewezen.' };
    });
}

/** Eén ja voor alles wat op het scherm stond, ook het schap van dezelfde levering. Een schapkaart met een waarschuwing gaat niet mee. */
export async function allesGoed(invoer: unknown): Promise<Uit> {
    return tik(z.array(Besluit).min(1).max(50), invoer, async (s, v) => {
        const svc = createServiceSupabase();
        const schap = (await Promise.all((await leveringenVan(svc, s.orgId, v.map((b) => b.id))).map((id) => leesSchap(svc, s.orgId, id)))).flat();
        const zelf = v.filter((b) => schap.some((x) => x.besluitId === b.id && !magIneens(x)));
        const r = await allesZoalsGetoond(s.sb, s.orgId, v.filter((b) => !zelf.includes(b)).map((b) => ({ besluitId: b.id, versie: b.versie })));
        const metSchap = r.akkoord.some((id) => schap.some((x) => x.besluitId === id));
        const geboekt = await boekNa(s.orgId, [...new Set([...r.leveringen, ...await leveringenVan(svc, s.orgId, r.akkoord)])], metSchap ? MEEKIJKEN : '');
        const n = r.tegengehouden.length;
        if (!n && !zelf.length) return { ok: zin(`${r.akkoord.length} goedgekeurd.`, geboekt) };
        const waarom = new Set(r.tegengehouden.map((t) => TEKST[t.code ?? ''] ?? (n === 1 ? 'Die is intussen veranderd.' : 'Die zijn intussen veranderd.')));
        if (zelf.length) waarom.add('Bij Naar het schap moet je zelf even kijken.');
        return { fout: zin(`${r.akkoord.length} goedgekeurd, ${n + zelf.length} niet.`, ...waarom, geboekt) };
    });
}

/* ---------- Naar het schap ---------- */

/** wijzigingen: alleen wat hij aanraakte. Of de waarden kunnen, kijkt wijzigSchap na. */
const Schaptik = z.object({ besluitId: z.uuid(), versie: z.number().int().positive(), wijzigingen: z.array(z.unknown()).max(500).default([]) });
const SCHAP: Record<'veranderd' | 'al_beslist' | 'ongeldig', string> = { veranderd: TIK.veranderd, al_beslist: TIK.al_beslist, ongeldig: 'Deze waarde kan niet.' };
const NIETS_MEER = 'Er is niets meer te vragen.';
const KIJK = 'Het voorstel is intussen veranderd. Kijk nog een keer en zeg dan ja.';

/** De waarschuwing op de kaart die hij voor zich had. */
async function zagHij(orgId: string, besluitId: string): Promise<string> {
    const { data, error } = await createServiceSupabase().from('kantoor_keuzes').select('waarschuwing').eq('organization_id', orgId).eq('id', besluitId).eq('actie', 'schap').maybeSingle();
    if (error) throw error;
    return (data?.waarschuwing as string | null | undefined) ?? '';
}

/**
 * "Ja, zet klaar." Eerst zijn wijzigingen bewaren, dan pas goedkeuren, met zijn eigen login en precies die versie. Werd er iets
 * anders veranderd, of kwam er door zijn wijziging een waarschuwing bij, dan ziet hij eerst de nieuwe kaart. Daarna boeken als
 * dat nog moet, en dan pas naar de kassa.
 */
export async function jaSchap(invoer: unknown): Promise<SchapUit> {
    return tik(Schaptik, invoer, async (s, v): Promise<SchapUit> => {
        const svc = createServiceSupabase(), zag = await zagHij(s.orgId, v.besluitId);
        const w = await wijzigSchap(svc, s.orgId, { ...v, wijzigingen: v.wijzigingen as Schapwijziging[] });
        if (w.ok === false) return { fout: SCHAP[w.reden] };
        if (w.besluitId === null) return { ok: NIETS_MEER };
        if (w.veranderd) return { kijk: KIJK };
        if (!w.kaart.regels.some((r) => r.gaat_mee)) return { kijk: 'Er kan nog niets naar het schap. Vul eerst in wat er ontbreekt.' };
        const { waarschuwing } = w.kaart;
        if (waarschuwing && !(w.besluitId === v.besluitId && w.versie === v.versie) && !zag.includes(waarschuwing)) return { kijk: `Let op. ${waarschuwing} Klopt het zo? Zeg dan nog een keer ja.` };
        const g = await keurGoed(s.sb, s.orgId, w.besluitId, w.versie);
        if (g.ok === false) return { fout: TIK[g.reden] };
        const [invoerId] = await leveringenVan(svc, s.orgId, [w.besluitId]), b = invoerId ? await boek(s.orgId, invoerId) : null;
        if (!b) return { ok: 'Je ja is bewaard, maar het boeken of het zetten op de kassa lukte nu niet. Staat de levering nog niet in de voorraad, open hem dan bij Uitpakken en tik op Klaar met tellen. Anders probeert het kantoor het vanzelf opnieuw.' };
        if (b.stand === 'schaduw') return { ok: `Bewaard. ${MEEKIJKEN}` };
        if (b.stand === 'wacht') return { ok: `Bewaard. Het gaat naar de kassa zodra de levering geboekt is. ${b.waarom}` };
        if (b.schap?.stand === 'klaar' && b.schap.veranderd) return { kijk: KIJK };
        return { ok: zin('Bewaard.', boekzin(b)) };
    });
}

/** Zijn wijzigingen bewaren zonder ja, of met een lege lijst: laat het voorstel van nu zien. */
export async function kijkOpnieuw(invoer: unknown): Promise<SchapUit> {
    return tik(Schaptik, invoer, async (s, v): Promise<SchapUit> => {
        const w = await wijzigSchap(createServiceSupabase(), s.orgId, { ...v, wijzigingen: v.wijzigingen as Schapwijziging[] });
        if (w.ok === false) return { fout: SCHAP[w.reden] };
        if (w.besluitId === null) return { ok: NIETS_MEER };
        return { ok: v.wijzigingen.length ? 'Bewaard. Er is nog niets naar de kassa.' : 'Dit is het voorstel van nu.' };
    });
}

/** Nee. gezien: er stond alleen iets op gewicht op, en daar valt niets aan goed te keuren. Na het boeken blijft nee nee; telt hij de levering daarvoor opnieuw, dan vraagt het kantoor het weer. */
export async function neeSchap(invoer: unknown): Promise<SchapUit> {
    return tik(z.object({ besluitId: z.uuid(), versie: z.number().int().positive(), reden: z.string().trim().max(500).optional(), gezien: z.boolean().optional() }), invoer, async (s, v): Promise<SchapUit> => {
        const r = await kiesBesluit(s.sb, s.orgId, v.besluitId, v.versie, 'afwijzen', v.gezien ? 'Gezien. De winkelprijs kijkt hij zelf na.' : v.reden || undefined);
        return r.ok === false ? { fout: TIK[r.reden] } : { ok: v.gezien ? 'Gezien. De prijs pas je aan bij Winkel.' : 'Dit gaat niet naar het schap.' };
    });
}

/** Klaar met deze kaart: wat bleef liggen hoeft niet meer, of het kantoor voert dit ja toch niet uit. Aan de winkel verandert niets. */
export async function sluitKaart(invoer: unknown): Promise<SchapUit> {
    return tik(Besluit.omit({ id: true }).extend({ besluitId: z.uuid() }), invoer, async (s, v): Promise<SchapUit> => {
        const r = await sluitSchap(createServiceSupabase(), s.orgId, v);
        return r.ok === false ? { fout: r.reden === 'loopt' ? 'Het kantoor zet dit nog op de kassa. Deze kaart gaat daarna vanzelf weg.' : TIK[r.reden] } : { ok: 'De kaart is weg. Aan de winkel is niets veranderd.' };
    });
}

/** Kaartjes, siteteksten en foto's van een levering die al op het schap staat, om te bekijken en te printen. */
export async function schapstukken(invoer: unknown): Promise<{ data: Schapstuk[] } | { fout: string }> {
    return tik(z.object({ dossierId: z.uuid() }), invoer, async (s, v) => ({ data: await leesStukken(createServiceSupabase(), s.orgId, v.dossierId) }));
}
