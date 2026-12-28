import { describe, expect, it } from 'vitest';
import { menuVan, receptNummers, topTien } from './topTien';

const gerechten = [{ id: 'g1', naam: 'Proefbout' }, { id: 'g2', naam: 'Proefsalade' }, { id: 'g3', naam: 'Proefbrood' }];
const artikel = (id: string, gerecht_id: string | null, naam = `Artikel ${id}`) => ({ id, naam, gerecht_id });
const leeg = { regels: [], artikelen: [], opdrachten: [], gerechten };

describe('de best verkochte gerechten', () => {
    it('telt winkel en opdrachten los van elkaar en zet het meeste bovenaan', () => {
        const { lijst } = topTien({
            ...leeg, artikelen: [artikel('a', 'g1'), artikel('b', 'g1'), artikel('c', 'g2')],
            regels: [{ artikel_id: 'a', naam: 'x', aantal: 3 }, { artikel_id: 'b', naam: 'x', aantal: '2.5' }, { artikel_id: 'c', naam: 'x', aantal: 4 }],
            opdrachten: [{ id: 1, guests: 40, menu: ['g2', 'Proefbrood'] }, { id: 2, guests: 10, menu: ['g2'] }],
        });
        expect(lijst).toEqual([
            { id: 'g2', naam: 'Proefsalade', winkel: 4, opdrachten: { keer: 2, personen: 50, onbekend: 0 } },
            { id: 'g3', naam: 'Proefbrood', winkel: 0, opdrachten: { keer: 1, personen: 40, onbekend: 0 } },
            { id: 'g1', naam: 'Proefbout', winkel: 5.5, opdrachten: { keer: 0, personen: 0, onbekend: 0 } },
        ]);
    });
    it('een eigen aantal per gerecht gaat voor het aantal gasten, en onbekend blijft onbekend', () => {
        const { lijst } = topTien({ ...leeg, opdrachten: [{ id: 1, guests: 40, menu_gasten: { g1: 12 }, menu: ['g1', 'g2'] }, { id: 2, guests: null, menu: ['g1'] }] });
        expect(lijst.map((g) => [g.id, g.opdrachten])).toEqual([['g2', { keer: 1, personen: 40, onbekend: 0 }], ['g1', { keer: 2, personen: 12, onbekend: 1 }]]);
    });
    it('noemt wat niet aan een gerecht te koppelen is, in plaats van het te raden', () => {
        const { lijst, nietGekoppeld } = topTien({
            ...leeg, gerechten: [...gerechten, { id: 'g4', naam: 'proefbrood' }], artikelen: [artikel('a', null, 'Los artikel')],
            regels: [{ artikel_id: 'a', naam: 'x', aantal: 7 }], opdrachten: [{ id: 1, guests: 10, menu: ['Onbekend gerecht', 'Proefbrood'] }, { id: 2, guests: 5, menu: [] }],
        });
        expect(lijst).toEqual([]);
        expect(nietGekoppeld).toEqual({ artikelen: [{ naam: 'Los artikel', aantal: 7 }], menunamen: [{ naam: 'Onbekend gerecht', keer: 1 }, { naam: 'Proefbrood', keer: 1 }], zonderMenu: 1 });
    });
    it('hooguit tien, en minder als er minder zijn', () => {
        const veel = Array.from({ length: 14 }, (_, i) => ({ id: `v${i}`, naam: `Verzonnen ${i}` }));
        const uit = topTien({ ...leeg, gerechten: veel, opdrachten: veel.map((g, i) => ({ id: i, guests: i + 1, menu: [g.id] })) });
        expect(uit.lijst.map((g) => g.id)).toEqual(['v13', 'v12', 'v11', 'v10', 'v9', 'v8', 'v7', 'v6', 'v5', 'v4']);
        expect(topTien({ ...leeg, opdrachten: [{ id: 1, guests: 1, menu: ['g1'] }] }).lijst).toHaveLength(1);
    });
});

describe('wat er op een menu staat', () => {
    const recept = new Map([[6, 'Proefbout']]);
    it.each([
        [{ hoofd: ['Proefbout', ' '], bij: [{ gerecht_id: 'g2' }] }, ['Proefbout', 'g2']],
        [[6, 99], ['Proefbout']], ['"[]"', []], ['[6]', ['Proefbout']], [null, []], [{ hoofd: { naam: 'Proefsalade' } }, ['Proefsalade']],
    ])('%j', (bron, uit) => expect(menuVan(bron, recept)).toEqual(uit));
});

describe('losse receptnummers op een menu', () => {
    it.each([
        [[3, 'Naam', 5], [3, 5]], ['[3]', [3]], [{ hoofd: [7], extra: { naam: null, los: [8] } }, [7, 8]], [[{ gerecht_naam: 'Proef', prijs: [9] }], []], [[1.5, -2, 0], []], [null, []],
    ])('%j', (bron, uit) => expect(receptNummers(bron)).toEqual(uit));
});
