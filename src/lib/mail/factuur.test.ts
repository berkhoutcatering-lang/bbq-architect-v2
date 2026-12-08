import { describe, expect, it } from 'vitest';
import type { Uitlezing } from '@/lib/souschef/bon';
import { factuurVelden, kiesFactuurBijlagen, vatKistjeSamen } from './factuur';

const u = (p: Partial<Uitlezing['bon_preview']>): Uitlezing => ({
    bon_preview: { leverancier_naam: 'Sligro', leverancier_id: 4, datum: '2026-12-01', totaal_bedrag: 123.45, netto_bedrag: 113.26, btw_laag_bedrag: 10.19, btw_hoog_bedrag: 0, ...p },
    items_with_suggestions: [], image_hash: 'h', mime_type: 'application/pdf', source_type: 'pdf',
});

describe('factuurVelden', () => {
    it('leest bedrag in centen en de datum', () => {
        expect(factuurVelden(u({}))).toEqual({ bedragCents: 12345, datum: '2026-12-01' });
    });
    it('rondt af op hele centen', () => {
        expect(factuurVelden(u({ totaal_bedrag: 19.999 })).bedragCents).toBe(2000);
    });
    it('geen bedrag gelezen = leeg, nooit een schatting', () => {
        expect(factuurVelden(u({ totaal_bedrag: 0 })).bedragCents).toBeNull();
        expect(factuurVelden(u({ totaal_bedrag: Number.NaN })).bedragCents).toBeNull();
        expect(factuurVelden(u({ totaal_bedrag: -5 })).bedragCents).toBeNull();
    });
    it('onmogelijke of ontbrekende datum = leeg', () => {
        expect(factuurVelden(u({ datum: '2026-13-01' })).datum).toBeNull();
        expect(factuurVelden(u({ datum: '1 december' })).datum).toBeNull();
        expect(factuurVelden(u({ datum: null })).datum).toBeNull();
    });
});

describe('kiesFactuurBijlagen', () => {
    const b = (deel: string, naam: string, soort: string) => ({ deel, naam, soort });
    it('alle pdf’s, niet alleen de eerste', () => {
        const kies = kiesFactuurBijlagen([b('1', 'voorwaarden.pdf', 'application/pdf'), b('2', 'logo.png', 'image/png'), b('3', 'factuur.pdf', 'application/pdf')]);
        expect(kies.map((x) => x.deel)).toEqual(['1', '3']);
    });
    it('geen pdf: de eerste foto', () => {
        const kies = kiesFactuurBijlagen([b('1', 'brief.docx', 'application/msword'), b('2', 'bon.jpg', 'image/jpeg'), b('3', 'bon2.png', 'image/png')]);
        expect(kies.map((x) => x.deel)).toEqual(['2']);
    });
    it('niets wat de bonnenlezer kan lezen: leeg', () => {
        expect(kiesFactuurBijlagen([b('1', 'brief.docx', 'application/msword')])).toEqual([]);
        expect(kiesFactuurBijlagen([])).toEqual([]);
    });
    it('hooguit vijf pdf’s per mail', () => {
        expect(kiesFactuurBijlagen(Array.from({ length: 8 }, (_, i) => b(String(i), `f${i}.pdf`, 'application/pdf')))).toHaveLength(5);
    });
});

describe('vatKistjeSamen', () => {
    const klaar = (naam: string, staat: string, nakijken: string[] = []) => ({ naam, uit: { soort: 'klaar' as const, kaart: { staat, nakijken } } });
    const fout = (naam: string, f: string) => ({ naam, uit: { soort: 'fout' as const, fout: f } });

    it('alles bewaard', () => {
        expect(vatKistjeSamen([klaar('a.pdf', 'bewaard', ['Controleer de btw']), klaar('b.pdf', 'bewaard')])).toEqual({ ok: true, alBewaard: false, nakijken: ['Controleer de btw'] });
    });
    it('alles stond er al', () => {
        expect(vatKistjeSamen([klaar('a.pdf', 'al_bewaard'), klaar('b.pdf', 'al_bewaard')])).toEqual({ ok: true, alBewaard: true, nakijken: [] });
    });
    it('één van de twee mislukt (bijvoorbeeld de algemene voorwaarden): de factuur telt, en je ziet wat niet lukte', () => {
        expect(vatKistjeSamen([klaar('factuur.pdf', 'bewaard'), fout('voorwaarden.pdf', 'Dit is geen bon.')])).toEqual({
            ok: true, alBewaard: false, nakijken: ['voorwaarden.pdf is niet bewaard: Dit is geen bon.'],
        });
    });
    it('geen van de bestanden lukt: fout, de mail blijft open', () => {
        expect(vatKistjeSamen([fout('a.pdf', 'De pdf is niet leesbaar.'), fout('b.pdf', 'Te groot.')])).toEqual({
            ok: false, fout: 'Geen van de 2 bestanden is bewaard. a.pdf: De pdf is niet leesbaar.',
        });
    });
    it('één bestand dat mislukt: gewoon de melding van de bonnenlezer', () => {
        expect(vatKistjeSamen([fout('a.pdf', 'De pdf is niet leesbaar.')])).toEqual({ ok: false, fout: 'De pdf is niet leesbaar.' });
    });
    it('niets om te bewaren', () => {
        expect(vatKistjeSamen([])).toEqual({ ok: false, fout: 'Ik vind geen pdf of foto bij deze mail.' });
    });
});
