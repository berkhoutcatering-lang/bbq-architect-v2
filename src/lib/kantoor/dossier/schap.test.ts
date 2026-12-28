/** Van getelde levering naar het schap. Alle namen, prijzen en nummers zijn verzonnen. */
import { describe, expect, it } from 'vitest';
import type { Factuurregel, Lezing } from './lees';
import {
    bestaatAl, controleerKassaprijs, herprintlijst, keuzeKwijt, maakSchapvoorstel, margeBij, mistVoorKassa, neemKeuzesOver, openVakken, prijszin, schapkaart, schapvraag, statiegeldVanFactuur, vaknaam, wijzigRegel, zelfdeVoorstel,
    type EigenArtikel, type Leverregel, type Schapinvoer, type Schapregel, type Winkelproduct,
} from './schap';
import { telregels } from './telling';

/** 2 trays van 24 à € 43,20: € 1,80 per stuk. 40% marge en 21% btw is € 3,63, dus € 3,75. */
const f = (nr: number, o: Partial<Factuurregel> = {}): Factuurregel => ({ nr, omschrijving: 'Testblond 24x33cl', leverancierscode: null, aantal: 2, eenheid: 'tray', inhoud: 24, prijsCents: 4320, regeltotaalCents: 8640, btwPct: 21, vindplaats: null, ...o });
const stat = (nr: number, o: Partial<Factuurregel> = {}) => f(nr, { omschrijving: 'Statiegeld blik', aantal: 48, eenheid: 'stuk', inhoud: null, prijsCents: 15, regeltotaalCents: 720, btwPct: 0, bijkomend: true, ...o });
const l = (regel: number, o: Partial<Leverregel> = {}): Leverregel => ({ regel, naam: 'Testblond 24x33cl', concept: null, product_id: 'p1', geteld: 48, prijs_cents: 4320, factor: 24, btw_pct: 21, barcode: false, ...o });
const nieuw = (regel: number, o: Partial<Leverregel> = {}, c: Record<string, unknown> = {}) => l(regel, { product_id: null, concept: { nieuw: true, naam: 'Testblond', type: 'bier', ...c }, ...o });
const art = (o: Partial<EigenArtikel> = {}): EigenArtikel => ({ id: 'a1', naam: 'Testblond', prijs_cents: 375, btw_pct: 21, actief: true, kassa: true, website: false, ...o });
const p = (o: Partial<Winkelproduct> = {}): Winkelproduct => ({
    id: 'p1', naam: 'Testblond', type: 'bier', eenheid: 'stuk', prijs_per: 1, inkoop_cents: 180, prijs_cents: 375, btw_pct: 21, statiegeld_cents: 15, actief: true, alcohol_pct: 6.5, alcohol: true,
    heeft_barcode: true, heeft_foto: true, op_site: false, adres_bezet: false, afdeling_id: 'plek-bier', artikelen: [art()], ...o,
});
const inv = (o: Partial<Schapinvoer> = {}): Schapinvoer => ({
    invoer_id: 'inv', regels: [l(1)], factuur: { regels: [f(1), stat(2)], sluit: true }, producten: [p()], plekken: { bier: 'plek-bier', wijn: 'plek-wijn' },
    pleknamen: { 'plek-bier': 'Bierwand', 'plek-wijn': 'Wijnkist' }, fotos: {}, winkelnamen: [], vorig: null, ...o,
});
const eerste = (o: Partial<Schapinvoer>): Schapregel => maakSchapvoorstel(inv(o)).voorstel!.regels[0];

describe('bekend product', () => {
    it('zelfde verpakking, zelfde inkoop en al op de kassa: niets te vragen', () => {
        expect(maakSchapvoorstel(inv())).toEqual({ voorstel: null, kaart: null, meldingen: [], overgeslagen: [{ regel: 1, naam: 'Testblond', waarom: 'niets_te_vragen' }] });
    });
    it.each<[string, Partial<Schapinvoer>]>([
        ['andere inkoop', { producten: [p({ inkoop_cents: 175 })] }],
        ['nog nooit een inkoopprijs', { producten: [p({ inkoop_cents: null })] }],
        ['inkoop niet op de factuur', { regels: [l(1, { prijs_cents: null })] }],
        ['artikel staat uit', { producten: [p({ artikelen: [art({ actief: false })] })] }],
        ['geen artikel op de kassa', { producten: [p({ artikelen: [] })] }],
        ['product staat uit', { producten: [p({ actief: false })] }],
        ['kassa vraagt een andere prijs dan het product', { producten: [p({ artikelen: [art({ prijs_cents: 350 })] })] }],
        ['andere btw op de factuur', { producten: [p({ btw_pct: 9, artikelen: [art({ btw_pct: 9 })] })] }],
        ['ander statiegeld op de factuur', { producten: [p({ statiegeld_cents: 0 })] }],
        ['blik op de factuur, fles in de winkel', { regels: [l(1, { naam: 'Testblond blik 24x33cl' })], producten: [p({ naam: 'Testblond fles 33cl' })] }],
        ['andere inhoud', { producten: [p({ naam: 'Testblond 44cl' })] }],
    ])('%s: komt in het voorstel', (_, o) => expect(maakSchapvoorstel(inv(o)).voorstel?.regels).toHaveLength(1));

    it('zei de eigenaar dat het wel dezelfde verpakking is, dan vraagt het kantoor het niet nog eens', () => {
        const producten = [p({ naam: 'Testblond fles 33cl' })];
        const r = maakSchapvoorstel(inv({ regels: [l(1, { naam: 'Testblond blik 24x33cl' })], producten }));
        expect(r.voorstel!.regels[0].open).toContain('verpakking');
        expect(r.kaart!.waarschuwing).toContain('andere verpakking');
        expect(maakSchapvoorstel(inv({ regels: [l(1, { naam: 'Testblond blik 24x33cl', verpakking_akkoord: true })], producten })).voorstel).toBeNull();
    });
    it('iets duurder maar niet rood: de prijs blijft staan, met de oude inkoop erbij', () => {
        const r = eerste({ producten: [p({ inkoop_cents: 170 })] });
        expect(r).toMatchObject({ regel: 1, soort: 'bekend', product_id: 'p1', inkoop_cents: 180, oud: { inkoop_cents: 170, prijs_cents: 375, actief: true }, prijs_cents: 375, prijs_van: 'blijft', mist: [], open: [] });
        expect(prijszin(r)).toBe('€ 3,75 blijft staan; de inkoop ging van € 1,70 naar € 1,80 per stuk en de marge is nu 42%.');
    });
    it('rood met de nieuwe inkoop: een nieuwe prijs op 40%', () => {
        const u = maakSchapvoorstel(inv({ producten: [p({ inkoop_cents: 150, prijs_cents: 300, artikelen: [art({ prijs_cents: 300 })] })] }));
        expect(u.voorstel!.regels[0]).toMatchObject({ prijs_cents: 375, prijs_van: 'berekend', oud: { prijs_cents: 300 } });
        expect(u.kaart!.regels[0].prijszin).toBe('Van € 3,00 naar € 3,75: met deze inkoop bleef er bij de oude prijs 27% marge over, met 40% over de levering wordt het 42%.');
        expect(u.kaart!.waarschuwing).toBeNull();
    });
    it('oranje is een melding, geen nieuwe prijs', () => {
        const u = maakSchapvoorstel(inv({ producten: [p({ inkoop_cents: 150, prijs_cents: 325, artikelen: [art({ prijs_cents: 325 })] })] }));
        expect(u.voorstel!.regels[0]).toMatchObject({ prijs_cents: 325, prijs_van: 'blijft' });
        expect(u.kaart!.regels[0].kleur).toBe('oranje');
    });
    it('een prijs boven de biergrens gaat nooit omlaag; rood blijft dan een waarschuwing', () => {
        const u = maakSchapvoorstel(inv({ regels: [l(1, { prijs_cents: 8400 })], factuur: null, producten: [p({ prijs_cents: 550, artikelen: [art({ prijs_cents: 550 })] })] }));
        expect(u.voorstel!.regels[0]).toMatchObject({ prijs_cents: 550, prijs_van: 'blijft' });
        expect(u.kaart!.waarschuwing).toBe('Testblond: maar 23% marge bij € 5,50.');
    });
    it('geen inkoop op de factuur: niets rekenen, wel laten zien', () => {
        const r = eerste({ regels: [l(1, { prijs_cents: null })] });
        expect(r).toMatchObject({ inkoop_cents: null, prijs_cents: 375, mist: [], open: ['inkoopprijs'] });
        expect(margeBij(r)).toBeNull();
        expect(prijszin(r)).toBe('€ 3,75 blijft staan, maar de inkoopprijs is onbekend en de marge dus ook.');
    });
    describe('verkoop op gewicht', () => {
        /* 5 kilo kaas voor € 120,00: 2,4 cent per gram, € 2,40 per 100 gram. */
        const kaas = (o: Partial<Winkelproduct> = {}) => p({ naam: 'Testkaas', type: 'kaas', eenheid: 'gram', prijs_per: 100, inkoop_cents: 100, prijs_cents: 250, btw_pct: 9, statiegeld_cents: null, alcohol: false, alcohol_pct: null, artikelen: [], ...o });
        const uit = (o: Partial<Winkelproduct> = {}, r: Partial<Leverregel> = {}, extra: Partial<Schapinvoer> = {}) => maakSchapvoorstel(inv({ regels: [l(1, { naam: 'Testkaas 5 kg', geteld: 5000, prijs_cents: 12000, factor: 5000, btw_pct: 9, ...r })], factuur: null, producten: [kaas(o)], ...extra }));

        it('dezelfde inkoop, of er valt niets te vergelijken: geen vraag, wel zichtbaar overgeslagen', () => {
            for (const u of [uit({ inkoop_cents: 240 }), uit({ inkoop_cents: null }), uit({}, { prijs_cents: null }), uit({}, { prijs_cents: 0 }), uit({ eenheid: 'stuk', inkoop_cents: 240 })]) {
                expect(u).toMatchObject({ voorstel: null, overgeslagen: [{ regel: 1, waarom: 'op_gewicht' }] });
            }
        });
        it('een andere inkoop staat er met de oude en de nieuwe bij; het kantoor zet de prijs niet', () => {
            const u = uit();
            expect(u.voorstel!.regels[0]).toMatchObject({ per: '100 gram', inkoop_cents: 240, oud: { inkoop_cents: 100 }, prijs_cents: 250, mist: ['gewicht'], open: [] });
            expect(u.kaart).toMatchObject({
                vraag: 'Van Testkaas is de inkoop veranderd. Kijk je de winkelprijs na?',
                waarschuwing: 'Testkaas: de inkoop ging van € 1,00 naar € 2,40 per 100 gram. Het kantoor zet deze prijs niet: kijk bij Winkel of € 2,50 per 100 gram nog klopt.',
                regels: [{ gaat_mee: false, per: '100 gram', mist: [], prijszin: '€ 2,50 blijft staan; de inkoop ging van € 1,00 naar € 2,40 per 100 gram en de marge is nu -5%.' }],
            });
            expect(uit({ inkoop_cents: 300 }).kaart!.waarschuwing).toContain('van € 3,00 naar € 2,40');
            expect(uit({ prijs_cents: null }).kaart).toMatchObject({ waarschuwing: expect.stringContaining('zet hem zelf bij Winkel'), regels: [{ prijszin: 'Nog geen winkelprijs per 100 gram.' }] });
        });
        it('na het boeken staat de oude inkoop er nog bij, en een prijs invullen helpt niet', () => {
            const v = uit().voorstel!, na = uit({ inkoop_cents: 240 }, {}, { vorig: v }).voorstel!;
            expect(zelfdeVoorstel(v, na)).toBe(true);
            expect(mistVoorKassa(wijzigRegel(v, 1, { prijs_cents: 400 }).regels[0])).toEqual(['gewicht']);
            expect(herprintlijst(v)).toEqual([]);
        });
        it('naast een gewoon bier: het bier gaat mee, de kaas staat in de waarschuwing', () => {
            const u = maakSchapvoorstel(inv({ regels: [l(1), l(2, { naam: 'Testkaas 5 kg', product_id: 'p2', geteld: 5000, prijs_cents: 12000, factor: 5000, btw_pct: 9 })], factuur: null, producten: [p({ inkoop_cents: 170 }), kaas({ id: 'p2' })] }));
            expect(u.kaart).toMatchObject({ vraag: 'Naar het schap: Testblond voor € 3,75. Goed zo?', waarschuwing: expect.stringContaining('Testkaas: de inkoop ging') });
        });
    });
    describe('staat ook op de site', () => {
        const duurder = (a: Partial<EigenArtikel>, o: Partial<Winkelproduct> = {}) => maakSchapvoorstel(inv({ producten: [p({ inkoop_cents: 150, prijs_cents: 300, artikelen: [art({ prijs_cents: 300, ...a })], ...o })] }));
        it('verandert de prijs, dan staat erbij dat de site meegaat', () => {
            const u = duurder({ website: true });
            expect(u.voorstel!.regels[0]).toMatchObject({ prijs_cents: 375, site_cents: 300 });
            expect(u.kaart!.waarschuwing).toBe('Testblond: staat ook op de site: daar wordt het ook € 3,75 (nu € 3,00).');
            expect(zelfdeVoorstel(u.voorstel!, duurder({}).voorstel!)).toBe(false);
        });
        it('ook als niet het kassa-artikel maar een artikel dat meegaat op de site staat', () => {
            const site = art({ id: 'a2', naam: 'Testblond thuis', kassa: false, website: true, prijs_cents: 300 });
            expect(duurder({}, { artikelen: [art({ prijs_cents: 300 }), site] }).kaart!.waarschuwing).toContain('daar wordt het ook € 3,75');
            expect(duurder({}, { artikelen: [art({ prijs_cents: 300 }), { ...site, prijs_cents: 900 }] }).kaart!.waarschuwing).toBeNull();
        });
        it('blijft de prijs, of staat het niet op de site: geen woord erover', () => {
            for (const u of [duurder({}), maakSchapvoorstel(inv({ producten: [p({ inkoop_cents: 170, artikelen: [art({ website: true })] })] }))]) expect(u.kaart!.waarschuwing).toBeNull();
        });
    });
    it('kent een naam die er al is; een andere verpakking is een ander product', () => {
        const namen = [{ naam: 'Testblond blik 33cl' }];
        expect([bestaatAl('testblond  BLIK 33cl', namen), bestaatAl('Testblond fles 33cl', namen), bestaatAl('Testtripel', namen)]).toEqual(['Testblond blik 33cl', null, null]);
    });
    it('twee kassa-artikelen aan: de regel gaat niet mee, ook niet na een wijziging', () => {
        const aan = art();
        const v = maakSchapvoorstel(inv({ producten: [p({ inkoop_cents: 170, artikelen: [aan, aan] })] })).voorstel!;
        expect(v.regels[0].mist).toEqual(['artikel']);
        expect(wijzigRegel(v, 1, { prijs_cents: 400 }).regels[0].mist).toEqual(['artikel']);
        expect(schapkaart(v, {}).regels[0]).toMatchObject({ gaat_mee: false, mist: ['welk van de kassa-artikelen het is'] });
        expect(eerste({ producten: [p({ inkoop_cents: 170, artikelen: [aan, { ...aan, actief: false }] })] }).mist).toEqual([]);
    });
    it('staat het op de site, dan houdt een onbekend alcoholpercentage tegen tot hij het invult', () => {
        const v = maakSchapvoorstel(inv({ producten: [p({ inkoop_cents: 170, op_site: true, alcohol_pct: null })] })).voorstel!;
        expect(v.regels[0].mist).toEqual(['alcoholpercentage']);
        expect(wijzigRegel(v, 1, { prijs_cents: 400 }).regels[0].mist).toEqual(['alcoholpercentage']);
        expect(wijzigRegel(v, 1, { alcohol_pct: 6 }).regels[0]).toMatchObject({ alcohol_pct: 6, mist: [], open: [] });
    });
    it('de kassa is de baas over wat de klant nu betaalt', () => {
        const r = eerste({ producten: [p({ prijs_cents: 350 })] });
        expect(r.prijs_cents).toBe(375);
        expect(prijszin(r)).toBe('€ 3,75 blijft staan, want dat vraagt de kassa nu; bij het product stond € 3,50, marge 42%.');
    });
    it('standaardwaarden van een product dat nog nooit verkocht is tellen niet als antwoord', () => {
        const kaal = p({ actief: false, prijs_cents: null, statiegeld_cents: 0, btw_pct: 9, artikelen: [], afdeling_id: null });
        const r = eerste({ regels: [l(1, { btw_pct: null })], factuur: { regels: [f(1)], sluit: true }, producten: [kaal], plekken: {} });
        expect(r).toMatchObject({ statiegeld_cents: null, btw_pct: null, prijs_cents: null, mist: ['prijs', 'btw', 'statiegeld', 'plek'] });
    });
    it('twee regels met hetzelfde product worden één; de duurste inkoop telt, in welke volgorde ze ook staan', () => {
        for (const [a, b] of [[4320, 4560], [4560, 4320]]) {
            const u = maakSchapvoorstel(inv({ regels: [l(1, { prijs_cents: a }), l(3, { prijs_cents: b })], factuur: { regels: [f(1, { prijsCents: a, regeltotaalCents: a * 2 }), f(3, { prijsCents: b, regeltotaalCents: b * 2 })], sluit: true } }));
            const duur = a > b ? 1 : 3;
            expect(u.voorstel!.regels.map((r) => [r.regel, r.inkoop_cents, r.inkoop_ook])).toEqual([[duur, 190, [180]]]);
            expect(u.overgeslagen).toEqual([{ regel: 4 - duur, naam: 'Testblond 24x33cl', waarom: 'zelfde_product' }]);
            expect(u.kaart!.waarschuwing).toBe('Testblond: de inkoop is niet op elke regel gelijk: € 1,90 en € 1,80 per stuk. Het kantoor rekent met de hoogste.');
        }
    });
    it('gratis erbij verbergt geen prijsstijging, in welke volgorde ze ook staan', () => {
        const producten = [p({ inkoop_cents: 150, prijs_cents: 300, artikelen: [art({ prijs_cents: 300 })] })];
        for (const [a, b] of [[4320, 0], [0, 4320]]) {
            const u = maakSchapvoorstel(inv({ regels: [l(1, { prijs_cents: a }), l(3, { prijs_cents: b })], factuur: { regels: [f(1, { prijsCents: a, regeltotaalCents: a * 2 }), f(3, { prijsCents: b, regeltotaalCents: b * 2 })], sluit: true }, producten }));
            expect(u.voorstel!.regels).toMatchObject([{ inkoop_cents: 180, prijs_cents: 375, prijs_van: 'berekend' }]);
            expect(u.voorstel!.regels[0].inkoop_ook).toBeUndefined();
            expect(u.meldingen).toContain('Van Testblond zat er ook gratis bij. Daar rekent het kantoor niet mee.');
        }
        /* Alleen gratis is echt gratis; gratis naast een onbekende prijs is onbekend. */
        expect(eerste({ regels: [l(1, { prijs_cents: 0 })], factuur: null })).toMatchObject({ inkoop_cents: 0, prijs_cents: 375 });
        for (const [a, b] of [[null, 0], [0, null]]) expect(eerste({ regels: [l(1, { prijs_cents: a }), l(3, { prijs_cents: b })], factuur: null }).inkoop_cents).toBeNull();
    });
    it('een product dat niet is meegegeven is een fout, geen stille gok', () => expect(() => maakSchapvoorstel(inv({ producten: [] }))).toThrow('p1'));
});

describe('wat er verandert zonder dat de prijs verandert', () => {
    const crackers = (o: Partial<Winkelproduct> = {}) => p({ naam: 'Testcrackers', type: 'crackers', inkoop_cents: 100, prijs_cents: 250, btw_pct: 9, statiegeld_cents: 0, alcohol_pct: null, artikelen: [art({ prijs_cents: 250, btw_pct: 9 })], ...o });
    const levering = (btw: number | null, product = crackers()) => maakSchapvoorstel(inv({
        regels: [l(1, { naam: 'Testcrackers', factor: 12, prijs_cents: 1200, btw_pct: btw })], producten: [product],
        factuur: { regels: [f(1, { omschrijving: 'Testcrackers', inhoud: 12, prijsCents: 1200, regeltotaalCents: 2400, btwPct: btw })], sluit: true },
    }));
    it('andere btw dan op de kassa: op de kaart en altijd een waarschuwing', () => {
        const u = levering(21);
        expect(u.voorstel!.regels[0]).toMatchObject({ btw_pct: 21, prijs_cents: 250, oud: { btw_pct: 9 } });
        expect(u.kaart!.regels[0]).toMatchObject({ btw: '21%', btw_was: '9%' });
        expect(u.kaart!.waarschuwing).toBe('Testcrackers: de btw gaat van 9% naar 21%. Klopt dat? Testcrackers: 21% btw past niet bij crackers.');
        /* Zet hij het terug, dan is er niets meer aan de hand. */
        const terug = schapkaart(wijzigRegel(u.voorstel!, 1, { btw_pct: 9 }), {});
        expect([terug.waarschuwing, terug.regels[0].btw, terug.regels[0].btw_was]).toEqual([null, '9%', null]);
    });
    it('ook als het nieuwe tarief wel bij het product past', () => {
        const u = maakSchapvoorstel(inv({ producten: [p({ btw_pct: 9, artikelen: [art({ btw_pct: 9 })] })] }));
        expect(u.kaart!.waarschuwing).toBe('Testblond: de btw gaat van 9% naar 21%. Klopt dat?');
    });
    it('de kassa telt, en zonder kassa-artikel de btw van een product met een prijs', () => {
        expect(levering(21, crackers({ btw_pct: 21 })).kaart!.regels[0].btw_was).toBe('9%');
        expect(levering(21, crackers({ artikelen: [] })).kaart!.regels[0].btw_was).toBe('9%');
        /* Nooit een prijs gehad: dan is het de standaardwaarde van de database. */
        expect(levering(21, crackers({ artikelen: [], prijs_cents: null })).kaart!.regels[0].btw_was).toBeNull();
    });
    it('zegt de factuur niets over btw, dan blijft die van de kassa en is er niets te melden', () => {
        expect(levering(null).voorstel).toBeNull();
        expect(levering(9).voorstel).toBeNull();
    });
    it('ander statiegeld: het oude bedrag staat erbij, met een waarschuwing', () => {
        const mk = (oud: number) => maakSchapvoorstel(inv({ factuur: { regels: [f(1), stat(2, { prijsCents: 10, regeltotaalCents: 480 })], sluit: true }, producten: [p({ statiegeld_cents: oud })] })).kaart!;
        expect(mk(15).regels[0]).toMatchObject({ statiegeld: '€ 0,10', statiegeld_was: '€ 0,15' });
        expect(mk(15).waarschuwing).toBe('Testblond: het statiegeld gaat van € 0,15 naar € 0,10. Klopt dat?');
        /* De kassa verkoopt het nu zonder: dan gaat de klant meer betalen. */
        expect(mk(0).regels[0]).toMatchObject({ statiegeld: '€ 0,10', statiegeld_was: 'geen' });
        expect(mk(0).waarschuwing).toContain('van € 0,00 naar € 0,10');
    });
    it('de plek staat er met zijn naam, ook na verplaatsen; een plek die weg is heet onbekend', () => {
        const v = maakSchapvoorstel(inv({ producten: [p({ inkoop_cents: 170 })] }));
        const namen = { 'plek-bier': 'Bierwand', 'plek-actie': 'Actietafel' };
        const na = (id: string | null) => schapkaart(wijzigRegel(v.voorstel!, 1, { afdeling_id: id }), namen).regels[0].plek;
        expect(v.kaart!.regels[0].plek).toBe('Bierwand');
        expect([na('plek-actie'), na('plek-weg'), na(null)]).toEqual(['Actietafel', 'onbekend', 'nog geen']);
    });
});

describe('nieuw product', () => {
    it('krijgt prijs, btw, statiegeld en plek; barcode, foto en alcohol blijven leeg en zichtbaar', () => {
        const u = maakSchapvoorstel(inv({ regels: [nieuw(1)], producten: [] }));
        expect(u.voorstel).toEqual({
            invoer_id: 'inv', regels: [{
                regel: 1, soort: 'nieuw', naam: 'Testblond', type: 'bier', product_id: null, inkoop_cents: 180, oud: null, prijs_cents: 375, btw_pct: 21, statiegeld_cents: 15,
                afdeling_id: 'plek-bier', alcohol_pct: null, alcohol_bron: null, drank: true, foto_id: null, mist: [], open: ['barcode', 'foto', 'alcoholpercentage'], prijs_van: 'berekend', vracht_cents: 0,
            }],
        });
        expect(u.kaart).toMatchObject({ vraag: 'Naar het schap: Testblond voor € 3,75. Goed zo?', waarschuwing: null });
        expect(u.kaart!.regels[0]).toMatchObject({ gaat_mee: true, prijs: '€ 3,75', kleur: 'groen', btw: '21%', btw_was: null, statiegeld: '€ 0,15', statiegeld_was: null, plek: 'Bierwand', mist: [], open: ['de barcode', 'een foto', 'het alcoholpercentage'], prijszin: '€ 3,75, gerekend op 40% marge over de levering; dit product zelf komt op 42%.' });
    });
    it('gescande barcode en bekend alcoholpercentage staan niet meer open', () => {
        expect(eerste({ regels: [nieuw(1, { barcode: true }, { alcohol_pct: '6.5' })] })).toMatchObject({ alcohol_pct: 6.5, open: ['foto'] });
    });
    it('weet het kantoor iets niet, dan mist het en blijft de rest staan', () => {
        const u = maakSchapvoorstel(inv({ regels: [nieuw(1, { btw_pct: null })], factuur: { regels: [f(1, { btwPct: null })], sluit: false }, plekken: {} }));
        expect(u.voorstel!.regels[0]).toMatchObject({ prijs_cents: null, btw_pct: null, statiegeld_cents: null, vracht_cents: null, mist: ['prijs', 'btw', 'statiegeld', 'plek'], open: ['barcode', 'foto', 'alcoholpercentage', 'vracht'] });
        expect(u.kaart).toMatchObject({ vraag: 'Naar het schap: Testblond. Vul je aan wat er mist?', waarschuwing: 'Er kan nog niets naar het schap: bij elk product mist nog iets.' });
        expect(u.kaart!.regels[0]).toMatchObject({ gaat_mee: false, prijs: null, marge: null, btw: 'onbekend', btw_was: null, statiegeld: 'onbekend', statiegeld_was: null, plek: 'nog geen', prijszin: 'Nog geen prijs: het btw-tarief is onbekend.', mist: ['de prijs', 'het btw-tarief', 'het statiegeld', 'de plek in de winkel'] });
    });
    it('0% btw op de factuur is geen winkeltarief', () => expect(eerste({ regels: [nieuw(1, { btw_pct: 0 })] }).mist).toEqual(['prijs', 'btw']));
    it('alleen bier heeft een afgesproken marge: voor wijn kiest Mathijs de prijs', () => {
        const r = eerste({ regels: [nieuw(1, {}, { type: 'wijn' })] });
        expect(r).toMatchObject({ prijs_cents: null, prijs_van: null, afdeling_id: 'plek-wijn', mist: ['prijs'] });
        expect(prijszin(r)).toBe('Nog geen prijs: voor wijn is geen marge afgesproken, dus kies hem zelf.');
    });
    it('gratis op de factuur geeft geen prijs van een kwartje', () => {
        const r = eerste({ regels: [nieuw(1, { prijs_cents: 0 })] });
        expect(r).toMatchObject({ inkoop_cents: 0, prijs_cents: null, mist: ['prijs'] });
        expect(prijszin(r)).toContain('kostte dit niets');
    });
    it('duurder dan de biergrens: geen prijs onder de inkoop, en de andere prijzen gaan er niet door omhoog', () => {
        const u = maakSchapvoorstel(inv({ regels: [nieuw(1), nieuw(2, { prijs_cents: 12000 }, { naam: 'Testvatrijp' })], factuur: null }));
        expect(u.voorstel!.regels.map((r) => r.prijs_cents)).toEqual([375, null]);
        expect(u.kaart!.regels[1].prijszin).toBe('Nog geen prijs: bij onze hoogste bierprijs blijft er niets over op een inkoop van € 5,00, dus kies hem zelf.');
    });
    it('een groot blik mag boven € 5, met een waarschuwing', () => {
        const u = maakSchapvoorstel(inv({ regels: [nieuw(1, { naam: 'Testblond 24x44cl', prijs_cents: 7200 })], factuur: { regels: [f(1, { omschrijving: 'Testblond 24x44cl', prijsCents: 7200, regeltotaalCents: 14400 }), stat(2)], sluit: true } }));
        expect(u.voorstel!.regels[0].prijs_cents).toBe(625);
        expect(u.kaart!.waarschuwing).toBe('Testblond: € 6,25 is boven de € 5, omdat er 44 cl of meer in zit.');
    });
});

describe('ronde 2, na het boeken', () => {
    const vracht = f(3, { omschrijving: 'Vrachtkosten', aantal: 1, inhoud: null, prijsCents: 1920, regeltotaalCents: 1920, bijkomend: true });
    const factuur = { regels: [f(1), f(2, { omschrijving: 'Testtripel 24x33cl' }), vracht], sluit: true };
    const gemaakt = p({ id: 'p2', naam: 'Testtripel', prijs_cents: null, statiegeld_cents: 0, actief: false, alcohol_pct: null, heeft_barcode: false, heeft_foto: false, afdeling_id: null, artikelen: [] });
    it('wat bleef wachten heeft nu een product en blijft nieuw; de vracht is nog zijn eigen deel', () => {
        const wacht = { naam: 'Testtripel 24x33cl' }, vorig = maakSchapvoorstel(inv({ regels: [nieuw(2, wacht, { naam: 'Testtripel' })], factuur, producten: [] })).voorstel;
        const u = maakSchapvoorstel(inv({ regels: [nieuw(2, { ...wacht, product_id: 'p2' }, { naam: 'Testtripel' })], factuur, producten: [gemaakt], vorig }));
        expect(u.voorstel!.regels).toEqual([expect.objectContaining({
            regel: 2, soort: 'nieuw', product_id: 'p2', oud: { inkoop_cents: null, prijs_cents: null, actief: false, btw_pct: null, statiegeld_cents: null, alcohol: true }, inkoop_cents: 180, vracht_cents: 20, prijs_cents: 425, statiegeld_cents: null, mist: ['statiegeld'],
        })]);
    });
    it('wat al in het schap ligt komt niet terug', () => {
        expect(maakSchapvoorstel(inv({ regels: [nieuw(1, { product_id: 'p1' })] })).overgeslagen).toEqual([{ regel: 1, naam: 'Testblond', waarom: 'niets_te_vragen' }]);
    });

    /* Kassaprijs € 3,00, de inkoop gaat van € 1,50 naar € 1,80. Na het boeken staat er alleen nog € 1,80. */
    const aan = art({ prijs_cents: 300 });
    const duurder = (o: Partial<Winkelproduct> = {}) => p({ inkoop_cents: 150, prijs_cents: 300, artikelen: [aan], ...o });
    it('opnieuw vragen na het boeken: de verhoging blijft een vraag, met de oude inkoop uit het vorige voorstel', () => {
        const eerst = maakSchapvoorstel(inv({ producten: [duurder()] }));
        const geboekt = [duurder({ inkoop_cents: 180 })];
        expect(maakSchapvoorstel(inv({ producten: geboekt })).voorstel).toBeNull();
        const nogEens = maakSchapvoorstel(inv({ producten: geboekt, vorig: eerst.voorstel }));
        expect(nogEens).toEqual(eerst);
        expect(nogEens.voorstel!.regels[0]).toMatchObject({ prijs_cents: 375, oud: { inkoop_cents: 150 } });
        /* Ook de derde keer: het voorstel geeft de oude inkoop zelf door. */
        expect(maakSchapvoorstel(inv({ producten: geboekt, vorig: nogEens.voorstel }))).toEqual(eerst);
    });
    it('zette iemand intussen een andere prijs neer, dan gaat het voorstel daarvan uit', () => {
        const vorig = maakSchapvoorstel(inv({ producten: [duurder()] })).voorstel;
        const u = maakSchapvoorstel(inv({ producten: [duurder({ inkoop_cents: 180, prijs_cents: 400, artikelen: [{ ...aan, prijs_cents: 400 }] })], vorig }));
        expect(u.voorstel!.regels[0]).toMatchObject({ prijs_cents: 400, prijs_van: 'blijft', oud: { inkoop_cents: 150, prijs_cents: 400 } });
    });
    it('twee kassa-artikelen blijven in ronde 2 wachten en verdwijnen niet stil', () => {
        const vorig = maakSchapvoorstel(inv({ producten: [duurder({ artikelen: [aan, aan] })] })).voorstel;
        expect(maakSchapvoorstel(inv({ producten: [duurder({ inkoop_cents: 180, artikelen: [aan, aan] })], vorig })).voorstel!.regels[0].mist).toEqual(['artikel']);
    });
    it('hoort de regel nu bij een ander product, dan telt de oude inkoop van het vorige niet', () => {
        const vorig = maakSchapvoorstel(inv({ producten: [duurder()] })).voorstel;
        expect(maakSchapvoorstel(inv({ regels: [l(1, { product_id: 'p9' })], producten: [p({ id: 'p9' })], vorig })).voorstel).toBeNull();
    });
});

describe('welke regels', () => {
    it('niets heel binnen, niet geteld of zonder product: niet in het voorstel', () => {
        const u = maakSchapvoorstel(inv({ regels: [nieuw(1, { geteld: 0 }), nieuw(2, { geteld: null }), l(3, { product_id: null }), nieuw(4)] }));
        expect(u.voorstel!.regels.map((r) => r.regel)).toEqual([4]);
        expect(u.overgeslagen.map((o) => [o.regel, o.waarom])).toEqual([[1, 'niets_binnen'], [2, 'niets_binnen'], [3, 'geen_product']]);
    });
    it('foto alleen als die bij dit product is goedgekeurd', () => {
        const producten = [p({ inkoop_cents: 170, heeft_foto: false })];
        expect(eerste({ producten })).toMatchObject({ foto_id: null, open: ['foto'] });
        expect(eerste({ producten, fotos: { p1: 'foto-1', p2: 'foto-2' } })).toMatchObject({ foto_id: 'foto-1', open: [] });
    });
    it('hetzelfde nieuwe product op twee regels: waarschuwing', () => {
        const u = maakSchapvoorstel(inv({ regels: [nieuw(1), nieuw(2)], factuur: { regels: [f(1), stat(3)], sluit: true } }));
        expect(schapvraag({ ...u.voorstel!, regels: u.voorstel!.regels.map((r) => ({ ...r, statiegeld_cents: 15 })) }).waarschuwing).toContain('twee keer');
    });
});

describe('inkoop en vracht', () => {
    it('per doos of per stuk op het papier: het voorstel zegt dezelfde inkoop als de boekfunctie zet', () => {
        for (const prijsCents of [4320, 180]) {
            const papier = [f(1, { prijsCents }), stat(2)];
            const [t] = telregels({ regels: papier, kop: { factuurnummer: 'VF-1' } } as Lezing);
            const r = eerste({ regels: [nieuw(1, { prijs_cents: t.prijs_cents, factor: t.inhoud })], factuur: { regels: papier, sluit: true } });
            expect(r).toMatchObject({ inkoop_cents: 180, prijs_cents: 375 });
            /* round(bron_prijs_cents / omrekening), zoals kantoor_ontvangst_boek_v2. */
            expect(Math.round(t.prijs_cents! / t.inhoud!)).toBe(r.inkoop_cents);
        }
    });
    it('rondt af zoals de boekfunctie: een halve cent omhoog', () => expect(eerste({ regels: [nieuw(1, { prijs_cents: 4332 })], factuur: null }).inkoop_cents).toBe(181));
    it('vracht telt mee in prijs en marge, niet in de inkoop', () => {
        const vracht = f(2, { omschrijving: 'Vrachtkosten', aantal: 1, inhoud: null, prijsCents: 960, regeltotaalCents: 960, bijkomend: true });
        const r = eerste({ regels: [nieuw(1)], factuur: { regels: [f(1), vracht], sluit: true } });
        expect(r).toMatchObject({ inkoop_cents: 180, vracht_cents: 20, prijs_cents: 425 });
        expect(margeBij(r)).toBeCloseTo(1 - 200 / (425 / 1.21));
    });
    it('vracht zonder bedrag, of een factuur die niet klopt: onbekend, geen nul', () => {
        const leeg = f(2, { omschrijving: 'Vrachtkosten', aantal: null, prijsCents: null, regeltotaalCents: null, bijkomend: true });
        for (const factuur of [{ regels: [f(1), leeg], sluit: true }, { regels: [f(1)], sluit: false }, null]) {
            const r = eerste({ regels: [nieuw(1)], factuur });
            expect(r).toMatchObject({ vracht_cents: null, prijs_cents: 375 });
            expect(r.open).toContain('vracht');
        }
    });
    it('korting op de regel, op de hele factuur en andere kosten worden gemeld', () => {
        const mk = (extra: Factuurregel[], eigen: Partial<Factuurregel> = {}) => maakSchapvoorstel(inv({ regels: [nieuw(1)], factuur: { regels: [f(1, eigen), ...extra], sluit: true } }));
        const regel = mk([], { kortingPct: 10, regeltotaalCents: 7776 });
        expect(regel.voorstel!.regels[0]).toMatchObject({ inkoop_cents: 180, prijs_cents: 375 });
        expect(regel.voorstel!.regels[0].open).toContain('korting');
        expect(regel.meldingen).toEqual([expect.stringContaining('Op Testblond zit 10% korting.')]);
        const alles = mk([f(2, { omschrijving: 'Korting', aantal: 1, prijsCents: -500, regeltotaalCents: -500, bijkomend: true })]);
        expect(alles.voorstel!.regels[0].open).toContain('korting');
        expect(alles.meldingen).toEqual([expect.stringContaining('Op deze factuur zit € 5,00 korting.')]);
        expect(mk([f(2, { omschrijving: 'Administratiekosten', aantal: 1, prijsCents: 450, regeltotaalCents: 450, bijkomend: true })]).meldingen).toEqual(['Op de factuur staan ook andere kosten (€ 4,50). Die zitten niet in de marge.']);
    });
});

describe('statiegeld van de factuur', () => {
    const uit = (regels: Factuurregel[]) => Object.fromEntries(statiegeldVanFactuur(regels, new Map(regels.map((r) => [r.nr, 24]))));
    const tripel = f(2, { omschrijving: 'Testtripel 24x33cl' });
    it('op naam, met precies één treffer', () => expect(uit([f(1), tripel, stat(3, { omschrijving: 'Testtripel statiegeld blik' })])).toEqual({ 2: 15 }));
    it('zonder naam alleen als er één product op de factuur staat', () => {
        expect(uit([f(1), stat(3)])).toEqual({ 1: 15 });
        expect(uit([f(1), tripel, stat(3)])).toEqual({});
    });
    it('evenveel als er dozen zijn: dat kan het statiegeld van de kratten zelf zijn, dus het vak blijft leeg', () => {
        const kratten = (aantal: number, inhoud: number, omschrijving: string, prijsCents: number) => statiegeldVanFactuur([f(1, { aantal, inhoud }), stat(3, { omschrijving, aantal, prijsCents, regeltotaalCents: aantal * prijsCents })], new Map([[1, inhoud]]));
        for (const m of [kratten(1, 10, 'Emballage', 250), kratten(2, 6, 'Statiegeld', 210), kratten(3, 15, 'Leeggoed', 300)]) expect([...m]).toEqual([]);
        /* Is een doos één fles, dan is het gewoon per fles. */
        expect([...kratten(3, 1, 'Statiegeld', 15)]).toEqual([[1, 15]]);
    });
    it.each<[string, Factuurregel[]]>([
        ['twee producten passen op de naam', [f(1), f(2, { omschrijving: 'Kade Testblond 24x33cl' }), stat(3, { omschrijving: 'Testblond statiegeld' })]],
        ['twee statiegeldregels bij één product', [f(1), stat(3), stat(4, { prijsCents: 10, regeltotaalCents: 480 })]],
        ['het krat heeft eigen statiegeld', [f(1, { omschrijving: 'Testblond krat 24x33cl' }), stat(3, { omschrijving: 'Statiegeld krat', aantal: 2, prijsCents: 360 })]],
        ['het aantal past nergens bij', [f(1), stat(3, { aantal: 40, regeltotaalCents: 600 })]],
        ['leeggoed terug', [f(1), stat(3, { aantal: -48, regeltotaalCents: -720 })]],
        ['een half bedrag per stuk', [f(1), stat(3, { aantal: 2, prijsCents: 390, regeltotaalCents: 780 })]],
        ['statiegeld voor blik, het product is een fles', [f(1, { omschrijving: 'Testblond fles 24x33cl' }), stat(3)]],
        ['het staat alleen in de productnaam', [f(1, { omschrijving: 'Testblond 24x33cl incl. statiegeld' })]],
    ])('%s: onbekend', (_, regels) => expect(uit(regels)).toEqual({}));
});

describe('aanpassen door Mathijs', () => {
    const basis = maakSchapvoorstel(inv({ regels: [nieuw(1, { btw_pct: null }), nieuw(5, {}, { naam: 'Testtripel' })], factuur: { regels: [f(1)], sluit: true } })).voorstel!;
    it('maakt een nieuw voorstel, laat het oude en de andere regels met rust', () => {
        const n = wijzigRegel(basis, 5, { prijs_cents: 425, statiegeld_cents: 0 });
        expect(n.regels[1]).toMatchObject({ prijs_cents: 425, prijs_van: 'zelf', statiegeld_cents: 0, mist: [] });
        expect(prijszin(n.regels[1])).toBe('€ 4,25, door jou gekozen, marge 49%.');
        expect(n.regels[0]).toBe(basis.regels[0]);
        expect(basis.regels[1]).toMatchObject({ prijs_cents: 375, statiegeld_cents: null, mist: ['statiegeld'] });
    });
    it('vult hij de btw in, dan komt de prijs er alsnog bij; wat open stond blijft open', () => {
        expect(wijzigRegel(basis, 1, { btw_pct: 21, alcohol_pct: 6 }).regels[0]).toMatchObject({ prijs_cents: 375, prijs_van: 'berekend', mist: ['statiegeld'], open: ['barcode', 'foto'] });
    });
    it('zijn eigen prijs wordt niet overschreven, ook niet als die rood is', () => {
        const n = wijzigRegel(wijzigRegel(basis, 5, { prijs_cents: 250, statiegeld_cents: 15 }), 5, { afdeling_id: 'plek-actie' });
        expect(n.regels[1]).toMatchObject({ prijs_cents: 250, prijs_van: 'zelf', afdeling_id: 'plek-actie' });
        expect(schapvraag(n).waarschuwing).toBe('Testtripel: maar 13% marge bij € 2,50.');
    });
    it('een regel die er niet in staat is een fout', () => expect(() => wijzigRegel(basis, 9, { prijs_cents: 1 })).toThrow('regel 9'));
});

describe('de vraag', () => {
    const r = eerste({ regels: [nieuw(1, { barcode: true }, { alcohol_pct: 6 })] });
    const v = (...o: Partial<Schapregel>[]) => schapvraag({ invoer_id: 'inv', regels: o.map((x, n) => ({ ...r, regel: n + 1, naam: `Test ${'abcdef'[n]}`, ...x })) });
    it('noemt hooguit drie producten en zegt wat blijft wachten', () => {
        expect(v({}, {}).vraag).toBe('Naar het schap: Test a voor € 3,75 en Test b voor € 3,75. Goed zo?');
        expect(v({}, {}, {}, {}, {}).vraag).toContain('Test c voor € 3,75 en nog 2. Goed zo?');
        expect(v({}, { afdeling_id: null }).vraag).toBe('Naar het schap: Test a voor € 3,75. Goed zo? Bij 1 ander product mist nog iets; dat blijft wachten.');
        expect(v({}, { afdeling_id: null }).waarschuwing).toBeNull();
    });
    it('waarschuwt bij verlies, en bij btw die niet bij het alcoholpercentage past', () => {
        expect(v({ prijs_cents: 200 }).waarschuwing).toBe('Test a: bij € 2,00 verdien je er niets aan.');
        expect(v({ btw_pct: 9 }).waarschuwing).toBe('Test a: 9% btw past niet bij 6% alcohol.');
        expect(v({ btw_pct: 9, alcohol_pct: null }).waarschuwing).toBe('Test a: 9% btw past niet bij een onbekend alcoholpercentage.');
        expect(v({ btw_pct: 9, alcohol_pct: 0.3, alcohol_bron: 0.3 }).waarschuwing).toBeNull();
        expect(v({ type: 'zuur', btw_pct: 9, alcohol_pct: null, prijs_cents: 375 }).waarschuwing).toBeNull();
        expect(v({ type: 'zuur', btw_pct: 21, alcohol_pct: null }).waarschuwing).toBe('Test a: 21% btw past niet bij zuur.');
        /* In een doos kan van alles zitten: dat weet het kantoor niet. */
        for (const btw_pct of [9, 21]) expect(v({ type: 'doos', btw_pct, alcohol_pct: null }).waarschuwing).toBeNull();
    });
    it('18+ en het percentage staan op de kaart; haalt een ja de 18+ eraf, dan is dat een waarschuwing', () => {
        const kaart = (v: Schapregel, pct?: number) => { const heen = { invoer_id: 'inv', regels: [v] }; return schapkaart(pct === undefined ? heen : wijzigRegel(heen, 1, { alcohol_pct: pct, btw_pct: 9 }), {}); };
        const tripel = eerste({ regels: [nieuw(1, {}, { alcohol_pct: 9 })] }), onbekend = eerste({ regels: [nieuw(1)] });
        expect(kaart(tripel).regels[0]).toMatchObject({ alcohol: '9%', alcohol_was: null, achttien_plus: true, let_op: [] });
        expect(kaart(tripel, 0.3).regels[0]).toMatchObject({ alcohol: '0,3%', alcohol_was: '9%', achttien_plus: false, let_op: ['Er stond 9% alcohol; dit ja haalt de 18+ eraf. Klopt dat?'] });
        expect(kaart(tripel, 0.3).waarschuwing).toBe('Testblond: er stond 9% alcohol; dit ja haalt de 18+ eraf. Klopt dat?');
        expect(kaart(tripel, 8.5).regels[0]).toMatchObject({ alcohol_was: '9%', achttien_plus: true });
        expect(kaart(onbekend).regels[0]).toMatchObject({ alcohol: 'onbekend', achttien_plus: true });
        /* Hij vult het in bij iets dat nog nooit verkocht is: niets om voor te waarschuwen. Gaat het nu als 18+ over de kassa, dan wel. */
        expect(kaart(onbekend, 0.3)).toMatchObject({ waarschuwing: null, regels: [{ alcohol_was: 'onbekend', achttien_plus: false }] });
        expect(kaart(eerste({ producten: [p({ inkoop_cents: 170, alcohol_pct: null })] }), 0.3).waarschuwing).toContain('Testblond: dit ja haalt de 18+ eraf. Klopt dat?');
    });
    it.each<[string, boolean, Record<string, unknown>, number | null]>([
        ['een pot met 21% btw is geen drank', false, { type: 'zuur' }, 21], ['in een doos met 21% btw kan drank zitten', true, { type: 'doos' }, 21],
        ['een doos met 9% btw', false, { type: 'doos' }, 9], ['een doos zonder tarief: dan rekent het boeken met 21%', true, { type: 'doos' }, null],
    ])('18+ zonder percentage: %s', (_, drank, c, btw_pct) => {
        expect(eerste({ regels: [nieuw(1, { btw_pct }, c)] }).drank).toBe(drank);
        /* Na het boeken zegt het product hetzelfde. */
        expect(eerste({ regels: [nieuw(1, { btw_pct, product_id: 'p1' }, c)], producten: [p({ type: c.type as string, actief: false, alcohol_pct: null, alcohol: (btw_pct ?? 21) === 21, artikelen: [] })] }).drank).toBe(drank);
    });
    it('het product dat het boeken zelf maakte is geen dubbel, ook niet als de regel er twee keer op stond', () => {
        const winkelnamen = [{ id: 'p1', naam: 'Testblond' }, { id: 'p2', naam: 'Testblond' }], producten = [p({ id: 'p1', actief: false }), p({ id: 'p2', actief: false })];
        const u = (los: Partial<Leverregel>) => maakSchapvoorstel(inv({ regels: [nieuw(1, { product_id: 'p1' }), nieuw(3, { product_id: 'p2', ...los })], factuur: null, producten, winkelnamen })).voorstel!.regels.map((r) => r.bestaat ?? false);
        expect(u({})).toEqual([false, false]);
        /* Is het gekoppeld aan iets wat er al was, dan wel. */
        expect(u({ concept: {} })[0]).toBe(true);
    });
    it('bewaart het percentage zoals het product het straks bewaart', () => expect(eerste({ regels: [nieuw(1, {}, { alcohol_pct: 5.678 })] })).toMatchObject({ alcohol_pct: 5.68, alcohol_bron: 5.68 }));
    it('bestaat er al een product met die naam, dan zegt de kaart dat meteen, ook als er nog iets mist', () => {
        const mk = (naam: string, o: Partial<Leverregel> = {}, producten: Winkelproduct[] = []) => maakSchapvoorstel(inv({ regels: [nieuw(1, o)], producten, winkelnamen: [{ id: 'p1', naam: 'Iets anders' }, { id: 'p7', naam }] }));
        expect(mk('  testblond').kaart!.waarschuwing).toBe('Testblond: er is al een product met deze naam. Met dit ja komen er twee op de kassa. Klopt dat?');
        expect(maakSchapvoorstel(inv({ regels: [nieuw(1)], factuur: null, winkelnamen: [{ id: 'p7', naam: 'Testblond' }] })).kaart!.regels[0]).toMatchObject({ gaat_mee: false, let_op: ['Er is al een product met deze naam. Met dit ja komen er twee op de kassa. Klopt dat?'] });
        for (const naam of ['Testblond Tripel', 'Test']) expect(mk(naam).kaart!.waarschuwing, naam).toBeNull();
        /* Een ander formaat is een ander product, en na het boeken is hij het zelf. */
        const ander = (naam: string, c: string) => maakSchapvoorstel(inv({ regels: [nieuw(1, {}, { naam: c })], winkelnamen: [{ id: 'p7', naam }] })).voorstel!.regels[0].bestaat;
        expect([ander('Testblond 44cl', 'Testblond 33cl'), ander('Testblond fles', 'Testblond blik'), ander('Testblond 33cl', 'Testblond 33 cl')]).toEqual([undefined, undefined, true]);
        expect(mk('Ander', { product_id: 'p7' }, [p({ id: 'p7', actief: false })]).voorstel!.regels[0].bestaat).toBeUndefined();
        expect(maakSchapvoorstel(inv({ regels: [nieuw(1, { product_id: 'p7' })], producten: [p({ id: 'p7', actief: false })], winkelnamen: [{ id: 'p7', naam: 'Testblond' }] })).voorstel!.regels[0].bestaat).toBeUndefined();
    });
    it('gelooft de lijst mist niet, maar kijkt zelf', () => expect(v({ prijs_cents: null, mist: [] }).waarschuwing).toContain('nog niets naar het schap'));
    it('de kaart is na bewaren in de database nog dezelfde', () => {
        const heen = { invoer_id: 'inv', regels: [r] };
        expect(schapkaart(JSON.parse(JSON.stringify(heen)), {})).toEqual(schapkaart(heen, {}));
    });
});

it('mistVoorKassa en openVakken: een ongeldig getal is ook niets', () => {
    expect(mistVoorKassa({ prijs_cents: 0, btw_pct: 0, statiegeld_cents: -1, afdeling_id: '' })).toEqual(['prijs', 'btw', 'statiegeld', 'plek']);
    expect(mistVoorKassa({ prijs_cents: 375, btw_pct: 9, statiegeld_cents: 0, afdeling_id: 'a' })).toEqual([]);
    expect(openVakken({ type: 'zuur', alcohol_pct: null, foto_id: null, inkoop_cents: 100, vracht_cents: 0 }, { barcode: false, foto: false })).toEqual(['barcode', 'foto']);
    expect(vaknaam('iets nieuws')).toBe('iets nieuws');
});

describe('controleerKassaprijs (KASSA-04)', () => {
    const goed = { prijs_cents: 375, btw_pct: 21, statiegeld_cents: 15 };
    it('alles gelijk: het bonbedrag is prijs plus statiegeld', () => expect(controleerKassaprijs(goed, goed, goed)).toEqual({ gelijk: true, bonCents: 390, verschillen: [] }));
    it('elke cent telt, bij het product en op de kassa', () => {
        expect(controleerKassaprijs(goed, { ...goed, statiegeld_cents: 0 }, { prijs_cents: 374, btw_pct: 9 }).verschillen).toEqual([
            'Op de kassa is de prijs € 3,74, goedgekeurd is € 3,75.', 'Op de kassa is de btw 9%, goedgekeurd is 21%.', 'Bij het product is het statiegeld € 0,00, goedgekeurd is € 0,15.',
        ]);
    });
    it('zonder artikel, prijs of bekend statiegeld is het nooit gelijk', () => {
        expect(controleerKassaprijs(goed, goed, null)).toMatchObject({ gelijk: false, verschillen: ['Het staat niet op de kassa.'] });
        const leeg = { prijs_cents: null, btw_pct: null, statiegeld_cents: null };
        expect(controleerKassaprijs(leeg, leeg, leeg)).toMatchObject({ gelijk: false, bonCents: null });
    });
});

it('herprintlijst (ETIKET-04): nieuw, andere prijs en weer terug; niet wat gelijk bleef of nog wacht', () => {
    const r = eerste({ producten: [p({ inkoop_cents: 170 })] }), oud = r.oud!;
    const regels = [r, { ...r, regel: 2, oud: null }, { ...r, regel: 3, prijs_cents: 400 }, { ...r, regel: 4, oud: { ...oud, actief: false } }, { ...r, regel: 5, oud: null, afdeling_id: null }];
    expect(herprintlijst({ invoer_id: 'inv', regels }).map((x) => [x.regel, x.waarom])).toEqual([[2, 'nieuw'], [3, 'andere_prijs'], [4, 'weer_in_het_schap']]);
});

describe('welk artikel de prijs krijgt, en wat de database zou overslaan', () => {
    const web = (o: Partial<EigenArtikel> = {}) => art({ id: 'w1', naam: 'Testblond los', kassa: false, ...o });
    /** De inkoop is anders, dus de regel staat altijd in het voorstel. */
    const van = (o: Partial<Winkelproduct>) => eerste({ producten: [p({ inkoop_cents: 170, ...o })] });

    it.each<[string, string[], Partial<Winkelproduct>]>([
        ['één op de kassa', [], {}],
        ['twee op de kassa, allebei aan', ['artikel'], { artikelen: [art(), art({ id: 'a2' })] }],
        ['een fles en een koker, allebei aan', [], { artikelen: [art({ id: 'a2', naam: 'Koker', prijs_cents: 695 }), art()] }],
        ['twee aan en geen van beide voor de prijs van het product', ['artikel'], { artikelen: [art({ prijs_cents: 395 }), art({ id: 'a2', prijs_cents: 695 })] }],
        ['een fles en een koker, allebei uit', ['artikel'], { artikelen: [art({ actief: false }), art({ id: 'a2', prijs_cents: 695, actief: false })] }],
        ['twee op de kassa, één aan', [], { artikelen: [art(), art({ id: 'a2', actief: false })] }],
        ['twee op de webshop, geen op de kassa', ['artikel'], { artikelen: [web(), web({ id: 'w2', prijs_cents: null })] }],
        ['twee op de webshop, wel een op de kassa', [], { artikelen: [art(), web(), web({ id: 'w2' })] }],
        ['een op de webshop voor een andere prijs', [], { artikelen: [web(), web({ id: 'w2', prijs_cents: 900 })] }],
        ['adres bezet en geen artikel', ['slug'], { artikelen: [], adres_bezet: true }],
        ['adres bezet door het eigen artikel', [], { adres_bezet: true }],
        ['live en te koop', [], { op_site: true }],
        ['live, product uit', ['site'], { op_site: true, actief: false }],
        ['live, artikel uit', ['site'], { op_site: true, artikelen: [art({ actief: false })] }],
        ['artikel met een adres op de site, zonder prijs', ['site'], { artikelen: [web({ website: true, prijs_cents: null })] }],
        ['live, percentage onbekend', ['alcoholpercentage'], { op_site: true, alcohol_pct: null }],
        ['live, te sterk voor online', ['alcoholpercentage'], { op_site: true, alcohol_pct: 17 }],
        ['live, 18+ zonder percentage en geen bier of wijn', ['alcoholpercentage'], { op_site: true, type: 'doos', alcohol_pct: null }],
        ['live, geen drank', [], { op_site: true, type: 'zuur', alcohol: false, alcohol_pct: null }],
    ])('%s', (_, mist, o) => expect(van(o).mist).toEqual(mist));

    it('site staat in gewone woorden op de kaart, en vult hij het percentage in dan gaat de regel mee', () => {
        const r = van({ op_site: true, alcohol_pct: null }), v = { invoer_id: 'inv', regels: [r] };
        expect(wijzigRegel(v, 1, { alcohol_pct: 6 }).regels[0].mist).toEqual([]);
        expect(wijzigRegel(v, 1, { alcohol_pct: 15 }).regels[0].mist).toEqual(['alcoholpercentage']);
        expect(schapkaart({ invoer_id: 'inv', regels: [van({ op_site: true, actief: false })] }, {}).regels[0]).toMatchObject({ gaat_mee: false, mist: ['jouw knop voor de site: daar is het nu niet te koop'] });
    });
    it('noemt de andere artikelen met hun eigen prijs, en of ze meegaan', () => {
        const r = van({ artikelen: [art(), web(), web({ id: 'w2', naam: 'Koker', prijs_cents: 550 }), web({ id: 'w3', naam: 'Oud', prijs_cents: null, actief: false })] });
        expect(r.andere!.map((x) => x.mee)).toEqual([true, false, false]);
        const zinnen = (v: Schapregel) => schapkaart({ invoer_id: 'inv', regels: [v] }, {}).regels[0].andere;
        expect(zinnen(r)).toEqual(['Testblond los: houdt ook € 3,75.', 'Koker: blijft € 5,50.', 'Oud (staat uit): blijft zonder prijs.']);
        expect(zinnen(wijzigRegel({ invoer_id: 'inv', regels: [r] }, 1, { prijs_cents: 400 }).regels[0])[0]).toBe('Testblond los: gaat mee van € 3,75 naar € 4,00.');
        expect(van({ artikelen: [] }).andere).toBeUndefined();
        /* Weet het kantoor niet welk artikel het is, dan gaat er ook niets mee. */
        expect(van({ artikelen: [art(), art({ id: 'a2' })] }).andere!.map((x) => x.mee)).toEqual([false, false]);
    });
    it('fles en koker allebei aan: de fles krijgt de prijs, de koker houdt de zijne, en zonder verandering is er niets te vragen', () => {
        const artikelen = [art({ id: 'a2', naam: 'Koker', prijs_cents: 695, btw_pct: 9 }), art()];
        expect(schapkaart({ invoer_id: 'inv', regels: [van({ artikelen })] }, {}).regels[0]).toMatchObject({ gaat_mee: true, prijs: '€ 3,75', btw_was: null, andere: ['Koker: blijft € 6,95.'] });
        expect(maakSchapvoorstel(inv({ producten: [p({ artikelen })] })).voorstel).toBeNull();
    });
    it('een plek die geen plek in de winkel is telt niet', () => expect(van({ afdeling_id: 'lade' })).toMatchObject({ afdeling_id: null, mist: ['plek'] }));
    it('grenzen: dezelfde als in de database', () => {
        const goed = { prijs_cents: 9_999_999, btw_pct: 21, statiegeld_cents: 10_000, afdeling_id: 'a' };
        expect(mistVoorKassa(goed)).toEqual([]);
        expect(mistVoorKassa({ ...goed, prijs_cents: 10_000_000, statiegeld_cents: 10_001 })).toEqual(['prijs', 'statiegeld']);
    });
});

describe('zijn eigen keuzes en een vers voorstel', () => {
    const maak = (o: Partial<Schapinvoer> = {}) => maakSchapvoorstel(inv({ producten: [p({ inkoop_cents: 170 })], ...o })).voorstel!;
    const plekken = { 'plek-bier': 'Bierwand', 'plek-wijn': 'Wijnkist' };

    it('alleen wat hij echt anders koos is zijn keuze, en dat blijft gelden', () => {
        const w = wijzigRegel(maak(), 1, { prijs_cents: 400, btw_pct: 21, statiegeld_cents: 15 });
        expect(w.regels[0].zelf).toEqual({ prijs_cents: 400 });
        const vers = neemKeuzesOver(maak({ producten: [p({ inkoop_cents: 170, statiegeld_cents: 25 })], factuur: null }), w, plekken);
        expect(vers.regels[0]).toMatchObject({ prijs_cents: 400, prijs_van: 'zelf', statiegeld_cents: 25, zelf: { prijs_cents: 400 } });
        /* Nog een keer overnemen verandert niets meer. */
        expect(neemKeuzesOver(maak({ producten: [p({ inkoop_cents: 170, statiegeld_cents: 25 })], factuur: null }), vers, plekken)).toEqual(vers);
    });
    it('leeg haalt zijn keuze weg, en een plek die er niet meer is vervalt', () => {
        const w = wijzigRegel(maak(), 1, { prijs_cents: 400, afdeling_id: 'plek-wijn' });
        expect(wijzigRegel(w, 1, { prijs_cents: null }).regels[0].zelf).toEqual({ afdeling_id: 'plek-wijn' });
        expect(neemKeuzesOver(maak(), w, { 'plek-bier': 'Bierwand' }).regels[0]).toMatchObject({ afdeling_id: 'plek-bier', prijs_cents: 400, zelf: { prijs_cents: 400 } });
    });
    it('hoort bij het product, niet bij het regelnummer', () => {
        const w = wijzigRegel(maak(), 1, { prijs_cents: 400 }), ander = maak({ regels: [l(1, { product_id: 'p2' })], producten: [p({ id: 'p2', inkoop_cents: 170 })] });
        expect(neemKeuzesOver(ander, w, plekken)).toEqual(ander);
        const n = wijzigRegel(maak({ regels: [nieuw(1)] }), 1, { prijs_cents: 450 });
        /* Na het boeken heeft het nieuwe product een nummer. */
        const geboekt = maak({ regels: [nieuw(1, { product_id: 'p1' })], producten: [p({ prijs_cents: null, inkoop_cents: 180, actief: false, statiegeld_cents: 0, alcohol_pct: null, afdeling_id: null, artikelen: [] })], vorig: n });
        expect(neemKeuzesOver(geboekt, n, plekken).regels[0]).toMatchObject({ product_id: 'p1', soort: 'nieuw', prijs_cents: 450 });
        expect(zelfdeVoorstel(n, neemKeuzesOver(geboekt, n, plekken))).toBe(true);
    });
    it('een ander nieuw product op dezelfde regel begint zonder zijn oude keuzes', () => {
        const mk = (c: Record<string, unknown>) => maak({ regels: [nieuw(1, {}, c)] }), malt = { naam: 'Testmalt', alcohol_pct: 0 };
        const koos = wijzigRegel(mk(malt), 1, { statiegeld_cents: 0, btw_pct: 9, alcohol_pct: 0.3, prijs_cents: 295 });
        expect(neemKeuzesOver(mk(malt), koos, plekken).regels[0]).toMatchObject({ prijs_cents: 295, alcohol_pct: 0.3 });
        expect(keuzeKwijt(neemKeuzesOver(mk(malt), koos, plekken), koos)).toBe(false);
        for (const c of [{ naam: 'Testtripel', alcohol_pct: 0 }, { ...malt, type: 'zuur' }, { ...malt, alcohol_pct: 9 }, { naam: 'Testmalt' }]) {
            const vers = neemKeuzesOver(mk(c), koos, plekken);
            expect(vers, JSON.stringify(c)).toEqual(mk(c));
            expect(keuzeKwijt(vers, koos)).toBe(true);
        }
    });
    it('verbeterde iemand het percentage bij het product, dan vervalt alleen zijn keuze daarover', () => {
        const met = (pct: number | null) => maak({ producten: [p({ inkoop_cents: 170, alcohol_pct: pct })] }), koos = wijzigRegel(met(null), 1, { alcohol_pct: 0.4, prijs_cents: 425 });
        const vers = neemKeuzesOver(met(8), koos, plekken);
        expect(vers.regels[0]).toMatchObject({ alcohol_pct: 8, prijs_cents: 425, zelf: { prijs_cents: 425 } });
        expect(keuzeKwijt(vers, koos)).toBe(true);
        expect(zelfdeVoorstel(met(6), { ...met(6), regels: [{ ...met(6).regels[0], alcohol_bron: 5 }] })).toBe(false);
    });
    it('zelfdeVoorstel: een scan, een foto en de volgorde van de velden tellen niet, een andere prijs of telling wel', () => {
        const v = maak(), r = v.regels[0], met = (o: Partial<Schapregel>) => ({ ...v, regels: [{ ...r, ...o }] });
        expect(zelfdeVoorstel(v, met({ open: ['barcode'], foto_id: 'f1' }))).toBe(true);
        expect(zelfdeVoorstel(v, { regels: [Object.fromEntries(Object.entries(r).reverse()) as unknown as Schapregel], invoer_id: 'inv' })).toBe(true);
        for (const o of [{ prijs_cents: 380 }, { btw_pct: 9 }, { statiegeld_cents: 25 }, { inkoop_cents: 190 }, { afdeling_id: 'plek-wijn' }, { mist: ['artikel'] }, { product_id: 'p9' }]) expect(zelfdeVoorstel(v, met(o)), JSON.stringify(o)).toBe(false);
        expect(zelfdeVoorstel(v, { ...v, regels: [] })).toBe(false);
        expect(zelfdeVoorstel(v, { ...v, invoer_id: 'ander' })).toBe(false);
    });
});
