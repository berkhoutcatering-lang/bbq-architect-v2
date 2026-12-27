/**
 * Een geboekte levering op het opdrachtenbord: de kamer Ontvangst is klaar, met het
 * oordeel van de Ontvangstkeurder (software). Leest alleen; schrijft alleen op het bord.
 * Alle regels gaan er in één keer op, elk met een vast nummer: nog een keer doen geeft geen tweede rij. Lukt het niet, dan gooit hij.
 */
import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ontvangstkeurder, type OntvangstRegel } from '../hotel/reviewers';
import { laadModi, standVan } from '../schaduw';

const eis = <T>(r: { data: unknown; error: { message: string } | null }): T => { if (r.error) throw new Error(`bord: ${r.error.message}`); return r.data as T; };
const vastNummer = (s: string) => createHash('sha256').update(s).digest('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, '$1-$2-$3-$4-$5');

export async function zetOpBord(svc: SupabaseClient, orgId: string, invoerId: string): Promise<void> {
    const kop = eis<{ ketting_id: string | null; leverancier_naam: string | null } | null>(await svc.from('voorraad_invoer').select('ketting_id, leverancier_naam').eq('id', invoerId).eq('organization_id', orgId).maybeSingle());
    if (!kop?.ketting_id) return;
    const rijen = eis<Record<string, unknown>[]>(await svc.from('voorraad_invoer_regels')
        .select('bron_naam, winkel_product_id, ean, afgetikt_at, ontvangen_aantal, geteld_kapot, gefactureerd_aantal, afwijking, afwijking_notitie, overslaan')
        .eq('invoer_id', invoerId));
    const regels: OntvangstRegel[] = rijen.filter((r) => !r.overslaan).map((r) => {
        const ontvangen = Number(r.ontvangen_aantal ?? 0);
        return {
            naam: String(r.bron_naam ?? 'regel'), productId: (r.winkel_product_id as string | null) ?? null, barcode: (r.ean as string | null) ?? null,
            afgetikt: Boolean(r.afgetikt_at), ontvangen, kapot: Number(r.geteld_kapot ?? 0), gefactureerd: r.gefactureerd_aantal === null ? null : Number(r.gefactureerd_aantal),
            afwijkingNotitie: (r.afwijking_notitie as string | null) ?? (r.afwijking ? String(r.afwijking) : null),
            voorraadMutatie: ontvangen, mutatieBron: 'aftik', verkoopbaar: false,
        };
    });
    const oordeel = ontvangstkeurder(regels);
    const [modi, ketting] = await Promise.all([laadModi(svc), svc.from('kantoor_ketens').select('soort, modus').eq('id', kop.ketting_id).eq('organization_id', orgId).maybeSingle().then((x) => eis<{ soort: string; modus: string } | null>(x))]);
    const modus = ketting ? standVan(modi, ketting) : 'schaduw', nu = new Date().toISOString();
    const rij = (wie: string, slot: { status: 'klaar' | 'vast'; uitkomst: Record<string, unknown>; fout: string | null }) => ({
        id: vastNummer(`bord:${kop.ketting_id}:${wie}`), organization_id: orgId, keten_id: kop.ketting_id, kamer: 'ontvangst', wie, onderwerp: String(kop.leverancier_naam ?? 'Levering').slice(0, 140), modus, gestart_at: nu, klaar_at: nu, updated_at: nu, ...slot,
    });
    eis(await svc.from('kantoor_opdrachten').upsert([
        ...['barcodekoppelaar', 'ontvangstboeker', 'statuswachter', 'manager'].map((wie) => rij(wie, { status: 'klaar', uitkomst: {}, fout: null })),
        rij('ontvangstkeurder', oordeel.goed ? { status: 'klaar', uitkomst: { barcodeNogScannen: oordeel.barcodeNogScannen, creditnota: oordeel.creditnota }, fout: null }
            : { status: 'vast', uitkomst: { punten: oordeel.punten }, fout: (oordeel.punten[0] ?? 'afgekeurd').slice(0, 300) }),
    ], { onConflict: 'id' }));
}
