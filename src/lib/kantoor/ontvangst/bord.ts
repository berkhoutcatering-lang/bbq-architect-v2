/**
 * Een geboekte levering op het opdrachtenbord: de kamer Ontvangst is klaar, met het
 * oordeel van de Ontvangstkeurder (software). Leest alleen; schrijft alleen op het bord.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { dbBoek } from '../hotel/opdrachten';
import { ontvangstkeurder, type OntvangstRegel } from '../hotel/reviewers';
import { laadModi, standVan } from '../schaduw';

export async function zetOpBord(svc: SupabaseClient, orgId: string, invoerId: string): Promise<void> {
    const { data: kop } = await svc.from('voorraad_invoer').select('ketting_id, leverancier_naam').eq('id', invoerId).eq('organization_id', orgId).maybeSingle();
    if (!kop?.ketting_id) return;
    const { data: rijen } = await svc.from('voorraad_invoer_regels')
        .select('bron_naam, winkel_product_id, ean, afgetikt_at, ontvangen_aantal, geteld_kapot, gefactureerd_aantal, afwijking, afwijking_notitie, overslaan')
        .eq('invoer_id', invoerId);
    const regels: OntvangstRegel[] = (rijen ?? []).filter((r) => !r.overslaan).map((r) => {
        const ontvangen = Number(r.ontvangen_aantal ?? 0);
        return {
            naam: String(r.bron_naam ?? 'regel'), productId: (r.winkel_product_id as string | null) ?? null, barcode: (r.ean as string | null) ?? null,
            afgetikt: Boolean(r.afgetikt_at), ontvangen, kapot: Number(r.geteld_kapot ?? 0), gefactureerd: r.gefactureerd_aantal === null ? null : Number(r.gefactureerd_aantal),
            afwijkingNotitie: (r.afwijking_notitie as string | null) ?? (r.afwijking ? String(r.afwijking) : null),
            voorraadMutatie: ontvangen, mutatieBron: 'aftik', verkoopbaar: false,
        };
    });
    const oordeel = ontvangstkeurder(regels);
    const boek = dbBoek(svc);
    const [modi, { data: ketting }] = await Promise.all([laadModi(svc), svc.from('kantoor_ketens').select('soort, modus').eq('id', kop.ketting_id).eq('organization_id', orgId).maybeSingle()]);
    const modus = ketting ? standVan(modi, ketting as { soort: string; modus: string }) : 'schaduw';
    const basis = { orgId, ketenId: kop.ketting_id as string, kamer: 'ontvangst', onderwerp: String(kop.leverancier_naam ?? 'Levering'), modus };
    for (const wie of ['barcodekoppelaar', 'ontvangstboeker', 'statuswachter', 'manager']) {
        const o = await boek.open({ ...basis, wie });
        await o.klaar();
    }
    const keur = await boek.open({ ...basis, wie: 'ontvangstkeurder' });
    if (oordeel.goed) await keur.klaar({ uitkomst: { barcodeNogScannen: oordeel.barcodeNogScannen, creditnota: oordeel.creditnota } });
    else await keur.vast(oordeel.punten[0] ?? 'afgekeurd', { uitkomst: { punten: oordeel.punten } });
}
