// De echte database-kant van versturen en afhandelen. Alles gefilterd op de eigenaar van de mail.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { prioriteit } from './sorteer';
import type { MailDeur, MailKop } from './versturen';

const VELDEN = 'status, afgehandeld_hoe, map, gmail_id, thread_id, message_id_header, van_email, van_naam, klant_id';

function kop(r: Record<string, unknown> | null): MailKop | null {
    if (!r) return null;
    return {
        status: r.status as string, hoe: (r.afgehandeld_hoe as string | null) ?? null, map: r.map as string,
        gmailId: r.gmail_id as string, threadId: r.thread_id as string, messageId: (r.message_id_header as string | null) ?? null,
        references: null, vanEmail: r.van_email as string, vanNaam: (r.van_naam as string | null) ?? null, klantId: (r.klant_id as number | null) ?? null,
    };
}

export function maakDeur(svc: SupabaseClient, userId: string, orgId: string): MailDeur {
    const mijn = () => svc.from('mail_berichten');
    const nu = () => new Date().toISOString();
    const moet = (error: { message: string } | null) => { if (error) throw new Error(error.message); };
    return {
        async claim(mailId) {
            const { data, error } = await mijn().update({ status: 'bezig', updated_at: nu() }).eq('id', mailId).eq('user_id', userId).eq('status', 'open').select(VELDEN).maybeSingle();
            moet(error);
            return kop(data);
        },
        async laatLos(mailId) {
            moet((await mijn().update({ status: 'open', updated_at: nu() }).eq('id', mailId).eq('user_id', userId).eq('status', 'bezig')).error);
        },
        async rondAf(mailId, hoe) {
            moet((await mijn().update({ status: 'afgehandeld', afgehandeld_at: nu(), afgehandeld_hoe: hoe, updated_at: nu() }).eq('id', mailId).eq('user_id', userId)).error);
        },
        async conceptVerstuurd(mailId, c) {
            const { data } = await svc.from('mail_concepten').update({ status: 'verstuurd', onderwerp: c.onderwerp, tekst: c.tekst, updated_at: nu() })
                .eq('mail_id', mailId).eq('user_id', userId).eq('status', 'klaar').select('id');
            /* Zelf getypt zonder concept: toch bewaren, het is een voorbeeld voor later. */
            if (!data?.length) await svc.from('mail_concepten').insert({ mail_id: mailId, user_id: userId, status: 'verstuurd', onderwerp: c.onderwerp, tekst: c.tekst });
        },
        async logVerzonden(m) {
            moet((await svc.from('emails').insert({
                organization_id: orgId, klant_id: m.klantId, aan_email: m.aan, aan_naam: m.aanNaam ?? m.aan,
                onderwerp: m.onderwerp, inhoud: m.tekst, type: 'vrij', status: 'verzonden',
            })).error);
        },
        async zetOpen(mailId) {
            const { data, error } = await mijn().update({ status: 'open', afgehandeld_at: null, afgehandeld_hoe: null, updated_at: nu() })
                .eq('id', mailId).eq('user_id', userId).eq('status', 'afgehandeld').select(VELDEN).maybeSingle();
            moet(error);
            return kop(data);
        },
        async lees(mailId) {
            const { data } = await mijn().select(VELDEN).eq('id', mailId).eq('user_id', userId).maybeSingle();
            return kop(data);
        },
        async zetMap(mailId, map) {
            moet((await mijn().update({ map, map_bron: 'mathijs', map_reden: 'Door jou hier gezet', prio: prioriteit(map), updated_at: nu() }).eq('id', mailId).eq('user_id', userId)).error);
        },
        async bewaarRegel(vanEmail, map) {
            if (!vanEmail || map === 'verstuurd') return;
            moet((await svc.from('mail_regels').upsert({ user_id: userId, van_email: vanEmail, map }, { onConflict: 'user_id,van_email' })).error);
        },
        async labelId(naam) {
            const { data } = await svc.from('mail_stand').select('labels').eq('user_id', userId).maybeSingle();
            return ((data?.labels as Record<string, string> | null) ?? {})[naam] ?? null;
        },
    };
}
