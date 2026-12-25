import { describe, expect, it } from 'vitest';
import { bereik, bouwPlanning, ingekort, type PlanningRijen } from './planning';

const D = '2026-12-22';
const leeg: PlanningRijen = { afhaal: [], klussen: [], afspraken: [], notities: [], vlees: [] };
const order = (id: number, dag: string, opgehaald: string | null = null) => ({ naam: 'Rollade', aantal: 2, klaar_op: dag, opgehaald_at: opgehaald, winkel_orders: { id, nummer: `HB-${id}`, contact_naam: `Proef ${id}` } });

describe('bereik', () => {
    it('dag, twee dagen en week beginnen vandaag', () => {
        expect(bereik('dag', D)).toEqual({ van: D, tot: D });
        expect(bereik('twee', D)).toEqual({ van: D, tot: '2026-12-23' });
        expect(bereik('week', D)).toEqual({ van: D, tot: '2026-12-28' });
    });
    it('periode is zonder keuze vier weken', () => expect(bereik('periode', D)).toEqual({ van: D, tot: '2027-01-18' }));
    it('periode volgt de gekozen dagen, ook andersom ingevuld', () => {
        expect(bereik('periode', D, { van: '2027-01-10', tot: '2027-01-02' })).toEqual({ van: '2027-01-02', tot: '2027-01-10' });
    });
    it('een half ingetypt jaar telt nog niet mee', () => {
        expect(bereik('periode', D, { van: D, tot: '0002-01-17' })).toEqual({ van: D, tot: '2027-01-18' });
        expect(bereik('periode', D, { van: '0202-01-01' })).toEqual({ van: D, tot: '2027-01-18' });
    });
    it('zegt het als de periode is ingekort, ook als je alleen het einde koos', () => {
        const kort = (g: { van?: string; tot?: string }) => ingekort(g, bereik('periode', D, g));
        expect([kort({}), kort({ tot: '2027-01-10' }), kort({ tot: '2027-12-31' }), kort({ van: '2027-12-31', tot: D }), kort({ tot: '0002-01-01' })]).toEqual([false, false, true, true, false]);
    });
    it('onzin of een te lange periode wordt begrensd', () => {
        expect(bereik('periode', D, { van: 'x', tot: '2026-02-31' })).toEqual({ van: D, tot: '2027-01-18' });
        expect(bereik('periode', D, { van: '2026-01-01', tot: '2030-01-01' })).toEqual({ van: '2026-01-01', tot: '2026-04-02' });
    });
});

describe('bouwPlanning', () => {
    it('toont bij een week ook lege dagen, bij een periode alleen dagen met werk', () => {
        const rijen = { ...leeg, afhaal: [order(1, '2026-12-24')] };
        expect(bouwPlanning(rijen, { van: D, tot: '2026-12-28' }, true).map((d) => d.dag)).toHaveLength(7);
        expect(bouwPlanning(rijen, { van: D, tot: '2026-12-28' }, false).map((d) => d.dag)).toEqual(['2026-12-24']);
    });
    it('zet alles van een dag bij elkaar: tijd eerst, klaar achteraan', () => {
        const [dag] = bouwPlanning({
            afhaal: [order(1, D, '2026-12-22T09:00:00Z'), order(2, D)],
            klussen: [{ id: 7, name: 'Borrel', date: D, guests: 40, location: 'Schoonoord', start_time: '18:00:00', client_naam: null }],
            afspraken: [{ id: 'a', title: 'Tandarts', date: D, start_time: '09:30:00' }],
            notities: [{ id: 'n', tekst: 'Bellen', herinner_at: '2026-12-22T13:00:00Z' }],
            vlees: [{ datum: D, stuks: 30, gemaakt: 10 }, { datum: D, stuks: 5, gemaakt: 5 }],
        }, { van: D, tot: D }, true);
        expect(dag.regels.map((r) => [r.soort, r.tijd])).toEqual([['afspraak', '09:30'], ['notitie', '14:00'], ['klus', '18:00'], ['maken', ''], ['afhalen', ''], ['afhalen', '']]);
        expect(dag.regels[3].detail).toBe('nog 20 van 35 stuks');
        expect(dag.regels[2].href).toBe('/events/7');
        expect(dag.regels.find((r) => r.soort === 'afhalen')?.href).toMatch(/^\/verkoop\/webshop#order=HB-\d+$/);
        expect(dag.regels.at(-1)).toMatchObject({ titel: 'Proef 1', klaar: true });
        expect(dag.afhalen).toBe(1);
    });
    it('laat weg wat buiten de periode valt, op Nederlandse tijd', () => {
        const uit = bouwPlanning({ ...leeg, afhaal: [order(1, '2026-12-23')], notities: [{ id: 'n', tekst: 'Net na middernacht', herinner_at: '2026-12-22T23:30:00Z' }] }, { van: D, tot: D }, true);
        expect(uit).toEqual([{ dag: D, regels: [], afhalen: 0 }]);
    });
    it('zet verdeelde keukenklussen op hun dag, met de ophaaldag erbij', () => {
        const [dag] = bouwPlanning({ ...leeg, keuken: [{ id: 5, text: 'Proef: 8× schaal', dagen: 2, status: 'planned', batch_key: 'bestelling:1:2026-12-24' }] }, { van: D, tot: D }, true);
        expect(dag.regels).toEqual([{ id: 'keuken-5', soort: 'keuken', tijd: '', titel: 'Proef: 8× schaal', detail: 'voor donderdag 24 december', klaar: false, href: null, klusId: 5 }]);
    });
    it('een klus van een geannuleerde of verzette bestelling staat er niet meer', () => {
        const keuken = [{ id: 5, text: 'x', dagen: 1, status: 'planned', batch_key: 'bestelling:1:2026-12-23' }, { id: 6, text: 'y', dagen: 1, status: 'planned', batch_key: 'bestelling:2:2026-12-23' }];
        const uit = bouwPlanning({ ...leeg, keuken, afhaal: [order(2, '2026-12-23')] }, { van: D, tot: '2026-12-23' }, true);
        expect(uit[0].regels.map((r) => r.id)).toEqual(['keuken-6']);
    });
    it('besteldagen: een week vooruit, met de tijd, en klaar als er die dag besteld is', () => {
        const bestellen = { vanaf: D, leveranciers: [{ id: 1, naam: 'Hunze', order_cutoff: 'di do 15:00', lead_time_days: null }], verstuurd: [{ id: 'x', leverancier_id: 1, sent_at: '2026-12-22T10:00:00Z' }] };
        const uit = bouwPlanning({ ...leeg, bestellen }, { van: '2026-12-15', tot: '2027-01-10' }, false);
        expect(uit.map((d) => [d.dag, d.regels[0].tijd, d.regels[0].klaar])).toEqual([[D, '15:00', true], ['2026-12-24', '15:00', false]]);
        expect(uit[1].regels[0]).toMatchObject({ titel: 'Bestellen bij Hunze', detail: 'moet voor 15:00 weg', ronde: { leverancierId: 1, dag: '2026-12-24' } });
        const taak = { id: 8, text: 'x', dagen: null, status: 'done', batch_key: 'bestelronde:1:2026-12-24' };
        expect(bouwPlanning({ ...leeg, bestellen, keuken: [taak] }, { van: '2026-12-24', tot: '2026-12-24' }, false)[0].regels[0]).toMatchObject({ klaar: true, detail: 'gedaan' });
        expect(bouwPlanning({ ...leeg, bestellen, keuken: [{ ...taak, status: 'skipped' }] }, { van: '2026-12-24', tot: '2026-12-24' }, false)[0].regels[0].klaar).toBe(false);
    });
    it('een levering staat er zonder tijd, en alleen als de levertijd bekend is', () => {
        const bestellen = (lead: number | null) => ({ vanaf: D, leveranciers: [{ id: 1, naam: 'Hunze', order_cutoff: null, lead_time_days: lead }], verstuurd: [{ id: 'x', leverancier_id: 1, sent_at: '2026-12-22T10:00:00Z' }] });
        expect(bouwPlanning({ ...leeg, bestellen: bestellen(2) }, { van: D, tot: '2026-12-28' }, false)).toMatchObject([{ dag: '2026-12-24', regels: [{ soort: 'levering', tijd: '', titel: 'Levering van Hunze' }] }]);
        expect(bouwPlanning({ ...leeg, bestellen: bestellen(null) }, { van: D, tot: '2026-12-28' }, false)).toEqual([]);
    });
});
