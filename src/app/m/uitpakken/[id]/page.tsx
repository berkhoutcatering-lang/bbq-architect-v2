import { notFound } from 'next/navigation';
import { uitpakStand } from '@/lib/kantoor/schaduw';
import { createServiceSupabase } from '@/lib/supabase-server';
import { leesHertellingen, leesVerpakkingAkkoord, nogTellen } from '@/lib/kantoor/dossier/telling';
import { verpakkingBotst } from '@/lib/voorraad/invoer';
import Melding from '../Melding';
import { isTelfoto, kopFout, telSessie, TERUGGEDRAAID, type Kop } from '../toegang';
import Uitpakscherm, { type UitpakRegel } from './Uitpakscherm';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Uitpakken · BBQ Architect' };

/** Waar de eigenaar uit kiest bij "Dit is een nieuw product". Dezelfde soorten als kantoor_regel_nieuw. */
const SOORTEN = [
    ['bier', 'Bier'], ['wijn', 'Wijn'], ['worst', 'Worst'], ['vleeswaar', 'Vleeswaar'], ['kaas', 'Kaas'], ['zuur', 'Zuur'], ['krokant', 'Krokant'], ['amandelen', 'Amandelen'],
    ['crackers', 'Crackers'], ['marmelade', 'Marmelade'], ['doos', 'Cadeaudoos'], ['verpakking', 'Verpakking'], ['overig', 'Iets anders'],
].map(([type, naam]) => ({ type, naam }));

export default async function UitpakLevering({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const s = await telSessie();
    if (!s) return <Melding tekst="Je kunt hier nu niet tellen. Ververs de pagina, of vraag het aan de eigenaar." />;
    const { data: kop } = await s.lees.from('voorraad_invoer')
        .select('status, ketting_id, dossier_id, leverancier_naam, datum')
        .eq('id', id).eq('organization_id', s.orgId).maybeSingle();
    if (kopFout(s, kop as Kop | null) === TERUGGEDRAAID) return <Melding tekst={TERUGGEDRAAID} terug />;
    if (!kop?.ketting_id || (s.alleenTellen && !kop.dossier_id)) notFound();

    /* Hier hoort geen prijs in: ook wie alleen telt krijgt dit scherm. */
    const { data: rijen } = await s.lees.from('voorraad_invoer_regels')
        .select('id, bron_naam, bron_aantal, bron_eenheid, omrekening, geteld_dozen, geteld_inhoud, geteld_los, geteld_kapot, kapot_foto, concept, gefactureerd_aantal, ontvangen_aantal, afwijking, afwijking_notitie, ean, ean_gescand, afgetikt_at, winkel_product_id, volgorde, winkel_producten(naam, ean, foto_url)')
        .eq('invoer_id', id).eq('organization_id', s.orgId).eq('overslaan', false).order('volgorde');

    /* Kan de stand niet gelezen worden, dan is het schaduw: dan staat de boekknop uit. */
    const schaduw = await uitpakStand(createServiceSupabase(), s.orgId, id).catch(() => 'schaduw') !== 'echt';

    /* Klopt de factuur nog niet, dan zegt het scherm dat de lijst niet volledig hoeft te zijn. Niet te lezen telt als niet zeker. */
    const keten = kop.dossier_id ? (await createServiceSupabase().from('kantoor_ketens').select('sluit:plan->natelling->sluit').eq('id', kop.ketting_id).eq('organization_id', s.orgId).maybeSingle()).data as { sluit?: unknown } | null : { sluit: true };

    const fotos = (rijen ?? []).map((r) => r.kapot_foto as string | null).filter((x): x is string => Boolean(x) && isTelfoto(s, x!));
    const { data: links } = fotos.length ? await s.lees.storage.from('voorraad-fotos').createSignedUrls(fotos, 3600) : { data: [] };
    /* Teruggestuurd door de eigenaar: dat staat bij de regel. Niet te lezen? Dan kan er nog gewoon geteld worden. */
    const terug = kop.dossier_id && kop.status === 'concept' ? await leesHertellingen(createServiceSupabase(), s.orgId, [kop.dossier_id as string]).catch(() => []) : [];
    const getal = (x: unknown) => (x === null || x === undefined ? null : Number(x));

    const regels: UitpakRegel[] = (rijen ?? []).map((r) => {
        const c = (r.concept ?? {}) as { naam?: string; nieuw?: boolean; foto_url?: string | null; inhoud_cl?: number | null; verpakking?: string | null; factuur_inhoud?: number; onthouden_inhoud?: number; aantal_door?: string };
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
            opFactuur: getal(r.bron_aantal), zelfIngevuld: Boolean(c.aantal_door), eenheid: (r.bron_eenheid as string | null) ?? null, inhoud: getal(r.omrekening),
            dozen: getal(r.geteld_dozen), telInhoud: getal(r.geteld_inhoud), los: getal(r.geteld_los), kapot: getal(r.geteld_kapot) ?? 0,
            kapotFoto: links?.find((l) => l.path === r.kapot_foto)?.signedUrl ?? null,
            gekoppeld: Boolean(r.winkel_product_id), andersPer: r.omrekening === null && c.factuur_inhoud && c.onthouden_inhoud ? { factuur: Number(c.factuur_inhoud), vorige: Number(c.onthouden_inhoud) } : null,
            afwijking: (r.afwijking as UitpakRegel['afwijking']) ?? null,
            notitie: (r.afwijking_notitie as string | null) ?? null,
            barcode: p?.ean ?? (r.ean_gescand ? (r.ean as string | null) : null),
            afgetikt: Boolean(r.afgetikt_at),
            opnieuw: kop.dossier_id ? nogTellen(terug, kop.dossier_id as string, { volgorde: Number(r.volgorde), afgetikt_at: r.afgetikt_at as string | null }) : null,
        };
    });

    /* Zei hij bij een eerdere levering al dat het dezelfde verpakking is, dan vraagt het scherm het niet nog eens. Net als op Besluiten. */
    const producten = [...new Set((rijen ?? []).flatMap((r) => (r.winkel_product_id ? [r.winkel_product_id as string] : [])))];
    const akkoord = s.eigenaar && kop.dossier_id && kop.status === 'concept' ? await leesVerpakkingAkkoord(createServiceSupabase(), s.orgId, producten).catch(() => () => false) : () => false;

    /* Zeggen dat iets nieuw is of toch dezelfde verpakking, doet alleen de eigenaar. Een ander krijgt hier niets van te zien. */
    const kiezen = s.eigenaar && kop.dossier_id && kop.status === 'concept' ? {
        soorten: SOORTEN,
        regels: Object.fromEntries((rijen ?? []).map((r) => {
            const c = (r.concept ?? {}) as { naam?: string; type?: string; alcohol_pct?: number | string | null; verpakking_akkoord?: string };
            const p = r.winkel_producten as unknown as { naam: string } | null, botst = p && verpakkingBotst(r.bron_naam as string, p.naam);
            return [r.id as string, { naam: c.naam ?? (r.bron_naam as string), type: c.type ?? null, alcoholPct: getal(c.alcohol_pct), botst: botst && c.verpakking_akkoord !== r.winkel_product_id && !akkoord(r.bron_naam as string, r.winkel_product_id as string) ? botst : null }];
        })),
    } : null;

    return (
        <Uitpakscherm
            {...{ kiezen }}
            invoerId={id}
            leverancier={(kop.leverancier_naam as string | null) ?? 'Levering'}
            datum={(kop.datum as string | null) ?? null}
            geboekt={kop.status === 'geboekt'}
            schaduw={schaduw}
            kantoor={Boolean(kop.dossier_id)}
            onzeker={keten?.sluit !== true}
            magTellen={s.magTellen}
            eigenaar={s.eigenaar}
            papier={s.eigenaar && kop.dossier_id ? `/api/kantoor/factuur/${kop.ketting_id}` : null}
            regels={regels}
        />
    );
}
