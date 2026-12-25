import { describe, expect, it } from 'vitest';
import type { HotelStand } from '@/lib/kantoor/hotel/stand';
import { bordVoorGesprek, kwartaalVoorVraag, openKlantfacturen, prijsWijzigingen } from './kantoorVragen';

const f = (over: Record<string, unknown> = {}) => ({ nummer: 'F2026-001', status: 'verzonden', client_naam: 'Proefklant', datum: '2026-12-01', vervaldatum: '2026-12-15', items: [{ qty: 10, prijs: 20, btw: 9 }], ...over });

describe('openKlantfacturen', () => {
    it('telt alleen verstuurde, onbetaalde facturen, met btw erbij', () => {
        const u = openKlantfacturen([f(), f({ nummer: 'B', status: 'betaald' }), f({ nummer: 'C', status: 'concept' })], '2026-12-20');
        expect(u.open.map((x) => x.nummer)).toEqual(['F2026-001']);
        expect(u.open[0]).toMatchObject({ klant: 'Proefklant', bedrag_incl_btw: '€ 218,00', dagen_te_laat: 5 });
        expect(u.totaal_open).toBe('€ 218,00');
        expect(u.concepten).toBe(1);
    });
    it('op de vervaldag zelf is hij nog niet te laat; zonder vervaldatum onbekend', () => {
        expect(openKlantfacturen([f()], '2026-12-15').open[0].dagen_te_laat).toBe(0);
        expect(openKlantfacturen([f({ vervaldatum: null })], '2026-12-20').open[0].dagen_te_laat).toBeNull();
    });
    it('de langst verlopen factuur staat vooraan', () => {
        const u = openKlantfacturen([f({ nummer: 'nieuw', vervaldatum: '2026-12-19' }), f({ nummer: 'oud', vervaldatum: '2026-11-01' })], '2026-12-20');
        expect(u.open.map((x) => x.nummer)).toEqual(['oud', 'nieuw']);
    });
});

const p = (product: number, prijs: number, dag: string, over: Record<string, unknown> = {}) => ({ supplier_product_id: product, regular_price_ex_vat: prijs, price_basis: 'pack', captured_at: `${dag}T10:00:00Z`, naam: `Product ${product}`, leverancier: 'Proefhandel', ...over });

describe('prijsWijzigingen', () => {
    it('vergelijkt de laatste prijs met de vorige andere prijs, duurste stijging eerst', () => {
        const u = prijsWijzigingen([p(1, 10, '2026-07-01'), p(1, 10, '2026-08-01'), p(1, 11, '2026-09-01'), p(2, 10, '2026-07-01'), p(2, 12, '2026-09-01'), p(3, 5, '2026-07-01'), p(3, 4, '2026-09-01')]);
        expect(u.duurder.map((x) => [x.product, x.verschil])).toEqual([['Product 2', '+20,0%'], ['Product 1', '+10,0%']]);
        expect(u.goedkoper.map((x) => [x.product, x.verschil])).toEqual([['Product 3', '-20,0%']]);
        expect(u.duurder[1]).toMatchObject({ was: '€ 10,00', nu: '€ 11,00', sinds: '2026-09-01', leverancier: 'Proefhandel' });
    });
    it('zegt niets over een product met één prijs, een prijs van nul of een andere verpakking', () => {
        const u = prijsWijzigingen([p(1, 10, '2026-07-01'), p(2, 0, '2026-07-01'), p(2, 12, '2026-09-01'), p(3, 5, '2026-07-01'), p(3, 9, '2026-09-01', { price_basis: 'kg' })]);
        expect(u.duurder).toEqual([]);
        expect(u.gelijk).toBe(0);
        expect(u.niet_te_vergelijken).toBe(3);
    });
    it('noemt tot wanneer de prijzen kloppen', () => {
        expect(prijsWijzigingen([p(1, 10, '2026-07-01'), p(1, 10, '2026-09-09')])).toMatchObject({ gelijk: 1, laatst_bijgewerkt: '2026-09-09' });
        expect(prijsWijzigingen([]).laatst_bijgewerkt).toBeNull();
    });
});

describe('kwartaalVoorVraag', () => {
    it('zonder vraag het kwartaal van nu, met de uiterste datum', () => {
        expect(kwartaalVoorVraag({}, new Date('2026-12-25T10:00:00Z'))).toMatchObject({ year: 2026, quarter: 4, start_date: '2026-10-01', end_date: '2026-12-31', deadline: '2027-01-31' });
    });
    it('in januari gaat het over het vorige kwartaal; gevraagd kwartaal wint', () => {
        const jan = new Date('2027-01-05T10:00:00Z');
        expect(kwartaalVoorVraag({}, jan)).toMatchObject({ year: 2026, quarter: 4 });
        expect(kwartaalVoorVraag({ jaar: 2026, kwartaal: 3 }, jan)).toMatchObject({ year: 2026, quarter: 3 });
        expect(kwartaalVoorVraag({ kwartaal: 1 }, jan)).toMatchObject({ year: 2027, quarter: 1 });
    });
});

describe('bordVoorGesprek', () => {
    it('noemt wat op hem wacht en per open kamer wat er loopt', () => {
        const stand = {
            taken: [{ id: 'a', kamer: 'factuur', soort: 'factuur', titel: 'Prijs klopt niet', onder: 'Proefhandel 12', href: '/kantoor/besluiten' }], mist: ['de keuzes'],
            kamers: [{ slug: 'factuur', open: true, lampje: 'wacht_op_jou', lopend: 1, tel: { klaar: 3, vast: 0 } }, { slug: 'bestellen', open: false, lampje: 'vrij', lopend: 0, tel: { klaar: 0, vast: 0 } }],
        } as unknown as HotelStand;
        const u = bordVoorGesprek(stand);
        expect(u.wacht_op_mathijs).toEqual([{ wat: 'Prijs klopt niet', waarover: 'Proefhandel 12' }]);
        expect(u.kamers).toHaveLength(1);
        expect(u.kamers[0]).toMatchObject({ stand: 'wacht op Mathijs', klaar: 3 });
        expect(u.niet_te_lezen).toEqual(['de keuzes']);
    });
});
