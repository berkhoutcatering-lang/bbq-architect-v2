// /mailbox — één deur voor mail. Met een Gmail-koppeling het mailscherm; zonder (andere cateraars) de mailbox zoals hij was.
import { redirect } from 'next/navigation';
import type { SupabaseClient } from '@supabase/supabase-js';
import '@/styles/mail.css';
import { LEAD_KOLOMMEN, aanvraagMail, type LeadRij } from '@/lib/kantoor/klant/aanvragen';
import { laadWeekOrder } from '@/lib/kantoor/week/laden';
import { allergieMail, allergieVragen } from '@/lib/kantoor/week/week';
import { mailSessie } from '@/lib/mail/sessie';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';
import { laadLijst } from './acties';
import type { Klaargezet } from './_components/NieuweMailLade';
import MailScherm from './_components/MailScherm';
import OudeMailbox from './_components/OudeMailbox';

export const dynamic = 'force-dynamic';
/* Geldt ook voor de acties van dit scherm: een antwoord laten schrijven of zoeken in Gmail duurt langer dan de standaard. */
export const maxDuration = 120;

const OUDE_TABS = ['verzonden', 'nieuw', 'templates', 'schrijfstijl'] as const;
type OudeTab = (typeof OUDE_TABS)[number];

/**
 * Een bericht dat het kantoor klaarzet: `?allergie=<bestelling>` vanaf de week klaarzetten, `?aanvraag=<aanvraag>`
 * vanuit de kamer Klant. Adres en tekst komen uit de database, nooit uit de link.
 */
async function maakKlaargezet(sb: SupabaseClient, orgId: string, afzender: string, vraag: { allergie?: string; aanvraag?: string }): Promise<Klaargezet | null> {
    const nummer = (t: string | undefined) => (t && /^\d{1,12}$/.test(t) ? Number(t) : null);
    const vandaag = amsterdamDag(new Date()), orderId = nummer(vraag.allergie), leadId = nummer(vraag.aanvraag);
    if (orderId) {
        const order = await laadWeekOrder(sb, orgId, orderId, vandaag);
        const v = order ? allergieVragen([order], [], vandaag)[0] : undefined;
        if (v?.email) return { aan: v.email, naam: v.naam, allergieOrder: v.orderId, ...allergieMail(v, afzender) };
    }
    if (leadId) {
        const { data } = await sb.from('leads').select(LEAD_KOLOMMEN).eq('organization_id', orgId).eq('id', leadId).maybeSingle();
        const lead = data as LeadRij | null;
        if (lead?.email?.trim()) return { aan: lead.email.trim(), naam: lead.naam, aanvraagLead: lead.id, ...aanvraagMail(lead, afzender, vandaag) };
    }
    return null;
}

export default async function MailboxPagina({ searchParams }: { searchParams: Promise<{ tab?: string; mail?: string; allergie?: string; aanvraag?: string }> }) {
    const { tab, mail, allergie, aanvraag } = await searchParams;
    const s = await mailSessie();
    if (s.ok === false && s.reden === 'niet_ingelogd') redirect('/login?redirect=/mailbox');

    /* Nooit Gmail gekoppeld (of geen organisatie): de mailbox zoals hij was, met Binnen via de doorstuurregel.
       Staat Google hier niet ingesteld, dan telt of hij ooit koppelde: zijn mail blijft dan gewoon in beeld. */
    let zonderGmail = s.ok === false && (s.reden !== 'koppelen' || s.waarom === 'niet_gekoppeld');
    if (s.ok === false && s.reden === 'koppelen' && s.waarom === 'niet_ingesteld') {
        const { data } = await createServiceSupabase().from('google_koppelingen').select('user_id').eq('user_id', s.userId).maybeSingle();
        zonderGmail = !data;
    }
    const oudeTab = OUDE_TABS.includes(tab as OudeTab) ? (tab as OudeTab) : null;
    if (oudeTab && !zonderGmail) return <OudeMailbox beginTab={oudeTab} metGmail />;

    const sb = await createServerSupabase();
    const [lijst, { data: { user } }, instellingen] = await Promise.all([
        zonderGmail ? null : laadLijst(),
        sb.auth.getUser(),
        sb.from('settings').select('bedrijfsnaam').maybeSingle(),
    ]);
    const naam = String(user?.user_metadata?.name ?? '').trim().split(/\s+/)[0] || null;
    const bedrijf = String(instellingen.data?.bedrijfsnaam ?? '').trim();
    const klaargezet = 'orgId' in s ? await maakKlaargezet(sb, s.orgId, naam ?? bedrijf, { allergie, aanvraag }) : null;
    if (zonderGmail || !lijst) return <OudeMailbox beginTab={oudeTab ?? 'binnen'} klaargezet={klaargezet} />;

    return (
        <MailScherm
            klaargezet={klaargezet}
            begin={lijst.ok ? lijst.mails : []}
            afgehandeldVandaag={lijst.ok ? lijst.afgehandeldVandaag : 0}
            naam={naam}
            koppelen={s.ok === false && s.reden === 'koppelen' ? s.waarom : null}
            vragenNaam={bedrijf ? `Vragen ${bedrijf}` : 'Vragen'}
            openMail={mail ?? null}
        />
    );
}
