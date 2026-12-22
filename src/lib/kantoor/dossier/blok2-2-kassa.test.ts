/** Onderdeel 2, blok 2: KASSA-01 t/m 08, KASSA-51 en ETIKET-04. Per kaart: slaagt en faalt. */
import { describe, expect, it } from 'vitest';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import type { Modus } from '../poortwachterServer';
import { controleerCode, controleerKassaprijs, controleerTablet, leeftijdscontrole, maakKassakaart, magNaarCatalogus, proefscan, Proefcatalogus, verkoopmodus, voorwaarden, webshopLeeftijd, type Kassakaart, type Stamkaart } from './kassa';
import { statiegeld, type Prijsversie } from './prijs';
import { herprintlijst, maakSchapkaart, schapkaartPng, type Schapkaart } from './schapkaart';
import { voerUit, type Akkoord } from './uitvoer';

const stam: Stamkaart = { artikelId: 'blond', versie: 1, bevestigd: true, merk: 'Schoonoorder', naam: 'Blond', groep: 'Bier', zoekwoorden: ['Blond'], verpakking: 'fles' };
const prijs: Prijsversie = { versie: 1, prijsCents: 495, kanalen: ['toonbank'], vanaf: '2026-12-22', tot: null, besluitId: 'b1' };
const kaart = { ...(maakKassakaart(stam) as Kassakaart), prijsCents: 495, btwPct: 21, statiegeldCents: 10 };
const houders = [{ variantId: 'fles', naam: 'Schoonoorder Blond fles', codes: ['8719999990001'] }];
const goed = { naam: 'Schoonoorder Blond', prijsCents: 495, btwPct: 21 };

describe('KASSA-01 Kassakaartmaker', () => {
    it('slaagt: naam, groep en zoekwoorden, als concept', () => {
        expect(maakKassakaart(stam)).toMatchObject({ naam: 'Schoonoorder Blond', groep: 'Bier', zoekwoorden: ['blond', 'fles'], status: 'concept', openPunten: [] });
        expect(maakKassakaart({ ...stam, naam: 'Schoonoorder Blond' })).toMatchObject({ naam: 'Schoonoorder Blond' });
    });
    it('faalt: zonder groep niet compleet; te lange naam wordt gemeld, niet afgekapt', () => {
        expect(maakKassakaart({ ...stam, groep: null })).toMatchObject({ groep: null, openPunten: ['groep ontbreekt'] });
        const lang = 'x'.repeat(41);
        expect(maakKassakaart({ ...stam, naam: lang })).toMatchObject({ naam: lang, openPunten: [expect.stringContaining('41 tekens')] });
        expect(maakKassakaart({ ...stam, bevestigd: false })).toHaveProperty('wacht');
    });
});

describe('KASSA-02 Scancodebeheerder', () => {
    it('slaagt: de code hoort bij één variant; een lege code blokkeert niet', () => {
        expect(controleerCode('8719999990001', houders)).toEqual({ soort: 'uniek', variantId: 'fles' });
        expect(controleerCode(null, houders)).toEqual({ soort: 'leeg' });
    });
    it('faalt: fles en doos met dezelfde code = geblokkeerd, met beide namen (ook UPC tegenover EAN)', () => {
        expect(controleerCode('8719999990001', [...houders, { variantId: 'doos', naam: 'doos van 24', codes: ['8719999990001'] }])).toEqual({ soort: 'geblokkeerd', varianten: ['Schoonoorder Blond fles', 'doos van 24'] });
        expect(controleerCode('012345678905', [{ variantId: 'a', naam: 'a', codes: ['012345678905'] }, { variantId: 'b', naam: 'b', codes: ['0012345678905'] }]).soort).toBe('geblokkeerd');
    });
});

describe('KASSA-03 Eenheidscontroleur', () => {
    it('slaagt: stuk per stuk, gewicht via een sticker', () => { expect(verkoopmodus('stuk')).toBe('stuk'); expect(verkoopmodus('gewicht')).toBe('sticker'); });
    it('faalt: zonder eenheid geen modus', () => expect(verkoopmodus(null)).toHaveProperty('wacht'));
});

describe('KASSA-04 Kassaprijscontroleur', () => {
    it('slaagt: 495 en 495 gelijk; statiegeld is een eigen regel', () => {
        expect(controleerKassaprijs(prijs, 21, statiegeld(0), { prijsCents: 495, btwPct: 21, statiegeldCents: 0 })).toMatchObject({ gelijk: true, bonbedragCents: 495 });
        expect(controleerKassaprijs(prijs, 21, statiegeld(10), kaart)).toMatchObject({ gelijk: true, bonbedragCents: 505, bonregels: [{ cents: 495 }, { naam: 'Statiegeld', cents: 10 }] });
    });
    it('faalt: 459 in plaats van 495, geen akkoord of onbekend statiegeld', () => {
        expect(controleerKassaprijs(prijs, 21, statiegeld(10), { ...kaart, prijsCents: 459 })).toMatchObject({ gelijk: false, verschillen: ['prijs: kaart 459, goedgekeurd 495'] });
        expect(controleerKassaprijs(null, 21, statiegeld(10), kaart).gelijk).toBe(false);
        expect(controleerKassaprijs(prijs, 21, statiegeld(null), kaart)).toMatchObject({ gelijk: false, bonbedragCents: null });
    });
});

describe('KASSA-05 Verkoopvoorwaardenbeheerder', () => {
    const v = { groep: 'Bier', alcoholPct: null, maxKortingAlcoholPct: 25, voorraadregel: 'volgt de voorraad' };
    it('slaagt: bier = alcohol, 21% btw en leeftijdsvraag; bewezen alcoholvrij niet', () => {
        expect(voorwaarden(v)).toMatchObject({ alcohol: true, btwPct: 21, leeftijdsvraag: true, maxKortingPct: 25, openPunten: [] });
        expect(voorwaarden({ ...v, alcoholPct: 0.3 })).toMatchObject({ alcohol: false, btwPct: 9, leeftijdsvraag: false });
    });
    it('faalt: geen groep = geen voorwaarden; een grens die niet is ingesteld blijft open', () => {
        expect(voorwaarden({ ...v, groep: null })).toHaveProperty('wacht');
        expect(voorwaarden({ ...v, maxKortingAlcoholPct: null })).toMatchObject({ maxKortingPct: null, openPunten: ['de kortingsgrens voor alcohol is niet ingesteld'] });
    });
});

describe('KASSA-06 Proefscanner', () => {
    it('slaagt: 1, 3 en 6 stuks, onbekende code zonder regel, geen omzet', () => {
        const b = proefscan({ kaart, goedgekeurd: goed, houders, onbekendeCode: '8710000000000' });
        expect(b).toMatchObject({ geslaagd: true, kenmerk: 'test', omzetCents: 0, voorraadmutaties: 0 });
        expect(b.regels.map((r) => r.cents)).toEqual([495, 1485, 2970, null]);
        expect(b.regels[3].melding).toBe('Onbekende code');
    });
    it('faalt: kaart 495 terwijl 525 is goedgekeurd = blokkade op prijs', () => {
        expect(proefscan({ kaart, goedgekeurd: { ...goed, prijsCents: 525 }, houders, onbekendeCode: '1' })).toMatchObject({ geslaagd: false, blokkades: ['prijs: 495 in plaats van 525'] });
        expect(proefscan({ kaart, goedgekeurd: goed, houders, onbekendeCode: '8719999990001' }).geslaagd).toBe(false);
    });
});

describe('KASSA-07 Catalogusbeheerder (alleen logica)', () => {
    const o = { sleutel: 'cat|blond|a1p1', actie: 'kassa', bestemming: 'catalogus', versie: 1, wijziging: { artikelId: 'blond', artikelversie: 1, prijsversie: 1, prijsCents: 495, naam: 'Schoonoorder Blond', vanaf: '2026-12-22' } };
    const akkoord: Akkoord = { besluitId: 'b2', actie: 'kassa', bestemming: 'catalogus', versie: 1, door: 'mathijs' };
    const echt = { modi: new Map<string, Modus>([['drank', 'echt']]), soort: 'drank' };
    const proefbon = proefscan({ kaart, goedgekeurd: goed, houders, onbekendeCode: '1' });
    it('slaagt: goedgekeurde kaart = één nieuwe catalogusversie, ook bij herhalen', () => {
        const c = new Proefcatalogus();
        expect(magNaarCatalogus({ proefbon, prijsversie: prijs, ontvangen: 46, statiegeld: statiegeld(10), openPunten: [] })).toEqual([]);
        voerUit(o, akkoord, c, echt); voerUit(o, akkoord, c, echt);
        expect(c.stand).toMatchObject({ versie: 1, regels: [{ prijsCents: 495 }] });
    });
    it('faalt: zonder prijsakkoord, ontvangst of statiegeld mag het niet; na een prijswijziging is het akkoord oud', () => {
        expect(magNaarCatalogus({ proefbon: null, prijsversie: null, ontvangen: 0, statiegeld: statiegeld(null), openPunten: ['groep ontbreekt'] })).toHaveLength(5);
        const c = new Proefcatalogus();
        expect(voerUit({ ...o, versie: 2 }, akkoord, c, echt).status).toBe('verouderd');
        expect(voerUit(o, akkoord, c, { modi: new Map(), soort: 'drank' }).status).toBe('schaduw');
        expect(c.stand.versie).toBe(0);
    });
});

describe('KASSA-08 Tabletcontroleur', () => {
    const r = { centraal: 212, aangebodenOp: '2026-12-22T09:00:00Z', nu: '2026-12-22T09:02:00Z', wachttijdSec: 60 };
    it('slaagt: gelijke versies = bijgewerkt; binnen de wachttijd wacht hij', () => {
        expect(controleerTablet({ ...r, gemeld: 212 })).toEqual({ soort: 'bijgewerkt' });
        expect(controleerTablet({ ...r, gemeld: 211, wachttijdSec: 300 }).soort).toBe('wacht');
    });
    it('faalt: offline of achter na de wachttijd = synchronisatie nodig; zonder wachttijd geen verzonnen tijd', () => {
        expect(controleerTablet({ ...r, gemeld: null }).soort).toBe('synchronisatie_nodig');
        expect(controleerTablet({ ...r, gemeld: 211 }).soort).toBe('synchronisatie_nodig');
        expect(controleerTablet({ ...r, gemeld: 211, wachttijdSec: null })).toMatchObject({ soort: 'synchronisatie_nodig', reden: expect.stringContaining('geen wachttijd') });
    });
});

describe('KASSA-51 Leeftijdscontrole', () => {
    const wie = { door: 'Jan', op: '2026-12-22T10:00:00Z' };
    const bon = [{ nr: 1, naam: 'Schoonoorder Blond', cents: 495, alcohol: true }, { nr: 2, naam: 'Statiegeld', cents: 10, alcohol: false, hoortBij: 1 }, { nr: 3, naam: 'Droge worst', cents: 550, alcohol: false }];
    it('slaagt: ID gezien = afrekenen, en vastgelegd', () => expect(leeftijdscontrole(bon, 'gezien', wie)).toMatchObject({ magAfrekenen: true, vastgelegd: { antwoord: 'gezien', door: 'Jan' } }));
    it('faalt: Geweigerd haalt alcohol en zijn statiegeld weg; geen antwoord = niet afrekenen', () => {
        expect(leeftijdscontrole(bon, 'geweigerd', wie).regels.map((r) => r.nr)).toEqual([3]);
        expect(leeftijdscontrole(bon, null, wie)).toMatchObject({ magAfrekenen: false, vastgelegd: null });
        expect(leeftijdscontrole(bon.slice(0, 2), 'geweigerd', wie).magAfrekenen).toBe(false);
    });
    it('webshop: twee momenten, een ontbrekend moment is een open punt', () => {
        expect(webshopLeeftijd({ alcohol: true, voorAankoop: true, bijMeegeven: true }).inOrde).toBe(true);
        expect(webshopLeeftijd({ alcohol: true, voorAankoop: false, bijMeegeven: true })).toEqual({ inOrde: false, openPunten: ['leeftijd niet gecontroleerd vóór de aankoop'] });
    });
});

describe('ETIKET-04 Schapkaartmaker', () => {
    const k = maakSchapkaart({ artikelId: 'blond', naam: 'Schoonoorder Blond', eenheid: 'fles 33 cl', prijs }) as Schapkaart;
    it('slaagt: € 4,95 met versie, zwart-wit, en op de herprintlijst na een prijswijziging', async () => {
        expect(k).toMatchObject({ prijsTekst: '€ 4,95', prijsversie: 1 });
        const { png, meldingen } = schapkaartPng(k, 6);
        expect(meldingen).toEqual([]);
        const img = await loadImage(png), cv = createCanvas(img.width, img.height), c = cv.getContext('2d');
        c.drawImage(img, 0, 0);
        const d = c.getImageData(0, 0, img.width, img.height).data;
        let kleur = 0, donker = 0;
        for (let i = 0; i < d.length; i += 4) { if (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 2) kleur++; if (d[i] < 60) donker++; }
        expect(kleur).toBe(0);
        expect(donker).toBeGreaterThan(1000);
        const nieuw = { ...k, prijsCents: 525, prijsTekst: '€ 5,25', prijsversie: 2 };
        expect(herprintlijst([{ artikelId: 'blond', prijsversie: 1 }], [nieuw])).toEqual([nieuw]);
        expect(herprintlijst([{ artikelId: 'blond', prijsversie: 1 }], [k])).toEqual([]);
    });
    it('faalt: prijs zonder akkoord of zonder eenheid = geen kaartje; te lange naam wordt gemeld', () => {
        expect(maakSchapkaart({ artikelId: 'blond', naam: 'x', eenheid: 'fles', prijs: null })).toHaveProperty('wacht');
        expect(maakSchapkaart({ artikelId: 'blond', naam: 'x', eenheid: 'fles', prijs: { ...prijs, besluitId: '' } })).toHaveProperty('wacht');
        expect(maakSchapkaart({ artikelId: 'blond', naam: 'x', eenheid: null, prijs })).toHaveProperty('wacht');
        expect(schapkaartPng({ ...k, naam: 'Eenheellangwoordzonderspatiesdatechtnietophetkaartjepastwatjeookprobeert' }, 6).meldingen).toContain('de naam past niet op het kaartje');
    });
});
