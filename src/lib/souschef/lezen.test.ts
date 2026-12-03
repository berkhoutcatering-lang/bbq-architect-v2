import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { dagTotalen, type BonRij } from '@/lib/toonbank/overzicht';
import { omzetPerDag, receptUitRijen, stappenUitTekst } from './lezen';

const bon = (o: Partial<BonRij> & { bedrijfsdag: string }): BonRij & { bedrijfsdag: string } => ({
    id: Math.random().toString(), soort: 'verkoop', status: 'afgerond', totaal_cents: 0, omzet_incl_cents: 0, btw: null,
    statiegeld_cents: 0, order_rest_cents: 0, korting_cents: 0, afronding_cents: 0, pin_cents: 0, contant_cents: 0, cadeaubon_cents: 0, ...o,
});

describe('omzetPerDag', () => {
    it('geeft elke dag, ook zonder bonnen', () => {
        expect(omzetPerDag([], '2026-12-03', '2026-12-04').map((d) => [d.datum, d.aantal_bonnen])).toEqual([['2026-12-03', 0], ['2026-12-04', 0]]);
    });
    it('rekent per bedrijfsdag met dagTotalen', () => {
        const b = [bon({ bedrijfsdag: '2026-12-04', omzet_incl_cents: 1000 }), bon({ bedrijfsdag: '2026-12-03', omzet_incl_cents: 500, status: 'geannuleerd' }), bon({ bedrijfsdag: '2026-12-03', omzet_incl_cents: 250 })];
        expect(omzetPerDag(b, '2026-12-03', '2026-12-04').map((d) => d.omzet_incl_cents)).toEqual([dagTotalen([b[1], b[2]]).omzet_incl_cents, dagTotalen([b[0]]).omzet_incl_cents]);
        expect(omzetPerDag(b, '2026-12-03', '2026-12-04')[0].omzet_incl_cents).toBe(250);
    });
});

describe('stappenUitTekst', () => {
    it('genummerde regels worden stappen', () => {
        expect(stappenUitTekst('1. Grill op 110 °C\n2. Roken tot 88 °C\n\n3) Pullen')).toEqual(['Grill op 110 °C', 'Roken tot 88 °C', 'Pullen']);
    });
    it('één alinea: per zin', () => {
        expect(stappenUitTekst('Low and slow op 110 graden, 8 uur smoken. Pulled Pork uit elkaar trekken met vorken.')).toEqual(['Low and slow op 110 graden, 8 uur smoken.', 'Pulled Pork uit elkaar trekken met vorken.']);
    });
    it('leeg blijft leeg', () => {
        expect(stappenUitTekst('  ')).toEqual([]);
        expect(stappenUitTekst(null)).toEqual([]);
    });
});

describe('receptUitRijen', () => {
    it('stappen op volgorde, met hoeveelheid en temperatuur erbij', () => {
        const k = receptUitRijen({ id: 'g1', bron: 'gerecht', naam: 'Pulled pork', ondertitel: null, ingredienten: [] }, [
            { step_order: 2, tekst: 'Roken', hoeveelheid: null, eenheid: null, temp_doel_c: 88, actie: null },
            { step_order: 1, tekst: 'Rub erover', hoeveelheid: 5, eenheid: 'el', temp_doel_c: null, actie: null },
        ], null);
        expect(k.stappen).toEqual([{ nr: 1, tekst: 'Rub erover (5 el)' }, { nr: 2, tekst: 'Roken tot 88 °C' }]);
    });
    it('zonder stappen: de tekst van het recept', () => {
        const k = receptUitRijen({ id: '6', bron: 'recept', naam: 'Classic Pulled Pork', ondertitel: 'Vlees · 5 porties', ingredienten: ['1000 gram Pulled Pork'] }, [], 'Low and slow op 110 graden. Uit elkaar trekken.');
        expect(k).toEqual({ soort: 'recept', id: '6', bron: 'recept', naam: 'Classic Pulled Pork', ondertitel: 'Vlees · 5 porties', ingredienten: ['1000 gram Pulled Pork'], stappen: [{ nr: 1, tekst: 'Low and slow op 110 graden.' }, { nr: 2, tekst: 'Uit elkaar trekken.' }] });
    });
});
