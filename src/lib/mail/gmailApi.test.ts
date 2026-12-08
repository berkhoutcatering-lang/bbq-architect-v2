import { describe, expect, it } from 'vitest';
import { GmailToegangFout } from '@/lib/souschef/gmail';
import { maakGmail } from './gmailApi';

type Antwoord = { status?: number; json?: unknown };
function nep(antwoorden: Record<string, Antwoord | ((body: unknown) => Antwoord)>) {
    const verzoeken: { methode: string; pad: string; body: unknown }[] = [];
    const f = (async (url: string, init?: RequestInit) => {
        const u = new URL(url);
        const pad = u.pathname.replace('/gmail/v1/users/me', '') + u.search;
        const body = init?.body ? JSON.parse(String(init.body)) : null;
        verzoeken.push({ methode: init?.method ?? 'GET', pad, body });
        const sleutel = Object.keys(antwoorden).find((k) => pad.startsWith(k));
        const a = sleutel ? antwoorden[sleutel] : { status: 404 };
        const r = typeof a === 'function' ? a(body) : a;
        return new Response(JSON.stringify(r.json ?? {}), { status: r.status ?? 200 });
    }) as unknown as typeof fetch;
    return { f, verzoeken };
}

describe('maakGmail', () => {
    it('verstuurt in hetzelfde gesprek', async () => {
        const n = nep({ '/messages/send': { json: { id: 'n1', threadId: 't1' } } });
        const r = await maakGmail('tok', n.f).verstuur('UkFX', 't1');
        expect(r).toEqual({ id: 'n1', threadId: 't1' });
        expect(n.verzoeken[0]).toMatchObject({ methode: 'POST', pad: '/messages/send', body: { raw: 'UkFX', threadId: 't1' } });
    });
    it('zet history om naar gebeurtenissen', async () => {
        const n = nep({ '/history': { json: { historyId: '200', history: [
            { messagesAdded: [{ message: { id: 'g1', threadId: 't1', labelIds: ['INBOX', 'UNREAD'] } }] },
            { labelsRemoved: [{ message: { id: 'g2', threadId: 't2' }, labelIds: ['INBOX'] }] },
        ] } } });
        const r = await maakGmail('tok', n.f).historieSinds('100');
        expect(r).toEqual({ historyId: '200', gebeurtenissen: [
            { soort: 'nieuw', gmailId: 'g1', threadId: 't1', labels: ['INBOX', 'UNREAD'] },
            { soort: 'label_weg', gmailId: 'g2', labels: ['INBOX'] },
        ] });
        expect(n.verzoeken[0].pad).toContain('startHistoryId=100');
    });
    it('history te oud → opnieuw beginnen', async () => {
        const n = nep({ '/history': { status: 404 } });
        expect(await maakGmail('tok', n.f).historieSinds('1')).toEqual({ te_oud: true });
    });
    it('401 is een verlopen koppeling', async () => {
        const n = nep({ '/messages': { status: 401 } });
        await expect(maakGmail('tok', n.f).lijstBerichten('in:inbox', 10)).rejects.toBeInstanceOf(GmailToegangFout);
    });
    it('maakt alleen ontbrekende labels aan', async () => {
        const n = nep({
            '/labels': (body) => (body ? { json: { id: 'L-nieuw', name: (body as { name: string }).name } } : { json: { labels: [{ id: 'L1', name: 'BBQ/Aanvragen' }] } }),
        });
        const r = await maakGmail('tok', n.f).zorgVoorLabels(['BBQ/Aanvragen', 'BBQ/Facturen']);
        expect(r).toEqual({ 'BBQ/Aanvragen': 'L1', 'BBQ/Facturen': 'L-nieuw' });
        expect(n.verzoeken.filter((v) => v.methode === 'POST').map((v) => v.body)).toEqual([{ name: 'BBQ/Facturen', labelListVisibility: 'labelShow', messageListVisibility: 'show' }]);
    });
    it('wijzigt labels van een bericht', async () => {
        const n = nep({ '/messages/g1/modify': { json: {} } });
        await maakGmail('tok', n.f).wijzigLabels('g1', { eraf: ['INBOX', 'UNREAD'] });
        expect(n.verzoeken[0]).toMatchObject({ methode: 'POST', body: { addLabelIds: [], removeLabelIds: ['INBOX', 'UNREAD'] } });
    });
    it('lijst bladert door tot het maximum', async () => {
        let keer = 0;
        const n = nep({ '/messages?': () => (++keer === 1
            ? { json: { messages: [{ id: 'a' }, { id: 'b' }], nextPageToken: 'p2' } }
            : { json: { messages: [{ id: 'c' }, { id: 'd' }] } }) });
        expect(await maakGmail('tok', n.f).lijstBerichten('in:inbox', 3)).toEqual(['a', 'b', 'c']);
    });
    it('labelt veel berichten in stukken van 1000', async () => {
        const n = nep({ '/messages/batchModify': { json: {} } });
        const ids = Array.from({ length: 1500 }, (_, i) => `g${i}`);
        await maakGmail('tok', n.f).labelsVoorVeel(ids, { erbij: ['L1'] });
        expect(n.verzoeken.map((v) => (v.body as { ids: string[] }).ids.length)).toEqual([1000, 500]);
        expect(n.verzoeken[0].body).toMatchObject({ addLabelIds: ['L1'], removeLabelIds: [] });
    });
    it('labelt niets bij een lege lijst', async () => {
        const n = nep({});
        await maakGmail('tok', n.f).labelsVoorVeel([], { erbij: ['L1'] });
        expect(n.verzoeken).toEqual([]);
    });
});
