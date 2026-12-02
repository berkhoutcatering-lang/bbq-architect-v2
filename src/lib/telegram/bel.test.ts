import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { NextRequest } from 'next/server';
import { belBericht, leesUpdate, geheimKlopt, verwerkHerinneringen, verwerkUpdate, maakStuur, type Rpc, type Stuur } from './bel';

/* De Telegram-bel van de souschef. Wat hier bewaakt wordt, raakt Mathijs
   direct: geen dubbele of verdwenen herinnering, en een vreemde die de bot
   vindt kan niets lezen of afvinken. */

const ID = '0b6a3c1e-4f4e-4d55-9a57-6f1d2c3b4a59';
const ORG = '3f6f7bfd-4f0d-407e-b505-7c6ab0c2c879';
const URL_SOUSCHEF = 'https://claude.ai/artifact/souschef';

function privé(chatId = 222) {
    return { id: chatId, type: 'private' };
}

describe('belBericht', () => {
    it('zegt wat er op de planning stond en heeft drie knoppen', () => {
        const b = belBericht({ id: ID, tekst: 'Groothandel bestellen' }, URL_SOUSCHEF);
        expect(b.text).toBe('Souschef: dit stond op de planning: Groothandel bestellen. Gedaan?');
        const knoppen = b.reply_markup.inline_keyboard.flat();
        expect(knoppen).toEqual([
            { text: 'Gedaan', callback_data: `g:${ID}` },
            { text: 'Morgen', callback_data: `m:${ID}` },
            { text: 'Open souschef', url: URL_SOUSCHEF },
        ]);
    });
});

describe('leesUpdate', () => {
    it('leest /start met een koppelcode in een privégesprek', () => {
        expect(leesUpdate({ message: { message_id: 1, chat: privé(), text: '/start abcd2345' } }))
            .toEqual({ soort: 'start', chatId: 222, code: 'ABCD2345' });
    });
    it('negeert /start in een groep', () => {
        expect(leesUpdate({ message: { message_id: 1, chat: { id: -5, type: 'group' }, text: '/start ABCD2345' } }))
            .toEqual({ soort: 'negeer' });
    });
    it('leest een tik op Gedaan', () => {
        expect(leesUpdate({ callback_query: { id: 'cb1', data: `g:${ID}`, message: { message_id: 9, chat: privé(), text: 'x' } } }))
            .toEqual({ soort: 'knop', chatId: 222, actie: 'gedaan', id: ID, callbackId: 'cb1', messageId: 9, berichtTekst: 'x' });
    });
    it('leest een tik op Morgen', () => {
        const u = leesUpdate({ callback_query: { id: 'cb2', data: `m:${ID}`, message: { message_id: 9, chat: privé(), text: 'x' } } });
        expect(u).toMatchObject({ soort: 'knop', actie: 'morgen', id: ID });
    });
    it('negeert een knop met rommel of uit een groep', () => {
        expect(leesUpdate({ callback_query: { id: 'cb', data: 'g:1; drop table', message: { message_id: 9, chat: privé() } } }))
            .toEqual({ soort: 'negeer' });
        expect(leesUpdate({ callback_query: { id: 'cb', data: `g:${ID}`, message: { message_id: 9, chat: { id: -5, type: 'supergroup' } } } }))
            .toEqual({ soort: 'negeer' });
    });
    it('negeert alles wat geen bericht of knop is', () => {
        expect(leesUpdate(null)).toEqual({ soort: 'negeer' });
        expect(leesUpdate({ edited_message: {} })).toEqual({ soort: 'negeer' });
        expect(leesUpdate({ message: { message_id: 1, chat: privé(), text: 'hallo' } })).toEqual({ soort: 'negeer' });
    });
});

describe('geheimKlopt', () => {
    it('weigert zonder header, zonder verwachting en bij een ander geheim', () => {
        expect(geheimKlopt(null, 'x')).toBe(false);
        expect(geheimKlopt('x', undefined)).toBe(false);
        expect(geheimKlopt('', '')).toBe(false);
        expect(geheimKlopt('y', 'x')).toBe(false);
    });
    it('laat het juiste geheim door', () => {
        expect(geheimKlopt('x', 'x')).toBe(true);
    });
});

function nepRpc(antwoorden: Record<string, unknown>) {
    const calls: { fn: string; args: Record<string, unknown> }[] = [];
    const rpc: Rpc = async (fn, args) => {
        calls.push({ fn, args });
        return { data: (antwoorden[fn] ?? null) as never, error: null };
    };
    return { rpc, calls };
}

describe('verwerkHerinneringen', () => {
    const rij = { id: ID, organization_id: ORG, tekst: 'Groothandel bestellen', herinner_at: '2026-12-02T18:45:00Z', chat_id: 222 };

    it('stuurt per notitie één bericht en meldt het resultaat', async () => {
        const { rpc, calls } = nepRpc({ notities_te_bellen: [rij] });
        const stuur = vi.fn<Stuur>(async () => ({ ok: true }));
        const uit = await verwerkHerinneringen({ rpc, stuur, souschefUrl: URL_SOUSCHEF });
        expect(uit).toEqual({ verstuurd: 1, mislukt: 0 });
        expect(stuur).toHaveBeenCalledTimes(1);
        expect(stuur.mock.calls[0][0]).toBe('sendMessage');
        expect(stuur.mock.calls[0][1]).toMatchObject({ chat_id: 222, text: expect.stringContaining('Groothandel bestellen') });
        expect(calls.map((c) => c.fn)).toEqual(['notities_te_bellen', 'notitie_bel_resultaat']);
        expect(calls[1].args).toEqual({ p_id: ID, p_gelukt: true, p_fout: null });
    });

    it('een geblokkeerde bot wordt als fout bij de notitie gezet', async () => {
        const { rpc, calls } = nepRpc({ notities_te_bellen: [rij] });
        const stuur: Stuur = async () => ({ ok: false, description: 'Forbidden: bot was blocked by the user' });
        const uit = await verwerkHerinneringen({ rpc, stuur, souschefUrl: URL_SOUSCHEF });
        expect(uit).toEqual({ verstuurd: 0, mislukt: 1 });
        expect(calls[1].args).toEqual({ p_id: ID, p_gelukt: false, p_fout: 'Forbidden: bot was blocked by the user' });
    });

    it('Telegram onbereikbaar telt als fout, de rest gaat door', async () => {
        const tweede = { ...rij, id: '1b6a3c1e-4f4e-4d55-9a57-6f1d2c3b4a59' };
        const { rpc, calls } = nepRpc({ notities_te_bellen: [rij, tweede] });
        let n = 0;
        const stuur: Stuur = async () => { n += 1; if (n === 1) throw new Error('fetch failed'); return { ok: true }; };
        const uit = await verwerkHerinneringen({ rpc, stuur, souschefUrl: URL_SOUSCHEF });
        expect(uit).toEqual({ verstuurd: 1, mislukt: 1 });
        expect(calls[1].args).toMatchObject({ p_gelukt: false, p_fout: 'fetch failed' });
    });

    it('proef: vraagt zonder claimen en stuurt niets', async () => {
        const { rpc, calls } = nepRpc({ notities_te_bellen: [rij] });
        const stuur = vi.fn<Stuur>(async () => ({ ok: true }));
        const uit = await verwerkHerinneringen({ rpc, stuur, souschefUrl: URL_SOUSCHEF, proef: true });
        expect(stuur).not.toHaveBeenCalled();
        expect(calls).toEqual([{ fn: 'notities_te_bellen', args: { p_proef: true } }]);
        expect(uit).toEqual({ proef: true, berichten: [expect.stringContaining('Groothandel bestellen')] });
    });
});

describe('verwerkUpdate', () => {
    it('koppelt met een geldige code en zegt dat terug', async () => {
        const { rpc, calls } = nepRpc({ telegram_koppelen: { uitkomst: 'gekoppeld' } });
        const stuur = vi.fn<Stuur>(async () => ({ ok: true }));
        await verwerkUpdate({ soort: 'start', chatId: 222, code: 'ABCD2345' }, { rpc, stuur });
        expect(calls).toEqual([{ fn: 'telegram_koppelen', args: { p_code: 'ABCD2345', p_chat_id: 222 } }]);
        expect(stuur).toHaveBeenCalledWith('sendMessage', { chat_id: 222, text: 'Gekoppeld. Je krijgt hier de herinneringen van de souschef.' });
    });

    it('een ongeldige code: uitleg, geen koppeling', async () => {
        const { rpc } = nepRpc({ telegram_koppelen: { uitkomst: 'ongeldig' } });
        const stuur = vi.fn<Stuur>(async () => ({ ok: true }));
        await verwerkUpdate({ soort: 'start', chatId: 222, code: 'ABCD2345' }, { rpc, stuur });
        expect(stuur).toHaveBeenCalledWith('sendMessage', { chat_id: 222, text: 'Deze code werkt niet (meer). Maak een nieuwe in de souschef.' });
    });

    const knop = { soort: 'knop' as const, chatId: 222, id: ID, callbackId: 'cb1', messageId: 9, berichtTekst: 'Souschef: dit stond op de planning: Groothandel bestellen. Gedaan?' };

    it('knop uit een onbekend gesprek: alleen het tikje beantwoorden, niets afvinken', async () => {
        const { rpc, calls } = nepRpc({ telegram_org_van_chat: null });
        const stuur = vi.fn<Stuur>(async () => ({ ok: true }));
        await verwerkUpdate({ ...knop, actie: 'gedaan' }, { rpc, stuur });
        expect(calls.map((c) => c.fn)).toEqual(['telegram_org_van_chat']);
        expect(stuur).toHaveBeenCalledTimes(1);
        expect(stuur.mock.calls[0][0]).toBe('answerCallbackQuery');
    });

    it('Gedaan: afvinken met bron telegram en het bericht bijwerken zonder knoppen', async () => {
        const { rpc, calls } = nepRpc({ telegram_org_van_chat: ORG, notitie_afvinken: { uitkomst: 'gedaan' } });
        const stuur = vi.fn<Stuur>(async () => ({ ok: true }));
        await verwerkUpdate({ ...knop, actie: 'gedaan' }, { rpc, stuur });
        expect(calls[1]).toEqual({ fn: 'notitie_afvinken', args: { p_org: ORG, p_id: ID, p_bron: 'telegram' } });
        const bewerk = stuur.mock.calls.find((c) => c[0] === 'editMessageText');
        expect(bewerk?.[1]).toEqual({ chat_id: 222, message_id: 9, text: `${knop.berichtTekst}\n\nAfgevinkt.` });
    });

    it('Morgen: verzetten en de nieuwe tijd noemen (Amsterdam)', async () => {
        const { rpc, calls } = nepRpc({ telegram_org_van_chat: ORG, notitie_verzetten: { uitkomst: 'verzet', herinner_at: '2026-12-03T18:45:00+00:00' } });
        const stuur = vi.fn<Stuur>(async () => ({ ok: true }));
        await verwerkUpdate({ ...knop, actie: 'morgen' }, { rpc, stuur });
        expect(calls[1]).toEqual({ fn: 'notitie_verzetten', args: { p_org: ORG, p_id: ID } });
        const bewerk = stuur.mock.calls.find((c) => c[0] === 'editMessageText');
        expect(bewerk?.[1]).toMatchObject({ text: `${knop.berichtTekst}\n\nMorgen weer om 19:45.` });
    });

    it('een notitie die niet meer bestaat: zeggen, niets bewerken', async () => {
        const { rpc } = nepRpc({ telegram_org_van_chat: ORG, notitie_afvinken: { uitkomst: 'onbekend' } });
        const stuur = vi.fn<Stuur>(async () => ({ ok: true }));
        await verwerkUpdate({ ...knop, actie: 'gedaan' }, { rpc, stuur });
        expect(stuur.mock.calls.map((c) => c[0])).toEqual(['answerCallbackQuery']);
        expect(stuur.mock.calls[0][1]).toMatchObject({ text: 'Deze notitie bestaat niet meer.' });
    });

    it('negeer: niets', async () => {
        const { rpc, calls } = nepRpc({});
        const stuur = vi.fn<Stuur>(async () => ({ ok: true }));
        await verwerkUpdate({ soort: 'negeer' }, { rpc, stuur });
        expect(calls).toEqual([]);
        expect(stuur).not.toHaveBeenCalled();
    });
});

describe('maakStuur', () => {
    it('breekt een Telegram dat niet antwoordt af, zonder de sleutel in de fout', async () => {
        const hangt = ((_url: string, init: RequestInit) => new Promise((_ok, nee) => {
            init.signal?.addEventListener('abort', () => nee(new Error('aborted bot-geheim')));
        })) as unknown as typeof fetch;
        const stuur = maakStuur('bot-geheim', hangt, 20);
        await expect(stuur('sendMessage', {})).rejects.toThrow(/aborted \*\*\*/);
    });
});

/* De routes zelf: de poort. */
const rpcSpy = vi.fn();
vi.mock('@/lib/supabase-server', () => ({
    createServiceSupabase: () => ({ rpc: (...a: unknown[]) => { rpcSpy(...a); return Promise.resolve({ data: [], error: null }); } }),
}));

function verzoek(url: string, headers: Record<string, string>, body: unknown = {}) {
    return {
        url,
        headers: new Headers(headers),
        json: async () => body,
    } as unknown as NextRequest;
}

describe('de routes', () => {
    beforeEach(() => {
        rpcSpy.mockReset();
        process.env.HERINNERING_SECRET = 'herinnering-geheim';
        process.env.TELEGRAM_WEBHOOK_SECRET = 'webhook-geheim';
        process.env.TELEGRAM_BOT_TOKEN = 'token';
    });

    it('herinneringen zonder juiste Bearer: 401 en geen database', async () => {
        const { POST } = await import('@/app/api/telegram/herinneringen/route');
        const res = await POST(verzoek('https://ba.test/api/telegram/herinneringen', { authorization: 'Bearer fout' }));
        expect(res.status).toBe(401);
        expect(rpcSpy).not.toHaveBeenCalled();
    });

    it('herinneringen met de juiste Bearer: vraagt de database', async () => {
        const { POST } = await import('@/app/api/telegram/herinneringen/route');
        const res = await POST(verzoek('https://ba.test/api/telegram/herinneringen', { authorization: 'Bearer herinnering-geheim' }));
        expect(res.status).toBe(200);
        expect(rpcSpy).toHaveBeenCalledWith('notities_te_bellen', {});
    });

    it('herinneringen zonder bot-sleutel: 500 vóór er iets geclaimd wordt', async () => {
        delete process.env.TELEGRAM_BOT_TOKEN;
        const { POST } = await import('@/app/api/telegram/herinneringen/route');
        const res = await POST(verzoek('https://ba.test/api/telegram/herinneringen', { authorization: 'Bearer herinnering-geheim' }));
        expect(res.status).toBe(500);
        expect(rpcSpy).not.toHaveBeenCalled();
    });

    it('webhook met een verkeerd geheim: 200, niets gelezen', async () => {
        const { POST } = await import('@/app/api/telegram/webhook/route');
        const res = await POST(verzoek('https://ba.test/api/telegram/webhook', { 'x-telegram-bot-api-secret-token': 'fout' },
            { message: { message_id: 1, chat: privé(), text: '/start ABCD2345' } }));
        expect(res.status).toBe(200);
        expect(rpcSpy).not.toHaveBeenCalled();
    });

    it('de routes staan open voor Telegram en pg_net (geen inlogscherm)', () => {
        const proxy = readFileSync(path.resolve(__dirname, '../../proxy.ts'), 'utf8');
        expect(proxy).toContain("'/api/telegram/'");
    });
});
