import { describe, expect, it } from 'vitest';
import { GmailToegangFout } from '@/lib/souschef/gmail';
import { GmailTeDrukFout, MailOnzekerFout, maakGmail } from './gmailApi';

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

describe('maakGmail: als Gmail hapert', () => {
    const geenWacht = async () => {};
    const limiet = (reden: string) => ({ status: 403, json: { error: { code: 403, errors: [{ reason: reden }] } } });

    it('te druk (429): even wachten en opnieuw proberen', async () => {
        let keer = 0;
        const n = nep({ '/messages': () => (++keer < 3 ? { status: 429 } : { json: { messages: [{ id: 'a' }] } }) });
        expect(await maakGmail('tok', n.f, geenWacht).lijstBerichten('in:inbox', 10)).toEqual(['a']);
        expect(n.verzoeken).toHaveLength(3);
    });
    it('403 met een limiet-reden is geen verlopen koppeling: na vijf keer wachten stopt het, met de reden van Google erbij', async () => {
        const n = nep({ '/messages': limiet('userRateLimitExceeded') });
        const fout = await maakGmail('tok', n.f, geenWacht).lijstBerichten('in:inbox', 10).catch((e: unknown) => e);
        expect(fout).toBeInstanceOf(Error);
        expect(fout).not.toBeInstanceOf(GmailToegangFout);
        expect((fout as Error).message).toContain('userRateLimitExceeded');
        expect(n.verzoeken).toHaveLength(6);
    });
    it('403 zonder limiet-reden blijft een verlopen koppeling, zonder opnieuw proberen', async () => {
        const n = nep({ '/messages': limiet('insufficientPermissions') });
        await expect(maakGmail('tok', n.f, geenWacht).lijstBerichten('in:inbox', 10)).rejects.toBeInstanceOf(GmailToegangFout);
        expect(n.verzoeken).toHaveLength(1);
    });
    it('Gmail even plat (503) bij lezen: opnieuw proberen', async () => {
        let keer = 0;
        const n = nep({ '/messages/g1': () => (++keer < 2 ? { status: 503 } : { json: { id: 'g1' } }) });
        expect(await maakGmail('tok', n.f, geenWacht).haalVol('g1')).toEqual({ id: 'g1' });
        expect(n.verzoeken).toHaveLength(2);
    });
    it('Gmail even plat bij versturen: niet opnieuw, anders gaat de mail misschien twee keer', async () => {
        const n = nep({ '/messages/send': { status: 503 } });
        await expect(maakGmail('tok', n.f, geenWacht).verstuur('UkFX')).rejects.toThrow('Gmail gaf 503');
        expect(n.verzoeken).toHaveLength(1);
    });
    it('versturen zonder duidelijk antwoord is "onzeker"; een weigering is dat niet', async () => {
        const wegvallend = (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch;
        await expect(maakGmail('tok', wegvallend, geenWacht).verstuur('UkFX')).rejects.toBeInstanceOf(MailOnzekerFout);
        const half = (async () => new Response('{"id":"n1', { status: 200 })) as unknown as typeof fetch;
        await expect(maakGmail('tok', half, geenWacht).verstuur('UkFX')).rejects.toBeInstanceOf(MailOnzekerFout);
        const fout = (status: number) => maakGmail('tok', nep({ '/messages/send': { status } }).f, geenWacht).verstuur('UkFX').catch((e: unknown) => e);
        expect(await fout(500)).toBeInstanceOf(MailOnzekerFout);
        expect(await fout(400)).not.toBeInstanceOf(MailOnzekerFout);
        expect(await fout(401)).toBeInstanceOf(GmailToegangFout);
        expect(await fout(429)).toBeInstanceOf(GmailTeDrukFout);
    });
    it('te druk bij versturen: wel opnieuw, want de mail is dan nog niet aangenomen', async () => {
        let keer = 0;
        const n = nep({ '/messages/send': () => (++keer < 2 ? { status: 429 } : { json: { id: 'n1', threadId: 't1' } }) });
        expect(await maakGmail('tok', n.f, geenWacht).verstuur('UkFX')).toEqual({ id: 'n1', threadId: 't1' });
        expect(n.verzoeken).toHaveLength(2);
    });
    it('labels wijzigen mag na een 503 opnieuw (twee keer hetzelfde label zetten kan geen kwaad)', async () => {
        let keer = 0;
        const n = nep({ '/messages/g1/modify': () => (++keer < 2 ? { status: 503 } : { json: {} }) });
        await maakGmail('tok', n.f, geenWacht).wijzigLabels('g1', { eraf: ['INBOX'] });
        expect(n.verzoeken).toHaveLength(2);
    });
});

/** Een klok die alleen vooruit gaat als er gewacht wordt. */
function nepKlok() {
    let nu = 1_000_000;
    const pauzes: number[] = [];
    return { nu: () => nu, wacht: async (ms: number) => { pauzes.push(ms); nu += ms; }, pauzes };
}
const som = (x: number[]) => x.reduce((a, b) => a + b, 0);

describe('maakGmail: tempo, want Google telt eenheden per minuut', () => {
    const limiet = (reden: string, bericht?: string) => ({ status: 403, json: { error: { code: 403, message: bericht, errors: [{ reason: reden }] } } });

    it('volledige mails kosten 60 eenheden: tien mogen direct, daarna 50 eenheden per seconde', async () => {
        const n = nep({ '/messages/': { json: { id: 'x' } } });
        const k = nepKlok();
        const g = maakGmail('tok', n.f, k.wacht, k.nu);
        for (let i = 0; i < 10; i++) await g.haalVol(`g${i}`);
        expect(k.pauzes).toEqual([]);
        for (let i = 10; i < 30; i++) await g.haalVol(`g${i}`);
        /* 20 mails × 60 eenheden op 50 per seconde = 24 seconden. */
        expect(som(k.pauzes)).toBeGreaterThanOrEqual(24_000);
        expect(som(k.pauzes)).toBeLessThan(25_000);
    });
    it('alleen kopregels kost 20 eenheden: daarvan gaan er dertig zonder wachten', async () => {
        const n = nep({ '/messages/': { json: { id: 'x' } } });
        const k = nepKlok();
        const g = maakGmail('tok', n.f, k.wacht, k.nu);
        for (let i = 0; i < 30; i++) await g.haalMeta(`g${i}`);
        expect(k.pauzes).toEqual([]);
    });
    it('blijft in een volle minuut onder de 6000 eenheden van Google', async () => {
        const n = nep({ '/messages/': { json: { id: 'x' } } });
        const k = nepKlok();
        const g = maakGmail('tok', n.f, k.wacht, k.nu);
        const begin = k.nu();
        let eenheden = 0;
        /* Begrensd op 200 mails: zonder tempo staat de klok stil en zou dit nooit stoppen. */
        for (let i = 0; i < 200; i++) {
            await g.haalVol(`g${i}`);
            if (k.nu() - begin >= 60_000) break;
            eenheden += 60;
        }
        /* 600 vooruit en 50 per seconde: 3600 in de eerste minuut. Het scherm vraagt in aanroepen van een halve minuut die elk
           opnieuw 600 vooruit mogen: twee in één minuut is 4200, drie 4800. De rest is voor wat hij intussen zelf opent of zoekt. */
        expect(eenheden).toBeLessThanOrEqual(3700);
        expect(eenheden).toBeGreaterThan(3000);
    });
    it('te druk (403 met limiet-reden): geduldig opnieuw, eerst een seconde en dan steeds langer', async () => {
        let keer = 0;
        const n = nep({ '/messages/g1': () => (++keer <= 4 ? limiet('rateLimitExceeded') : { json: { id: 'g1' } }) });
        const k = nepKlok();
        expect(await maakGmail('tok', n.f, k.wacht, k.nu).haalVol('g1')).toEqual({ id: 'g1' });
        expect(k.pauzes).toHaveLength(4);
        [1000, 2000, 4000, 8000].forEach((minstens, i) => {
            expect(k.pauzes[i]).toBeGreaterThanOrEqual(minstens);
            expect(k.pauzes[i]).toBeLessThan(minstens + 1000);
        });
    });
    it('zegt Google tot wanneer het wachten moet, dan wachten we tot dan', async () => {
        const k = nepKlok();
        const tot = new Date(k.nu() + 7000).toISOString();
        let keer = 0;
        const n = nep({ '/messages/g1': () => (++keer === 1 ? limiet('userRateLimitExceeded', `User-rate limit exceeded.  Retry after ${tot}`) : { json: { id: 'g1' } }) });
        expect(await maakGmail('tok', n.f, k.wacht, k.nu).haalVol('g1')).toEqual({ id: 'g1' });
        expect(k.pauzes).toHaveLength(1);
        expect(k.pauzes[0]).toBeGreaterThanOrEqual(7000);
        expect(k.pauzes[0]).toBeLessThan(9000);
    });
    it('direct na een weigering wacht ook het volgende verzoek minstens een seconde', async () => {
        let keer = 0;
        const n = nep({ '/messages/g1': () => (++keer === 1 ? limiet('rateLimitExceeded') : { json: { id: 'g1' } }), '/messages/g2': { json: { id: 'g2' } } });
        const pauzes: number[] = [];
        /* De klok staat stil: er is sinds de weigering geen tijd verstreken. */
        const g = maakGmail('tok', n.f, async (ms) => { pauzes.push(ms); }, () => 5000);
        await g.haalVol('g1');
        await g.haalMeta('g2');
        expect(pauzes).toHaveLength(2);
        expect(pauzes[1]).toBeGreaterThanOrEqual(1000);
    });
    it('een storing bij Gmail (503) houdt de korte pauzes van eerst', async () => {
        const n = nep({ '/messages/g1': { status: 503 } });
        const k = nepKlok();
        await expect(maakGmail('tok', n.f, k.wacht, k.nu).haalVol('g1')).rejects.toThrow('Gmail gaf 503');
        expect(k.pauzes).toEqual([500, 1500]);
    });
    it('hooguit zes verzoeken tegelijk onderweg', async () => {
        let onderweg = 0;
        let piek = 0;
        const f = (async () => {
            onderweg++;
            piek = Math.max(piek, onderweg);
            await new Promise((r) => setTimeout(r, 5));
            onderweg--;
            return new Response('{}');
        }) as unknown as typeof fetch;
        const g = maakGmail('tok', f, async () => {});
        await Promise.all(Array.from({ length: 20 }, (_, i) => g.haalMeta(`g${i}`)));
        expect(piek).toBe(6);
    });
});

describe('maakGmail: stevigheid', () => {
    it('een verzoek dat stukloopt geeft zijn plek terug: de volgende gaan gewoon door', async () => {
        let keer = 0;
        const f = (async () => { if (++keer <= 6) throw new Error('verbinding weg'); return new Response('{"id":"x"}'); }) as unknown as typeof fetch;
        const g = maakGmail('tok', f, async () => {});
        const eerst = await Promise.allSettled(Array.from({ length: 6 }, (_, i) => g.haalMeta(`a${i}`)));
        expect(eerst.every((r) => r.status === 'rejected')).toBe(true);
        expect(await Promise.all(Array.from({ length: 8 }, (_, i) => g.haalMeta(`b${i}`)))).toHaveLength(8);
    });
    it('een verzoek dat herhaald mag worden krijgt een tijdsgrens mee: een verbinding die blijft hangen houdt de ronde niet eindeloos vast', async () => {
        const grenzen: unknown[] = [];
        const f = (async (_url: string, init?: RequestInit) => { grenzen.push(init?.signal); return new Response('{}'); }) as unknown as typeof fetch;
        await maakGmail('tok', f).haalMeta('g1');
        expect(grenzen[0]).toBeInstanceOf(AbortSignal);
    });
    it('versturen krijgt geen tijdsgrens: breken we dat af, dan weten we niet of de mail al weg is', async () => {
        const grenzen: unknown[] = [];
        const f = (async (_url: string, init?: RequestInit) => { grenzen.push(init?.signal); return new Response('{"id":"n1","threadId":"t1"}'); }) as unknown as typeof fetch;
        await maakGmail('tok', f).verstuur('UkFX');
        expect(grenzen).toEqual([undefined]);
    });
    it('breekt het antwoord van Gmail halverwege af, dan is dat een fout en geen lege mail of een kortere lijst', async () => {
        /* Gmail zei al "200", daarna viel de verbinding weg (of ging de tijdsgrens af) tijdens het lezen. */
        const half = () => new Response(new ReadableStream<Uint8Array>({
            start(c) { c.enqueue(new TextEncoder().encode('{"id":"g1","payl')); c.error(new DOMException('The operation was aborted due to timeout', 'TimeoutError')); },
        }));
        const g = maakGmail('tok', (async () => half()) as unknown as typeof fetch, async () => {});
        await expect(g.haalVol('g1')).rejects.toThrow('timeout');
        await expect(g.lijstBerichten('in:inbox', 10)).rejects.toThrow('timeout');
        await expect(g.historieSinds('100')).rejects.toThrow('timeout');
    });
    it('een antwoord dat netjes eindigt maar niet compleet is, is ook een fout', async () => {
        const f = (async () => new Response('{"id":"g1","payl')) as unknown as typeof fetch;
        await expect(maakGmail('tok', f).haalVol('g1')).rejects.toThrow();
    });
    it('een leeg antwoord (labels zetten voor veel mails tegelijk) is gewoon gelukt', async () => {
        const f = (async () => new Response(null, { status: 204 })) as unknown as typeof fetch;
        await expect(maakGmail('tok', f).labelsVoorVeel(['a'], { erbij: ['L'] })).resolves.toBeUndefined();
    });
    it('te veel verzoeken is een eigen soort fout, zodat de ronde weet dat nog meer vragen geen zin heeft', async () => {
        const n = nep({ '/messages': { status: 429 } });
        const fout = await maakGmail('tok', n.f, async () => {}).lijstBerichten('in:inbox', 10).catch((e: unknown) => e);
        expect(fout).toBeInstanceOf(GmailTeDrukFout);
        expect(fout).not.toBeInstanceOf(GmailToegangFout);
    });
    it('history: elke melding weet bij welk punt in de geschiedenis hij hoort', async () => {
        const n = nep({ '/history': { json: { historyId: '300', history: [
            { id: '210', messagesAdded: [{ message: { id: 'g1', threadId: 't1', labelIds: ['INBOX'] } }] },
            { id: '220', labelsRemoved: [{ message: { id: 'g2', threadId: 't2' }, labelIds: ['INBOX'] }] },
        ] } } });
        const r = await maakGmail('tok', n.f).historieSinds('200');
        expect('gebeurtenissen' in r && r.gebeurtenissen.map((g) => g.historieId)).toEqual(['210', '220']);
    });
});
