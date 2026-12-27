import { describe, expect, it } from 'vitest';
import { bereik, bouwPlanning, ingekort, zonderDag, type PlanningRijen, type PrepRij } from './planning';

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
        /* Waren de bestellingen niet te lezen, dan is geen enkele klus vervallen. */
        expect(bouwPlanning({ ...leeg, keuken, afhaalOnbekend: true }, { van: D, tot: '2026-12-23' }, true)[0].regels.map((r) => r.id)).toEqual(['keuken-5', 'keuken-6']);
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

describe('voorbereiding voor opdrachten', () => {
    const prep = (id: number, over: Partial<PrepRij> = {}): PrepRij => ({ id, text: `Taak ${id}`, dagen: null, scheduled_at: '2026-12-22T09:00:00Z', status: 'planned', done: false, duration_min: null, recipe_step_id: null, batch_key: null, event_id: 7, events: { name: 'Proeffeest', date: '2026-12-24' }, ...over });
    const dag = (...voorbereiding: PrepRij[]) => bouwPlanning({ ...leeg, voorbereiding }, { van: D, tot: '2026-12-28' }, false);

    it('één regel per opdracht per dag, zonder klok, met de weg naar de opdracht waar je ze afvinkt', () => {
        const uit = dag(prep(1, { recipe_step_id: 's', duration_min: 90 }), prep(2, { done: true }), prep(3), prep(4, { scheduled_at: '2026-12-23T07:00:00Z', recipe_step_id: 's', duration_min: 30 }), prep(5, { event_id: 8, events: { name: null, date: '2026-12-26' } }));
        expect(uit.map((d) => [d.dag, d.regels.map((r) => [r.titel, r.tijd, r.detail, r.klaar])])).toEqual([
            [D, [['Voorbereiding Proeffeest', '', 'nog 2 van 3 taken, bij 1 tijd nog invullen', false], ['Voorbereiding opdracht zonder naam', '', '1 taak, tijd nog invullen', false]]],
            ['2026-12-23', [['Voorbereiding Proeffeest', '', '1 taak', false]]],
        ]);
        expect(uit[0].regels[0]).toMatchObject({ soort: 'voorbereiding', href: '/events/7/hub', taken: [{ id: 1, minuten: 90, klaar: false }, { id: 2, minuten: null, klaar: true }, { id: 3, minuten: null, klaar: false }] });
        expect(uit[0].regels[0]).not.toHaveProperty('klusId');
    });
    it('klaar telt op twee manieren, en een vaste 30 minuten is geen bekende tijd', () => {
        const uit = dag(prep(1, { done: true }), prep(2, { status: 'done', duration_min: 30 }));
        expect(uit[0].regels[0]).toMatchObject({ klaar: true, detail: '2 taken, alles klaar' });
        const minuten = (over: Partial<PrepRij>) => dag(prep(1, over))[0].regels[0].taken![0].minuten;
        expect([minuten({ duration_min: 30 }), minuten({ duration_min: 25, components: { prep_minutes: 25 } }), minuten({ duration_min: 30, components: { prep_minutes: null } }), minuten({ duration_min: 0, recipe_step_id: 's' })]).toEqual([null, 25, null, null]);
    });
    it('niet nodig en taken van het kantoor zelf horen er niet bij; de dag is de Nederlandse', () => {
        expect(dag(prep(1, { status: 'skipped' }), prep(2, { batch_key: 'bestelling:1:2026-12-22' }))).toEqual([]);
        expect(dag(prep(1, { scheduled_at: '2026-12-22T23:30:00Z' })).map((d) => d.dag)).toEqual(['2026-12-23']);
    });
    it('zonder dag of blijven liggen: dat staat apart en verdwijnt niet stil', () => {
        const voorbereiding = [prep(1, { scheduled_at: null }), prep(2, { scheduled_at: '2026-12-20T09:00:00Z' }), prep(3, { scheduled_at: '2026-12-20T09:00:00Z', done: true }), prep(4), prep(5, { event_id: 9, scheduled_at: null, events: { name: 'Voorbij', date: '2026-12-01' } })];
        expect(zonderDag({ voorbereiding }, D)).toEqual([{ id: 'voorbereiding-7-zonder', soort: 'voorbereiding', tijd: '', titel: 'Voorbereiding Proeffeest', detail: '1 taak van een eerdere dag nog open, 1 taak zonder dag. De opdracht is donderdag 24 december', klaar: false, href: '/events/7/hub' }]);
    });
    it('krijgt de opdracht een andere datum, dan schuift het werk mee; het bewaarde tijdstip telt dan niet meer', () => {
        const verzet = (date: string, dagen = 1) => dag(prep(1, { dagen, events: { name: 'Proeffeest', date } })).map((d) => d.dag);
        expect([verzet('2026-12-23'), verzet('2026-12-28'), verzet('2027-01-20')]).toEqual([['2026-12-22'], ['2026-12-27'], []]);
        /* Naar voren gehaald en de dag is al voorbij: dan staat het bij wat bleef liggen. */
        const voorbij = [prep(1, { dagen: 3, scheduled_at: '2026-12-27T09:00:00Z', events: { name: 'Proeffeest', date: '2026-12-24' } })];
        expect(zonderDag({ voorbereiding: voorbij }, D).map((r) => r.detail)).toEqual(['1 taak van een eerdere dag nog open. De opdracht is donderdag 24 december']);
    });
    it('wel een aantal dagen vooraf maar geen tijdstip: gewoon op die dag, net als in de agenda', () => {
        const los = [prep(1, { scheduled_at: null, dagen: 1 }), prep(2, { scheduled_at: null, dagen: -2 })];
        expect(dag(...los).map((d) => d.dag)).toEqual(['2026-12-22', '2026-12-23']);
        expect(zonderDag({ voorbereiding: los }, D)).toEqual([]);
    });
    it('een kleine taak uit een keukenklus zegt zijn tijd, of dat die er nog niet is', () => {
        const keuken = [[1, 45], [2, null]].map(([nr, duration_min]) => ({ id: nr!, text: `Proef: stap ${nr}`, dagen: 2, status: 'planned', duration_min, batch_key: `bestelling:1:2026-12-24:${nr}` }));
        expect(bouwPlanning({ ...leeg, keuken }, { van: D, tot: D }, true)[0].regels.map((r) => r.detail)).toEqual(['voor donderdag 24 december, 45 min', 'voor donderdag 24 december, tijd nog invullen']);
    });
});

describe('leveringen zonder dag', () => {
    const bestellen: PlanningRijen['bestellen'] = {
        vanaf: D, leveranciers: [{ id: 1, naam: 'Hunze', order_cutoff: null, lead_time_days: 2 }, { id: 2, naam: 'Noord', order_cutoff: 'di 15:00', lead_time_days: null }],
        verstuurd: [{ id: 'a', leverancier_id: 1, sent_at: '2026-12-22T10:00:00Z' }, { id: 'b', leverancier_id: 2, sent_at: '2026-12-21T10:00:00Z' }, { id: 'c', leverancier_id: 3, sent_at: '2026-12-21T10:00:00Z', leveranciers: { naam: 'Zuid' } }, { id: 'd', leverancier_id: null, sent_at: '2026-12-20T10:00:00Z' }, { id: 'e', leverancier_id: 2, sent_at: '2026-12-01T10:00:00Z' }],
    };
    it('zegt van wie en wanneer besteld, en raadt geen dag', () => {
        expect(zonderDag({ bestellen }, D).map((r) => [r.id, r.titel, r.detail])).toEqual([
            ['levering-b', 'Levering van Noord', 'besteld op maandag 21 december, levertijd niet ingevuld'], ['levering-c', 'Levering van Zuid', 'besteld op maandag 21 december, levertijd niet ingevuld'], ['levering-d', 'Levering, leverancier onbekend', 'besteld op zondag 20 december, levertijd niet ingevuld'],
        ]);
    });
});
