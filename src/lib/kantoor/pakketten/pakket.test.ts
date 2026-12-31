import { describe, expect, it } from 'vitest';
import { bereken, herhaal, leesOpzet, maandafstand, nieuw, plus, type Bron, type Pakket } from './pakket';

const nu = new Date('2027-01-11T09:00:00Z');
const bron: Bron = { gelezen: +nu, producten: [
    { id: 'p', naam: 'Pulled pork', eenheid: 'gram', vrij: 6600 },
    { id: 'b', naam: 'Broodje', eenheid: 'stuk', vrij: 40 },
] };
const doos: Pakket = {
    ...nieuw('2027-01-11'), titel: 'Smokerbox', zin: 'De kool gaat er als laatste op.', prijs: '24,95',
    regels: [
        { id:'p', eenheid:'gram', per:'300', apart:'0' },
        { id:'b', eenheid:'stuk', per:'2', apart:'0' },
    ],
    keuken: '18', afhalen: [
        { dag:'2027-01-22', van:'15:00', tot:'19:00', aantal:'10' },
        { dag:'2027-01-23', van:'10:00', tot:'14:00', aantal:'6' },
    ],
};
const proef = (v: Partial<Pakket> = {}, b = bron) => bereken({ ...doos, ...v }, b, nu);

describe('één pakket, één berekening', () => {
    it('rekent met vrije voorraad na reservering en maakt de twee keukenlijsten', () => {
        const r = proef();
        expect(r).toMatchObject({ grens:18, voorraad:20, beperkt:['keuken'], totaal:16, prijs:2495, fouten:[] });
        expect(r.concept?.keukenplan).toContain('3.000 g');
        expect(r.concept?.keukenplan).toContain('1.800 g');
        expect(r.concept?.keukenplan).toContain('4.800 g');
        expect(r.concept?.keukenplan).toContain('12 stuks');
        expect(r.concept?.web).toMatchObject({ van:'2027-01-11', tot:'2027-01-19', producten:[] });
        expect(r.concept?.dossier.match(/24,95/g)).toHaveLength(4);
        expect(proef({ prijs:'19.50' }).concept?.dossier.match(/19,50/g)).toHaveLength(4);
    });
    it('trekt de winkelbuffer maar één keer af en weigert een gram tekort', () => {
        const regels = [{ ...doos.regels[0], apart:'1800' }];
        expect(proef({regels}).grens).toBe(16);
        expect(proef({regels:[{ ...regels[0], apart:'1801' }]})).toMatchObject({ grens:15, concept:null });
    });
    it('houdt de website apart als de tekst te lang is', () => {
        const r = proef({ zin:'a'.repeat(160) }, { ...bron, producten:bron.producten.map(x => ({ ...x, naam:'b'.repeat(120) })) });
        expect(r.concept?.web).toBeNull();
        expect(r.concept?.kaart).toContain('24,95');
    });
    it('haalt een nieuwe voorraad bij hergebruik en accepteert geen ingelezen voorraad', () => {
        expect(leesOpzet(JSON.stringify(doos))).toEqual(doos);
        for (const t of ['{', JSON.stringify({ ...doos, versie:2 }), JSON.stringify({ ...doos, vrij:99 }), 'x'.repeat(20001)])
            expect(leesOpzet(t)).toBeNull();
        expect(herhaal(doos, 14)).toMatchObject({ sluit:'2027-02-03', keuken:'', afhalen:[
            { dag:'2027-02-05', aantal:'' }, { dag:'2027-02-06', aantal:'' },
        ] });
        expect(plus('2028-02-26',7)).toBe('2028-03-04');
        expect(plus('2027-02-29',1)).toBe('');
    });
    it('sluit af op de Nederlandse kalender, ook rond middernacht en zomertijd', () => {
        const laat = new Date('2027-01-19T23:15:00Z');
        expect(bereken(doos, { ...bron, gelezen:+laat }, laat).concept).toBeNull();
        expect(plus('2027-03-27',7)).toBe('2027-04-03');
        expect(plus('2027-10-30',7)).toBe('2027-11-06');
    });
    it('neemt bij een maand de juiste vrijdag en verplaatst alle momenten even ver', () => {
        expect(herhaal(doos, 'maand')).toMatchObject({ sluit:'2027-02-24', afhalen:[
            { dag:'2027-02-26' }, { dag:'2027-02-27' },
        ] });
        expect(maandafstand('2027-01-29')).toBe(28);
        expect(maandafstand('2027-01-01')).toBe(35);
        expect(maandafstand('2027-12-03')).toBe(35);
        expect(maandafstand('')).toBeNull();
    });
    it('bewaart de interne productnaam alleen in de keukenlijst bij een aangepaste klantnaam', () => {
        const c = proef({regels:[{...doos.regels[0], klantnaam:'Langzaam gerookt varkensvlees'}]}).concept;
        expect(c?.mail).toContain('Langzaam gerookt varkensvlees');
        expect(c?.mail).not.toContain('Pulled pork');
        expect(c?.keukenplan).toContain('Pulled pork');
    });
    it('weigert een onbruikbare of oude bron', () => {
        for (const b of [{ ...bron, gelezen:+nu - 300000 }, { ...bron, gelezen:+nu+1 }, { ...bron, producten:[] },
            { ...bron, producten:bron.producten.map(x => ({ ...x, vrij:null })) },
            { ...bron, producten:bron.producten.map(x => ({ ...x, vrij:-1 })) }])
            expect(proef({}, b).concept).toBeNull();
    });
    const fout: Partial<Pakket>[] = [
        { regels:[] }, { regels:[...doos.regels, doos.regels[0]] }, { regels:[{ ...doos.regels[0], eenheid:'stuk' }] },
        { regels:[{ ...doos.regels[0], per:'0' }] }, { regels:[{ ...doos.regels[0], apart:'-1' }] },
        { keuken:'15' }, { prijs:'1.234' }, { prijs:'-2' }, { prijs:'0' }, { prijs:'1e2' }, { titel:'  ' },
        { sluit:'2027-01-10' }, { sluit:'2027-01-32' }, { tijd:'02:10' }, { sluit:'2027-01-22', tijd:'15:00' },
        { afhalen:[{...doos.afhalen[0], aantal:'1.5'}] }, { afhalen:[doos.afhalen[0], doos.afhalen[0]] },
        { afhalen:[{...doos.afhalen[0], van:'19:00'}] },
    ];
    fout.forEach((v,i) => it('houdt de concepten tegen bij ongeldige invoer ' + (i+1), () => expect(proef(v).concept).toBeNull()));
});
