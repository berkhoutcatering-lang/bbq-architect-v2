import { describe, expect, it } from 'vitest';
import { bestellingHref, leesWebshopHash, PRIJS_HREF, zonderPrijs } from './bestellingLink';

const o = (nummer: string, klaar_op: string, prijs_volgt = true, status = 'betaald') => ({ nummer, status, winkel_order_regels: [{ klaar_op, prijs_volgt }] });

describe('link naar een bestelling', () => {
    it('heen en terug', () => {
        expect(bestellingHref('HB-2026-0049')).toBe('/verkoop/webshop#order=HB-2026-0049');
        expect(leesWebshopHash('#order=HB-2026-0049')).toEqual({ order: 'HB-2026-0049', prijs: false });
        expect(leesWebshopHash(new URL(PRIJS_HREF, 'https://x.nl').hash)).toEqual({ order: null, prijs: true });
    });
    it('een ander of kapot adres opent niets', () => {
        for (const h of ['', '#artikelen', '#order=', '#order=%E0%A4%A']) expect(leesWebshopHash(h)).toEqual({ order: null, prijs: false });
    });
});

describe('zonderPrijs', () => {
    it('al afgerekend in de kassa: de prijs ligt vast', () => {
        expect(zonderPrijs([{ ...o('klaar', '2026-12-23'), rest_betaald_at: '2026-12-23T10:00:00Z' }], '2026-12-22')).toEqual([]);
    });
    it('alleen betaald en prijs volgt; wat nog komt eerst, daarna wat al geweest is', () => {
        const rijen = [o('oud', '2026-12-17'), o('later', '2026-12-25'), o('morgen', '2026-12-23'), o('ouder', '2026-12-11'), o('met prijs', '2026-12-23', false), o('weg', '2026-12-23', true, 'geannuleerd')];
        expect(zonderPrijs(rijen, '2026-12-22').map((r) => r.nummer)).toEqual(['morgen', 'later', 'oud', 'ouder']);
    });
});
