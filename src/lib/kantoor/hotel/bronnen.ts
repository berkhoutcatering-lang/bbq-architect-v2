/**
 * Haalt alles op wat het hotel nodig heeft (server, service-rol, altijd
 * gefilterd op jouw organisatie). Elke bron mag ontbreken: een tabel die nog
 * niet bestaat of een fout maakt die bron leeg, nooit het hele scherm stuk.
 */
import { alleenEcht, laadModi, standVan, type Modi } from '../schaduw';
import { isTestwerk } from '../testwerk';
import type { SupabaseClient } from '@supabase/supabase-js';
import { leesKosten, leesLogboek, maakBolletjes } from '@/lib/onderhoud/server';
import { amsterdamDag } from '@/lib/onderhoud/kosten';
import { amsterdamDatum } from '@/lib/souschef/tijd';
import { maakKaarten, type DossierRij, type KetenRij as FactuurRij } from '../dossier/kaart';
import { factuurbord } from './factuurbord';
import type { Bronnen, KetenRij, OpdrachtRij } from './stand';

async function veilig<T>(f: () => Promise<T>, terug: T): Promise<T> {
    try {
        return await f();
    } catch {
        return terug;
    }
}

function eis<T>(r: { data: unknown; error: unknown }): T[] {
    if (r.error) throw r.error;
    return (r.data ?? []) as T[];
}

/** De gelezen facturen van de laatste dertig dagen, hooguit honderd. */
async function laadFacturen(svc: SupabaseClient, orgId: string, sinds: string): Promise<OpdrachtRij[]> {
    const ketens = eis<FactuurRij>(await svc.from('kantoor_ketens').select('id, titel, created_at, plan')
        .eq('organization_id', orgId).eq('soort', 'levering').eq('bron_type', 'kantoor_post').gte('created_at', sinds).order('created_at', { ascending: false }).limit(100));
    const ids = ketens.map((k) => k.plan?.dossier_id).filter((x): x is string => Boolean(x));
    if (!ketens.length) return [];
    const [dossiers, tellingen, verschillen, leveranciers] = await Promise.all([
        svc.from('kantoor_dossiers').select('id, status, soort, vraag, leverancier_id, hoort_bij').eq('organization_id', orgId).in('id', ids).then((r) => eis<DossierRij>(r)),
        svc.from('voorraad_invoer').select('dossier_id, status').eq('organization_id', orgId).in('dossier_id', ids).then((r) => eis<{ dossier_id: string; status: string }>(r)),
        svc.from('kantoor_opdrachten').select('dossier_id').eq('organization_id', orgId).eq('taak_id', 'VERSCHIL-01').eq('taakstatus', 'akkoord_nodig').in('dossier_id', ids).then((r) => eis<{ dossier_id: string }>(r)),
        svc.from('leveranciers').select('id, naam').eq('organization_id', orgId).then((r) => eis<{ id: number; naam: string }>(r)),
    ]);
    const sindsOp = new Map(ketens.map((k) => [k.id, k.created_at]));
    return factuurbord(maakKaarten(ketens, dossiers, new Map(leveranciers.map((l) => [l.id, l.naam]))).map((k) => {
        const t = tellingen.find((x) => x.dossier_id === k.dossierId);
        return { ...k, sinds: sindsOp.get(k.id)!, telling: !t ? null : t.status === 'concept' ? 'open' : 'geboekt', verschillen: verschillen.filter((v) => v.dossier_id === k.dossierId).length };
    }));
}

export async function laadBronnen(svc: SupabaseClient, orgId: string, nu = new Date()): Promise<Bronnen> {
    const sinds = new Date(nu.getTime() - 30 * 86_400_000).toISOString();
    const datum = amsterdamDatum(nu);

    const [opdrachten, ketens, bolletjes, keuzes, wachtend, kosten, teUitpakken, paspoorten, studioFotos, concepten, facturen] = await Promise.all([
        veilig<OpdrachtRij[] | null>(async () => {
            /* Taken van een dossier (taak_id) horen niet op dit bord en zouden het vullen. */
            const { data, error } = await svc.from('kantoor_opdrachten')
                .select('id, keten_id, kamer, wie, onderwerp, status, kosten_cents, fout, created_at, updated_at')
                .eq('organization_id', orgId).is('taak_id', null).gte('created_at', sinds).order('created_at', { ascending: false }).limit(600);
            return error ? null : ((data ?? []) as OpdrachtRij[]).filter((o) => !isTestwerk(o.onderwerp));
        }, null),
        veilig<KetenRij[]>(async () => {
            /* Kunnen we de schakelaars niet lezen, dan is het proef: zonder dat akkoord wacht er niets op jou. */
            const modi = await laadModi(svc).catch((): Modi => new Map());
            const { data, error } = await svc.from('kantoor_ketens')
                .select('id, soort, titel, status, modus, created_at, updated_at, plan')
                .eq('organization_id', orgId).neq('soort', 'levering').gte('created_at', sinds).order('created_at', { ascending: false }).limit(200);
            if (error) return [];
            /* Alleen het oordeel van de reviewer uit het plan meenemen, niet het hele plan. */
            return (data ?? []).filter((k) => !isTestwerk(k.titel)).map((k) => {
                const review = ((k.plan ?? {}) as { review?: { goed?: boolean; punten?: string[] } }).review;
                return { ...k, proef: standVan(modi, k) === 'schaduw', plan: review ? { review } : null } as KetenRij;
            });
        }, []),
        veilig(async () => {
            const l = await leesLogboek(svc, nu);
            return maakBolletjes(l, nu).map((b) => ({ taak: b.taak, kleur: b.kleur, reden: b.reden, laatsteRun: b.laatsteRun }));
        }, []),
        veilig(async () => {
            const { data } = await svc.from('kantoor_keuzes').select('vraag, gekozen, positie, keten_id')
                .eq('organization_id', orgId).eq('datum', datum).order('positie');
            const rijen = data ?? [];
            if (rijen.length === 0) return [];
            /* Wat intussen op schaduw staat, is geen keuze meer. */
            const { data: echt } = await alleenEcht(svc.from('kantoor_ketens').select('id').eq('organization_id', orgId).in('id', rijen.map((k) => k.keten_id as string)), await laadModi(svc));
            const echtIds = new Set((echt ?? []).map((k) => k.id as string));
            return rijen.filter((k) => k.gekozen || echtIds.has(k.keten_id as string)).map((k) => ({ vraag: k.vraag as string, gekozen: (k.gekozen as string | null) ?? null }));
        }, []),
        veilig(async () => {
            const { count } = await alleenEcht(svc.from('kantoor_ketens').select('id', { count: 'exact', head: true })
                .eq('organization_id', orgId).eq('status', 'wacht_op_jou'), await laadModi(svc));
            return count ?? 0;
        }, 0),
        veilig(async () => {
            const k = await leesKosten(svc, nu);
            const vandaag = amsterdamDag(nu);
            const per = new Map<string, number>();
            for (const d of k.dagen) per.set(d.ketting, (per.get(d.ketting) ?? 0) + d.eur);
            return {
                vandaagEur: k.vandaagEur,
                veertienEur: k.dagen.filter((d) => d.dag <= vandaag).reduce((s, d) => s + d.eur, 0),
                perKetting: [...per].map(([ketting, eur]) => ({ ketting, eur })).sort((a, b) => b.eur - a.eur).slice(0, 6),
            };
        }, { vandaagEur: 0, veertienEur: 0, perKetting: [] }),
        veilig(async () => {
            const lijsten = eis<{ ketting_id: string | null; dossier_id: string | null }>(await svc.from('voorraad_invoer').select('ketting_id, dossier_id')
                .eq('organization_id', orgId).eq('status', 'concept').not('ketting_id', 'is', null).limit(200)).filter((r) => r.ketting_id);
            /* Een telling bij een gelezen factuur doe jij, ook in schaduw. Een lijst van de drankketen alleen als die echt draait. */
            const vanKetting = lijsten.filter((r) => !r.dossier_id);
            if (!vanKetting.length) return lijsten.length;
            const modi = await laadModi(svc);
            const echt = new Set(eis<{ id: string; soort: string; modus: string }>(await svc.from('kantoor_ketens').select('id, soort, modus').eq('organization_id', orgId).in('id', vanKetting.map((r) => r.ketting_id)))
                .filter((k) => standVan(modi, k) === 'echt').map((k) => k.id));
            return lijsten.length - vanKetting.filter((r) => !echt.has(r.ketting_id!)).length;
        }, 0),
        veilig(async () => {
            const { data, error } = await svc.from('product_paspoort').select('vakjes, updated_at, winkel_producten(naam)')
                .eq('organization_id', orgId).order('updated_at', { ascending: false }).limit(20);
            if (error) return [];
            return (data ?? []).map((p) => ({
                naam: ((p.winkel_producten as unknown as { naam?: string } | null)?.naam) ?? 'Product',
                vakjes: (p.vakjes ?? {}) as Record<string, { status: string; melding?: string | null }>,
                updated_at: p.updated_at as string,
            }));
        }, []),
        veilig(async () => {
            const { data, error } = await svc.from('studio_fotos').select('sleutel, goed, created_at').order('created_at', { ascending: false }).limit(20);
            return error ? [] : ((data ?? []) as { sleutel: string; goed: boolean; created_at: string }[]);
        }, []),
        veilig(async () => {
            const { data, error } = await svc.from('kantoor_concepten').select('soort, titel, status, opmerkingen, created_at')
                .eq('organization_id', orgId).order('created_at', { ascending: false }).limit(60);
            if (error) return [];
            return (data ?? []).map((c) => ({
                soort: c.soort as string, titel: c.titel as string, status: c.status as string,
                opmerkingen: Array.isArray(c.opmerkingen) ? c.opmerkingen.length : 0, created_at: c.created_at as string,
            }));
        }, []),
        veilig(() => laadFacturen(svc, orgId, sinds), []),
    ]);

    return { nu, opdrachten, ketens, bolletjes, keuzes, wachtendOpJou: wachtend, kosten, teUitpakken, paspoorten, studioFotos, concepten, facturen, bron: 'live' };
}
