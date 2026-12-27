/** Wat er op de besluitenlijst staat: gelezen facturen en open besluiten. Lezen met de server-verbinding, altijd binnen één organisatie. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { bundel, stelLijstSamen, type Lijstvoorstel } from '@/lib/kantoor/dossier/besluit';
import { maakKaarten, zonderCode, type DossierRij, type Factuurkaart, type KetenRij } from '@/lib/kantoor/dossier/kaart';
import { andereNummers, eenKeerVragen, voorstelLeverancier } from '@/lib/kantoor/dossier/herken';
import { leesBesluiten } from '@/lib/kantoor/dossier/opslag';
import { keurNummers } from '@/lib/kantoor/leverancier';

export type Nummers = Factuurkaart['nummers'];
export interface Kaart extends Factuurkaart {
    /** Wat er bij een dubbel-vraag te kiezen is. */
    keuzes: { dossier: string; vraag: string }[];
    /** Staat op de factuur en is bij deze leverancier nog leeg. */
    nieuweNummers: Nummers | null;
    /** Staat op het papier en in de lijst, maar nog zonder nummers: klaargezet, niet gekoppeld. */
    voorstel: number | null;
    /** De levering op het uitpakscherm. */
    telling: string | null;
}
export interface BesluitRegel { id: string; versie: number; vraag: string; waarschuwing: string | null }
export interface DossierBesluiten { dossierId: string; titel: string; besluiten: BesluitRegel[]; ineens: Lijstvoorstel[] }
export interface Lijst { kaarten: Kaart[]; besluiten: DossierBesluiten[]; leveranciers: { id: number; naam: string }[] }

function eis<T>(r: { data: unknown; error: { message: string } | null }, wat: string): T {
    if (r.error) throw new Error(`${wat}: ${r.error.message}`);
    return (r.data ?? []) as T;
}

type Lev = { id: number; naam: string; kvk: string | null; btw_nummer: string | null; iban: string | null; archived_at: string | null };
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

export async function laadLijst(sb: SupabaseClient, orgId: string): Promise<Lijst> {
    const [ketens, { alle, eigen }, open] = await Promise.all([
        sb.from('kantoor_ketens').select('id, titel, created_at, plan').eq('organization_id', orgId).eq('soort', 'levering').eq('bron_type', 'kantoor_post').order('created_at', { ascending: false }).limit(500),
        leesLeveranciers(sb, orgId),
        leesBesluiten(sb, orgId),
    ]);
    const rijen = eis<KetenRij[]>(ketens, 'facturen lezen');
    const besluiten = open.filter((b) => b.status === 'open');
    const ids = [...new Set([...rijen.map((k) => k.plan.dossier_id), ...besluiten.map((b) => b.dossierId)].filter((x): x is string => Boolean(x)))];
    /* In groepjes: honderden codes in één vraag wordt een te lang adres. */
    const groepen = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100));
    const dossiers = (await Promise.all(groepen.map(async (g) =>
        eis<(DossierRij & { factuurnummer: string | null })[]>(await sb.from('kantoor_dossiers').select('id, status, soort, vraag, leverancier_id, factuurnummer, hoort_bij').eq('organization_id', orgId).in('id', g), 'dossiers lezen')))).flat();
    const tellingen = new Map((await Promise.all(groepen.map(async (g) =>
        eis<{ id: string; dossier_id: string }[]>(await sb.from('voorraad_invoer').select('id, dossier_id').eq('organization_id', orgId).in('dossier_id', g), 'leveringen lezen')))).flat().map((t) => [t.dossier_id, t.id]));
    const dossierOp = new Map(dossiers.map((d) => [d.id, d]));
    const planOp = new Map(rijen.map((r) => [r.id, r.plan]));
    const levOp = new Map(alle.map((l) => [l.id, l]));
    const kaarten = await Promise.all(maakKaarten(rijen, dossiers, new Map(alle.map((l) => [l.id, l.naam]))).map(async (k): Promise<Kaart> => {
        const l = levOp.get(dossierOp.get(k.dossierId ?? '')?.leverancier_id ?? -1);
        const keuzes = k.vraag === 'dubbel' ? eis<Kaart['keuzes']>(await sb.rpc('kantoor_dossier_vragen', { p_org: orgId, p_dossier: k.dossierId }), 'vragen lezen') : [];
        const plan = planOp.get(k.id);
        const anders = k.vraag === 'leverancier' && Boolean(plan?.op_papier) && andereNummers(k.nummers, rijen.filter((r) => r.id !== k.id && r.plan.op_papier === plan?.op_papier).map((r) => ({ kvk: r.plan.lezing?.kop?.kvk ?? null, btw: r.plan.lezing?.kop?.btwNummer ?? null, iban: r.plan.lezing?.kop?.iban ?? null })));
        return { ...k, ...(anders ? { punten: [...k.punten, `Op een andere factuur van ${plan?.op_papier} staan andere nummers. Kijk eerst welke echt is; bel ze op een nummer dat je al had.`] } : {}),
            voorstel: k.vraag === 'leverancier' && !k.vraagtekst && !anders ? voorstelLeverancier(plan?.op_papier, plan?.koppeling, alle) : null, telling: tellingen.get(k.dossierId ?? '') ?? null, keuzes: keuzes.map((v) => ({ ...v, vraag: zonderCode(v.vraag) })), nieuweNummers: l && k.stand !== 'dubbel' ? nieuweNummers(k.nummers, l, alle, eigen) : null };
    }));
    return {
        kaarten: eenKeerVragen(kaarten, (k) => dossierOp.get(k.dossierId ?? '')?.leverancier_id ?? null),
        besluiten: bundel(besluiten).map((r) => {
            const d = dossierOp.get(r.dossierId);
            const naam = levOp.get(d?.leverancier_id ?? -1)?.naam ?? 'Onbekende leverancier';
            return {
                dossierId: r.dossierId, titel: d?.factuurnummer ? `${naam}, factuur ${d.factuurnummer}` : naam,
                besluiten: r.besluiten.map((b) => ({ id: b.id, versie: b.versie, vraag: b.voorstel, waarschuwing: b.waarschuwing })),
                ineens: stelLijstSamen(r),
            };
        }),
        leveranciers: alle.filter((l) => !l.archived_at).map((l) => ({ id: l.id, naam: l.naam })),
    };
}
