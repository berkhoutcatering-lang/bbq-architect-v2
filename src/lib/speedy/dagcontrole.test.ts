import { describe, expect, it } from 'vitest';
import { controleerArtikel, controleerDag, type KassaArtikel, type Vak, type Winkelstuk } from './dagcontrole';

const artikel: KassaArtikel = { id: 'a', actief: true, opToonbank: true, verkoop_per: 'stuk', prijs_cents: 500 };
const vak: Vak = { artikel_id: 'a', standaard_product_id: 'w', hoeveelheid: '1', eenheid: 'stuk' };
const winkel: Winkelstuk = { id: 'w', actief: true, eenheid: 'stuk', winkelprijs_incl_cents: 500,
    binnen_per_sticker: false, ean: 'voorbeeld', prijscode_nr: null };
const product = { id: 'p', naam: 'Proef', status: 'actief', artikel_id: 'a', prijs_incl_cents: 500 };

function lees(w: Partial<Winkelstuk> = {}, a: Partial<KassaArtikel> = {}, vakken = [vak]) {
    return controleerArtikel({ ...artikel, ...a }, vakken, new Map([['w', { ...winkel, ...w }]]));
}

describe('Kassa vóór productie', () => {
    it('toont alleen geplande regels en deelt geen code mee', () => {
        expect(controleerDag([product], {}, [artikel], { a: lees() })).toEqual([]);
        expect(controleerDag([product], { p: 2 }, [artikel], { a: lees() })).toEqual([
            { id: 'p', naam: 'Proef', route: 'EAN ingevuld', aandacht: [], stuksPerBakje: 1 },
        ]);
    });
    it('onderscheidt een ontbrekende koppeling van een mislukte uitlezing', () => {
        expect(controleerDag([product], { p: 1 }, [artikel], null)[0].aandacht.join()).toContain('niet volledig');
        expect(controleerDag([{ ...product, artikel_id: null }], { p: 1 }, [], null)[0].aandacht.join()).toContain('niet gekoppeld');
    });
    it('wijst op beide prijsverschillen zonder iets te veranderen', () => {
        const c = lees({ winkelprijs_incl_cents: 499 });
        const r = controleerDag([{ ...product, prijs_incl_cents: 600 }], { p: 2 }, [artikel], { a: c });
        expect(r[0].aandacht.join()).toContain('4,99');
        expect(r[0].aandacht.join()).toContain('6,00');
        expect(c.aandacht).toHaveLength(1);
    });
    it('waarschuwt voor gesloten kanaal, inactief artikel en ontbrekende prijs', () => {
        expect(lees({}, { actief: false, opToonbank: false, prijs_cents: null }).aandacht).toHaveLength(3);
    });
    it('raadt geen product bij nul of meerdere onderdelen', () => {
        for (const vakken of [[], [vak, vak], [{ ...vak, standaard_product_id: 'onbekend' }]]) {
            expect(lees({}, {}, vakken).aandacht.length).toBeGreaterThan(0);
        }
    });
    it('toont dat een sticker al ontvangst kan boeken', () => {
        expect(lees({ binnen_per_sticker: true }).aandacht.join()).toContain('ontvangst');
    });
    it('herkent een vaste bakjesprijs zonder de stukprijs gelijk te stellen', () => {
        expect(lees({ prijscode_nr: '0502', winkelprijs_incl_cents: 125 }, {}, [{ ...vak, hoeveelheid: 4 }]))
            .toEqual({ aandacht: [], route: 'Prijscode · 4 per bakje', stuksPerBakje: 4 });
    });
    it('signaleert een onbruikbaar slagersnummer', () => {
        for (const nr of ['0000', '00001', '123', 'abcde']) expect(lees({ prijscode_nr: nr }).aandacht.join()).toContain('slagersnummer');
    });
    it('behandelt een lege EAN, gewicht en een proefartikel afzonderlijk', () => {
        expect(lees({ ean: ' ' }).aandacht.join()).toContain('EAN');
        expect(lees({ eenheid: 'gram' }).aandacht.join()).toContain('gewicht');
        expect(controleerDag([{ ...product, status: 'test' }], { p: 1 }, [artikel], { a: lees() })[0].aandacht.join()).toContain('Niet actief');
    });
});

it('laat alleen een gecontroleerde stukseenheid door naar de inpakcontrole', () => {
    for (const controle of [lees({ eenheid: 'gram' }), lees({ binnen_per_sticker: true }), lees({ ean: null }), lees({}, { verkoop_per: 'kg' }), lees({}, {}, [vak, vak])]) {
        expect(controleerDag([product], { p: 2 }, [artikel], { a: controle })[0].stuksPerBakje).toBeUndefined();
    }
});
