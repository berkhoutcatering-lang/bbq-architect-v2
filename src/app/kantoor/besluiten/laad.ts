/** Wat er op de besluitenlijst staat: gelezen facturen en open besluiten. Lezen met de server-verbinding, altijd binnen één organisatie. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { bundel, stelLijstSamen, type Lijstvoorstel } from '@/lib/kantoor/dossier/besluit';
import { maakKaarten, zonderCode, type DossierRij, type Factuurkaart, type KetenRij } from '@/lib/kantoor/dossier/kaart';
import { andereNummers, eenKeerVragen, voorstelLeverancier } from '@/lib/kantoor/dossier/herken';
import { leesBesluiten } from '@/lib/kantoor/dossier/opslag';
import { keurNummers } from '@/lib/kantoor/leverancier';
import { ALLEEN_GEKEKEN } from '@/lib/kantoor/dossier/boeken';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';
import { laadLeveringstand } from '@/lib/kantoor/schaduw';

export type Nummers = Factuurkaart['nummers'];
export interface Kaart extends Factuurkaart {
    /** Wat er bij een dubbel-vraag te kiezen is. */
    keuzes: { dossier: string; vraag: string; /** Gaat de vraag over dezelfde factuur, en niet over een levering waar hij bij hoort? */ zelfdeFactuur: boolean }[];
    /** Staat op de factuur en is bij deze leverancier nog leeg. */
    nieuweNummers: Nummers | null;
    /** Staat op het papier en in de lijst, maar nog zonder nummers: klaargezet, niet gekoppeld. */
    voorstel: number | null;
    /** De levering op het uitpakscherm. */
    telling: string | null;
    /** geteld: alles is geteld, maar er is nog niet geboekt. */
    tellingStand: 'open' | 'geteld' | 'geboekt' | null;
    /** Klaargezet toen het kantoor alleen meekeek: die boekt het kantoor nooit, ook niet nu de schakelaar op echt staat. */
    alleenGekeken: boolean;
    /** Bij alleenGekeken: wat er sinds het klaarzetten zelf is ingevoerd en deze levering kan zijn. */
    zelfNa?: { id: string; tekst: string }[];
    /** Geteld en echt, maar nog niet geboekt: wat er nog moet gebeuren. */
    waarom: string[];
    /** Geteld en niet geboekt, en er ligt geen vraag over een verschil: dan is Mathijs aan zet. */
    afmaken: boolean;
}
export interface BesluitRegel { id: string; versie: number; vraag: string; waarschuwing: string | null; /** Meer geteld dan op de factuur, en de levering is echt: goedkeuren kan niet. */ teVeel?: boolean; /** Het aantal op de factuur vulde de eigenaar zelf in: in deze levering is het te verbeteren. */ zelfAantal?: string }
export interface DossierBesluiten { dossierId: string; titel: string; besluiten: BesluitRegel[]; ineens: Lijstvoorstel[] }
/** echt: leveringen staan op echt, dus een akkoord kan de voorraad veranderen. */
export interface Lijst { kaarten: Kaart[]; besluiten: DossierBesluiten[]; leveranciers: { id: number; naam: string }[]; echt: boolean }

function eis<T>(r: { data: unknown; error: { message: string } | null }, wat: string): T {
    if (r.error) throw new Error(`${wat}: ${r.error.message}`);
    return (r.data ?? []) as T;
}

type Lev = { id: number; naam: string; kvk: string | null; btw_nummer: string | null; iban: string | null; archived_at: string | null };
type Telregel = { afgetikt_at: string | null; overslaan: boolean | null; winkel_product_id?: string | null; gefactureerd_aantal?: number | null; nieuw?: unknown; volgorde?: number; zelf?: unknown };
type Telling = { created_at?: string; id: string; dossier_id: string; status: string; ketting_id?: string | null; kantoor_echt_periode?: string | null; voorraad_invoer_regels?: Telregel[] };
type Eigen = { kvk?: string | null; btw?: string | null; btw_nummer?: string | null; iban?: string | null } | null;

/** Wat er op de factuur staat, bij deze leverancier nog leeg is en bewaard mag worden: goed van vorm, niet van ons, niet van een ander. */
export function nieuweNummers(van: Nummers, l: Lev, alle: Lev[], eigen: Eigen): Nummers | null {
    if (l.archived_at) return null;
    const n = { kvk: l.kvk ? null : van.kvk, btw: l.btw_nummer ? null : van.btw, iban: l.iban ? null : van.iban };
    const fout = keurNummers(n, alle.filter((x) => x.id !== l.id).map((x) => ({ id: String(x.id), naam: x.naam, kvk: x.kvk, btw: x.btw_nummer, iban: x.iban })), [{ kvk: eigen?.kvk, btw: eigen?.btw, iban: eigen?.iban }, { btw: eigen?.btw_nummer }]);
    for (const k of ['kvk', 'btw', 'iban'] as const) if (fout[k]) n[k] = null;
    return n.kvk || n.btw || n.iban ? n : null;
}

export async function leesLeveranciers(sb: SupabaseClient, orgId: string): Promise<{ alle: Lev[]; eigen: Eigen }> {
    const [levs, eigen] = await Promise.all([
        sb.from('leveranciers').select('id, naam, kvk, btw_nummer, iban, archived_at').eq('organization_id', orgId).order('naam'),
        sb.from('settings').select('kvk, btw, btw_nummer, iban').eq('organization_id', orgId).limit(1).maybeSingle(),
    ]);
    if (eigen.error) throw new Error(`instellingen lezen: ${eigen.error.message}`);
    return { alle: eis<Lev[]>(levs, 'leveranciers lezen'), eigen: eigen.data as Eigen };
}

/** Alles is geteld en toch niet geboekt. Wat moet er dan nog? In de volgorde waarin het gedaan moet worden. */
function watNog(regels: Telregel[], verschil: boolean, vraag: boolean): string[] {
    const zonderAantal = regels.filter((r) => (r.gefactureerd_aantal ?? null) === null && r.winkel_product_id).length;
    const zonderProduct = regels.filter((r) => !r.winkel_product_id && r.nieuw !== true).length;
    const van = (n: number) => (n === 1 ? 'Bij 1 regel' : `Bij ${n} regels`);
    const nog = [
        ...(vraag ? ['Beantwoord eerst de vraag hierboven.'] : []),
        ...(zonderProduct ? [`${van(zonderProduct)} is nog geen product gekoppeld. Dat doe je in de levering.`] : []),
        ...(zonderAantal ? [`${van(zonderAantal)} is niet bekend hoeveel er op de factuur staan. Vul dat in de levering in.`] : []),
        ...(verschil ? ['Er ligt nog een vraag over een verschil. Beantwoord die eerst, bovenaan deze lijst.'] : []),
    ];
    return nog.length ? nog : ['Open de levering en tik op Klaar met tellen.'];
}

export async function laadLijst(sb: SupabaseClient, orgId: string): Promise<Lijst> {
    const [ketens, { alle, eigen }, open, { echt, boektZelf: mag }] = await Promise.all([
        sb.from('kantoor_ketens').select('id, titel, created_at, plan, modus').eq('organization_id', orgId).eq('soort', 'levering').eq('bron_type', 'kantoor_post').order('created_at', { ascending: false }).limit(500),
        leesLeveranciers(sb, orgId),
        leesBesluiten(sb, orgId),
        laadLeveringstand(sb),
    ]);
    const rijen = eis<(KetenRij & { modus?: string })[]>(ketens, 'facturen lezen');
    const besluiten = open.filter((b) => b.status === 'open');
    const ids = [...new Set([...rijen.map((k) => k.plan.dossier_id), ...besluiten.map((b) => b.dossierId)].filter((x): x is string => Boolean(x)))];
    /* In groepjes: honderden codes in één vraag wordt een te lang adres. */
    const groepen = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100));
    const dossiers = (await Promise.all(groepen.map(async (g) =>
        eis<(DossierRij & { factuurnummer: string | null; modus?: string })[]>(await sb.from('kantoor_dossiers').select('id, status, soort, vraag, leverancier_id, factuurnummer, hoort_bij, modus').eq('organization_id', orgId).in('id', g), 'dossiers lezen')))).flat();
    const tellingen = new Map((await Promise.all(groepen.map(async (g) =>
        eis<Telling[]>(await sb.from('voorraad_invoer').select('id, created_at, dossier_id, status, ketting_id, kantoor_echt_periode, voorraad_invoer_regels(volgorde, zelf:concept->aantal_door, afgetikt_at, overslaan, winkel_product_id, gefactureerd_aantal, nieuw:concept->nieuw)').eq('organization_id', orgId).neq('status', 'verworpen').in('dossier_id', g), 'leveringen lezen')))).flat().map((t) => [t.dossier_id, t]));
    const dossierOp = new Map(dossiers.map((d) => [d.id, d]));
    const ketenModus = new Map(rijen.map((r) => [r.id, r.modus]));
    /* Per levering, niet de schakelaar van nu. */
    const boektZelf = (t: Telling) => mag({ periode: t.kantoor_echt_periode, ketting: ketenModus.get(t.ketting_id ?? ''), dossier: dossierOp.get(t.dossier_id)?.modus });
    const teVeel = new Set(besluiten.filter((b) => {
        const g = b.gegevens as { geteld?: number; gefactureerd?: number | null } | null, t = tellingen.get(b.dossierId);
        return b.actie === 'verschil_akkoord' && Boolean(t && boektZelf(t)) && typeof g?.gefactureerd === 'number' && Number(g.geteld) > g.gefactureerd;
    }).map((b) => b.id));
    /* Klopt het zelf ingevulde factuuraantal niet, dan is hertellen de verkeerde kant op. */
    const zelfAantal = (b: { dossierId: string; gegevens?: unknown }) => {
        const t = tellingen.get(b.dossierId), regel = (b.gegevens as { regel?: number } | null)?.regel;
        return t?.voorraad_invoer_regels?.some((r) => r.zelf && regel !== undefined && r.volgorde === regel) ? t.id : undefined;
    };
    const metVerschil = new Set(besluiten.filter((b) => b.actie === 'verschil_akkoord').map((b) => b.dossierId));
    const planOp = new Map(rijen.map((r) => [r.id, r.plan]));
    const levOp = new Map(alle.map((l) => [l.id, l]));
    const kaarten = await Promise.all(maakKaarten(rijen, dossiers, new Map(alle.map((l) => [l.id, l.naam]))).map(async (k): Promise<Kaart> => {
        const l = levOp.get(dossierOp.get(k.dossierId ?? '')?.leverancier_id ?? -1);
        const telling = tellingen.get(k.dossierId ?? '');
        const teTellen = (telling?.voorraad_invoer_regels ?? []).filter((r) => !r.overslaan);
        const geteld = teTellen.length > 0 && teTellen.every((r) => r.afgetikt_at);
        /* Kwam de factuur in twee mails, dan hoort de telling bij één van de twee kaarten. */
        const loopt = Boolean(echt && telling?.status === 'concept' && telling.ketting_id === k.id), zelf = Boolean(telling && boektZelf(telling));
        const lees = async (f: string) => eis<{ dossier: string; vraag: string }[]>(await sb.rpc(f, { p_org: orgId, p_dossier: k.dossierId }), 'vragen lezen');
        /* Geteld, maar er is een ontvangst die erop lijkt: dan houdt het boeken dat tegen. Die vraag hoort hier te staan. */
        const boekvragen = k.vraag === null && loopt && (geteld || !zelf) ? await lees('kantoor_boekvragen') : [];
        const keuzes = k.vraag === 'dubbel' ? await lees('kantoor_dossier_vragen') : boekvragen;
        const zelfNa = loopt && !zelf && !boekvragen.length && k.vraag === null && l && telling?.created_at
            ? (eis<{ id: string; leverancier_id: number | null; factuurnummer: string | null; geboekt_at: string }[]>(await sb.from('voorraad_invoer').select('id, leverancier_id, factuurnummer, geboekt_at').eq('organization_id', orgId).is('dossier_id', null).eq('status', 'geboekt').gte('geboekt_at', telling.created_at).order('geboekt_at', { ascending: false }).limit(50), 'eigen ontvangsten lezen')).filter((i) => i.leverancier_id === null || i.leverancier_id === l.id).slice(0, 5)
            : [];
        const plan = planOp.get(k.id);
        const anders = k.vraag === 'leverancier' && Boolean(plan?.op_papier) && andereNummers(k.nummers, rijen.filter((r) => r.id !== k.id && r.plan.op_papier === plan?.op_papier).map((r) => ({ kvk: r.plan.lezing?.kop?.kvk ?? null, btw: r.plan.lezing?.kop?.btwNummer ?? null, iban: r.plan.lezing?.kop?.iban ?? null })));
        return { ...k, ...(boekvragen.length ? { vraag: 'dubbel' as const } : {}), ...(anders ? { punten: [...k.punten, `Op een andere factuur van ${plan?.op_papier} staan andere nummers. Kijk eerst welke echt is; bel ze op een nummer dat je al had.`] } : {}),
            magTerug: k.magTerug && telling?.status !== 'geboekt',
            voorstel: k.vraag === 'leverancier' && !k.vraagtekst && !k.teruggedraaid && !anders ? voorstelLeverancier(plan?.op_papier, plan?.koppeling, alle) : null, telling: telling?.id ?? null, tellingStand: !telling ? null : telling.status === 'geboekt' ? 'geboekt' : geteld ? 'geteld' : 'open',
            alleenGekeken: loopt && !zelf, zelfNa: zelfNa.map((i) => ({ id: i.id, tekst: `Al ingevoerd op ${amsterdamDag(new Date(i.geboekt_at)).split('-').reverse().join('-')}${i.factuurnummer ? ` als ${i.factuurnummer}` : ''}` })), waarom: !loopt ? [] : !zelf ? [ALLEEN_GEKEKEN] : geteld ? watNog(teTellen, metVerschil.has(k.dossierId ?? ''), keuzes.length > 0) : [],
            afmaken: loopt && geteld && !metVerschil.has(k.dossierId ?? ''),
            /* Staat de telling er al, dan hangt "ja" de factuur aan die andere levering en gaat de telling eraf. */
            keuzes: keuzes.map((v) => ({ ...v, vraag: zonderCode(v.vraag), zelfdeFactuur: !boekvragen.length && /dezelfde factuur\?$/.test(v.vraag) })), nieuweNummers: l && k.stand !== 'dubbel' ? nieuweNummers(k.nummers, l, alle, eigen) : null };
    }));
    return {
        kaarten: eenKeerVragen(kaarten, (k) => dossierOp.get(k.dossierId ?? '')?.leverancier_id ?? null),
        besluiten: bundel(besluiten).map((r) => {
            const d = dossierOp.get(r.dossierId);
            const naam = levOp.get(d?.leverancier_id ?? -1)?.naam ?? 'Onbekende leverancier';
            return {
                dossierId: r.dossierId, titel: d?.factuurnummer ? `${naam}, factuur ${d.factuurnummer}` : naam,
                besluiten: r.besluiten.map((b) => ({ id: b.id, versie: b.versie, vraag: b.voorstel, waarschuwing: b.waarschuwing, ...(teVeel.has(b.id) ? { teVeel: true, zelfAantal: zelfAantal(b) } : {}) })),
                ineens: stelLijstSamen(r),
            };
        }),
        leveranciers: alle.filter((l) => !l.archived_at).map((l) => ({ id: l.id, naam: l.naam })),
        echt,
    };
}
