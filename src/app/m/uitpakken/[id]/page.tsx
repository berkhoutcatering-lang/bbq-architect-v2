import { notFound } from 'next/navigation';
import { laadModi, uitpakStand } from '@/lib/kantoor/schaduw';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import Uitpakscherm, { type UitpakRegel } from './Uitpakscherm';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Uitpakken · BBQ Architect' };

export default async function UitpakLevering({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const supabase = await createServerSupabase();
    const { data: kop } = await supabase.from('voorraad_invoer')
        .select('id, status, ketting_id, organization_id, leverancier_naam, datum, geboekt_at')
        .eq('id', id).maybeSingle();
    if (!kop || !kop.ketting_id) notFound();

    const { data: rijen } = await supabase.from('voorraad_invoer_regels')
        .select('id, bron_naam, concept, gefactureerd_aantal, ontvangen_aantal, afwijking, afwijking_notitie, ean, ean_gescand, afgetikt_at, winkel_product_id, volgorde, winkel_producten(naam, ean, foto_url)')
        .eq('invoer_id', id).eq('overslaan', false).order('volgorde');

    /* Kan de stand niet gelezen worden, dan is het schaduw: dan staat de boekknop uit. */
    const svc = createServiceSupabase();
    const [modi, { data: ketting }] = await Promise.all([
        laadModi(svc).catch(() => new Map()),
        svc.from('kantoor_ketens').select('soort, modus').eq('id', kop.ketting_id).eq('organization_id', kop.organization_id).maybeSingle(),
    ]);
    const schaduw = uitpakStand(modi, ketting as { soort: string; modus: string } | null) !== 'echt';

    const regels: UitpakRegel[] = (rijen ?? []).map((r) => {
        const c = (r.concept ?? {}) as { naam?: string; nieuw?: boolean; foto_url?: string | null; inhoud_cl?: number | null; verpakking?: string | null };
        const p = r.winkel_producten as unknown as { naam: string; ean: string | null; foto_url: string | null } | null;
        return {
            id: r.id as string,
            naam: p?.naam ?? c.naam ?? (r.bron_naam as string),
            bron: r.bron_naam as string,
            nieuw: Boolean(c.nieuw) && !r.winkel_product_id,
            foto: p?.foto_url ?? c.foto_url ?? null,
            maat: [c.inhoud_cl ? `${c.inhoud_cl} cl` : null, c.verpakking].filter(Boolean).join(' '),
            gefactureerd: r.gefactureerd_aantal === null ? null : Number(r.gefactureerd_aantal),
            ontvangen: r.ontvangen_aantal === null ? null : Number(r.ontvangen_aantal),
            afwijking: (r.afwijking as UitpakRegel['afwijking']) ?? null,
            notitie: (r.afwijking_notitie as string | null) ?? null,
            barcode: p?.ean ?? (r.ean_gescand ? (r.ean as string | null) : null),
            afgetikt: Boolean(r.afgetikt_at),
        };
    });

    return (
        <Uitpakscherm
            invoerId={id}
            leverancier={(kop.leverancier_naam as string | null) ?? 'Levering'}
            datum={(kop.datum as string | null) ?? null}
            geboekt={kop.status === 'geboekt'}
            schaduw={schaduw}
            regels={regels}
        />
    );
}
