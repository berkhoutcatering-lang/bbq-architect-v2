/** Een oude bestelling moet van de lijst kunnen zonder iets bij de voorraad te tellen. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock('../actions', () => ({ receiveOrderAction: async () => ({ ok: true }) }));
vi.mock('@/app/kantoor/bestellen/actions', () => ({ tochNietBesteld: async () => ({ data: { ok: true } }), bestellingIsBinnen: async () => ({ data: { ok: true } }), leveringHoortErbij: async () => ({ data: { ok: true } }) }));
const { default: OntvangstSectie } = await import('./OntvangstSectie');

const scherm = (window_end: string, qty_received: number | null = null, levering: { id: string; dag: string; samen?: string } | null = null, naam = 'Proefbrisket') => renderToStaticMarkup(createElement(OntvangstSectie, {
    vandaag: '2026-12-27',
    orders: [{ id: 'o1', leverancier_naam: 'Verzonnen Groothandel', sent_at: '2026-07-30T09:00:00Z', window_end, total_eur: null, levering, lines: [{ id: 'l1', inventory_id: 1, naam, qty_ordered: 10, qty_received, unit: 'kg', unit_price_eur: null }] }],
}));

describe('Onderweg op /inkoop', () => {
    it('te laat: ook "Toch niet besteld" en "Al binnen en verwerkt", met de uitleg over de voorraad', () => {
        const s = scherm('2026-08-13');
        for (const t of ['te laat', 'Toch niet besteld', 'Al binnen en verwerkt', 'Ontvangst boeken', 'Je voorraad verandert daar niet van']) expect(s).toContain(t);
    });
    it('wat erop staat is te zien: zo zijn twee bestellingen bij dezelfde leverancier uit elkaar te houden', () => {
        expect(scherm('2026-12-27')).toContain('10 kg Proefbrisket');
        expect(scherm('2026-12-27', null, null, 'Proefkaas')).toContain('10 kg Proefkaas');
    });
    it('nog op tijd: alleen terugdraaien; is er al iets van binnen, dan kan dat niet meer', () => {
        expect(scherm('2026-12-27')).toContain('Toch niet besteld');
        expect(scherm('2026-12-27')).not.toContain('Al binnen en verwerkt');
        expect(scherm('2026-08-13', 4)).not.toContain('Toch niet besteld');
        expect(scherm('2026-08-13', 4)).toContain('Al binnen en verwerkt');
    });
    it('boekte het kantoor al een levering van deze leverancier: eerst de vraag, en nog niet boeken', () => {
        const s = scherm('2026-08-13', null, { id: 'v1', dag: '2026-12-22' });
        for (const t of ['is er een levering van Verzonnen Groothandel geteld en geboekt. Is dat deze bestelling?', 'Ja, dat is deze', 'Nee, een andere']) expect(s).toContain(t);
        expect(s).not.toContain('Ontvangst boeken');
        /* Is geen van beide goed, dan moet hij er wel af kunnen. */
        expect(s).toContain('Al binnen en verwerkt');
        expect(scherm('2027-01-13', null, { id: 'v1', dag: '2026-12-22' })).not.toContain('Al binnen en verwerkt');
        expect(s).toContain('Op dinsdag 22 december');
    });
    it('hoort die levering al bij een andere bestelling: vragen of deze er ook in zat, en nog niet boeken', () => {
        const s = scherm('2026-08-13', null, { id: 'v1', dag: '2026-12-22', samen: 'de winkelbestelling van maandag 21 december' });
        for (const t of ['Die hoort al bij de winkelbestelling van maandag 21 december. Zat deze bestelling in dezelfde levering?', 'Ja, zat erbij', 'Nee, andere levering']) expect(s).toContain(t);
        for (const t of ['Is dat deze bestelling?', 'Ontvangst boeken']) expect(s).not.toContain(t);
    });
});
