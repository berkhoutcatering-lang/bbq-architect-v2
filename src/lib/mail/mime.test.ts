import { describe, expect, it } from 'vitest';
import { maakMime } from './mime';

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
