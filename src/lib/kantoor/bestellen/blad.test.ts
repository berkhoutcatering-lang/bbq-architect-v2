import { describe, expect, it } from 'vitest';
import { bouwBestelblad, type BladBron } from './blad';

const DI = '2027-01-05';
const item = (naam: string, over = {}) => ({ naam, qty_ordered: 3, unit: 'kg', pack_label: null, est_total_eur: 30, price_unknown: false, ...over });
const lev = (id: number, naam: string, over = {}) => ({ id, naam, type: 'Groothandel', email: null, tel: null, lead_time_days: null, order_cutoff: null, voorkeur_rang: null, ...over });
const bron = (over: Partial<BladBron> = {}): BladBron => ({ keuken: [], winkel: [], leveranciers: [], verstuurd: [], vaak: new Map(), winkelproducten: 388, metMinimum: 0, ongekoppeld: 0, vandaag: DI, klok: '11:20', ...over });

describe('bestelblad', () => {
    it('zet keuken en winkel van één leverancier bij elkaar en rekent het bedrag', () => {
        const b = bouwBestelblad(bron({
            leveranciers: [lev(1, 'Hunze', { order_cutoff: 'di 15:00', email: 'x@example.com' })],
            keuken: [{ leverancier_id: 1, leverancier_naam: 'Hunze', items: [item('Procureur'), item('Rub', { price_unknown: true, est_total_eur: 0 })] }],
            winkel: [{ leverancier_id: 1, leverancier_naam: 'Hunze', items: [item('Droge worst', { pack_label: '2 dozen (12)', est_total_eur: 12.5 })] }],
        }));
        expect(b.voorstellen).toHaveLength(1);
        expect(b.voorstellen[0]).toMatchObject({ id: 1, naam: 'Hunze', email: 'x@example.com', sluiting: { dag: DI, tijd: '15:00' } });
        expect(b.voorstellen[0].lijsten).toEqual([
            { plek: 'keuken', href: '/inkoop', regels: [{ naam: 'Procureur', hoeveel: '3 kg' }, { naam: 'Rub', hoeveel: '3 kg' }], totaalCents: 3000, zonderPrijs: 1 },
            { plek: 'winkel', href: '/winkel/bestellijst', regels: [{ naam: 'Droge worst', hoeveel: '2 dozen (12)' }], totaalCents: 1250, zonderPrijs: 0 },
        ]);
    });
    it('wat het eerst weg moet staat bovenaan, zonder besteltijd achteraan', () => {
        const b = bouwBestelblad(bron({
            leveranciers: [lev(1, 'A'), lev(2, 'B', { order_cutoff: 'do' }), lev(3, 'C', { order_cutoff: 'di 15:00' })],
            keuken: [1, 2, 3].map((id) => ({ leverancier_id: id, leverancier_naam: 'ABC'[id - 1], items: [item('x')] })),
        }));
        expect(b.voorstellen.map((v) => v.naam)).toEqual(['C', 'B', 'A']);
        expect(b.voorstellen[2].sluiting).toBeNull();
    });
    it('zonder leverancier blijft het zichtbaar, met die naam', () => {
        const b = bouwBestelblad(bron({ keuken: [{ leverancier_id: null, leverancier_naam: 'Onbekend', items: [item('Zout')] }] }));
        expect(b.voorstellen[0]).toMatchObject({ id: null, naam: 'Nog geen leverancier gekozen' });
    });
    it('een levering krijgt een dag als de levertijd bekend is, en nooit een tijd', () => {
        const b = bouwBestelblad(bron({
            leveranciers: [lev(1, 'Hunze', { lead_time_days: 2 }), lev(2, 'Noord')],
            verstuurd: [{ id: 'a', leverancier_id: 1, sent_at: '2027-01-04T10:00:00Z', regels: 4 }, { id: 'b', leverancier_id: 2, sent_at: '2027-01-04T10:00:00Z', regels: 1 }],
        }));
        expect(b.onderweg).toEqual([{ id: 'a', naam: 'Hunze', verstuurd: '2027-01-04', verwacht: '2027-01-06', regels: 4 }, { id: 'b', naam: 'Noord', verstuurd: '2027-01-04', verwacht: null, regels: 1 }]);
    });
    it('bij besteltijden staat bovenaan waar je echt koopt', () => {
        const b = bouwBestelblad(bron({ leveranciers: [lev(1, 'Aap'), lev(2, 'Noot'), lev(3, 'Mies', { order_cutoff: 'wo' })], vaak: new Map([[2, 4]]) }));
        expect(b.leveranciers.map((l) => [l.naam, l.vast])).toEqual([['Mies', true], ['Noot', true], ['Aap', false]]);
    });
});

it('geeft door hoeveel ingrediënten nog niet gekoppeld zijn: daarvan mist het voorstel de behoefte', () => {
    expect(bouwBestelblad(bron({ ongekoppeld: 3 })).ongekoppeld).toBe(3);
});
