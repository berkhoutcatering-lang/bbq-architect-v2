/**
 * Het paspoort op de server: aanmaken, een agent laten draaien, jouw klik
 * opslaan en naar de winkel zetten. Werkt met de service-role client
 * (product_paspoort heeft geen policies); de route controleert eerst wie je bent.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { zoekProduct, type PlanRegel } from '@/lib/kantoor/drankketen';
import {
    CIJFER_SYSTEEM, COMBINATIE_SYSTEEM, FEITEN_SYSTEEM, SMAAK_SYSTEEM,
    cijferKanNiet, cijferVraag, combinatieKanNiet, combinatieVraag, eigenVlees, feitenVraag,
    keurCijfer, keurCombinatie, keurFeiten, keurSmaak, smaakKanNiet, smaakVraag,
    type AgentNaam, type FeitenInvoer, type Uitkomst,
} from './agents';
import { vraagClaude } from './claude';
import { leegPaspoort, magAgentSchrijven, naarWinkel, zetVakje, type Bron, type Vakjes, type WinkelWijziging } from './vakjes';

export interface PaspoortRij {
    id: string;
    organization_id: string;
    product_id: string;
    vakjes: Vakjes;
    stap: string;
    updated_at: string;
}

interface ProductRij {
    id: string;
    naam: string;
    type: string;
    kenmerken: Record<string, unknown> | null;
    alcohol_pct: number | string | null;
    lekker_bij: string | null;
    allergenen: string[] | null;
    winkelprijs_incl_cents: number | null;
    inkoop_excl_cents: number | null;
}

const PRODUCT_KOLOMMEN = 'id, naam, type, kenmerken, alcohol_pct, lekker_bij, allergenen, winkelprijs_incl_cents, inkoop_excl_cents';

export async function leesProduct(sb: SupabaseClient, orgId: string, productId: string): Promise<ProductRij> {
    const { data, error } = await sb.from('winkel_producten').select(PRODUCT_KOLOMMEN).eq('id', productId).eq('organization_id', orgId).maybeSingle();
    if (error) throw new Error(`product lezen: ${error.message}`);
    if (!data) throw new Error('product niet gevonden');
    return data as ProductRij;
}

/** "Berghoeve · Woeste Groond" → brouwerij Berghoeve, naam Woeste Groond. */
export function splitsNaam(p: Pick<ProductRij, 'naam' | 'kenmerken'>): { brouwerij: string | null; naam: string } {
    const k = (p.kenmerken ?? {}) as { brouwerij?: unknown };
    const delen = p.naam.split('·').map((s) => s.trim());
    const brouwerij = typeof k.brouwerij === 'string' && k.brouwerij ? k.brouwerij : delen.length > 1 ? delen[0] : null;
    return { brouwerij, naam: delen.length > 1 ? delen.slice(1).join(' · ') : p.naam };
}

/**
 * Nieuw paspoort: alles leeg, behalve wat code al zeker weet uit de winkel
 * (naam, brouwerij, verpakking) als concept. Allergenen die al in de winkel
 * staan zijn van jou (nooit van AI): die komen als concept van jou, ter bevestiging.
 */
export function beginVakjes(p: ProductRij): Vakjes {
    let v = leegPaspoort();
    const { brouwerij } = splitsNaam(p);
    v = zetVakje(v, 'naam', { status: 'concept', waarde: p.naam, door: 'code', melding: 'uit de winkel' });
    if (brouwerij) v = zetVakje(v, 'brouwerij', { status: 'concept', waarde: brouwerij, door: 'code', melding: 'uit de winkel' });
    const verpakking = (p.kenmerken as { verpakking?: { soort?: string; cl?: number } } | null)?.verpakking;
    if (verpakking?.soort) v = zetVakje(v, 'verpakking', { status: 'concept', waarde: verpakking.soort, door: 'code', melding: 'uit de winkel' });
    if (p.allergenen) v = zetVakje(v, 'allergenen', { status: 'concept', waarde: p.allergenen, door: 'jij', melding: 'staat al in de winkel: klopt het nog?' });
    return v;
}

export async function haalOfMaakPaspoort(sb: SupabaseClient, orgId: string, productId: string): Promise<PaspoortRij> {
    const { data, error } = await sb.from('product_paspoort').select('*').eq('product_id', productId).eq('organization_id', orgId).maybeSingle();
    if (error) throw new Error(`paspoort lezen: ${error.message}`);
    if (data) return data as PaspoortRij;
    const product = await leesProduct(sb, orgId, productId);
    const { data: nieuw, error: e2 } = await sb
        .from('product_paspoort')
        .insert({ organization_id: orgId, product_id: productId, vakjes: beginVakjes(product) })
        .select('*')
        .single();
    if (e2) throw new Error(`paspoort maken: ${e2.message}`);
    return nieuw as PaspoortRij;
}

async function bewaar(sb: SupabaseClient, rij: PaspoortRij, vakjes: Vakjes): Promise<PaspoortRij> {
    const { data, error } = await sb.from('product_paspoort').update({ vakjes }).eq('id', rij.id).select('*').single();
    if (error) throw new Error(`paspoort opslaan: ${error.message}`);
    return data as PaspoortRij;
}

/** Een uitkomst van een agent in het paspoort: alleen waar hij mag, door 'claude'. */
export function pasToe(vakjes: Vakjes, uitkomst: Uitkomst, nu = new Date()): { vakjes: Vakjes; overgeslagen: string[] } {
    let v = vakjes;
    const overgeslagen: string[] = [];
    for (const [key, u] of Object.entries(uitkomst)) {
        if (!magAgentSchrijven(v, key)) { overgeslagen.push(key); continue; }
        v = zetVakje(v, key, { ...u, door: 'claude' }, nu);
    }
    return { vakjes: v, overgeslagen };
}

/** Hints uit de laatste drankfacturen (kantoor_ketens): alcohol, stijl en cl zoals op de factuur. */
async function factuurHint(sb: SupabaseClient, orgId: string, p: ProductRij): Promise<FeitenInvoer['hint']> {
    const { data } = await sb.from('kantoor_ketens').select('plan').eq('organization_id', orgId).eq('soort', 'drank').order('created_at', { ascending: false }).limit(30);
    for (const k of data ?? []) {
        const regels = ((k.plan as { regels?: PlanRegel[] })?.regels ?? []).filter((r) => r.actie !== 'overslaan');
        for (const r of regels) {
            if (r.productId === p.id || zoekProduct(r.regel.naam, [{ id: p.id, naam: p.naam, type: p.type }])) {
                return { alcohol: r.regel.alcoholPct, stijl: r.regel.stijl, cl: r.regel.inhoudCl, bron: 'factuur' };
            }
        }
    }
    const k = (p.kenmerken ?? {}) as { stijl?: string; verpakking?: { cl?: number } };
    return { alcohol: null, stijl: k.stijl ?? null, cl: k.verpakking?.cl ?? null, bron: 'de winkel' };
}

/**
 * De site van een brouwer die een eerder paspoort al vond (een bron die door de keuring kwam).
 * Zo hoeft de Feitenzoeker die niet elke keer opnieuw te zoeken.
 */
export function siteUitPaspoorten(rijen: { vakjes: Vakjes }[], brouwerij: string): string | null {
    const s = brouwerij.toLowerCase().trim();
    for (const r of rijen) {
        if (String(r.vakjes?.brouwerij?.waarde ?? '').toLowerCase().trim() !== s) continue;
        for (const k of ['alcohol', 'stijl', 'inhoud_cl']) {
            const url = r.vakjes?.[k]?.bron?.url;
            if (url) {
                try { return new URL(url).origin; } catch { /* volgende */ }
            }
        }
    }
    return null;
}

async function bekendeSite(sb: SupabaseClient, orgId: string, brouwerij: string): Promise<string | null> {
    const { data } = await sb.from('product_paspoort').select('vakjes').eq('organization_id', orgId).order('updated_at', { ascending: false }).limit(300);
    return siteUitPaspoorten((data ?? []) as { vakjes: Vakjes }[], brouwerij);
}

const waarde = <T>(v: Vakjes, k: string): T | null => (v[k] && v[k].status !== 'leeg' ? (v[k].waarde as T) : null);

export interface AgentUitslag { paspoort: PaspoortRij; kostenCents: number; overgeslagen: string[]; nietGedraaid?: string }

/** Laat één agent draaien op één paspoort. */
export async function draaiAgent(
    sb: SupabaseClient,
    opties: { orgId: string; userId: string | null; productId: string; agent: AgentNaam },
): Promise<AgentUitslag> {
    const { orgId, userId, productId, agent } = opties;
    let rij = await haalOfMaakPaspoort(sb, orgId, productId);
    const p = await leesProduct(sb, orgId, productId);
    const v = rij.vakjes;
    const { naam, brouwerij } = splitsNaam(p);
    const claude = (systeem: string, vraag: string, internet = false) => vraagClaude({ agent, systeem, vraag, internet, orgId, userId, productId });

    let uitkomst: Uitkomst;
    let kosten = 0;
    let nietGedraaid: string | undefined;

    if (agent === 'feitenzoeker') {
        const invoer: FeitenInvoer = { naam, brouwerij, hint: await factuurHint(sb, orgId, p), brouwerSite: brouwerij ? await bekendeSite(sb, orgId, brouwerij) : null };
        const r = await claude(FEITEN_SYSTEEM, feitenVraag(invoer), true);
        kosten = r.kostenCents;
        uitkomst = keurFeiten(r.json, invoer, r.gezien);
    } else if (agent === 'smaakschrijver') {
        const extra = v.stijl?.extra as { brouwer_smaak?: string; brouwer_smaak_bron?: Bron } | null | undefined;
        const invoer = {
            naam: p.naam, stijl: waarde<string>(v, 'stijl'), alcohol: waarde<number>(v, 'alcohol'),
            brouwerSmaak: extra?.brouwer_smaak ?? null, brouwerBron: extra?.brouwer_smaak_bron ?? null,
            proefnotitie: waarde<string>(v, 'proefnotitie'),
        };
        nietGedraaid = smaakKanNiet(invoer) ?? undefined;
        if (nietGedraaid) uitkomst = { smaakprofiel: { status: 'leeg', melding: nietGedraaid }, smaaktekst: { status: 'leeg', melding: nietGedraaid } };
        else {
            const r = await claude(SMAAK_SYSTEEM, smaakVraag(invoer));
            kosten = r.kostenCents;
            uitkomst = keurSmaak(r.json, invoer);
        }
    } else if (agent === 'combinatiemaker') {
        const { data } = await sb.from('winkel_producten').select('id, naam, type').eq('organization_id', orgId).eq('actief', true).in('type', ['vleeswaar', 'worst']);
        const invoer = {
            naam: p.naam, stijl: waarde<string>(v, 'stijl'), palet: waarde<Record<string, number>>(v, 'smaakprofiel'),
            smaaktekst: waarde<string>(v, 'smaaktekst'), vlees: eigenVlees((data ?? []) as { id: string; naam: string; type: string }[]),
        };
        nietGedraaid = combinatieKanNiet(invoer) ?? undefined;
        if (nietGedraaid) uitkomst = { combinatie: { status: 'leeg', melding: nietGedraaid } };
        else {
            const r = await claude(COMBINATIE_SYSTEEM, combinatieVraag(invoer));
            kosten = r.kostenCents;
            uitkomst = keurCombinatie(r.json, invoer);
        }
    } else {
        const invoer = {
            naam: p.naam, stijl: waarde<string>(v, 'stijl'), palet: waarde<Record<string, number>>(v, 'smaakprofiel'),
            smaaktekst: waarde<string>(v, 'smaaktekst'), proefnotitie: waarde<string>(v, 'proefnotitie'),
            verkoopprijsCents: p.winkelprijs_incl_cents, verkocht28d: await verkocht28d(sb, orgId, productId),
            andereCijfers: await andereCijfers(sb, orgId, productId),
        };
        nietGedraaid = cijferKanNiet(invoer) ?? undefined;
        if (nietGedraaid) uitkomst = { cijfervoorstel: { status: 'leeg', melding: nietGedraaid } };
        else {
            const r = await claude(CIJFER_SYSTEEM, cijferVraag(invoer));
            kosten = r.kostenCents;
            uitkomst = keurCijfer(r.json);
        }
    }

    const { vakjes, overgeslagen } = pasToe(v, uitkomst);
    rij = await bewaar(sb, rij, vakjes);
    return { paspoort: rij, kostenCents: kosten, overgeslagen, nietGedraaid };
}

async function verkocht28d(sb: SupabaseClient, orgId: string, productId: string): Promise<number | null> {
    const vanaf = new Date(Date.now() - 28 * 86_400_000).toISOString();
    const { data, error } = await sb
        .from('toonbank_bon_regels')
        .select('aantal, toonbank_bonnen!inner(status, organization_id, created_at)')
        .eq('product_id', productId)
        .eq('toonbank_bonnen.organization_id', orgId)
        .eq('toonbank_bonnen.status', 'afgerond')
        .gte('toonbank_bonnen.created_at', vanaf);
    if (error) return null;
    return (data ?? []).reduce((s, r) => s + Number((r as { aantal: unknown }).aantal ?? 0), 0);
}

async function andereCijfers(sb: SupabaseClient, orgId: string, productId: string): Promise<{ naam: string; cijfer: number }[]> {
    const { data } = await sb.from('product_paspoort').select('product_id, vakjes, winkel_producten(naam)').eq('organization_id', orgId).neq('product_id', productId).limit(200);
    return (data ?? []).flatMap((r) => {
        const c = (r.vakjes as Vakjes)?.hb_cijfer;
        const naam = (r as unknown as { winkel_producten?: { naam?: string } }).winkel_producten?.naam;
        return c?.status === 'klaar' && typeof c.waarde === 'number' && naam ? [{ naam, cijfer: c.waarde }] : [];
    }).slice(0, 40);
}

/** Jouw klik: een vakje zelf invullen, goedkeuren of leegmaken. */
export async function zetDoorJou(sb: SupabaseClient, orgId: string, productId: string, vakjes: Vakjes): Promise<PaspoortRij> {
    const rij = await haalOfMaakPaspoort(sb, orgId, productId);
    return bewaar(sb, rij, vakjes);
}

/** Naar de winkel: alleen klare vakjes, alleen wat anders is. Eerst kijken (proef), dan pas schrijven. */
export async function naarDeWinkel(sb: SupabaseClient, orgId: string, productId: string, schrijf: boolean): Promise<WinkelWijziging[]> {
    const rij = await haalOfMaakPaspoort(sb, orgId, productId);
    const p = await leesProduct(sb, orgId, productId);
    const { update, wijzigingen } = naarWinkel(rij.vakjes, { alcohol_pct: p.alcohol_pct, lekker_bij: p.lekker_bij, kenmerken: p.kenmerken ?? {}, allergenen: p.allergenen });
    if (schrijf && wijzigingen.length > 0) {
        const { error } = await sb.from('winkel_producten').update(update).eq('id', productId).eq('organization_id', orgId);
        if (error) throw new Error(`winkel bijwerken: ${error.message}`);
    }
    return wijzigingen;
}
