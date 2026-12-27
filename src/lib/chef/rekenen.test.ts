import { describe, expect, it } from 'vitest';
import {
    doseringGram, faseOpbrengst, getal, kostprijs, massabalans, naarGram, naarOpslag, opwarmVerlies, portiesUit, retentieProcent,
    schaalRegel, spreiding, vervangZout, zoutSom, zoutUitNatrium,
} from './rekenen';

/* Alle getallen hieronder zijn fictief: het zijn controlesommen, geen recepten. */

describe('dosering', () => {
    it('2% van 8 kg is 160 gram, niet 16', () => expect(doseringGram(8000, 2).waarde).toBe(160));
    it('zonder gewicht blijft het leeg, met de reden erbij', () => {
        const r = doseringGram(null, 2);
        expect(r.waarde).toBeNull();
        expect(r.ontbreekt).toEqual(['gewicht waarover gerekend wordt']);
    });
    it('nul is een echte waarde', () => expect(doseringGram(8000, 0).waarde).toBe(0));
});

describe('zout', () => {
    it('een saus die twee keer zo zout is: de helft geeft evenveel zout', () => {
        const r = vervangZout(20, 2, 4);
        expect(r.waarde).toBe(10);
        expect(r.invoer.zout_gram).toBe(0.4);
    });
    it('een saus zonder zout kan het zout niet vervangen', () => expect(vervangZout(20, 2, 0).waarde).toBeNull());
    it('één onbekende rub maakt het totaal onbekend; het bekende deel blijft zichtbaar', () => {
        const r = zoutSom([{ naam: 'zout', gram: 100, zoutPer100g: 100 }, { naam: 'rub', gram: 80, zoutPer100g: null }], 6000);
        expect(r.waarde).toBeNull();
        expect(r.bekendGram).toBe(100);
        expect(r.ontbreekt).toEqual(['zout in rub']);
    });
    it('alles bekend: gram zout en procent van de eindmassa', () => {
        const r = zoutSom([{ naam: 'zout', gram: 100, zoutPer100g: 100 }], 6000);
        expect(r.waarde).toBe(100);
        expect(r.procent).toBeCloseTo(1.667, 3);
    });
    it('natrium maal 2,5 is zout', () => expect(zoutUitNatrium(400).waarde).toBe(1000));
    it('60 of 90 procent blijft zitten', () => {
        expect(retentieProcent(100, 60, 6000).waarde).toBeCloseTo(1, 10);
        expect(retentieProcent(100, 90, 6000).waarde).toBeCloseTo(1.5, 10);
    });
});

describe('kostprijs', () => {
    it('110 euro over 25 bakjes, twee afgekeurd', () => {
        const r = kostprijs({ grondstofCenten: 8400, arbeidCenten: 1200, energieCenten: 400, verpakkingPerStukCenten: 40, gemaakt: 25, afgekeurd: 2 });
        expect(r.totaalCenten.waarde).toBe(11000);
        expect(r.perGemaaktCenten.waarde).toBe(440);
        expect(r.perVerkoopbaarCenten.waarde).toBe(478);
    });
    it('112 euro over 32 sets, twee afgeschreven', () => {
        const r = kostprijs({ grondstofCenten: 11200, arbeidCenten: 0, energieCenten: 0, verpakkingPerStukCenten: 0, gemaakt: 32, afgekeurd: 2 });
        expect([r.perGemaaktCenten.waarde, r.perVerkoopbaarCenten.waarde]).toEqual([350, 373]);
    });
    it('onbekende arbeid telt niet als nul euro', () => {
        const r = kostprijs({ grondstofCenten: 8400, arbeidCenten: null, energieCenten: 400, verpakkingPerStukCenten: 40, gemaakt: 25, afgekeurd: 2 });
        expect(r.totaalCenten.waarde).toBeNull();
        expect(r.totaalCenten.ontbreekt).toEqual(['arbeid']);
        expect(r.bekendCenten).toBe(9800);
    });
    it('alles afgekeurd: geen prijs per verkoopbaar bakje', () => {
        const r = kostprijs({ grondstofCenten: 100, arbeidCenten: 0, energieCenten: 0, verpakkingPerStukCenten: 0, gemaakt: 2, afgekeurd: 2 });
        expect(r.perVerkoopbaarCenten.waarde).toBeNull();
    });
    it('meer afgekeurd dan gemaakt kan niet', () => {
        expect(kostprijs({ grondstofCenten: 100, arbeidCenten: 0, energieCenten: 0, verpakkingPerStukCenten: 0, gemaakt: 2, afgekeurd: 3 }).perVerkoopbaarCenten.waarde).toBeNull();
    });
});

describe('opbrengst en massabalans', () => {
    it('64% vleesopbrengst; jus en saus tellen daar niet bij op', () => {
        expect(faseOpbrengst('gaar', 10000, 6400).waarde).toBe(64);
        expect(naarGram(7.52, 'kg').waarde).toBe(6400 + 480 + 640);
    });
    it('900 gram is onverklaard', () => {
        const r = massabalans(6000, [{ naam: 'gaar', gram: 4200 }, { naam: 'opgevangen', gram: 900 }]);
        expect(r.waarde).toBe(900);
        expect(faseOpbrengst('gaar', 6000, 4200).waarde).toBe(70);
    });
    it('teruggevoerde jus is geen nieuwe invoer en geen extra uitvoer', () => {
        expect(massabalans(10000, [{ naam: 'gaar', gram: 6400 }, { naam: 'jus', gram: 480 }, { naam: 'jus terug', gram: 480, retour: true }]).waarde).toBe(3120);
    });
    it('meer eruit dan erin is een meetfout, geen winst', () => {
        const r = massabalans(1000, [{ naam: 'gaar', gram: 1200 }]);
        expect(r.waarde).toBeNull();
        expect(r.ontbreekt[0]).toContain('meer eruit dan erin');
    });
    it('25 porties van 160 gram na 200 gram snijrest', () => {
        expect(portiesUit(4200, 200, 160)).toMatchObject({ waarde: 25, rest: 0 });
        expect(portiesUit(3750, 0, 180)).toMatchObject({ waarde: 20, rest: 150 });
    });
    it('opwarmen: verlies en vrij vocht zijn twee verschillende dingen', () => {
        const a = opwarmVerlies({ inGram: 190, uitGram: 186, uitgelektGram: 175 });
        const b = opwarmVerlies({ inGram: 190, uitGram: 182, uitgelektGram: 177 });
        expect([a.verlies.waarde, a.vrijVocht.waarde]).toEqual([4, 11]);
        expect([b.verlies.waarde, b.vrijVocht.waarde]).toEqual([8, 5]);
    });
    it('zonder tarra blijft netto leeg', () => {
        expect(opwarmVerlies({ inGram: null, uitGram: 186, uitgelektGram: 175 }).verlies.waarde).toBeNull();
    });
});

describe('eenheden', () => {
    it('kilo en gram', () => expect(naarGram(1.2, 'kg').waarde).toBe(1200));
    it('liter wordt nooit stil gram', () => {
        expect(naarGram(1, 'l').waarde).toBeNull();
        expect(naarGram(1, 'l', 0.92).waarde).toBe(920);
    });
    it('leest Nederlandse invoer', () => {
        expect(getal('6,4')).toBe(6.4);
        expect(getal('6.400')).toBe(6400);
        expect(getal('6.4')).toBe(6.4);
        expect(getal('')).toBeNull();
        expect(getal('0')).toBe(0);
        expect(getal('12 stuks')).toBeNull();
    });
    it('bruto zonder tarra geeft geen netto', () => {
        expect(naarOpslag({ grootheid: 'gewicht', ruw: '640', eenheid: 'g', brutoNetto: 'bruto', tarraGram: null })).toMatchObject({ gram: 640, nettoGram: null });
        expect(naarOpslag({ grootheid: 'gewicht', ruw: '640', eenheid: 'g', brutoNetto: 'bruto', tarraGram: 40 })).toMatchObject({ nettoGram: 600 });
        expect(naarOpslag({ grootheid: 'gewicht', ruw: '30', eenheid: 'g', brutoNetto: 'bruto', tarraGram: 40 })).toHaveProperty('fout');
    });
});

describe('schalen', () => {
    it('lineair, per bak en opnieuw beproeven', () => {
        expect(schaalRegel(100, 'lineair', { factor: 2, bakkenOud: 1, bakkenNieuw: 3 }).waarde).toBe(200);
        expect(schaalRegel(100, 'per_bak', { factor: 2, bakkenOud: 1, bakkenNieuw: 3 }).waarde).toBe(300);
        expect(schaalRegel(100, 'per_run', { factor: 2 }).waarde).toBe(100);
        expect(schaalRegel(100, 'opnieuw_beproeven', { factor: 2 }).waarde).toBeNull();
        expect(schaalRegel(100, 'per_oppervlakte', { factor: 2 }).waarde).toBeNull();
    });
});

describe('spreiding over productiedagen', () => {
    it('één dag met zes metingen is één productie', () => {
        const r = spreiding(Array.from({ length: 6 }, (_, i) => ({ dag: '2027-01-04', waarde: 60 + i })));
        expect(r.dagen).toBe(1);
        expect(r.mediaan).toBeNull();
    });
    it('vanaf drie dagen een mediaan van de dagen', () => {
        const r = spreiding([{ dag: 'a', waarde: 60 }, { dag: 'a', waarde: 62 }, { dag: 'b', waarde: 70 }, { dag: 'c', waarde: 65 }]);
        expect(r).toMatchObject({ dagen: 3, mediaan: 65, laag: 61, hoog: 70 });
    });
});
