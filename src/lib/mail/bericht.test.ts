import { describe, expect, it } from 'vitest';
import type { RuwBericht } from '@/lib/souschef/gmail';
import { leesFeiten, leesTekst, vanMij } from './bericht';

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');

function bericht(o: { koppen?: Record<string, string>; labels?: string[]; delen?: NonNullable<RuwBericht['payload']>['parts']; body?: string; mime?: string }): RuwBericht {
    return {
        id: 'm1', threadId: 't1', labelIds: o.labels ?? ['INBOX'], snippet: 'Hoi Mathijs', internalDate: String(Date.UTC(2026, 11, 7, 9, 0)),
        payload: {
            mimeType: o.mime ?? 'multipart/mixed',
            headers: Object.entries(o.koppen ?? {}).map(([name, value]) => ({ name, value })),
            body: o.body ? { data: b64(o.body), size: o.body.length } : undefined,
            parts: o.delen,
        },
    };
}

describe('leesFeiten', () => {
    it('haalt naam en adres uit From', () => {
        const f = leesFeiten(bericht({ koppen: { From: '"Jan de Vries" <Jan@X.nl>', Subject: 'Bruiloft', 'Message-ID': '<abc@x.nl>' } }));
        expect(f.vanNaam).toBe('Jan de Vries');
        expect(f.vanEmail).toBe('jan@x.nl');
        expect(f.onderwerp).toBe('Bruiloft');
        expect(f.messageId).toBe('<abc@x.nl>');
        expect(f.threadId).toBe('t1');
        expect(f.ontvangen.toISOString()).toBe('2026-12-07T09:00:00.000Z');
    });
    it('kaal adres heeft geen naam', () => {
        const f = leesFeiten(bericht({ koppen: { From: 'jan@x.nl' } }));
        expect(f.vanNaam).toBeNull();
        expect(f.vanEmail).toBe('jan@x.nl');
    });
    it('herkent nieuwsbrieven aan List-Unsubscribe', () => {
        expect(leesFeiten(bericht({ koppen: { From: 'a@b.nl', 'List-Unsubscribe': '<mailto:x@y>' } })).lijstUitschrijven).toBe(true);
        expect(leesFeiten(bericht({ koppen: { From: 'a@b.nl' } })).lijstUitschrijven).toBe(false);
    });
    it('ziet een pdf-bijlage', () => {
        const f = leesFeiten(bericht({ koppen: { From: 'a@b.nl' }, delen: [
            { partId: '0', mimeType: 'text/plain', body: { data: b64('hoi') } },
            { partId: '1', mimeType: 'application/pdf', filename: 'Factuur 12.pdf', body: { attachmentId: 'att', size: 2048 } },
        ] }));
        expect(f.heeftPdf).toBe(true);
        expect(f.bijlagen).toEqual([{ deel: '1', naam: 'Factuur 12.pdf', soort: 'application/pdf' }]);
    });
    it('vanMij bij het label SENT', () => {
        expect(vanMij(leesFeiten(bericht({ labels: ['SENT'], koppen: { From: 'ik@x.nl' } })))).toBe(true);
        expect(vanMij(leesFeiten(bericht({ koppen: { From: 'jan@x.nl' } })))).toBe(false);
    });
});

describe('leesTekst', () => {
    it('neemt het tekstdeel', () => {
        const t = leesTekst(bericht({ delen: [
            { partId: '0', mimeType: 'text/plain', body: { data: b64('Hoi Mathijs, kan het op 14 juni? Groetjes, Zoë') } },
            { partId: '1', mimeType: 'text/html', body: { data: b64('<p>anders</p>') } },
        ] }));
        expect(t).toBe('Hoi Mathijs, kan het op 14 juni? Groetjes, Zoë');
    });
    it('maakt van alleen html leesbare tekst', () => {
        const t = leesTekst(bericht({ mime: 'text/html', body: '<html><style>p{color:red}</style><p>Hoi&nbsp;Mathijs</p><p>Groet &amp; tot&nbsp;zo<br>Jan</p></html>' }));
        expect(t).toBe('Hoi Mathijs\n\nGroet & tot zo\nJan');
    });
    it('zoekt in geneste delen', () => {
        const t = leesTekst(bericht({ delen: [{ partId: '0', mimeType: 'multipart/alternative', parts: [
            { partId: '0.0', mimeType: 'text/plain', body: { data: b64('diep') } },
        ] }] }));
        expect(t).toBe('diep');
    });
    it('geeft het stukje als er geen tekst is', () => {
        expect(leesTekst(bericht({}))).toBe('Hoi Mathijs');
    });
});
