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
        ] } });
    });
    it('alleen een foto: vraagt om voor te lezen', () => {
        const u = leesVerzoek({ foto: { mediaType: 'image/png', data: 'AAAA' } }, NU);
        expect(u.ok && u.bericht.content).toHaveLength(3);
    });
});
