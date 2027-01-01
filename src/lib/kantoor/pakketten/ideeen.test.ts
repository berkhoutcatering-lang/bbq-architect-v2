import { describe, expect, it } from 'vitest';
import { bedenk } from './ideeen';
import { bereken, leesOpzet, nieuw, type Product } from './pakket';

const vandaag = '2026-12-31';
const nu = new Date(vandaag + 'T11:00:00Z');
const product = (naam: string, vrij: number | null, eenheid: Product['eenheid'] = 'gram'): Product =>
    ({ id: 'id-' + naam, naam, eenheid, vrij });
const basis = [product('Pulled pork', 6600), product('Broodjes', 40, 'stuk'), product('Coleslaw', 3600)];
const komkommer = product('Zoetzure komkommer', 1000);
const proef = [
    ...basis, product('Saus', 1000), komkommer, product('Gerookte kip', 4400),
    product('Droge worst', 12, 'stuk'), product('Oude kaas', 1300), product('Amandelen', null), product('Chutney', 600),
];
const andere = [
    product('Pastrami', 200), product('Uiencompote', 50), product('Buikspek', 300),
    product('Aardappelsalade', 300), product('Pulled mushrooms', 250),
];

describe('voorstellen uit vrije voorraad', () => {
    it('geeft maximaal drie alternatieven en houdt dezelfde volgorde bij een andere sortering van de bron', () => {
        const alle = [...proef, ...andere];
        const voorstellen = bedenk(alle, vandaag);
        expect(voorstellen.map(p => p.titel)).toEqual([
            'Smokerbox voor twee', 'Borrelplank navulling', 'Broodjes gerookte kip',
        ]);
        expect(bedenk([...alle].reverse(), vandaag)).toEqual(voorstellen);
        expect(voorstellen.map(p => p.regels.map(r => [r.klantnaam, r.per]))).toEqual([
            [['pulled pork', '300'], ['broodje', '2'], ['coleslaw', '150'], ['saus', '40'], ['zoetzure komkommer', '40']],
            [['droge worst', '1'], ['oude kaas', '100'], ['chutney', '50']],
            [['gerookte kip', '200'], ['broodje', '2'], ['zoetzure komkommer', '40']],
        ]);
        expect(voorstellen.map(p => bereken(p, { producten: alle, gelezen: +nu }, nu).voorraad)).toEqual([20, 12, 20]);
    });
    it('kan ook de andere drie voorstellen maken en laat prijs en aantallen aan de winkel', () => {
        const producten = [product(' Broodje ', 2, 'stuk'), product('COLE SLAW', 150), komkommer, ...andere];
        const voorstellen = bedenk(producten, vandaag);
        expect(voorstellen.map(p => p.titel)).toEqual([
            'Pastrami met uiencompote', 'Buikspek aan tafel', 'Pulled mushroom met coleslaw',
        ]);
        for (const p of voorstellen) {
            expect(leesOpzet(JSON.stringify(p))).toEqual(p);
            expect(p).toMatchObject({ prijs: '', keuken: '', afhalen: nieuw(vandaag).afhalen });
            expect(p.regels.every(r => r.apart === '0' && r.klantnaam)).toBe(true);
            expect(bereken(p, { producten, gelezen: +nu }, nu).concept).toBeNull();
        }
    });
    it('slaat onzekere of ontbrekende basisonderdelen over', () => {
        expect(bedenk([], vandaag)).toEqual([]);
        expect(bedenk(basis.slice(1), vandaag)).toEqual([]);
        for (const vrij of [null, 0, -1, 299, 299.9999, 300.0001, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])
            expect(bedenk([product('Pulled pork', vrij), ...basis.slice(1)], vandaag)).toEqual([]);
        for (const p of [product('Pulled pork', 900, 'stuk'), product('Pulled pork saus', 900),
            product('Broodje pulled pork', 900), { ...basis[0], id: '' }])
            expect(bedenk([p, ...basis.slice(1)], vandaag)).toEqual([]);
    });
    it('kiest niet tussen naamgenoten of aliassen, ook bij één uitverkochte optie', () => {
        for (const p of [product('Pulled Pork', 600), product('Broodje', 0, 'stuk'), product('Cole slaw', null), basis[0]])
            expect(bedenk([...basis, p], vandaag)).toEqual([]);
    });
    it('laat een optioneel onderdeel met twijfel of te weinig voorraad weg uit alle klantteksten', () => {
        const producten = [...basis, product('Saus', 799), komkommer, product('Zoetzuur komkommer', 0)];
        const [p] = bedenk(producten, vandaag);
        expect(p.regels).toHaveLength(3);
        const plan = { ...p, prijs: '20', keuken: '20', afhalen: p.afhalen.map(a => ({ ...a, aantal: '10' })) };
        const r = bereken(plan, { producten, gelezen: +nu }, nu);
        expect(r.voorraad).toBe(20);
        expect(r.concept?.web).toBeTruthy();
        expect(r.concept?.dossier).not.toMatch(/saus|komkommer/i);
    });
    it('laat aparte voorstellen en volgende aanroepen onafhankelijk bewerken', () => {
        const [eerste, tweede] = bedenk(proef, vandaag);
        eerste.afhalen[0].aantal = '9';
        eerste.regels[0].per = '800';
        expect(tweede.afhalen[0].aantal).toBe('');
        expect(bedenk(proef, vandaag)[0].regels[0].per).toBe('300');
    });
});
