/** Wat er op de besluitenlijst staat: gelezen facturen en open besluiten. Lezen met de server-verbinding, altijd binnen één organisatie. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { bundel, stelLijstSamen, type Lijstvoorstel } from '@/lib/kantoor/dossier/besluit';
import { maakKaarten, type DossierRij, type Factuurkaart, type KetenRij } from '@/lib/kantoor/dossier/kaart';
import { leesBesluiten } from '@/lib/kantoor/dossier/opslag';

export type Nummers = Factuurkaart['nummers'];
export interface Kaart extends Factuurkaart {
    /** Wat er bij een dubbel-vraag te kiezen is. */
    keuzes: { dossier: string; vraag: string }[];
    /** Staat op de factuur en is bij deze leverancier nog leeg. */
    nieuweNummers: Nummers | null;
}
export interface BesluitRegel { id: string; versie: number; vraag: string; waarschuwing: string | null }
export interface DossierBesluiten { dossierId: string; titel: string; besluiten: BesluitRegel[]; ineens: Lijstvoorstel[] }
export interface Lijst { kaarten: Kaart[]; besluiten: DossierBesluiten[]; leveranciers: { id: number; naam: string }[] }

function eis<T>(r: { data: unknown; error: { message: string } | null }, wat: string): T {
    if (r.error) throw new Error(`${wat}: ${r.error.message}`);
    return (r.data ?? []) as T;
}

type Lev = { id: number; naam: string; kvk: string | null; btw_nummer: string | null; iban: string | null; archived_at: string | null };

export function nieuweNummers(van: Nummers, l: Pick<Lev, 'kvk' | 'btw_nummer' | 'iban'>): Nummers | null {
    const n = { kvk: l.kvk ? null : van.kvk, btw: l.btw_nummer ? null : van.btw, iban: l.iban ? null : van.iban };
    return n.kvk || n.btw || n.iban ? n : null;
}

export async function laadLijst(sb: SupabaseClient, orgId: string): Promise<Lijst> {
    const [ketens, levs, open] = await Promise.all([
        sb.from('kantoor_ketens').select('id, titel, created_at, plan').eq('organization_id', orgId).eq('soort', 'levering').eq('bron_type', 'kantoor_post').order('created_at', { ascending: false }).limit(100),
        sb.from('leveranciers').select('id, naam, kvk, btw_nummer, iban, archived_at').eq('organization_id', orgId).order('naam'),
        leesBesluiten(sb, orgId),
    ]);
    const rijen = eis<KetenRij[]>(ketens, 'facturen lezen');
    const alle = eis<Lev[]>(levs, 'leveranciers lezen');
    const besluiten = open.filter((b) => b.status === 'open');
    const ids = [...new Set([...rijen.map((k) => k.plan.dossier_id), ...besluiten.map((b) => b.dossierId)].filter((x): x is string => Boolean(x)))];
    const dossiers = ids.length
        ? eis<(DossierRij & { factuurnummer: string | null })[]>(await sb.from('kantoor_dossiers').select('id, status, soort, vraag, leverancier_id, factuurnummer').eq('organization_id', orgId).in('id', ids), 'dossiers lezen')
        : [];
    const dossierOp = new Map(dossiers.map((d) => [d.id, d]));
    const levOp = new Map(alle.map((l) => [l.id, l]));
    const kaarten = await Promise.all(maakKaarten(rijen, dossiers, new Map(alle.map((l) => [l.id, l.naam]))).map(async (k): Promise<Kaart> => {
        const l = levOp.get(dossierOp.get(k.dossierId ?? '')?.leverancier_id ?? -1);
        const keuzes = k.vraag === 'dubbel' ? eis<Kaart['keuzes']>(await sb.rpc('kantoor_dossier_vragen', { p_org: orgId, p_dossier: k.dossierId }), 'vragen lezen') : [];
        return { ...k, keuzes, nieuweNummers: l ? nieuweNummers(k.nummers, l) : null };
    }));
    return {
        kaarten,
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
