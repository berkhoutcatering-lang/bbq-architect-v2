/** Van getelde levering naar het schap. Alle namen, prijzen en nummers zijn verzonnen. */
import { describe, expect, it } from 'vitest';
import type { Factuurregel, Lezing } from './lees';
import {
    controleerKassaprijs, herprintlijst, maakSchapvoorstel, margeBij, mistVoorKassa, openVakken, prijszin, schapkaart, schapvraag, statiegeldVanFactuur, vaknaam, wijzigRegel,
    type Leverregel, type Schapinvoer, type Schapregel, type Winkelproduct,
} from './schap';
import { telregels } from './telling';

/** 2 trays van 24 à € 43,20: € 1,80 per stuk. 40% marge en 21% btw is € 3,63, dus € 3,75. */
const f = (nr: number, o: Partial<Factuurregel> = {}): Factuurregel => ({ nr, omschrijving: 'Testblond 24x33cl', leverancierscode: null, aantal: 2, eenheid: 'tray', inhoud: 24, prijsCents: 4320, regeltotaalCents: 8640, btwPct: 21, vindplaats: null, ...o });
const stat = (nr: number, o: Partial<Factuurregel> = {}) => f(nr, { omschrijving: 'Statiegeld blik', aantal: 48, eenheid: 'stuk', inhoud: null, prijsCents: 15, regeltotaalCents: 720, btwPct: 0, bijkomend: true, ...o });
const l = (regel: number, o: Partial<Leverregel> = {}): Leverregel => ({ regel, naam: 'Testblond 24x33cl', concept: null, product_id: 'p1', geteld: 48, prijs_cents: 4320, factor: 24, btw_pct: 21, barcode: false, ...o });
const nieuw = (regel: number, o: Partial<Leverregel> = {}, c: Record<string, unknown> = {}) => l(regel, { product_id: null, concept: { nieuw: true, naam: 'Testblond', type: 'bier', ...c }, ...o });
const p = (o: Partial<Winkelproduct> = {}): Winkelproduct => ({
    id: 'p1', naam: 'Testblond', type: 'bier', eenheid: 'stuk', prijs_per: 1, inkoop_cents: 180, prijs_cents: 375, btw_pct: 21, statiegeld_cents: 15, actief: true, alcohol_pct: 6.5,
    heeft_barcode: true, heeft_foto: true, op_site: false, afdeling_id: 'plek-bier', artikelen: [{ prijs_cents: 375, btw_pct: 21, actief: true }], ...o,
});
const inv = (o: Partial<Schapinvoer> = {}): Schapinvoer => ({
    invoer_id: 'inv', regels: [l(1)], factuur: { regels: [f(1), stat(2)], sluit: true }, producten: [p()], plekken: { bier: 'plek-bier', wijn: 'plek-wijn' },
    pleknamen: { 'plek-bier': 'Bierwand', 'plek-wijn': 'Wijnkist' }, fotos: {}, vorig: null, ...o,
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
        ['artikel staat uit', { producten: [p({ artikelen: [{ prijs_cents: 375, btw_pct: 21, actief: false }] })] }],
        ['geen artikel op de kassa', { producten: [p({ artikelen: [] })] }],
        ['product staat uit', { producten: [p({ actief: false })] }],
        ['kassa vraagt een andere prijs dan het product', { producten: [p({ artikelen: [{ prijs_cents: 350, btw_pct: 21, actief: true }] })] }],
        ['andere btw op de factuur', { producten: [p({ btw_pct: 9, artikelen: [{ prijs_cents: 375, btw_pct: 9, actief: true }] })] }],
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
        const u = maakSchapvoorstel(inv({ producten: [p({ inkoop_cents: 150, prijs_cents: 300, artikelen: [{ prijs_cents: 300, btw_pct: 21, actief: true }] })] }));
        expect(u.voorstel!.regels[0]).toMatchObject({ prijs_cents: 375, prijs_van: 'berekend', oud: { prijs_cents: 300 } });
        expect(u.kaart!.regels[0].prijszin).toBe('Van € 3,00 naar € 3,75: met deze inkoop bleef er bij de oude prijs 27% marge over, met 40% over de levering wordt het 42%.');
        expect(u.kaart!.waarschuwing).toBeNull();
    });
    it('oranje is een melding, geen nieuwe prijs', () => {
        const u = maakSchapvoorstel(inv({ producten: [p({ inkoop_cents: 150, prijs_cents: 325, artikelen: [{ prijs_cents: 325, btw_pct: 21, actief: true }] })] }));
        expect(u.voorstel!.regels[0]).toMatchObject({ prijs_cents: 325, prijs_van: 'blijft' });
        expect(u.kaart!.regels[0].kleur).toBe('oranje');
    });
    it('een prijs boven de biergrens gaat nooit omlaag; rood blijft dan een waarschuwing', () => {
        const u = maakSchapvoorstel(inv({ regels: [l(1, { prijs_cents: 8400 })], factuur: null, producten: [p({ prijs_cents: 550, artikelen: [{ prijs_cents: 550, btw_pct: 21, actief: true }] })] }));
        expect(u.voorstel!.regels[0]).toMatchObject({ prijs_cents: 550, prijs_van: 'blijft' });
        expect(u.kaart!.waarschuwing).toBe('Testblond: maar 23% marge bij € 5,50.');
    });
    it('geen inkoop op de factuur: niets rekenen, wel laten zien', () => {
        const r = eerste({ regels: [l(1, { prijs_cents: null })] });
        expect(r).toMatchObject({ inkoop_cents: null, prijs_cents: 375, mist: [], open: ['inkoopprijs'] });
        expect(margeBij(r)).toBeNull();
        expect(prijszin(r)).toBe('€ 3,75 blijft staan, maar de inkoopprijs is onbekend en de marge dus ook.');
    });
    it('verkoop op gewicht: geen vraag die Mathijs niet kan beantwoorden, wel zichtbaar overgeslagen', () => {
        for (const o of [{ eenheid: 'gram', prijs_per: 100 }, { prijs_per: 100 }]) {
            expect(maakSchapvoorstel(inv({ producten: [p({ type: 'kaas', ...o })] }))).toMatchObject({ voorstel: null, overgeslagen: [{ regel: 1, waarom: 'op_gewicht' }] });
        }
    });
    it('twee kassa-artikelen aan: de regel gaat niet mee, ook niet na een wijziging', () => {
        const aan = { prijs_cents: 375, btw_pct: 21, actief: true };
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
    it('twee regels met hetzelfde product worden één; de laatste inkoop telt, zoals bij het boeken', () => {
        const u = maakSchapvoorstel(inv({ regels: [l(1), l(3, { prijs_cents: 4560 })], factuur: { regels: [f(1), f(3, { prijsCents: 4560, regeltotaalCents: 9120 })], sluit: true } }));
        expect(u.voorstel!.regels.map((r) => [r.regel, r.inkoop_cents])).toEqual([[3, 190]]);
        expect(u.overgeslagen).toEqual([{ regel: 1, naam: 'Testblond 24x33cl', waarom: 'zelfde_product' }]);
    });
    it('een product dat niet is meegegeven is een fout, geen stille gok', () => expect(() => maakSchapvoorstel(inv({ producten: [] }))).toThrow('p1'));
});

describe('wat er verandert zonder dat de prijs verandert', () => {
    const crackers = (o: Partial<Winkelproduct> = {}) => p({ naam: 'Testcrackers', type: 'crackers', inkoop_cents: 100, prijs_cents: 250, btw_pct: 9, statiegeld_cents: 0, alcohol_pct: null, artikelen: [{ prijs_cents: 250, btw_pct: 9, actief: true }], ...o });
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
        const u = maakSchapvoorstel(inv({ producten: [p({ btw_pct: 9, artikelen: [{ prijs_cents: 375, btw_pct: 9, actief: true }] })] }));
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
                afdeling_id: 'plek-bier', alcohol_pct: null, foto_id: null, mist: [], open: ['barcode', 'foto', 'alcoholpercentage'], prijs_van: 'berekend', vracht_cents: 0,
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
            regel: 2, soort: 'nieuw', product_id: 'p2', oud: { inkoop_cents: null, prijs_cents: null, actief: false, btw_pct: null, statiegeld_cents: null }, inkoop_cents: 180, vracht_cents: 20, prijs_cents: 425, statiegeld_cents: null, mist: ['statiegeld'],
        })]);
    });
    it('wat al in het schap ligt komt niet terug', () => {
        expect(maakSchapvoorstel(inv({ regels: [nieuw(1, { product_id: 'p1' })] })).overgeslagen).toEqual([{ regel: 1, naam: 'Testblond', waarom: 'niets_te_vragen' }]);
    });

    /* Kassaprijs € 3,00, de inkoop gaat van € 1,50 naar € 1,80. Na het boeken staat er alleen nog € 1,80. */
    const aan = { prijs_cents: 300, btw_pct: 21, actief: true };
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
    it('per tray gerekend: gedeeld door de stuks', () => expect(uit([f(1), stat(3, { aantal: 2, prijsCents: 360 })])).toEqual({ 1: 15 }));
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
        expect(v({ btw_pct: 9, alcohol_pct: 0.3 }).waarschuwing).toBeNull();
        expect(v({ type: 'zuur', btw_pct: 9, alcohol_pct: null, prijs_cents: 375 }).waarschuwing).toBeNull();
        expect(v({ type: 'zuur', btw_pct: 21, alcohol_pct: null }).waarschuwing).toBe('Test a: 21% btw past niet bij zuur.');
        /* In een doos kan van alles zitten: dat weet het kantoor niet. */
        for (const btw_pct of [9, 21]) expect(v({ type: 'doos', btw_pct, alcohol_pct: null }).waarschuwing).toBeNull();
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
