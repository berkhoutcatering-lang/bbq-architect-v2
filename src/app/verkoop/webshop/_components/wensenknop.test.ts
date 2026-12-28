/** Het antwoord op de allergievraag moet altijd ergens in kunnen, ook zonder opmerking en bij een zelf ingevoerde bestelling. Verzonnen gegevens. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OrderRij } from '../_lib/vakjes';

vi.mock('../actions', () => ({}));
vi.mock('../invoeren', () => ({}));
vi.mock('./ProductiePaneel', () => ({ default: () => null, EtiketKnop: () => null, useEtiketPrinter: () => ({ printerId: null }) }));
import VakjesPaneel from './VakjesPaneel';

const LEEG = { vegetarisch: 0, veganistisch: 0, glutenvrij: 0, allergenen: [] as string[], overig: [] as string[] };
const order = (extra: Partial<OrderRij>) => ({
    id: 1, nummer: 'HB-1', status: 'betaald', leverwijze: 'afhalen', contact_naam: 'Proefklant', contact_email: 'proef@example.com', contact_telefoon: null, opmerking: null,
    totaal_cents: 4500, rest_cents: 0, nu_te_betalen_cents: 4500, betaalwijze: 'volledig', betaald_at: '2027-01-02T10:00:00Z', created_at: '2027-01-02T10:00:00Z', mail_status: 'verstuurd',
    wensen: null, wensen_bron: null, plaatsing_status: 'vaste_bak', bron: 'website',
    winkel_order_regels: [{ id: 1, artikel_id: 'a', slug: 'schaal', naam: 'Proefschaal', aantal: 8, klaar_op: '2027-01-05', klaargezet_at: null, opgehaald_at: null }], ...extra,
}) as unknown as OrderRij;
function lade(o: OrderRij): string {
    vi.stubGlobal('window', { location: { hash: `#order=${o.nummer}` } });
    return renderToStaticMarkup(createElement(VakjesPaneel, { gelezen: true, orders: [o], artikelen: [], momenten: [], componenten: [], vandaag: '2027-01-04', herlaad: async () => {}, melding: () => {} })).split('mr-drawer-edit-body')[1]!;
}
const keer = (h: string, t: string) => h.split(t).length - 1;
afterEach(() => vi.unstubAllGlobals());

describe('wensen of een allergie invullen', () => {
    it.each([
        ['van de website, zonder opmerking', {}],
        ['zelf ingevoerd, zonder iets erbij', { bron: 'telefoon', wensen: LEEG, wensen_bron: 'handmatig' }],
        ['zelf ingevoerd, met een opmerking', { bron: 'mail', opmerking: 'Belt nog even', wensen: LEEG, wensen_bron: 'handmatig' }],
    ] as [string, Partial<OrderRij>][])('%s: één knop', (_, extra) => expect(keer(lade(order(extra)), 'Wensen of allergie invullen')).toBe(1));
    it('is het ingevuld, dan staat het er één keer, met een knop om het te wijzigen', () => {
        for (const bron of ['website', 'telefoon']) {
            const h = lade(order({ bron, wensen: { ...LEEG, veganistisch: 2, allergenen: ['noten'] }, wensen_bron: 'handmatig' }));
            expect(keer(h, 'allergie: noten')).toBe(1);
            expect(keer(h, '2 veganistisch')).toBe(1);
            expect(keer(h, 'Wensen wijzigen')).toBe(1);
        }
    });
    it('met een opmerking van de website blijft het blok zoals het was', () => {
        const h = lade(order({ opmerking: 'Graag dun gesneden' }));
        expect(h).toContain('Wensen zetten');
        expect(h).toContain('Graag dun gesneden');
        expect(h).not.toContain('Wensen of allergie invullen');
    });
});
