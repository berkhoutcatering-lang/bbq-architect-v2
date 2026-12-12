import { describe, expect, it } from 'vitest';
import { leesVerzoek } from './verzoek';

const NU = new Date('2026-12-03T09:42:00Z');

describe('leesVerzoek', () => {
    it('lege tekst zonder foto is een fout', () => {
        expect(leesVerzoek({ tekst: '  ' }, NU)).toEqual({ ok: false, fout: 'Typ iets of stuur een foto.' });
    });
    it('een gif is een fout', () => {
        expect(leesVerzoek({ tekst: 'kijk', foto: { mediaType: 'image/gif', data: 'AAAA' } }, NU)).toMatchObject({ ok: false });
    });
    it('te grote foto is een fout', () => {
        expect(leesVerzoek({ foto: { mediaType: 'image/jpeg', data: 'A'.repeat(7_000_001) } }, NU)).toEqual({ ok: false, fout: 'De foto is te groot.' });
    });
    it('tekst + foto: nu-regel, foto, tekst', () => {
        expect(leesVerzoek({ tekst: 'Zet dit erin', foto: { mediaType: 'image/jpeg', data: 'AAAA' } }, NU)).toEqual({ ok: true, bericht: { role: 'user', content: [
            { type: 'text', text: 'Nu: donderdag 3 december 2026, 10:42 (Amsterdam).' },
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } },
            { type: 'text', text: 'Zet dit erin' },
        ] }, bijlage: true, foto: true });
    });
    it('alleen een foto: vraagt om voor te lezen', () => {
        const u = leesVerzoek({ foto: { mediaType: 'image/png', data: 'AAAA' } }, NU);
        expect(u.ok && u.bericht.content).toHaveLength(3);
    });
});

describe('leesVerzoek: bijlagen', () => {
    it('een pdf gaat mee als document, met een vraag erbij als er geen tekst is', () => {
        const u = leesVerzoek({ pdf: { data: 'AAAA', naam: 'factuur.pdf' } }, NU);
        expect(u.ok && u.bericht.content).toEqual([
            { type: 'text', text: 'Nu: donderdag 3 december 2026, 10:42 (Amsterdam).' },
            { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'AAAA' }, title: 'factuur.pdf' },
            { type: 'text', text: expect.stringContaining('bon_naar_kistje') },
        ]);
        expect(u.ok && u.bijlage).toBe(true);
    });
    it('een te grote pdf is een fout', () => {
        expect(leesVerzoek({ pdf: { data: 'A'.repeat(5_000_001) } }, NU)).toEqual({ ok: false, fout: 'Deze pdf is te groot.' });
    });
    it('alleen een foto: de souschef kijkt zelf wat het is', () => {
        const u = leesVerzoek({ foto: { mediaType: 'image/jpeg', data: 'AAAA' } }, NU);
        const laatste = u.ok ? (u.bericht.content as { text?: string }[]).at(-1)?.text : '';
        expect(laatste).toContain('bon_naar_kistje');
        expect(laatste).toContain('bestelling');
        expect(u.ok && u.bijlage).toBe(true);
    });
    it('alleen tekst: geen bijlage', () => {
        const u = leesVerzoek({ tekst: 'Hoi' }, NU);
        expect(u.ok && u.bijlage).toBe(false);
    });
});
