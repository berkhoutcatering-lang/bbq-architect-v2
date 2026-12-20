import { describe, expect, it } from 'vitest';
import { afzenderOmTeOnthouden, afzenderSleutels, herken, isDrankfactuur, type Mailgebeurtenis } from './poortwachter';

const mail = (p: Partial<Mailgebeurtenis>): Mailgebeurtenis => ({
    id: 'm1', organization_id: 'org', van_naam: null, van_email: null, onderwerp: 'Factuur', map: 'facturen', heeft_bijlage: true, van_mij: false, ...p,
});

describe('Poortwachter', () => {
    it('factuur van Elings = drankketen', () => {
        expect(herken(mail({ van_naam: 'Elings Drankenhandel', van_email: 'facturen@elings.nl' }))).toMatchObject({ uitkomst: 'ketting', ketting: 'drank' });
        expect(isDrankfactuur(mail({ van_email: 'noreply@elings.nl' }))).toBe(true);
    });
    it('een nieuwsbrief van Elings is geen drankfactuur', () => {
        expect(herken(mail({ van_naam: 'Elings', map: 'overig', heeft_bijlage: false }))).toMatchObject({ uitkomst: 'negeren' });
    });
    it('eigen en verstuurde mail: negeren', () => {
        expect(herken(mail({ van_naam: 'Elings', van_mij: true })).uitkomst).toBe('negeren');
        expect(herken(mail({ van_naam: 'Elings', map: 'verstuurd' })).uitkomst).toBe('negeren');
    });
    it('onbekende factuur = twijfel; gewone mail zonder bijlage = negeren', () => {
        expect(herken(mail({ van_naam: 'Hanos', van_email: 'factuur@hanos.nl' })).uitkomst).toBe('twijfel');
        expect(herken(mail({ van_email: 'x@y.nl', map: 'aanvragen', heeft_bijlage: false })).uitkomst).toBe('twijfel');
        expect(herken(mail({ van_email: 'x@y.nl', map: 'overig', heeft_bijlage: true })).uitkomst).toBe('negeren');
        expect(herken(mail({ van_email: 'x@y.nl', map: 'vragen', heeft_bijlage: false })).uitkomst).toBe('negeren');
    });
    it('jouw keuze gaat voor: adres eerst, dan domein', () => {
        const regels = [{ afzender: '@hanos.nl', ketting: 'inkoopbon' }, { afzender: 'reclame@hanos.nl', ketting: 'negeren' }];
        expect(herken(mail({ van_email: 'factuur@hanos.nl' }), regels)).toMatchObject({ uitkomst: 'ketting', ketting: 'inkoopbon' });
        expect(herken(mail({ van_email: 'Reclame@Hanos.nl' }), regels).uitkomst).toBe('negeren');
        expect(isDrankfactuur(mail({ van_email: 'a@bierhuis.nl' }), [{ afzender: '@bierhuis.nl', ketting: 'drank' }])).toBe(true);
    });
    it('afzender-sleutels: domein onthouden, behalve bij gratis mail', () => {
        expect(afzenderSleutels('Info@Elings.NL')).toEqual(['info@elings.nl', '@elings.nl']);
        expect(afzenderSleutels('geen adres')).toEqual([]);
        expect(afzenderOmTeOnthouden('jan@elings.nl')).toBe('@elings.nl');
        expect(afzenderOmTeOnthouden('brouwer.piet@gmail.com')).toBe('brouwer.piet@gmail.com');
    });
});
