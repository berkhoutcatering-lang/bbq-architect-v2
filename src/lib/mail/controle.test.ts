import { describe, expect, it } from 'vitest';
import { bedragenIn, belooftKorting, keurConcept, oordeelVan, type ControleBron } from './controle';

const klant = (tekst: string) => ({ tekst, vanMij: false });
const ORDER = { totaal: 2048, rest: 2048, regels: [450, 900, 1148], gekoppeld: true };
const bron = (o: Partial<ControleBron> = {}): ControleBron => ({ bestellingen: [], gesprek: [], ...o });
const keur = (tekst: string, b: Partial<ControleBron> = {}, concept = tekst) => keurConcept(tekst, concept, bron(b));
/* formatEur zet een harde spatie achter het euroteken. */
const kaal = (x: string[]) => x.map((r) => r.replace(/\u00a0/g, ' '));

describe('bedragen herkennen', () => {
    it.each([
        ['€ 20,48', [2048]], ['€1.091,31 en € 957,52', [109131, 95752]], ['€ 590,- netto', [59000]], ['€ 1.000', [100000]], ['€ 24.80', [2480]], ['€ 12,5', [1250]],
        ['25 euro per persoon', [2500]], ['25,- euro', [2500]], ['EUR 33', [3300]], ['dat is 12,50 p.p.', [1250]], ['20 €', [2000]],
        ['2 € 5,00', [500]], ['€1,234.56', [123456]], ['€ 1,234', [123400]], ['20,-', [2000]], ['20 tot 25 euro', [2000, 2500]], ['€ 20-25', [2000, 2500]], ['tussen 20 en 25 euro', [2000, 2500]], ['€ 20 tot 25 personen', [2000]],
        ['euro 1500,-', [150000]], ['25 euro, 12 mei', [2500]], ['Het totaal komt op 24,80', [2480]], ['totaal 2,50 kg', []], ['op 12 mei met 40 gasten om 18.00 uur', []], ['1,50 kg spareribs', []], ['3 stuks per persoon', []], ['gratis, € 0,00', []],
        ['[in te vullen: bevestiging van de prijs (€ 6,00 p.p.)]', []], ['[in te vullen: prijs € 6', []],
    ])('%s', (t, uit) => expect(bedragenIn(t)).toEqual(uit));
});

describe('tegen de bestelling', () => {
    it.each(['Het totaalbedrag is € 20,48 (inclusief btw).', 'Je betaalt € 20,48 bij het afhalen.', 'Twee stuks voor € 9,00.', 'Per stuk € 4,50.'])('%s klopt en geeft geen regel', (t) => {
        expect(keur(t, { bestellingen: [ORDER] })).toEqual({ stand: 'klopt', letOp: [], gesprek: null });
    });
    it('ander totaal: let op, met beide bedragen', () => {
        const r = keur('Je bestelling is in totaal € 24,80.', { bestellingen: [ORDER] });
        expect(r.stand).toBe('let_op');
        expect(kaal(r.letOp)).toEqual(['de bestelling zegt € 20,48, deze mail zegt € 24,80.']);
    });
    it('ook als de klant dat verkeerde totaal zelf noemde, of als het een stukprijs is', () => {
        expect(keur('Je bestelling, totaal: € 24,80', { bestellingen: [ORDER], gesprek: [klant('Ik kom op € 24,80')] }).stand).toBe('let_op');
        expect(keur('Je bestelling, totaal: € 4,50', { bestellingen: [ORDER] }).stand).toBe('let_op');
    });
    it('het restbedrag mag ook totaal heten', () => {
        expect(keur('In totaal nog € 10,00 te betalen', { bestellingen: [{ ...ORDER, rest: 1000 }] }).stand).toBe('klopt');
    });
    it('totaal zonder btw is een ander bedrag, dus geen tegenspraak met de bestelling', () => {
        const r = keur('Totaal exclusief btw: € 18,79', { bestellingen: [ORDER] });
        expect(kaal(r.letOp)).toEqual(['€ 18,79 staat niet in de bestelling en niet in het gesprek.']);
    });
    it('heeft de klant meer bestellingen, dan telt voor het totaal alleen die van deze mail', () => {
        const twee = { bestellingen: [ORDER, { totaal: 3300, rest: null, regels: [], gekoppeld: false }] };
        expect(kaal(keur('Je bestelling is in totaal € 33,00', twee).letOp)).toEqual(['de bestelling zegt € 20,48, deze mail zegt € 33,00.']);
        expect(keur('Je vorige keer betaalde € 33,00', twee).stand).toBe('klopt');
    });
    it('gaat de mail over iets anders, of noemde hij het bedrag zelf, dan is een oude bestelling geen tegenspraak', () => {
        expect(keur('Totaal voor de catering: € 590,00', { bestellingen: [ORDER], gesprek: [klant('Totaal € 590,00')] }).stand).toBe('uit_gesprek');
        expect(keur('Je bestelling is in totaal € 590,00', { bestellingen: [ORDER], gesprek: [{ tekst: 'Totaal € 590,00', vanMij: true }] }).stand).toBe('uit_gesprek');
    });
    it('"in totaal 2 pakketten van" is geen totaalbedrag', () => expect(keur('Je bestelling: in totaal 2 pakketten van € 4,50', { bestellingen: [ORDER] }).stand).toBe('klopt'));
});

describe('zonder bestelling', () => {
    it('een bedrag uit het gesprek krijgt alleen een kleine regel', () => {
        const r = keur('Totaal volgens je aanvraag: € 33,00.', { gesprek: [klant('Borrelplank\nTotaal 33,00')] });
        expect(r.stand).toBe('uit_gesprek');
        expect(kaal([r.gesprek!])).toEqual(['€ 33,00 komt uit het mailgesprek, niet uit BBQ Architect.']);
    });
    it('twee bedragen: komen', () => {
        expect(kaal([keur('€ 957,52 en € 1.091,31', { gesprek: [klant('Open: €957,52 en € 1.091,31')] }).gesprek!])).toEqual(['€ 957,52 en € 1.091,31 komen uit het mailgesprek, niet uit BBQ Architect.']);
    });
    it('een los getal in het gesprek is geen bedrag: 12 mei en 25 gasten maken € 12 of € 25 niet goed', () => {
        const gesprek = [klant('Op 12 mei met 25 gasten, 1,50 kg vlees')];
        for (const t of ['Dat kost € 12 per persoon.', 'Dat kost 25 euro.', 'Dat kost € 1,50.']) expect(keur(t, { gesprek }).stand, t).toBe('let_op');
    });
    it.each([['20,-', '€ 20,00'], ['20 tot 25 euro', '€ 25,00'], ['€ 20-25', '€ 25,00'], ['15 p.p.', '€ 15,00'], ['euro 1500,-', '€ 1.500,00'], ['Budget: 500', '€ 500,00'], ['Totaal33,00', '€ 33,00'], ['Total €1,234.56', '€ 1.234,56']])('de klant schrijft "%s": %s is dan bekend', (t, b) => {
        expect(keur(`Dat is ${b}.`, { gesprek: [klant(t)] }).stand).toBe('uit_gesprek');
    });
    it('"budget voor 40 gasten" of "prijs 12 mei" maakt € 40 of € 12 niet goed', () => {
        for (const [t, b] of [['Wat is de prijs voor 40 gasten?', '€ 40'], ['Graag een prijs, 12 mei', '€ 12']]) expect(keur(`Dat is ${b}.`, { gesprek: [klant(t)] }).stand, t).toBe('let_op');
    });
    it('"geen euro extra" is geen bedrag', () => expect(keur('Dat kost je geen euro extra.').stand).toBe('niets_te_controleren'));
    it('een bedrag dat nergens staat', () => {
        expect(kaal(keur('Dat wordt € 24,80.').letOp)).toEqual(['€ 24,80 staat niet in een bestelling en niet in het gesprek.']);
    });
    it('een bedrag in woorden kan hij niet nakijken, tenzij de klant het zelf zo schreef', () => {
        expect(keur('Dat kost vijfentwintig euro.').stand).toBe('let_op');
        expect(keur('Voor vijfentwintig euro kan dat.', { gesprek: [klant('Kan het voor vijfentwintig euro?')] }).stand).toBe('niets_te_controleren');
    });
    it('geen bedrag, of alleen tussen haken: niets', () => {
        expect(keur('14 juni is nog vrij voor 80 gasten.').stand).toBe('niets_te_controleren');
        expect(keur('Dat kost [in te vullen: prijs, misschien € 6,00].').stand).toBe('niets_te_controleren');
    });
});

describe('korting', () => {
    it.each(['We geven 5% korting.', 'Er gaat 10% af.', 'Het kan ook goedkoper.', 'Je krijgt korting, maar niet op drank.', 'Vanaf 50 gasten doen we korting. Niet eerder.'])('belofte: %s', (t) => expect(belooftKorting(t)).toBe(true));
    it.each(['We geven geen korting.', 'Korting geven we niet.', 'Zonder extra korting.', 'Dit is 100% rundvlees.', '100% minderjarigenvrij feest',
        'Je vroeg ook naar korting. Dat zoek ik uit.', 'Je vroeg ook naar korting: [in te vullen: wel of niet?]', 'Over de korting kom ik nog bij je terug.', 'Ik kan je nog geen antwoord geven over de korting.', 'Kan ik je bellen over eventuele korting?', 'De korting is [in te vullen: wel of niet mogelijk].'])('geen belofte: %s', (t) => expect(belooftKorting(t)).toBe(false));
    it('waarschuwt bij een belofte in het concept, niet als de klant erom vraagt of hij het zelf al beloofde', () => {
        expect(keur('We geven 5% korting.').stand).toBe('let_op');
        expect(keur('Dat kan.', { gesprek: [klant('Kan daar korting op?')] }).stand).toBe('niets_te_controleren');
        expect(keur('Met 5% korting dus.', { gesprek: [{ tekst: 'Ik geef je 5% korting.', vanMij: true }] }).stand).toBe('niets_te_controleren');
        expect(keur('Met 5% korting dus.', { gesprek: [klant('Jullie beloofden 5% korting.')] }).stand).toBe('let_op');
    });
});

describe('hij gaat over zijn prijzen', () => {
    it('een bedrag of korting die hij er zelf bij typt krijgt geen waarschuwing', () => {
        expect(keur('Dat wordt € 24,80.', {}, 'Dat zoek ik uit.').stand).toBe('niets_te_controleren');
        expect(keur('Je krijgt 5% korting.', {}, 'Dat zoek ik uit.').stand).toBe('niets_te_controleren');
    });
    it('haalt hij het foute bedrag weg, dan verdwijnt de waarschuwing', () => {
        expect(keur('Dat wordt € 20,00.', {}, 'Dat wordt € 24,80.').stand).toBe('niets_te_controleren');
    });
    it('oordeel: aangepast is terecht, "Klopt wel" is onterecht, zo gelaten weten we niet', () => {
        const o = { concept: 'Dat wordt € 24,80.', bron: bron() };
        expect(oordeelVan({ ...o, tekst: 'Dat wordt € 20,00.', kloptWel: false })).toBe('terecht');
        expect(oordeelVan({ ...o, tekst: o.concept, kloptWel: true })).toBe('onterecht');
        expect(oordeelVan({ ...o, tekst: o.concept, kloptWel: false })).toBeNull();
        expect(oordeelVan({ concept: 'Prima!', tekst: 'Prima!', bron: bron(), kloptWel: false })).toBeNull();
    });
});
