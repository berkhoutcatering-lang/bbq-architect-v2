import { describe, expect, it } from 'vitest';
import { maakPlan } from '../drankketen';
import { aftikken, klaarOmTeBoeken } from './aftik';
import { leesCode, matchArtikel, type MatchProduct } from './artikelmatcher';
import { bewaak, kleurVan } from './margebewaker';
import { telNa } from './natelling';
import { dichtstbijMooi, hoogsteMooiTot, isMooi, margeVan, mixVan, rekenPrijzen, volgendeMooi } from './prijsrekenaar';
import { magKoppelen, verwerkScan, type ScanRegel } from './scan';
import { herMatch } from './server';
import { signaleer, verste } from './statuswachter';
import { maakUitpaklijst, statiegeldPerBier } from './uitpaklijst';

/* Echte regels van De Meteoor (factuur 2026-0168), zoals de bonnenlezer ze gaf. */
const METEOOR = [
    { naam: 'Kessemus (Quadrupel 9,4%) 33cl blik doos van 24 stuks', unit: 'stuks', prijs: 51.6, aantal: 0.5, btw_pct: 21 },
    { naam: 'Kessemus statiegeld blik', unit: 'stuks', prijs: 0.15, aantal: 36, btw_pct: 0 },
    { naam: "Shepard's Haze (Triple NEIPA 10%) 44cl blik doos van 24 stuks", unit: 'stuks', prijs: 76, aantal: 0.5, btw_pct: 21 },
    { naam: 'Planet of Mosaic (NEIPA 7,6%) fust á 20 liter', unit: 'stuks', prijs: 110, aantal: 0.5, btw_pct: 21 },
    { naam: 'Zwoel Blondje (Blond 7,2%) 33cl fles doos van 24 stuks', unit: 'stuks', prijs: 43.5, aantal: 0.5, btw_pct: 21 },
];

describe('natelling', () => {
    it('klopt binnen een paar cent: incl. btw', () => {
        const u = telNa(METEOOR, 175.47);
        expect(u).toMatchObject({ ok: true, vergeleken: 'incl', factuurTotaalCents: 17547 });
        expect(Math.abs(u.verschilCents!)).toBeLessThanOrEqual(5);
    });
    it('stopt bij een verschil', () => {
        const u = telNa(METEOOR, 180);
        expect(u.ok).toBe(false);
        expect(u.reden).toMatch(/de factuur zegt € 180,00/);
    });
    it('telt excl. btw na als de btw per regel ontbreekt', () => {
        expect(telNa([{ naam: 'a', prijs: 2, aantal: 10 }, { naam: 'korting', prijs: -1, aantal: 1 }], null, 19).ok).toBe(true);
    });
    it('stopt bij een regel zonder prijs, of zonder totaal', () => {
        expect(telNa([{ naam: 'x', aantal: 2 }], 10).reden).toMatch(/geen prijs of aantal/);
        expect(telNa(METEOOR, null).reden).toMatch(/Geen factuurtotaal/);
        expect(telNa([], 10).ok).toBe(false);
    });
});

describe('artikelmatcher', () => {
    const producten: MatchProduct[] = [
        { id: 'a', naam: 'Outer Range · In The Steep - DDH Strata', type: 'bier', leverancier_id: 7, leverancier_code: '017411' },
        { id: 'b', naam: 'In the Steep', type: 'bier', leverancier_id: 7, leverancier_code: '007825' },
        { id: 'c', naam: 'De Meteoor · Kessemus', type: 'bier', leverancier_id: null, leverancier_code: null },
    ];
    it('leest een code vooraan de regel', () => {
        expect(leesCode('017411 In The Steep - DDH Strata')).toBe('017411');
        expect(leesCode('Art. 12345 - Blond')).toBe('12345');
        expect(leesCode('[A-1022] Kessemus')).toBe('A-1022');
        expect(leesCode('Kessemus (Quadrupel 9,4%) 33cl')).toBeNull();
        expect(leesCode('2026 Vintage Ale')).toBe('2026'); // een jaartal lijkt op een code; daarom telt de code alleen bij een treffer
    });
    it('gaat op code voor naam', () => {
        expect(matchArtikel({ naam: 'In the Steep', code: '017411' }, producten, 7)).toMatchObject({ soort: 'code', product: { id: 'a' } });
        expect(matchArtikel({ naam: 'In the Steep', code: '17411' }, producten, 7).product?.id).toBe('a'); // voorloopnullen tellen niet
    });
    it('valt terug op naam, en anders nieuw', () => {
        expect(matchArtikel({ naam: 'Kessemus', code: null }, producten, 3)).toMatchObject({ soort: 'naam', product: { id: 'c' } });
        expect(matchArtikel({ naam: 'Mafkees', code: '999' }, producten, 7)).toMatchObject({ soort: 'nieuw', product: null });
    });
    it('een code van een andere leverancier telt niet', () => {
        expect(matchArtikel({ naam: 'Iets anders', code: '017411' }, producten, 99).soort).toBe('nieuw');
    });
});

describe('prijsrekenaar', () => {
    const r = (sleutel: string, stuk: number, n: number, cl: number | null = 33) => ({ sleutel, stukprijsExclCents: stuk, btwPct: 21, aantalStuks: n, inhoudCl: cl });
    it('40% en naar boven op een kwartje', () => {
        const { prijzen, mix } = rekenPrijzen([r('a', 176, 12)]);
        expect(prijzen[0].prijsInclCents).toBe(375);
        expect(mix).toBeGreaterThanOrEqual(0.4);
    });
    it('kapt een gewoon bier af op € 5 en haalt de mix terug bij de rest', () => {
        const invoer = [r('duur', 300, 12), r('goedkoop', 150, 24)];
        const { prijzen, mix } = rekenPrijzen(invoer);
        const duur = prijzen.find((p) => p.sleutel === 'duur')!;
        expect(duur.prijsInclCents).toBe(500);
        expect(duur.let_op.join()).toMatch(/onder de 40%/);
        expect(prijzen.find((p) => p.sleutel === 'goedkoop')!.prijsInclCents).toBeGreaterThan(325);
        expect(mix).toBeGreaterThanOrEqual(0.4);
        expect(prijzen.every((p) => isMooi(p.prijsInclCents) && p.prijsInclCents <= 500)).toBe(true);
    });
    it('dichtstbijzijnde mooie prijs, niet altijd omhoog', () => {
        expect(dichtstbijMooi(354)).toBe(350);
        expect(dichtstbijMooi(392)).toBe(395);
        expect(dichtstbijMooi(398)).toBe(400);
        expect(volgendeMooi(475)).toBe(495);
        expect(hoogsteMooiTot(650)).toBe(650);
    });
    it('eerst de online prijs: die blijft staan, ook als de mix daardoor zakt', () => {
        const { prijzen } = rekenPrijzen([{ ...r('a', 176, 12), marktprijsInclCents: 342 }]);
        expect(prijzen[0]).toMatchObject({ prijsInclCents: 350, grond: 'markt' });
        expect(prijzen[0].let_op.join()).toMatch(/onder de 40%/);
    });
    it('een groot blik mag tot € 6,50, met een waarschuwing', () => {
        const { prijzen } = rekenPrijzen([r('groot', 317, 12, 44)]);
        expect(prijzen[0].prijsInclCents).toBe(650);
        expect(prijzen[0].let_op.join()).toMatch(/groot blik/);
    });
    it('steeds hetzelfde antwoord', () => {
        const invoer = [r('a', 300, 12), r('b', 150, 24), r('c', 200, 6)];
        expect(rekenPrijzen(invoer)).toEqual(rekenPrijzen(invoer));
    });
    it('marge en mix rekenen excl. btw', () => {
        expect(margeVan(176, 375, 21)).toBeCloseTo(0.432, 3);
        expect(mixVan([r('a', 176, 12)], new Map([['a', 375]]))).toBeCloseTo(0.432, 3);
    });
});

describe('uitpaklijst', () => {
    const producten = [{ id: 'p1', naam: 'De Meteoor · Kessemus', type: 'bier' }];
    const plan = maakPlan(METEOOR, producten);
    it('statiegeld hoort bij het juiste bier', () => {
        expect(statiegeldPerBier(plan, METEOOR).get(METEOOR[0].naam)).toBe(15);
    });
    it('alleen drank, per stuk, met leeg barcodevak en leeg aantal', () => {
        const { regels } = maakUitpaklijst(plan, new Map(), METEOOR);
        expect(regels.map((r) => r.bron_naam)).toEqual([METEOOR[0].naam, METEOOR[2].naam, METEOOR[4].naam]);
        expect(regels[0]).toMatchObject({ gefactureerd_aantal: 12, bron_prijs_cents: 215, omrekening: 1, winkel_product_id: 'p1', plek: 'winkel', ean: null });
        expect(regels[1].concept).toMatchObject({ nieuw: true, naam: "Shepard's Haze", inhoud_cl: 44, alcohol_pct: 10 });
        expect(regels[0].concept).toMatchObject({ statiegeld_cents: 15 });
        expect(regels.every((r) => !('aantal' in r))).toBe(true);
    });
    it('neemt titel, foto en artikelnummer van de leverancier, nooit een barcode', () => {
        const { regels } = maakUitpaklijst(plan, new Map([[METEOOR[2].naam, { titel: "Shepard's Haze", fotoUrl: 'https://x/f.jpg', artikelnr: '0042' }]]));
        expect(regels[1]).toMatchObject({ leverancier_code: '0042', ean: null, concept: { foto_url: 'https://x/f.jpg' } });
    });
    it('herMatch: een nieuw bier wordt bekend via de leverancierscode', () => {
        const metCode: MatchProduct[] = [{ id: 'z', naam: 'Zwoel', type: 'bier', leverancier_id: 3, leverancier_code: '0099' }];
        const opgehaald = new Map([[METEOOR[4].naam, { titel: 'Zwoel Blondje', fotoUrl: null, artikelnr: '0099' }]]);
        const p = herMatch(maakPlan(METEOOR, []), metCode, 3, opgehaald);
        expect(p[4]).toMatchObject({ actie: 'bekend', productId: 'z' });
        expect(p[1].actie).toBe('overslaan');
    });
});

describe('barcodekoppelaar', () => {
    const regels: ScanRegel[] = [
        { id: 'r1', naam: 'Kessemus', productId: 'p1', productEan: '8712345678906', ean: null },
        { id: 'r2', naam: "Shepard's Haze", productId: null, productEan: null, ean: null },
        { id: 'r3', naam: 'Zwoel Blondje', productId: null, productEan: null, ean: null },
    ];
    const producten = [{ id: 'p1', naam: 'Kessemus', ean: '8712345678906' }, { id: 'p9', naam: 'Tank 7', ean: '0012345678905' }];
    it('vindt een bekende barcode op de lijst', () => {
        expect(verwerkScan('8712345678906', regels, producten)).toMatchObject({ soort: 'gevonden', regelId: 'r1' });
    });
    it('een onbekende barcode: kies uit de regels zonder barcode', () => {
        const u = verwerkScan('5400000000017', regels, producten);
        expect(u).toMatchObject({ soort: 'koppel', kandidaten: [{ id: 'r2' }, { id: 'r3' }] });
    });
    it('melding als de barcode bij een product buiten de levering hoort', () => {
        expect(verwerkScan('0012345678905', regels, producten).soort).toBe('niet_op_lijst');
    });
    it('melding bij een dubbele of ongeldige barcode', () => {
        const dubbel = regels.map((r) => (r.id === 'r2' ? { ...r, ean: '8712345678906' } : r));
        expect(verwerkScan('8712345678906', dubbel, producten).soort).toBe('dubbel');
        expect(verwerkScan('abc', regels, producten).soort).toBe('onbekend');
    });
    it('onbekend als alles al een barcode heeft', () => {
        const vol = regels.map((r, i) => ({ ...r, ean: r.productEan ? null : `540000000001${i}` }));
        expect(verwerkScan('5400000000099', vol, producten).soort).toBe('onbekend');
    });
    it('koppelen: weigert een barcode die al ergens anders staat', () => {
        expect(magKoppelen('5400000000017', 'r2', regels, producten)).toEqual({ ok: true, code: '5400000000017' });
        expect(magKoppelen('0012345678905', 'r2', regels, producten)).toMatchObject({ ok: false });
        expect(magKoppelen('5400000000017', 'r1', regels, producten)).toMatchObject({ ok: false });
    });
});

describe('aftikken', () => {
    const t = (los: number, extra = {}) => ({ dozen: 0, inhoud: 0, los, kapot: 0, foto: false, ...extra });
    it('dozen maal inhoud plus los min kapot is wat heel binnen is', () => {
        expect(aftikken(48, t(0, { dozen: 2, inhoud: 24 }))).toEqual({ ok: true, aftik: { ontvangen: 48, afwijking: null, notitie: null } });
        expect(aftikken(48, t(5, { dozen: 1, inhoud: 24, kapot: 2, foto: true, notitie: ' 2 lek ' }))).toEqual({ ok: true, aftik: { ontvangen: 27, afwijking: 'kapot', notitie: '2 lek' } });
    });
    it('benoemt wat er anders is dan op de factuur', () => {
        expect(aftikken(12, t(10))).toMatchObject({ aftik: { afwijking: 'te_weinig' } });
        expect(aftikken(12, t(13))).toMatchObject({ aftik: { afwijking: 'te_veel' } });
        expect(aftikken(12, t(0))).toMatchObject({ aftik: { afwijking: 'niet_geleverd' } });
    });
    it('staat het aantal niet op de factuur, dan verzinnen we geen afwijking', () => {
        expect(aftikken(null, t(7))).toMatchObject({ aftik: { ontvangen: 7, afwijking: null } });
    });
    it('weigert wat niet kan', () => {
        expect(aftikken(12, t(-1)).ok).toBe(false);
        expect(aftikken(12, t(2.5)).ok).toBe(false);
        expect(aftikken(12, t(0, { dozen: 1 }))).toMatchObject({ melding: 'Hoeveel stuks zitten er in één doos?' });
        expect(aftikken(12, t(12, { kapot: 1 }))).toMatchObject({ melding: 'Maak een foto van wat er kapot is.' });
        expect(aftikken(12, t(1, { kapot: 2, foto: true }))).toMatchObject({ melding: 'Er is meer kapot dan je telde.' });
        expect(aftikken(12, t(900)).ok).toBe(false);
    });
    it('klaar pas als alles is afgetikt', () => {
        expect(klaarOmTeBoeken([{ overslaan: false, afgetikt: true }, { overslaan: false, afgetikt: false }])).toEqual({ ok: false, open: 1, totaal: 2 });
        expect(klaarOmTeBoeken([{ overslaan: false, afgetikt: true }, { overslaan: true, afgetikt: false }]).ok).toBe(true);
        expect(klaarOmTeBoeken([]).ok).toBe(false);
    });
});

describe('statuswachter', () => {
    const nu = new Date('2026-12-20T12:00:00Z');
    const p = (o: Partial<Parameters<typeof verste>[0]>) => ({ naam: 'X', leverancier: 'Elings', besteld: null, gefactureerd: null, ontvangen: null, verkoopbaar: false, sinds: '2026-12-15T12:00:00Z', ...o });
    it('de verste stap', () => {
        expect(verste(p({ besteld: 12 }))).toBe('besteld');
        expect(verste(p({ gefactureerd: 12 }))).toBe('gefactureerd');
        expect(verste(p({ gefactureerd: 12, ontvangen: 12 }))).toBe('ontvangen');
        expect(verste(p({ ontvangen: 12, verkoopbaar: true }))).toBe('verkoopbaar');
    });
    it('meldt wat blijft hangen, oudste eerst', () => {
        const s = signaleer([
            p({ naam: 'A', gefactureerd: 12, ontvangen: 10 }),
            p({ naam: 'B', besteld: 24, sinds: '2026-12-10T12:00:00Z' }),
            p({ naam: 'C', gefactureerd: 12, ontvangen: 12 }),
            p({ naam: 'D', gefactureerd: 12, sinds: '2026-12-20T08:00:00Z' }),
        ], nu);
        expect(s.map((x) => [x.soort, x.naam])).toEqual([
            ['besteld_niet_binnen', 'B'],
            ['gefactureerd_niet_ontvangen', 'A'],
            ['ontvangen_niet_verkoopbaar', 'C'],
        ]);
    });
});

describe('margebewaker', () => {
    it('kleuren: groen vanaf 38%, oranje vanaf 30%', () => {
        expect(kleurVan(0.4)).toBe('groen');
        expect(kleurVan(0.38)).toBe('groen');
        expect(kleurVan(0.35)).toBe('oranje');
        expect(kleurVan(0.29)).toBe('rood');
    });
    it('alleen bij rood een keuze; zonder winkelprijs geen kleur', () => {
        const u = bewaak([
            { productId: 'a', naam: 'Kessemus', oudeInkoopExclCents: 215, nieuweInkoopExclCents: 230, winkelprijsInclCents: 450, btwPct: 21 },
            { productId: 'b', naam: 'Duur', oudeInkoopExclCents: 250, nieuweInkoopExclCents: 300, winkelprijsInclCents: 450, btwPct: 21 },
            { productId: 'c', naam: 'Nieuw', oudeInkoopExclCents: null, nieuweInkoopExclCents: 200, winkelprijsInclCents: null, btwPct: 21 },
        ]);
        expect(u.map((x) => [x.kleur, x.keuze])).toEqual([['groen', false], ['rood', true], [null, false]]);
        expect(u[1].tekst).toMatch(/Prijs aanpassen\?/);
    });
});
