/**
 * De Telegram-bel van de souschef.
 *
 * Notities met een herinnermoment staan in de database (migratie
 * 20261202150000_souschef_notities). Elke 5 minuten roept pg_cron via pg_net
 * /api/telegram/herinneringen aan; die claimt wat aan de beurt is en stuurt per
 * notitie één bericht met Gedaan / Morgen / Open souschef. Een tik komt binnen
 * op /api/telegram/webhook.
 *
 * Alles hier is los van Next en Supabase te testen: de routes geven een rpc-
 * en een stuur-functie mee.
 */

import { createHash, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
export type Stuur = (methode: string, body: Record<string, unknown>) => Promise<{ ok: boolean; description?: string }>;

type Knop = { text: string; callback_data: string } | { text: string; url: string };
export interface BelBericht {
    text: string;
    reply_markup: { inline_keyboard: Knop[][] };
}

export function belBericht(n: { id: string; tekst: string }, souschefUrl: string): BelBericht {
    return {
        text: `Souschef: dit stond op de planning: ${n.tekst}. Gedaan?`,
        reply_markup: {
            inline_keyboard: [
                [{ text: 'Gedaan', callback_data: `g:${n.id}` }, { text: 'Morgen', callback_data: `m:${n.id}` }],
                [{ text: 'Open souschef', url: souschefUrl }],
            ],
        },
    };
}

export type Update =
    | { soort: 'start'; chatId: number; code: string }
    | { soort: 'knop'; chatId: number; actie: 'gedaan' | 'morgen'; id: string; callbackId: string; messageId: number; berichtTekst: string }
    | { soort: 'negeer' };

const Chat = z.object({ id: z.number().int(), type: z.string() });
const Bericht = z.object({ message_id: z.number().int(), chat: Chat, text: z.string().optional() });
const TelegramUpdate = z.object({
    message: Bericht.optional(),
    callback_query: z.object({ id: z.string(), data: z.string().optional(), message: Bericht.optional() }).optional(),
});
const START = /^\/start\s+([A-Za-z0-9]{8})\s*$/;
const KNOP = /^([gm]):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** Alleen privégesprekken; al het andere (groepen, bewerkte berichten, rommel) wordt genegeerd. */
export function leesUpdate(update: unknown): Update {
    const p = TelegramUpdate.safeParse(update ?? {});
    if (!p.success) return { soort: 'negeer' };
    const { message, callback_query: cb } = p.data;
    if (message && message.chat.type === 'private') {
        const m = START.exec(message.text ?? '');
        if (m) return { soort: 'start', chatId: message.chat.id, code: m[1].toUpperCase() };
        return { soort: 'negeer' };
    }
    if (cb?.message && cb.message.chat.type === 'private') {
        const m = KNOP.exec(cb.data ?? '');
        if (!m) return { soort: 'negeer' };
        return {
            soort: 'knop',
            chatId: cb.message.chat.id,
            actie: m[1] === 'g' ? 'gedaan' : 'morgen',
            id: m[2].toLowerCase(),
            callbackId: cb.id,
            messageId: cb.message.message_id,
            berichtTekst: cb.message.text ?? '',
        };
    }
    return { soort: 'negeer' };
}

/** Tijdconstant; zonder verwachting (geheim niet ingesteld) nooit waar. */
export function geheimKlopt(header: string | null, verwacht: string | undefined): boolean {
    if (!header || !verwacht) return false;
    const a = createHash('sha256').update(header).digest();
    const b = createHash('sha256').update(verwacht).digest();
    return timingSafeEqual(a, b);
}

interface TeBellen { id: string; organization_id: string; tekst: string; herinner_at: string; chat_id: number }

export async function verwerkHerinneringen(o: { rpc: Rpc; stuur: Stuur; souschefUrl: string; proef?: boolean }):
    Promise<{ verstuurd: number; mislukt: number } | { proef: true; berichten: string[] }> {
    if (o.proef) {
        const { data, error } = await o.rpc('notities_te_bellen', { p_proef: true });
        if (error) throw new Error(error.message);
        const rijen = (data ?? []) as TeBellen[];
        return { proef: true, berichten: rijen.map((r) => belBericht(r, o.souschefUrl).text) };
    }

    const { data, error } = await o.rpc('notities_te_bellen', {});
    if (error) throw new Error(error.message);
    let verstuurd = 0;
    let mislukt = 0;
    for (const r of (data ?? []) as TeBellen[]) {
        let uit: { ok: boolean; description?: string };
        try {
            uit = await o.stuur('sendMessage', { chat_id: r.chat_id, ...belBericht(r, o.souschefUrl) });
        } catch (e) {
            uit = { ok: false, description: e instanceof Error ? e.message : String(e) };
        }
        await o.rpc('notitie_bel_resultaat', { p_id: r.id, p_gelukt: uit.ok, p_fout: uit.ok ? null : (uit.description ?? 'onbekende fout') });
        if (uit.ok) verstuurd += 1; else mislukt += 1;
    }
    return { verstuurd, mislukt };
}

function kloktijd(iso: string): string {
    return new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit', hour12: false })
        .format(new Date(iso));
}

export async function verwerkUpdate(u: Update, o: { rpc: Rpc; stuur: Stuur }): Promise<void> {
    if (u.soort === 'negeer') return;

    if (u.soort === 'start') {
        const { data } = await o.rpc('telegram_koppelen', { p_code: u.code, p_chat_id: u.chatId });
        const gelukt = (data as { uitkomst?: string } | null)?.uitkomst === 'gekoppeld';
        await o.stuur('sendMessage', {
            chat_id: u.chatId,
            text: gelukt
                ? 'Gekoppeld. Je krijgt hier de herinneringen van de souschef.'
                : 'Deze code werkt niet (meer). Maak een nieuwe in de souschef.',
        });
        return;
    }

    const { data: org } = await o.rpc('telegram_org_van_chat', { p_chat_id: u.chatId });
    if (typeof org !== 'string') {
        await o.stuur('answerCallbackQuery', { callback_query_id: u.callbackId });
        return;
    }

    let toevoeging: string | null = null;
    if (u.actie === 'gedaan') {
        const { data } = await o.rpc('notitie_afvinken', { p_org: org, p_id: u.id, p_bron: 'telegram' });
        if ((data as { uitkomst?: string } | null)?.uitkomst === 'gedaan') toevoeging = 'Afgevinkt.';
    } else {
        const { data } = await o.rpc('notitie_verzetten', { p_org: org, p_id: u.id });
        const r = data as { uitkomst?: string; herinner_at?: string } | null;
        if (r?.uitkomst === 'verzet' && r.herinner_at) toevoeging = `Morgen weer om ${kloktijd(r.herinner_at)}.`;
    }

    if (!toevoeging) {
        await o.stuur('answerCallbackQuery', { callback_query_id: u.callbackId, text: 'Deze notitie bestaat niet meer.' });
        return;
    }
    await o.stuur('answerCallbackQuery', { callback_query_id: u.callbackId, text: toevoeging });
    await o.stuur('editMessageText', { chat_id: u.chatId, message_id: u.messageId, text: `${u.berichtTekst}\n\n${toevoeging}` });
}

/** Eén Telegram-aanroep. De sleutel komt nooit in een foutmelding terecht.
 *  Na `wachtMs` zonder antwoord breekt hij af, zodat één hangende aanroep
 *  de hele ronde niet over de tijdslimiet van de route duwt. */
export function maakStuur(token: string, f: typeof fetch = fetch, wachtMs = 8000): Stuur {
    return async (methode, body) => {
        try {
            const r = await f(`https://api.telegram.org/bot${token}/${methode}`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(body),
                signal: AbortSignal.timeout(wachtMs),
            });
            const j = (await r.json().catch(() => null)) as { ok?: boolean; description?: string } | null;
            return { ok: j?.ok === true, description: j?.description ?? `HTTP ${r.status}` };
        } catch (e) {
            const m = e instanceof Error ? e.message : String(e);
            throw new Error(m.split(token).join('***'));
        }
    };
}

/** Het adres van de souschef voor de knop "Open souschef". */
export function souschefUrl(): string {
    return process.env.SOUSCHEF_URL || 'https://claude.ai/artifact/MiwUoki6SSuYqk5u99xxpL';
}
