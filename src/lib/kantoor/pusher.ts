/**
 * Pusher — een pushmelding op je telefoon zodra er iets van jou nodig is.
 *
 * Wanneer:
 *   - om 07:00 het ochtendlijstje (één melding, als er keuzes zijn);
 *   - een ketting in de modus 'echt' die op jou wacht met akkoordniveau 2
 *     (los: per stuk), of met plan.rood = true. Eén keer per ketting (gepusht_at).
 * Nooit: schaduwkettingen. Nooit tussen 21:00 en 07:00 (Amsterdam); wat dan
 * binnenkomt, gaat mee in de eerstvolgende ronde.
 *
 * Techniek: Web Push met VAPID (web-push). sw.js toont de melding al.
 * Sleutels: VAPID_PUBLIC_KEY en VAPID_PRIVATE_KEY (alleen server). De pagina
 * /kantoor/vandaag geeft de publieke sleutel zelf door aan de telefoon.
 */
import { alleenEcht, laadModi } from './schaduw';
import type { SupabaseClient } from '@supabase/supabase-js';

export interface Melding { title: string; body: string; url: string; tag: string }

/** 07:00 tot 21:00 Amsterdamse tijd. */
export function magPushen(nu: Date): boolean {
    const uur = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', hour: '2-digit', hour12: false }).format(nu));
    return uur >= 7 && uur < 21;
}

export interface Abonnement { id: string; endpoint: string; p256dh: string; auth: string }

export type Verstuurder = (abo: Abonnement, payload: string) => Promise<{ statusCode: number }>;

let vapidGezet = false;

/** De echte verstuurder (web-push). Gooit als de sleutels ontbreken. */
export async function webPushVerstuurder(): Promise<Verstuurder> {
    const pub = process.env.VAPID_PUBLIC_KEY;
    const priv = process.env.VAPID_PRIVATE_KEY;
    if (!pub || !priv) throw new Error('VAPID-sleutels ontbreken');
    const webpush = (await import('web-push')).default;
    if (!vapidGezet) {
        webpush.setVapidDetails('mailto:info@hop-bites.nl', pub, priv);
        vapidGezet = true;
    }
    return async (abo, payload) => {
        const r = await webpush.sendNotification(
            { endpoint: abo.endpoint, keys: { p256dh: abo.p256dh, auth: abo.auth } },
            payload,
            { TTL: 6 * 3600, urgency: 'normal' },
        );
        return { statusCode: r.statusCode };
    };
}

export interface PushUitslag { verstuurd: number; mislukt: number; opgeruimd: number }

/** Wie nu eigenaar is. Een telefoon van iemand die weg is of alleen telt, krijgt niets. */
export async function eigenaren(sb: SupabaseClient, orgId: string): Promise<string[]> {
    const { data, error } = await sb.from('organization_members').select('user_id').eq('organization_id', orgId).eq('role', 'Admin').eq('status', 'active');
    if (error) throw new Error(`eigenaren lezen: ${error.message}`);
    return (data ?? []).map((r) => r.user_id as string).filter(Boolean);
}

/** Stuur één melding naar de telefoons van de eigenaren, of met `userId` alleen naar die van hem. Verlopen abonnementen (404/410) gaan weg. */
export async function pushNaarOrg(sb: SupabaseClient, orgId: string, m: Melding, stuur: Verstuurder, userId?: string): Promise<PushUitslag> {
    const uit: PushUitslag = { verstuurd: 0, mislukt: 0, opgeruimd: 0 };
    const wie = (await eigenaren(sb, orgId)).filter((id) => !userId || id === userId);
    if (!wie.length) return uit;
    const { data, error } = await sb.from('kantoor_push_abonnementen').select('id, endpoint, p256dh, auth').eq('organization_id', orgId).in('user_id', wie);
    if (error) throw new Error(`abonnementen lezen: ${error.message}`);
    const payload = JSON.stringify({ title: m.title, body: m.body, tag: m.tag, data: { url: m.url }, actions: [{ action: 'view', title: 'Openen' }] });
    for (const abo of (data ?? []) as Abonnement[]) {
        try {
            await stuur(abo, payload);
            uit.verstuurd++;
            await sb.from('kantoor_push_abonnementen').update({ laatst_ok_at: new Date().toISOString() }).eq('id', abo.id);
        } catch (e) {
            const code = (e as { statusCode?: number })?.statusCode;
            if (code === 404 || code === 410) {
                await sb.from('kantoor_push_abonnementen').delete().eq('id', abo.id);
                uit.opgeruimd++;
            } else {
                uit.mislukt++;
            }
        }
    }
    return uit;
}

interface Open { id: string; organization_id: string; soort: string; akkoord_niveau: number; plan: Record<string, unknown> }

/** Meldingen voor kettingen die nu iets van jou nodig hebben (niveau 2 of rood). Eén keer per ketting. */
export async function stuurOpenMeldingen(sb: SupabaseClient, stuur: Verstuurder, nu = new Date()): Promise<PushUitslag & { kettingen: number; rust: boolean }> {
    const uit = { verstuurd: 0, mislukt: 0, opgeruimd: 0, kettingen: 0, rust: !magPushen(nu) };
    if (uit.rust) return uit;
    const modi = await laadModi(sb);
    const { data, error } = await alleenEcht(sb
        .from('kantoor_ketens')
        .select('id, organization_id, soort, akkoord_niveau, plan'), modi)
        .eq('status', 'wacht_op_jou')
        .is('gepusht_at', null)
        .limit(50);
    if (error) throw new Error(`open kettingen lezen: ${error.message}`);
    const nodig = ((data ?? []) as Open[]).filter((k) => k.akkoord_niveau >= 2 || k.plan?.rood === true);
    for (const k of nodig) {
        const r = await pushNaarOrg(sb, k.organization_id, {
            title: k.plan?.rood === true ? 'Er is iets rood' : 'Er wacht iets op jou',
            /* Geen titel: daar staat een naam of bedrag in, en dit komt op een vergrendeld scherm. */
            body: 'Tik om te kijken.',
            url: `/kantoor/vandaag#${k.id}`,
            tag: `kantoor-${k.id}`,
        }, stuur);
        uit.verstuurd += r.verstuurd; uit.mislukt += r.mislukt; uit.opgeruimd += r.opgeruimd;
        if (r.verstuurd > 0) {
            await sb.from('kantoor_ketens').update({ gepusht_at: nu.toISOString() }).eq('id', k.id);
            uit.kettingen++;
        }
    }
    return uit;
}
