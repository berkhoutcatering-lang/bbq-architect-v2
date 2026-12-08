import { describe, expect, it } from 'vitest';
import type { RuwBericht } from '@/lib/souschef/gmail';
import { leesFeiten, leesTekst, vanMij, vindMailBijlage } from './bericht';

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
    it('Reply-To is het adres om te beantwoorden; From blijft de echte afzender', () => {
        const f = leesFeiten(bericht({ koppen: { From: 'Hop & Bites <noreply@hop-bites.nl>', 'Reply-To': 'Sanne@Voorbeeld.nl', Subject: 'Nieuwe aanvraag van Sanne de Vries' } }));
        expect(f.vanEmail).toBe('sanne@voorbeeld.nl');
        expect(f.afzenderEmail).toBe('noreply@hop-bites.nl');
        expect(f.vanNaam).toBeNull(); // "Hop & Bites" hoort niet bij het adres van de klant
    });
    it('Reply-To met een naam neemt die naam mee', () => {
        const f = leesFeiten(bericht({ koppen: { From: 'Formulier <noreply@site.nl>', 'Reply-To': '"Vries, Jan de" <jan@x.nl>, tweede@x.nl' } }));
        expect(f.vanNaam).toBe('Vries, Jan de');
        expect(f.vanEmail).toBe('jan@x.nl');
    });
    it('zonder Reply-To, of met hetzelfde adres, is de afzender ook het antwoordadres', () => {
        const zonder = leesFeiten(bericht({ koppen: { From: 'Jan <jan@x.nl>' } }));
        expect([zonder.vanEmail, zonder.afzenderEmail, zonder.vanNaam]).toEqual(['jan@x.nl', 'jan@x.nl', 'Jan']);
        const zelfde = leesFeiten(bericht({ koppen: { From: 'Jan <jan@x.nl>', 'Reply-To': 'JAN@x.nl' } }));
        expect([zelfde.vanEmail, zelfde.vanNaam]).toEqual(['jan@x.nl', 'Jan']);
    });
    it('een Reply-To zonder echt adres telt niet', () => {
        const f = leesFeiten(bericht({ koppen: { From: 'Jan <jan@x.nl>', 'Reply-To': 'undisclosed-recipients:;' } }));
        expect(f.vanEmail).toBe('jan@x.nl');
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

describe('vindMailBijlage', () => {
    type EenDeel = NonNullable<NonNullable<RuwBericht['payload']>['parts']>[number];
    const met = (deel: EenDeel) => bericht({ delen: [{ partId: '0', mimeType: 'text/plain', body: { data: b64('Zie bijlage') } }, deel] });

    it('een pdf kan in beeld', () => {
        const b = met({ partId: '1', mimeType: 'application/pdf', filename: 'Factuur.pdf', body: { attachmentId: 'A1' } });
        expect(vindMailBijlage(b, '1')).toEqual({ naam: 'Factuur.pdf', soort: 'application/pdf', sleutel: 'A1', inBeeld: true });
    });
    it('een pdf die als "onbekend bestand" is meegestuurd blijft een pdf', () => {
        const b = met({ partId: '1', mimeType: 'application/octet-stream', filename: 'FACTUUR 12.PDF', body: { attachmentId: 'A1' } });
        expect(vindMailBijlage(b, '1')).toMatchObject({ soort: 'application/pdf', inBeeld: true });
        expect(leesFeiten(b).bijlagen).toEqual([{ deel: '1', naam: 'FACTUUR 12.PDF', soort: 'application/pdf' }]);
    });
    it('een Word-bestand is er wel, maar niet in beeld: dat wordt een download', () => {
        const soort = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
        const b = met({ partId: '1', mimeType: soort, filename: 'Draaiboek.docx', body: { attachmentId: 'A1' } });
        expect(vindMailBijlage(b, '1')).toEqual({ naam: 'Draaiboek.docx', soort, sleutel: 'A1', inBeeld: false });
    });
    it('image/jpg heet image/jpeg', () => {
        const b = met({ partId: '1', mimeType: 'image/jpg', filename: 'bon.jpg', body: { attachmentId: 'A1' } });
        expect(vindMailBijlage(b, '1')).toMatchObject({ soort: 'image/jpeg', inBeeld: true });
    });
    it('zonder bestandsnaam, zonder sleutel of een ander onderdeel: geen bijlage', () => {
        expect(vindMailBijlage(met({ partId: '1', mimeType: 'application/pdf', filename: 'x.pdf', body: {} }), '1')).toBeNull();
        expect(vindMailBijlage(met({ partId: '1', mimeType: 'application/pdf', body: { attachmentId: 'A1' } }), '1')).toBeNull();
        expect(vindMailBijlage(met({ partId: '1', mimeType: 'application/pdf', filename: 'x.pdf', body: { attachmentId: 'A1' } }), '2')).toBeNull();
    });
});
