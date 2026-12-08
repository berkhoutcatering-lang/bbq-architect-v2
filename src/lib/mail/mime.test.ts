import { describe, expect, it } from 'vitest';
import { adresKop, maakMime } from './mime';

const lees = (raw: string) => Buffer.from(raw, 'base64url').toString('utf8');
const kop = (mail: string, naam: string) => mail.split('\r\n\r\n')[0].split('\r\n').find((r) => r.toLowerCase().startsWith(naam.toLowerCase() + ':'))?.slice(naam.length + 2);
const decodeWoord = (w: string) => w.replace(/=\?UTF-8\?B\?([^?]+)\?=\s*/g, (_, b) => Buffer.from(b, 'base64').toString('utf8'));

describe('maakMime', () => {
    const basis = { van: 'Hop & Bites <info@hop-bites.nl>', aan: 'jan@x.nl', onderwerp: 'Re: Bruiloft', tekst: 'Hoi Jan,\n\nGroet' };

    it('zet de kopregels voor een antwoord', () => {
        const m = lees(maakMime({ ...basis, inReplyTo: '<abc@x.nl>', references: '<eerder@x.nl>' }));
        expect(kop(m, 'From')).toBe('Hop & Bites <info@hop-bites.nl>');
        expect(kop(m, 'To')).toBe('jan@x.nl');
        expect(kop(m, 'In-Reply-To')).toBe('<abc@x.nl>');
        expect(kop(m, 'References')).toBe('<eerder@x.nl> <abc@x.nl>');
        expect(kop(m, 'Content-Type')).toBe('text/plain; charset=UTF-8');
    });
    it('laat In-Reply-To weg bij een nieuwe mail', () => {
        const m = lees(maakMime(basis));
        expect(kop(m, 'In-Reply-To')).toBeUndefined();
        expect(kop(m, 'References')).toBeUndefined();
    });
    it('onderwerp met accent en emoji komt heel aan', () => {
        const m = lees(maakMime({ ...basis, onderwerp: 'Offerte bruiloft — juni 🎉' }));
        expect(kop(m, 'Subject')).toMatch(/^=\?UTF-8\?B\?/);
        expect(decodeWoord(kop(m, 'Subject')!)).toBe('Offerte bruiloft — juni 🎉');
    });
    it('tekst met ë komt heel aan', () => {
        const m = lees(maakMime({ ...basis, tekst: 'Groetjes, Zoë' }));
        const body = m.split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n/g, '');
        expect(Buffer.from(body, 'base64').toString('utf8')).toBe('Groetjes, Zoë');
    });
    it('weigert een regeleinde in een kopregel', () => {
        expect(() => maakMime({ ...basis, aan: 'jan@x.nl\r\nBcc: boef@y.nl' })).toThrow();
        expect(() => maakMime({ ...basis, onderwerp: 'hoi\nBcc: boef@y.nl' })).toThrow();
    });
});

describe('adresKop', () => {
    it('zet de naam altijd tussen aanhalingstekens, zodat een komma geen tweede ontvanger wordt', () => {
        expect(adresKop('Vries, Jan de', 'jan@x.nl')).toBe('"Vries, Jan de" <jan@x.nl>');
        expect(adresKop('Jan', 'jan@x.nl')).toBe('"Jan" <jan@x.nl>');
    });
    it('zonder naam alleen het adres', () => {
        expect(adresKop(null, 'jan@x.nl')).toBe('jan@x.nl');
        expect(adresKop('  ', 'jan@x.nl')).toBe('jan@x.nl');
    });
    it('haalt tekens weg waarmee je uit de naam kunt breken', () => {
        expect(adresKop('Jan" <boef@z.nl>, "x', 'jan@x.nl')).toBe('"Jan boef@z.nl, x" <jan@x.nl>');
        expect(adresKop('Jan\\\r\nBcc: boef@z.nl', 'jan@x.nl')).toBe('"JanBcc: boef@z.nl" <jan@x.nl>');
    });
    it('een naam met komma én accent komt als één ontvanger aan', () => {
        const m = lees(maakMime({ van: 'info@hop-bites.nl', aan: adresKop('Müller, Zoë', 'zoe@x.nl'), onderwerp: 'Hoi', tekst: 'x' }));
        const aan = kop(m, 'To')!;
        expect(aan).toMatch(/^=\?UTF-8\?B\?[^,]+\?= <zoe@x\.nl>$/);
        expect(decodeWoord(aan)).toBe('Müller, Zoë<zoe@x.nl>');
    });
});
