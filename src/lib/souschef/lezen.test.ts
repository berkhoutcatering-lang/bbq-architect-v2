import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { dagTotalen, type BonRij } from '@/lib/toonbank/overzicht';
import { omzetOverzicht } from '@/lib/today/vandaagBlokken';
import { laadOmzet, omzetPerDag, receptUitRijen, stappenUitTekst } from './lezen';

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

describe('omzetPerDag met de webshop', () => {
    const b = [bon({ bedrijfsdag: '2026-12-03', omzet_incl_cents: 250 })];
    const online = [
        { betaald_cents: 1000, betaald_at: '2026-12-03T10:00:00Z', totaal_cents: 4000, rest_betaald_at: '2026-12-04T23:30:00Z' },
        { betaald_cents: 0, betaald_at: null, totaal_cents: 9900, rest_betaald_at: null },
        { betaald_cents: 700, betaald_at: '2026-11-30T10:00:00Z', totaal_cents: 700, rest_betaald_at: null },
    ];
    it('telt wat online of bij het ophalen betaald is mee op de dag van betalen, in Nederlandse tijd', () => {
        const d = omzetPerDag(b, '2026-12-03', '2026-12-05', online);
        expect(d.map((x) => [x.datum, x.omzet_incl_cents, x.webshop_cents])).toEqual([['2026-12-03', 1250, 1000], ['2026-12-04', 0, 0], ['2026-12-05', 3000, 3000]]);
    });
    it('is dezelfde omzet als op de voordeur', () => {
        const voordeur = omzetOverzicht(b, online, '2026-12-05');
        const som = omzetPerDag(b, '2026-12-01', '2026-12-05', online).reduce((s, x) => s + x.omzet_incl_cents, 0);
        expect(som).toBe(voordeur.maand.cents);
    });
});

describe('laadOmzet', () => {
    /* PostgREST geeft nooit meer dan 1000 rijen per keer, wat je ook als limiet vraagt. */
    const nep = (tabellen: Record<string, object[]>) => ({
        from(tabel: string) {
            let van = 0, tot = 999;
            const b: Record<string, unknown> = {};
            for (const k of ['select', 'eq', 'gte', 'lte', 'or', 'order', 'limit']) b[k] = () => b;
            b.range = (a: number, z: number) => { van = a; tot = z; return b; };
            b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: (tabellen[tabel] ?? []).slice(van, Math.min(tot, van + 999) + 1), error: null }).then(ok);
            return b;
        },
    }) as never;
    it('telt ook de bonnen boven de 1000', async () => {
        const veel = Array.from({ length: 1400 }, () => bon({ bedrijfsdag: '2026-12-05', omzet_incl_cents: 1090 }));
        expect((await laadOmzet(nep({ toonbank_bonnen: veel }), 'org', '2026-12-01', '2026-12-31')).totaal_cents).toBe(1400 * 1090);
    });
    it('een geannuleerde bestelling telt niet, net als in de btw-aangifte', async () => {
        const online = [{ status: 'geannuleerd', betaald_cents: 10000, betaald_at: '2026-12-05T10:00:00Z', totaal_cents: 10000, rest_betaald_at: null }, { status: 'betaald', betaald_cents: 700, betaald_at: '2026-12-05T10:00:00Z', totaal_cents: 700, rest_betaald_at: null }];
        expect((await laadOmzet(nep({ winkel_orders: online }), 'org', '2026-12-01', '2026-12-31')).totaal_cents).toBe(700);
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
