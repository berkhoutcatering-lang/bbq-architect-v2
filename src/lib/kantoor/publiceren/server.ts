/**
 * Publiceren: van een bier op de kassa naar een bier op de site. Eén keer per dag, na de leveringen.
 *
 * Schakelaar 'publiceren' (kantoor_kettingsoorten):
 *  - schaduw: alleen keuren. Er verandert niets aan een product, de kassa of de site, en het kost geen AI.
 *  - echt: zoekt prijs, tekst, smaak en foto, vult alleen lege vakken, en zet het bier op de site als elke controle goed is.
 *
 * Doet mee: elk actief bier met pagina_status 'concept'. Zette Mathijs het zelf van de site, dan staat er een merk 'uit'
 * bij en blijft het kantoor eraf. Een product op 'geen' raakt het kantoor nooit aan.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { checkAiCostCapServer, logAiUsageServer } from '@/lib/aiUsageServer';
import { estimateAiCostCents } from '@/lib/aiCost';
import { seinWebsite } from '@/lib/winkel/catalogus';
import { bierKenmerkenSchema } from '@/lib/winkel/productsoorten';
import { controleerTekst, siteUrl } from '@/lib/winkel/tekstcontrole';
import { sleutel } from '../drankketen';
import { zoekMarktprijs } from '../ontvangst/marktprijszoeker';
import { eigenVlees } from '../paspoort/agents';
import { vraagClaude } from '../paspoort/claude';
import { splitsNaam } from '../paspoort/server';
import { laadModi, modusVan, type Modus } from '../schaduw';
import { KEURMEESTER_MODEL } from '../studio/keten/keurmeester';
import { bewaarFoto, ETIKET, maakFoto, zoekFoto, type Etiketrij } from './foto';
import { KENNER_SYSTEEM, kennerVraag, keurKenner } from './feiten';
import { DAGEN_PRIJS, dagTerug, type Prijsbron } from './markt';
import { keur, magOpSite, watWacht, type Controle, type Keurartikel, type Keurproduct } from './keuring';

/** Hooguit zoveel AI per maand voor deze ketting. */
const MAAND_CENT = 1000;
/** Per ronde: zoveel bieren opzoeken en zoveel prijzen zoeken. De rest komt morgen. */
const MAX_BIEREN = 4, MAX_PRIJZEN = 6, MAX_POGINGEN = 2;
/** Zo lang is het stil na "doe ik". */
const DAGEN_STIL = 7;

const PRODUCT = 'id, naam, type, slug, kenmerken, alcohol, alcohol_pct, allergenen, ingredienten, lekker_bij, foto, btw_pct, statiegeld_cents, inkoop_excl_cents, winkelprijs_incl_cents, actief, ean, goedgekeurd, pagina_status, updated_at';
interface Rij extends Keurproduct { ean: string | null; goedgekeurd: Record<string, { door?: string; op?: string } | undefined> | null; pagina_status: string; updated_at: string }
interface Artikel extends Keurartikel { toonbank_favoriet: boolean; publiek: boolean }
interface Keurrij { product_id: string; controle: string; reden: string; pogingen: number }
interface Stand { bieren: Rij[]; namen: { id: string; naam: string; actief: boolean }[]; artikel: Map<string, Artikel>; etiket: Map<string, Etiketrij>; markt: Prijsbron[]; gekeurd: Keurrij[]; eten: string[] }

export interface Publiceeruitslag { stand: Modus; gekeurd: number; opgezocht: number; prijzen: number; live: string[]; wacht: number; sein: string | null; fouten: string[] }

const eis = <T>(r: { data: unknown; error: { message: string } | null }, wat: string): T => { if (r.error) throw new Error(`${wat}: ${r.error.message}`); return (r.data ?? []) as T; };

async function laad(sb: SupabaseClient, orgId: string, nu: Date): Promise<Stand> {
    const [bieren, namen, vlees] = await Promise.all([
        sb.from('winkel_producten').select(PRODUCT).eq('organization_id', orgId).eq('type', 'bier').eq('actief', true).eq('pagina_status', 'concept').order('created_at', { ascending: false }).limit(200),
        sb.from('winkel_producten').select('id, naam, actief').eq('organization_id', orgId).eq('type', 'bier').limit(1000),
        sb.from('winkel_producten').select('id, naam, type').eq('organization_id', orgId).eq('actief', true).in('type', ['vleeswaar', 'worst']).limit(500),
    ]);
    const lijst = eis<Rij[]>(bieren, 'bieren lezen').filter((b) => !b.goedgekeurd?.uit?.op), ids = lijst.map((b) => b.id);
    const leeg = { data: [], error: null };
    const [slots, etiketten, prijzen, keuringen] = await Promise.all(ids.length ? [
        sb.from('winkel_artikel_slots').select('standaard_product_id, hoeveelheid, per, artikel:winkel_artikelen!inner(id, slug, prijs_cents, btw_pct, alcohol, actief, publiek, kanalen, toonbank_favoriet, verkoop_per)').eq('organization_id', orgId).in('standaard_product_id', ids).limit(1000),
        sb.from('studio_etiketten').select(ETIKET).eq('organization_id', orgId).in('product_id', ids),
        sb.from('winkel_prijsbronnen').select('bier, winkel, prijs_cents, gezien_op').eq('organization_id', orgId).gte('gezien_op', dagTerug(nu, DAGEN_PRIJS).slice(0, 10)).limit(1000),
        sb.from('kantoor_keuringen').select('product_id, controle, reden, pogingen').eq('organization_id', orgId).in('product_id', ids).in('controle', ['opzoeken', 'foto_zoeken']),
    ] : [leeg, leeg, leeg, leeg]);
    /* Het losse artikel: precies één stuk van dit product, liefst met hetzelfde adres. Een pakket waar het bier in zit telt niet. */
    const artikel = new Map<string, Artikel>();
    for (const s of eis<{ standaard_product_id: string; hoeveelheid: unknown; per: string; artikel: Artikel }[]>(slots, 'artikelen lezen')) {
        const b = lijst.find((x) => x.id === s.standaard_product_id);
        if (Number(s.hoeveelheid) === 1 && s.per === 'stuk' && b && (s.artikel.slug === b.slug || !artikel.has(b.id))) artikel.set(b.id, s.artikel);
    }
    return {
        bieren: lijst, namen: eis(namen, 'namen lezen'), artikel, etiket: new Map(eis<Etiketrij[]>(etiketten, 'etiketten lezen').map((e) => [e.product_id, e])),
        markt: eis(prijzen, 'prijzen lezen'), gekeurd: eis(keuringen, 'keuringen lezen'), eten: eigenVlees(eis(vlees, 'vlees lezen')).map((v) => v.naam),
    };
}

const controles = (s: Stand, b: Rij): Controle[] => keur({
    product: b, artikel: s.artikel.get(b.id) ?? null, anderen: s.namen, etiket: s.etiket.get(b.id) ?? null,
    markt: s.markt.filter((m) => m.bier === sleutel(b.naam)),
});

/** null = mag. */
async function geenGeld(sb: SupabaseClient, orgId: string, nu: Date): Promise<string | null> {
    if (!process.env.ANTHROPIC_API_KEY) return 'geen sleutel voor de AI';
    if (!(await checkAiCostCapServer(orgId)).allowed) return 'het AI-budget van deze maand is op';
    const r = eis<{ cost_eur_cents: number | null }[]>(await sb.from('ai_usage').select('cost_eur_cents').eq('organization_id', orgId).eq('metadata->>ketting', 'publiceren').gte('created_at', `${nu.toISOString().slice(0, 7)}-01T00:00:00Z`).limit(1000), 'kosten lezen');
    return r.reduce((t, x) => t + Number(x.cost_eur_cents ?? 0), 0) >= MAAND_CENT ? 'het AI-geld voor nieuwe bieren is deze maand op' : null;
}

/** Een wijziging bij het product, alleen als er intussen niemand anders aan zat. */
async function zet(sb: SupabaseClient, orgId: string, b: Rij, w: Record<string, unknown>): Promise<Rij | null> {
    const r = eis<Rij[]>(await sb.from('winkel_producten').update(w).eq('id', b.id).eq('organization_id', orgId).eq('pagina_status', 'concept').eq('updated_at', b.updated_at).select(PRODUCT), 'product bijwerken');
    return r[0] ?? null;
}
const telPoging = async (sb: SupabaseClient, orgId: string, s: Stand, b: Rij, controle: 'opzoeken' | 'foto_zoeken', goed: boolean, reden: string) =>
    eis(await sb.from('kantoor_keuringen').upsert({ organization_id: orgId, product_id: b.id, controle, goed, houdt_tegen: 'niets', reden: reden.slice(0, 900), pogingen: pogingen(s, b, controle) + 1, gekeurd_op: new Date().toISOString() }, { onConflict: 'product_id,controle' }).select('product_id'), 'keuring bewaren');
const pogingen = (s: Stand, b: Rij, controle: string) => s.gekeurd.find((k) => k.product_id === b.id && k.controle === controle)?.pogingen ?? 0;

/* ---------- Opzoeken ---------- */

async function zoekPrijs(sb: SupabaseClient, orgId: string, naam: string, inhoudCl: number | null, productId: string | null): Promise<void> {
    const { brouwerij, naam: kaal } = splitsNaam({ naam, kenmerken: {} });
    const m = await zoekMarktprijs({ naam: kaal, brouwer: brouwerij, inhoudCl, orgId, userId: null, productId, ketting: 'publiceren' });
    if (m.prijzen.length) eis(await sb.from('winkel_prijsbronnen').upsert(m.prijzen.map((p) => ({ organization_id: orgId, bier: sleutel(naam), winkel: p.winkel.slice(0, 80), url: p.url.slice(0, 500), prijs_cents: p.prijsInclCents, inhoud_cl: p.inhoudCl })), { onConflict: 'organization_id,bier,url,gezien_op', ignoreDuplicates: true }).select('id'), 'prijzen bewaren');
}

/** Tekst, smaak en gegevens: vult alleen wat leeg is. */
async function vulTekst(sb: SupabaseClient, orgId: string, s: Stand, b: Rij): Promise<Rij> {
    const k = (b.kenmerken ?? {}) as { stijl?: string; verpakking?: { soort: 'fles' | 'blik'; cl: number } | null; proefkaart?: unknown };
    const { naam, brouwerij } = splitsNaam(b);
    const i = { naam, brouwerij, alcoholPct: b.alcohol_pct === null ? null : Number(b.alcohol_pct), inhoudCl: k.verpakking?.cl ?? null, verpakking: k.verpakking?.soort ?? null, eten: s.eten };
    const r = await vraagClaude({ agent: 'bierkenner', systeem: KENNER_SYSTEEM, vraag: kennerVraag(i), internet: true, orgId, userId: null, productId: b.id, ketting: 'publiceren' });
    const u = keurKenner(r.json, i, r.gezien);
    const hulp = [u.allergenen && `allergenen: "${u.allergenen.tekst}" (${u.allergenen.url})`, u.ingredienten && `ingrediënten: "${u.ingredienten.tekst}" (${u.ingredienten.url})`].filter(Boolean).join(' · ');
    await telPoging(sb, orgId, s, b, 'opzoeken', u.goed, [...u.fouten, hulp && `online staat ${hulp}`].filter(Boolean).join('; '));
    if (!u.goed) return b;
    const kenmerken = { ...b.kenmerken, brouwerij: brouwerij ?? u.brouwerij, stijl: k.stijl || u.stijl, verpakking: k.verpakking ?? null, proefkaart: k.proefkaart ?? u.kaart };
    if (!bierKenmerkenSchema.safeParse(kenmerken).success) return b;
    return await zet(sb, orgId, b, { kenmerken, ...(b.lekker_bij || !u.lekkerBij ? {} : { lekker_bij: u.lekkerBij }) }) ?? b;
}

async function vulFoto(sb: SupabaseClient, orgId: string, s: Stand, b: Rij, magZoeken: boolean): Promise<Rij> {
    let e = s.etiket.get(b.id), png: Buffer;
    if (e?.stand === 'goedgekeurd') png = await maakFoto(sb, orgId, e);
    else {
        const v = (b.kenmerken as { verpakking?: { soort: 'fles' | 'blik'; cl: number } | null } | null)?.verpakking, { naam, brouwerij } = splitsNaam(b);
        if (!magZoeken || e || !v || !brouwerij || pogingen(s, b, 'foto_zoeken') >= MAX_POGINGEN) return b;
        const z = await zoekFoto(sb, orgId, b.id, { naam, brouwerij, inhoudCl: v.cl, alcoholPct: b.alcohol_pct === null ? null : Number(b.alcohol_pct), verpakking: v.soort });
        await logAiUsageServer({ organization_id: orgId, action_type: 'other', model: KEURMEESTER_MODEL, tokens_input: z.tokens.in, tokens_output: z.tokens.uit, cost_eur_cents: estimateAiCostCents({ model: KEURMEESTER_MODEL, tokens_input: z.tokens.in, tokens_output: z.tokens.uit }) + 1, metadata: { feature: 'kantoor_foto', ketting: 'publiceren', product_id: b.id } });
        await telPoging(sb, orgId, s, b, 'foto_zoeken', z.gevonden, z.gevonden === false ? z.reden : '');
        if (z.gevonden === false) return b;
        [e] = eis<Etiketrij[]>(await sb.from('studio_etiketten').insert({ organization_id: orgId, product_id: b.id, ...z.rij }).select(ETIKET), 'etiket bewaren');
        s.etiket.set(b.id, e); png = z.foto;
    }
    return await zet(sb, orgId, b, { foto: await bewaarFoto(sb, orgId, b, png, Date.now()) }) ?? b;
}

/** De site zoekt de prijs op het adres. Heet het artikel op de kassa anders en was het nog niet openbaar, dan krijgt het het adres van het product. */
async function zetAdres(sb: SupabaseClient, orgId: string, s: Stand, b: Rij): Promise<void> {
    const a = s.artikel.get(b.id);
    if (!a || !b.slug || a.slug === b.slug || a.publiek) return;
    const { error } = await sb.from('winkel_artikelen').update({ slug: b.slug }).eq('id', a.id).eq('organization_id', orgId).eq('publiek', false);
    /* 23505: dat adres is al van een ander artikel. Dan blijft de controle 'adres' rood. */
    if (error && error.code !== '23505') throw new Error(`adres zetten: ${error.message}`);
}

/** Zonder barcode moet het bier met een tik te vinden zijn; met barcode haalt het kantoor zijn eigen ster er weer af. */
async function zetFavoriet(sb: SupabaseClient, orgId: string, s: Stand, b: Rij): Promise<Rij> {
    const a = s.artikel.get(b.id), eigen = b.goedgekeurd?.favoriet?.door === 'kantoor';
    const aan = Boolean(a && !b.ean && b.foto && !a.toonbank_favoriet && !b.goedgekeurd?.favoriet), af = Boolean(a?.toonbank_favoriet && b.ean && eigen);
    if (!a || (!aan && !af)) return b;
    eis(await sb.from('winkel_artikelen').update({ toonbank_favoriet: aan }).eq('id', a.id).eq('organization_id', orgId).select('id'), 'favoriet zetten');
    a.toonbank_favoriet = aan;
    return await zet(sb, orgId, b, { goedgekeurd: { ...b.goedgekeurd, favoriet: { door: 'kantoor', op: new Date().toISOString() } } }) ?? b;
}

/** Nieuwe bieren op een levering die nog niet geboekt is: nu al de winkelprijs zoeken, dan staat hij straks in het voorstel. */
async function nieuweNamen(sb: SupabaseClient, orgId: string): Promise<string[]> {
    const r = eis<{ bron_naam: string; concept: { nieuw?: boolean; type?: string } | null }[]>(await sb.from('voorraad_invoer_regels')
        .select('bron_naam, concept, invoer:voorraad_invoer!inner(status, dossier_id)').eq('organization_id', orgId).is('winkel_product_id', null).eq('overslaan', false)
        .neq('invoer.status', 'geboekt').not('invoer.dossier_id', 'is', null).limit(200), 'nieuwe bieren lezen');
    return [...new Set(r.filter((x) => x.concept?.nieuw === true && x.concept.type === 'bier').map((x) => x.bron_naam))];
}

/* ---------- De ronde ---------- */

export interface Hulp { tijdOp: () => boolean; nu?: Date; sein?: typeof seinWebsite; tekst?: typeof controleerTekst }

async function perBedrijf(sb: SupabaseClient, orgId: string, stand: Modus, h: Hulp, uit: Publiceeruitslag): Promise<void> {
    const nu = h.nu ?? new Date(), s = await laad(sb, orgId, nu);
    const probeer = async (wat: string, doe: () => Promise<void>) => { try { await doe(); } catch (e) { uit.fouten.push(`${wat}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 200)); } };

    if (stand === 'echt') {
        const dicht = await geenGeld(sb, orgId, nu);
        if (dicht) uit.fouten.push(dicht);
        const heeftPrijs = (naam: string) => s.markt.some((m) => m.bier === sleutel(naam));
        const prijsloos = dicht ? [] : [...(await nieuweNamen(sb, orgId)).map((naam) => ({ naam, cl: null, id: null })), ...s.bieren.map((b) => ({ naam: b.naam, cl: (b.kenmerken as { verpakking?: { cl?: number } | null } | null)?.verpakking?.cl ?? null, id: b.id }))].filter((x) => !heeftPrijs(x.naam)).slice(0, MAX_PRIJZEN);
        await Promise.all(prijsloos.map((x) => probeer(`prijs ${x.naam}`, async () => { if (!h.tijdOp()) { await zoekPrijs(sb, orgId, x.naam, x.cl, x.id); uit.prijzen++; } })));

        let gezocht = 0;
        for (let n = 0; n < s.bieren.length && !h.tijdOp(); n++) await probeer(s.bieren[n].naam, async () => {
            let b = s.bieren[n];
            const mistTekst = keur({ product: b, artikel: null, anderen: [], etiket: null, markt: [] }).some((c) => !c.goed && ['gegevens', 'proefkaart'].includes(c.controle));
            const zoeken = !dicht && gezocht < MAX_BIEREN && (mistTekst && pogingen(s, b, 'opzoeken') < MAX_POGINGEN || !b.foto && !s.etiket.has(b.id) && pogingen(s, b, 'foto_zoeken') < MAX_POGINGEN);
            if (zoeken) { gezocht++; uit.opgezocht++; }
            if (zoeken && mistTekst && pogingen(s, b, 'opzoeken') < MAX_POGINGEN) b = s.bieren[n] = await vulTekst(sb, orgId, s, b);
            if (!b.foto) b = s.bieren[n] = await vulFoto(sb, orgId, s, b, zoeken);
            await zetAdres(sb, orgId, s, b);
            s.bieren[n] = await zetFavoriet(sb, orgId, s, b);
        });
    }

    /* Keuren wat er nu staat, en pas als alles goed is op de site. */
    const vers = stand === 'echt' ? await laad(sb, orgId, nu) : s, site = stand === 'echt' ? await siteUrl(orgId) : null;
    const wacht: { naam: string; controles: Controle[] }[] = [];
    for (const b of vers.bieren) await probeer(b.naam, async () => {
        const c = controles(vers, b), k = (b.kenmerken as { proefkaart?: { smaak: string; brouwerij: string; oorsprong: string } | null } | null)?.proefkaart;
        if (stand === 'echt' && magOpSite(c) && k) {
            /* Weet de site zijn woordregels nu niet, dan wachten we een dag. */
            const t = await (h.tekst ?? controleerTekst)(site, { naam: b.naam, smaak: k.smaak, brouwerij: k.brouwerij, oorsprong: k.oorsprong, ...(b.lekker_bij ? { lekkerBij: b.lekker_bij } : {}) });
            if (t.status !== 'goed') c.push({ controle: 'woordregels', goed: false, houdt_tegen: 'site', reden: t.status === 'fout' ? `woorden die niet op de site mogen: ${t.fouten.map((f) => f.woord).join(', ')}` : 'de site was niet te bereiken' });
        }
        eis(await sb.from('kantoor_keuringen').upsert(c.map((x) => ({ organization_id: orgId, product_id: b.id, ...x, gekeurd_op: nu.toISOString() })), { onConflict: 'product_id,controle' }).select('product_id'), 'keuring bewaren');
        uit.gekeurd++;
        if (stand === 'echt' && magOpSite(c)) {
            const gezet = await zet(sb, orgId, b, { pagina_status: 'live', goedgekeurd: { ...b.goedgekeurd, proefkaart: b.goedgekeurd?.proefkaart ?? { door: 'kantoor', op: nu.toISOString() } } });
            if (gezet) { uit.live.push(b.naam); return; }
        }
        wacht.push({ naam: b.naam, controles: c });
    });
    uit.wacht += wacht.length;
    await zetOpLijst(sb, orgId, stand, watWacht(wacht), nu);
}

/** Eén regel op de ochtendlijst voor alle bieren samen. Zei Mathijs "doe ik", dan is het een week stil, tenzij er iets bij komt. */
async function zetOpLijst(sb: SupabaseClient, orgId: string, stand: Modus, w: ReturnType<typeof watWacht>, nu: Date): Promise<void> {
    const sleutels = { soort: 'publiceren', bron_type: 'winkel', bron_id: orgId };
    const oud = eis<{ id: string; status: string; titel: string | null; modus: string; updated_at: string }[]>(await sb.from('kantoor_ketens').select('id, status, titel, modus, updated_at').eq('organization_id', orgId).match(sleutels).limit(1), 'lijstregel lezen')[0];
    if (!w) { if (oud?.status === 'wacht_op_jou') eis(await sb.from('kantoor_ketens').update({ status: 'klaar', updated_at: nu.toISOString() }).eq('id', oud.id).select('id'), 'lijstregel sluiten'); return; }
    if (oud && oud.titel === w.vraag && oud.modus === stand && (oud.status === 'wacht_op_jou' || oud.status === 'afgewezen' || oud.updated_at > dagTerug(nu, DAGEN_STIL))) return;
    eis(await sb.from('kantoor_ketens').upsert({ organization_id: orgId, ...sleutels, titel: w.vraag, status: 'wacht_op_jou', modus: stand, plan: { regels: w.regels }, updated_at: nu.toISOString() }, { onConflict: 'soort,bron_type,bron_id' }).select('id'), 'lijstregel zetten');
}

export async function draaiPubliceren(sb: SupabaseClient, h: Hulp): Promise<Publiceeruitslag> {
    const stand = modusVan(await laadModi(sb), 'publiceren');
    const uit: Publiceeruitslag = { stand, gekeurd: 0, opgezocht: 0, prijzen: 0, live: [], wacht: 0, sein: null, fouten: [] };
    const [bieren, leveringen] = await Promise.all([
        sb.from('winkel_producten').select('organization_id').eq('type', 'bier').eq('pagina_status', 'concept').limit(1000),
        sb.from('voorraad_invoer').select('organization_id').neq('status', 'geboekt').not('dossier_id', 'is', null).limit(1000),
    ]);
    for (const orgId of new Set([...eis<{ organization_id: string }[]>(bieren, 'bedrijven lezen'), ...eis<{ organization_id: string }[]>(leveringen, 'leveringen lezen')].map((r) => r.organization_id))) {
        try { await perBedrijf(sb, orgId, stand, h, uit); } catch (e) { uit.fouten.push(e instanceof Error ? e.message : String(e)); }
    }
    if (uit.live.length) uit.sein = await (h.sein ?? seinWebsite)();
    return uit;
}
