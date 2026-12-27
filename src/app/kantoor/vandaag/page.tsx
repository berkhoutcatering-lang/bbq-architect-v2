import { redirect } from 'next/navigation';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import { amsterdamDatum } from '@/lib/souschef/tijd';
import { laadHerinneringen } from '@/lib/mail/herinnering';
import { laadLeeg, laadWachtend } from '@/lib/kantoor/ochtendlijst';
import { isTestwerk } from '@/lib/kantoor/testwerk';
import { zin } from '@/lib/kantoor/lijstmaker';
import { zetOnbekendeMail } from './actions';
import Vandaag, { type KeuzeKaart, type SchaduwRegel } from './Vandaag';

export const dynamic = 'force-dynamic';

/** Het ochtendlijstje: hooguit drie keuzes, A, B of C. Gemaakt voor de telefoon. */
export default async function KantoorVandaag() {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) redirect('/login?redirect=/kantoor/vandaag');
    const { data: lid } = await sb.from('organization_members').select('organization_id, role')
        .eq('user_id', user.id).eq('status', 'active').order('created_at').limit(1).maybeSingle();
    const orgId = lid?.organization_id as string | undefined;
    if (!orgId) redirect('/');
    /* Kiezen doet de eigenaar. Wie alleen telt, ziet hier geen prijzen en geen mail van een ander. */
    if (lid?.role !== 'Admin') redirect('/m/uitpakken');

    /* De kantoortabellen hebben geen policies: lezen met de service-rol, altijd gefilterd op jouw organisatie. */
    const admin = createServiceSupabase();
    const datum = amsterdamDatum(new Date());
    const [{ data: keuzes }, { data: lijst }, wachtend, herinneringen] = await Promise.all([
        admin.from('kantoor_keuzes').select('id, positie, vraag, opties, gekozen, keten_id').eq('organization_id', orgId).eq('datum', datum).order('positie'),
        admin.from('kantoor_lijsten').select('doorgeschoven, gemaakt_at').eq('organization_id', orgId).eq('datum', datum).maybeSingle(),
        laadWachtend(admin, orgId),
        laadHerinneringen(admin, orgId, user.id).catch(() => null),
    ]);
    const leeg = await laadLeeg(admin, wachtend, Boolean(lijst));

    const ketenIds = (keuzes ?? []).map((k) => k.keten_id as string);
    const { data: ketens } = ketenIds.length
        ? await admin.from('kantoor_ketens').select('id, soort, titel, plan').in('id', ketenIds).eq('organization_id', orgId)
        : { data: [] };
    const ketenOp = new Map((ketens ?? []).map((k) => [k.id as string, k]));

    /* Staat de soort intussen op schaduw, dan is het geen keuze meer: hij staat dan onderaan, ter info. */
    const opSchaduw = wachtend.filter((k) => k.modus !== 'echt');
    const kaarten: KeuzeKaart[] = (keuzes ?? []).filter((k) => !opSchaduw.some((w) => w.id === k.keten_id)).map((k) => {
        const keten = ketenOp.get(k.keten_id as string);
        const plan = (keten?.plan ?? {}) as Record<string, unknown>;
        const regels = Array.isArray(plan.regels)
            ? (plan.regels as { actie?: string; reden?: string; regel?: { naam?: string }; prijsVoorstelCents?: number | null; let_op?: string[] }[])
                .filter((r) => r.actie !== 'overslaan')
                .map((r) => ({
                    naam: r.regel?.naam ?? '?',
                    actie: r.actie ?? '',
                    prijs: typeof r.prijsVoorstelCents === 'number' ? r.prijsVoorstelCents : null,
                    letOp: Array.isArray(r.let_op) ? r.let_op : [],
                }))
            : [];
        return {
            id: k.id as string,
            ketenId: k.keten_id as string,
            positie: k.positie as number,
            vraag: k.vraag as string,
            opties: k.opties as { letter: 'A' | 'B' | 'C'; tekst: string }[],
            gekozen: (k.gekozen as 'A' | 'B' | 'C' | null) ?? null,
            soort: (keten?.soort as string) ?? '',
            reden: typeof plan.reden === 'string' ? plan.reden : null,
            regels,
        };
    });

    const schaduw: SchaduwRegel[] = opSchaduw.filter((k) => !isTestwerk(k.titel)).slice(0, 20)
        .map((k) => ({ id: k.id, soort: k.soort, vraag: zin(k).vraag }));

    return (
        <Vandaag
            datum={datum}
            kaarten={kaarten}
            doorgeschoven={Number(lijst?.doorgeschoven ?? 0)}
            herinneringen={herinneringen}
            leeg={leeg.zin}
            onbekendeMail={leeg.aan}
            zetOnbekendeMail={zetOnbekendeMail}
            schaduw={schaduw}
            vapidPublic={process.env.VAPID_PUBLIC_KEY ?? ''}
        />
    );
}
