import { notFound } from 'next/navigation';
import { uitpakStand } from '@/lib/kantoor/schaduw';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import Uitpakscherm, { type UitpakRegel } from './Uitpakscherm';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Uitpakken · BBQ Architect' };

export default async function UitpakLevering({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const supabase = await createServerSupabase();
    const { data: kop } = await supabase.from('voorraad_invoer')
        .select('id, status, ketting_id, dossier_id, organization_id, leverancier_naam, datum, geboekt_at')
        .eq('id', id).maybeSingle();
    if (!kop || !kop.ketting_id) notFound();

    const { data: rijen } = await supabase.from('voorraad_invoer_regels')
        .select('id, bron_naam, bron_aantal, bron_eenheid, omrekening, geteld_dozen, geteld_inhoud, geteld_los, geteld_kapot, kapot_foto, concept, gefactureerd_aantal, ontvangen_aantal, afwijking, afwijking_notitie, ean, ean_gescand, afgetikt_at, winkel_product_id, volgorde, winkel_producten(naam, ean, foto_url)')
        .eq('invoer_id', id).eq('overslaan', false).order('volgorde');

    /* Kan de stand niet gelezen worden, dan is het schaduw: dan staat de boekknop uit. */
    const schaduw = await uitpakStand(createServiceSupabase(), kop.organization_id as string, id).catch(() => 'schaduw') !== 'echt';

    /* Klopt de factuur nog niet, dan zegt het scherm dat de lijst niet volledig hoeft te zijn. Niet te lezen telt als niet zeker. */
    const keten = kop.dossier_id ? (await createServiceSupabase().from('kantoor_ketens').select('sluit:plan->natelling->sluit').eq('id', kop.ketting_id).eq('organization_id', kop.organization_id).maybeSingle()).data as { sluit?: unknown } | null : { sluit: true };

    const [{ data: mag }, { data: lid }] = await Promise.all([
        supabase.rpc('kantoor_mag_tellen', { p_org: kop.organization_id }),
        supabase.from('organization_members').select('role').eq('organization_id', kop.organization_id).eq('user_id', (await supabase.auth.getUser()).data.user?.id ?? '').eq('status', 'active').maybeSingle(),
    ]);
    const fotos = (rijen ?? []).map((r) => r.kapot_foto as string | null).filter((x): x is string => Boolean(x));
    const { data: links } = fotos.length ? await supabase.storage.from('voorraad-fotos').createSignedUrls(fotos, 3600) : { data: [] };
    const getal = (x: unknown) => (x === null || x === undefined ? null : Number(x));

    const regels: UitpakRegel[] = (rijen ?? []).map((r) => {
        const c = (r.concept ?? {}) as { naam?: string; nieuw?: boolean; foto_url?: string | null; inhoud_cl?: number | null; verpakking?: string | null; factuur_inhoud?: number; onthouden_inhoud?: number };
        const p = r.winkel_producten as unknown as { naam: string; ean: string | null; foto_url: string | null } | null;
        return {
            id: r.id as string,
            naam: p?.naam ?? c.naam ?? (r.bron_naam as string),
            bron: r.bron_naam as string,
            nieuw: Boolean(c.nieuw) && !r.winkel_product_id,
            foto: p?.foto_url ?? c.foto_url ?? null,
            maat: [c.inhoud_cl ? `${c.inhoud_cl} cl` : null, c.verpakking].filter(Boolean).join(' '),
            gefactureerd: getal(r.gefactureerd_aantal),
            ontvangen: getal(r.ontvangen_aantal),
            opFactuur: getal(r.bron_aantal), eenheid: (r.bron_eenheid as string | null) ?? null, inhoud: getal(r.omrekening),
            dozen: getal(r.geteld_dozen), telInhoud: getal(r.geteld_inhoud), los: getal(r.geteld_los), kapot: getal(r.geteld_kapot) ?? 0,
            kapotFoto: links?.find((l) => l.path === r.kapot_foto)?.signedUrl ?? null,
            gekoppeld: Boolean(r.winkel_product_id), andersPer: r.omrekening === null && c.factuur_inhoud && c.onthouden_inhoud ? { factuur: Number(c.factuur_inhoud), vorige: Number(c.onthouden_inhoud) } : null,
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
            kantoor={Boolean(kop.dossier_id)}
            onzeker={keten?.sluit !== true}
            magTellen={mag === true}
            eigenaar={lid?.role === 'Admin'}
            regels={regels}
        />
    );
}
