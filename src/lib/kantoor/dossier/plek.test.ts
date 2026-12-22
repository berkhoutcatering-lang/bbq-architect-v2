import { describe, expect, it } from 'vitest';
import { natel } from './lees';
import { bedragVormen, genummerdInBlokken, heelWoord, keurPlek, koppel, leesBlokken, normBtw, normId, plekNaarLezing, zoekId } from './plek';

/* Verzonnen factuur in dezelfde vorm als een echte groothandelsfactuur (geen echte gegevens). */
const DOC = [
    'Factuur Factuurnummer: VF-TEST-77', // r1
    'Factuurdatum: 18-12-26 Ordernummer: VO-TEST-1', // r2
    'Art. Nr. Omschrijving CE Aantal Netto BTW Netto Totaal', // r3
    '000111 Testbier pils BLIK 24x33CL Tray 1 € 40,00 € 40,00 21% € 40,00 € 3,60', // r4
    '000222 Testbier blond FLES 12x33CL Krat 2 € 10,00 € 10,00 9% € 20,00 € 2,00', // r5
    'Geleverde emballage: € 5,60', // r6
    'Verwerkingskosten', // r7
    '€ 3,00', // r8
    'Totaal excl. BTW € 68,60', // r9
    'BTW21 21 € 43,00 € 9,03', // r10
    'BTW9 9 € 20,00 € 1,80', // r11
    'Bank: IBAN NL00TEST0123456789 - hr. Testdorp: 12345678 - BTW nr. 999999999 B01', // r12
].join('\n');

const kopBlok1 = '{"blok":1,"kop":{"factuurnummer":{"w":"VF-TEST-77","p":1,"r":1},"datum":{"w":"18-12-26","p":1,"r":2},"orderref":{"w":"VO-TEST-1","p":1,"r":2},"totaalExcl":{"w":6860,"p":1,"r":9}},"btw":[{"pct":21,"basis":4300,"btw":903,"p":1,"r":10}],"regels":[{"p":1,"r":4,"soort":"artikel","code":"000111","oms":"Testbier pils BLIK 24x33CL","aantal":1,"eenheid":"Tray","prijs":4000,"totaal":4000,"btw":21},{"p":1,"r":5,"soort":"artikel","code":"000222","aantal":2,"eenheid":"Krat","prijs":1000,"totaal":2000,"btw":9},{"p":1,"r":6,"soort":"emballage","totaal":560},{"p":1,"r":7,"soort":"kosten","totaal":300,"totaal_r":8,"btw":21}]}';
const blok2 = '{"blok":2,"kop":{"kvk":{"w":"12345678","p":1,"r":12},"btwNummer":{"w":"999999999 B01","p":1,"r":12},"iban":{"w":"NL00TEST0123456789","p":1,"r":12}},"btw":[{"pct":9,"basis":2000,"btw":180,"p":1,"r":11}]}';

describe('LEES-05 v2: plek in plaats van bewijstekst', () => {
    it('regels krijgen pagina en regel, in blokken van 10', () => {
        const g = genummerdInBlokken(DOC).split('\n');
        expect(g[0]).toBe('=== blok 1 ===');
        expect(g[1]).toBe('p1 r1 | Factuur Factuurnummer: VF-TEST-77');
        expect(g).toContain('=== blok 2 ===');
    });
    it('LEES-05 slaagt: alles op de juiste plek, som sluit met emballage en kosten', () => {
        const k = keurPlek(DOC, `${kopBlok1}\n${blok2}`);
        expect(k.afgekeurd).toEqual([]);
        expect(k.regels).toHaveLength(4);
        expect(k.som).toEqual({ regels: 6860, totaalExcl: 6860, sluit: true, verschil: 0 });
        expect(k.regels[0].inhoud).toBe(24);
        expect(k.kop.kvk).toBe('12345678');
        /* Het tarief van de kosten staat niet op die regel; het wordt afgeleid uit de btw-som omdat die dan precies sluit. */
        expect(k.velden).toContainEqual(expect.objectContaining({ veld: 'regel4.btw', status: 'afgekeurd' }));
        expect(k.regels[3]).toMatchObject({ soort: 'kosten', btw: 21, btwAfgeleid: true });
        expect(k.velden).toContainEqual(expect.objectContaining({ veld: 'regel4.btw', waarde: 21, status: 'ok', reden: 'afgeleid uit de btw-som' }));
        expect(k.btwControle.every((c) => c.klopt)).toBe(true);
    });
    it('LEES-05 faalt: een verkeerde plek = dat veld afgekeurd, niet gegokt', () => {
        const k = keurPlek(DOC, kopBlok1.replace('"factuurnummer":{"w":"VF-TEST-77","p":1,"r":1}', '"factuurnummer":{"w":"VF-TEST-77","p":1,"r":2}'));
        expect(k.kop.factuurnummer).toBeNull();
        expect(k.velden).toContainEqual(expect.objectContaining({ veld: 'kop.factuurnummer', status: 'afgekeurd' }));
    });
    it('een afgekapt blok kost alleen dat blok', () => {
        const { blokken, kapot } = leesBlokken(`${kopBlok1}\n${blok2.slice(0, 60)}`);
        expect(blokken).toHaveLength(1);
        expect(kapot).toHaveLength(1);
    });
    it('een nummer moet als heel woord staan: 777777777 telt niet binnen NL777777777B01', () => {
        expect(heelWoord('BTW NL777777777B01', '777777777')).toBe(false);
        expect(heelWoord('BTW nr. 777777777 B01', '777777777')).toBe(true);
        expect(heelWoord('BTW nr. 777777777 B01', '777777777 B01')).toBe(true);
    });
    it('een "1" telt niet als aantal als hij alleen in 10,00 staat; bedragen met duizendpunt', () => {
        const k = keurPlek(DOC, '{"blok":1,"regels":[{"p":1,"r":5,"soort":"artikel","code":"000222","aantal":1,"totaal":2000}]}');
        expect(k.regels[0].aantal).toBeNull();
        expect(bedragVormen(102702)).toContain('1.027,02');
    });
});

describe('Fix 4: bedrag op de regel eronder', () => {
    it('mag bij kosten, direct eronder, als de som sluit', () => {
        const k = keurPlek(DOC, kopBlok1);
        expect(k.regels.find((x) => x.soort === 'kosten')).toMatchObject({ totaal: 300, totaalPlek: 'p1 r8', volgendeRegel: true });
        expect(k.som.sluit).toBe(true);
    });
    it('wordt afgekeurd als de som daarna niet sluit', () => {
        const k = keurPlek(DOC, kopBlok1.replace('"totaal":560', '"totaal":999').replace('{"p":1,"r":6', '{"p":1,"r":6'));
        expect(k.afgekeurd).toContainEqual(expect.objectContaining({ plek: 'p1 r7', reden: 'bedrag van de regel eronder, maar de som sluit niet' }));
    });
    it('mag niet bij een artikelregel', () => {
        const k = keurPlek(DOC, '{"blok":1,"regels":[{"p":1,"r":7,"soort":"artikel","code":"x","totaal":300,"totaal_r":8}]}');
        expect(k.afgekeurd[0].reden).toBe('bedrag op een andere regel mag alleen bij kostenregels');
    });
    it('mag niet twee regels lager', () => {
        const k = keurPlek(DOC, '{"blok":1,"regels":[{"p":1,"r":6,"soort":"kosten","totaal":300,"totaal_r":8}]}');
        expect(k.afgekeurd[0].reden).toBe('bedrag staat niet direct eronder');
    });
});

describe('Leverancier via KvK, btw of IBAN', () => {
    const eigen = { kvk: '11111111', btw: 'NL000000001B01', iban: null };
    const lijst = [{ id: 'L1', naam: 'Testgroothandel', btw: '999999999b01', iban: 'NL00TEST0123456789' }, { id: 'L2', naam: 'Andere', kvk: '55555555' }];
    it('btw-nummer van de factuur koppelt aan het bestand, zonder spaties en hoofdletters mee te tellen', () => {
        expect(normId('999999999 B01')).toBe(normId('999999999b01'));
        /* Besluit Mathijs 21-12 (2): bij btw-nummers telt de landcode NL vooraan niet mee. */
        expect(normBtw('999999999 B01')).toBe(normBtw('NL999999999B01'));
        expect(normId('NL00TEST0123456789')).toBe('NL00TEST0123456789');
        expect(koppel({ kvk: null, btwNummer: '999999999 B01', iban: null }, lijst, eigen)).toEqual({ soort: 'gekoppeld', id: 'L1', naam: 'Testgroothandel', via: 'btw' });
    });
    it('ons eigen bedrijf wordt altijd geweigerd', () => {
        expect(koppel({ kvk: '11111111', btwNummer: null, iban: null }, lijst, eigen)).toEqual({ soort: 'eigen_bedrijf' });
        expect(koppel({ kvk: null, btwNummer: '000000001 B01', iban: null }, lijst, eigen)).toEqual({ soort: 'eigen_bedrijf' });
        expect(koppel({ kvk: null, btwNummer: 'NL999999999B01', iban: null }, lijst, eigen)).toMatchObject({ soort: 'gekoppeld', id: 'L1' });
    });
    it('de naam telt nooit; een bestand zonder nummers geeft geen koppeling met reden', () => {
        expect(koppel({ kvk: '12345678', btwNummer: null, iban: null }, [{ id: 'X', naam: 'Testgroothandel' }], eigen))
            .toEqual({ soort: 'geen', reden: 'het leveranciersbestand heeft geen KvK, btw-nummer of IBAN' });
    });
    it('twee leveranciers met dezelfde gegevens = botsing, geen keuze', () => {
        expect(koppel({ kvk: '55555555', btwNummer: '999999999B01', iban: null }, lijst, eigen).soort).toBe('botsing');
    });
});

describe('Besluiten Mathijs 21-12', () => {
    it('nummers: zonder spaties en hoofdletters, als hele woorden, en bewaard zoals gedrukt', () => {
        expect(zoekId('Bank: IBAN NL00 TEST 0000 0000 01 - BTW nr. 777777777 B01', '777777777B01')).toBe('777777777 B01');
        expect(zoekId('Bank: IBAN NL00 TEST 0000 0000 01', 'nl00test0000000001')).toBe('NL00 TEST 0000 0000 01');
        expect(zoekId('BTW NL777777777B01', '777777777')).toBeNull();
        expect(zoekId('BTW nr. 777777777 B01', 'NL777777777B01', normBtw)).toBe('777777777 B01');
        expect(zoekId('BTW NL 777777777 B01', '777777777B01', normBtw)).toBe('NL 777777777 B01');
        expect(zoekId('Factuurnummer: VF-TEST-77', 'vf-test-77')).toBe('VF-TEST-77');
        expect(zoekId('hr. Testdorp: 12345678, BTW', '12345678')).toBe('12345678');
    });
    it('btw afleiden mag niet als de btw daarna niet precies sluit: leeg en gemeld', () => {
        const k = keurPlek(DOC, kopBlok1.replace('"basis":4300', '"basis":4300').replace('{"pct":21,"basis":4300,"btw":903,"p":1,"r":10}', '{"pct":9,"basis":2000,"btw":180,"p":1,"r":11}'));
        expect(k.regels[3]).toMatchObject({ soort: 'kosten', btw: null });
        expect(k.velden).toContainEqual(expect.objectContaining({ veld: 'regel4.btw', status: 'leeg', reden: 'geen tarief op de regel en niet sluitend af te leiden' }));
    });
    it('IBAN wijkt af van het bestand = waarschuwing, niet gekoppeld', () => {
        const lijst = [{ id: 'L1', naam: 'Testgroothandel', btw: '999999999 B01', iban: 'NL00TEST0123456789' }];
        expect(koppel({ kvk: null, btwNummer: '999999999 B01', iban: 'NL99ANDR0000000001' }, lijst, { kvk: '11111111', btw: null, iban: null }))
            .toEqual({ soort: 'iban_afwijkend', id: 'L1', naam: 'Testgroothandel', via: 'btw', gelezen: 'NL99ANDR0000000001', bekend: 'NL00TEST0123456789' });
        expect(koppel({ kvk: null, btwNummer: '999999999 B01', iban: 'nl00 test 0123 4567 89' }, lijst, { kvk: '11111111', btw: null, iban: null }).soort).toBe('gekoppeld');
    });
});

describe('Uit de eerste echte lezing (22-12)', () => {
    /* Een groothandel drukt statiegeld als eigen rij in het btw-overzicht: tarief en grondslag, zonder btw-bedrag. */
    const NUL = `${DOC}\nGEEN BTW 0 € 5,60\nTotaal incl. BTW € 79,43`;
    const lees = (doc: string, rij = '{"pct":0,"basis":560,"btw":0,"p":1,"r":13}', btwNr = '999999999 B01') => keurPlek(doc, `${kopBlok1.replace('"totaalExcl"', '"totaalIncl":{"w":7943,"p":1,"r":14},"totaalExcl"')}\n${blok2.replace('"btw":[', `"btw":[${rij},`).replace('999999999 B01', btwNr)}`);
    it('een rij "geen btw" zonder btw-bedrag telt mee en geeft het statiegeld 0%', () => {
        const k = lees(NUL);
        expect(k.btw.map((b) => b.pct).sort()).toEqual([0, 21, 9]);
        expect(k.regels[2]).toMatchObject({ soort: 'emballage', btw: 0, btwAfgeleid: true });
        expect(k.regels[3]).toMatchObject({ soort: 'kosten', btw: 21 });
        expect(natel(plekNaarLezing(k, NUL))).toEqual({ sluit: true, totaalCents: 6860 });
    });
    it('is de rij zonder btw niet precies het statiegeld, dan blijft het onbekend', () => {
        const k = lees(NUL.replace('GEEN BTW 0 € 5,60', 'GEEN BTW 0 € 5,00'), '{"pct":0,"basis":500,"btw":0,"p":1,"r":13}');
        expect(k.regels[2].btw).toBeNull();
        expect(natel(plekNaarLezing(k, NUL)).sluit).toBe(false);
    });
    it.each(['GEEN BTW 0 € 5,60 € 1,18', 'BTW21 21% 0 € 5,60', 'GEEN BTW 0 21% € 5,60'])('een rij die zichzelf tegenspreekt is geen 0%%-rij: %s', (rij) => {
        const k = lees(NUL.replace('GEEN BTW 0 € 5,60', rij), '{"pct":0,"basis":560,"btw":0,"p":1,"r":13}');
        expect(k.btw.map((b) => b.pct)).not.toContain(0);
    });
    it.each([['GEEN BTW 0 € 5,60 € 0,00', ',"btw":0'], ['GEEN BTW 0% € 5,60', '']])('goede 0%%-rij: %s', (rij, btw) => {
        const k = lees(NUL.replace('GEEN BTW 0 € 5,60', rij), `{"pct":0,"basis":560${btw},"p":1,"r":13}`);
        expect(k.btw.find((b) => b.pct === 0)).toMatchObject({ basis: 560, btw: 0 });
    });
    it('een verzonnen btw-bedrag bij 0% wordt afgekeurd, en een ander tarief moet zijn bedrag tonen', () => {
        expect(lees(NUL, '{"pct":0,"basis":560,"btw":118,"p":1,"r":13}').btw.map((b) => b.pct)).not.toContain(0);
        expect(lees(NUL.replace('GEEN BTW 0', 'BTW6 6'), '{"pct":6,"basis":560,"btw":0,"p":1,"r":13}').btw.map((b) => b.pct)).not.toContain(6);
    });
    it('laat de AI B01 weg, dan komt het hele btw-nummer van het papier', () => {
        expect(lees(NUL, undefined, '999999999').kop.btwNummer).toBe('999999999 B01');
        expect(lees(NUL.replace('999999999 B01', '999999999 Bank'), undefined, '999999999').kop.btwNummer).toBe('999999999');
    });
});
