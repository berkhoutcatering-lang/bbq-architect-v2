/**
 * Blok 2, artikel en telling: ART-01 t/m 06, ONTV-01 t/m 06, ONTV-51,
 * VERSCHIL-01 en 02, en het plafond. Per kaart slaagt + faalt. Alles verzonnen.
 */
import { describe, expect, it } from 'vitest';
import { bevestigVariant, draaiKoppelingTerug, maakArtikelversie, rekenOm, vergelijkNaam, zoekOpBarcode, zoekOpCode, type Variant } from './artikel';
import { hertelling, kiesPlafond, koppelBarcode, partij, schade, tel, verdeelPlek, vergelijkAchteraf, vergelijkOntvangst, verschil, verwacht } from './ontvangst';
import { Register } from './register';

const blondFles: Variant = { id: 'v1', artikelId: 'a1', naam: 'Schoonoorder Blond fles 33cl', verpakking: 'fles', inhoudCl: 33, barcode: '8719999990001' };
const dubbel: Variant = { id: 'v2', artikelId: 'a2', naam: 'Schoonoorder Dubbel fles 33cl', verpakking: 'fles', inhoudCl: 33, barcode: null };

describe('ART-01 Barcodezoeker', () => {
    it('ART-01 slaagt: een gescande barcode die bij één variant hoort geeft die variant', () => {
        expect(zoekOpBarcode({ code: '8719999990001', gescand: true }, [blondFles, dubbel])).toEqual({ variant: blondFles });
    });
    it('ART-01 faalt: een barcode die alleen op de factuur staat wordt niet gebruikt', () => {
        expect(zoekOpBarcode({ code: '8719999990001', gescand: false }, [blondFles])).toEqual({ kandidaten: [] });
    });
});

describe('ART-02 Artikelzoeker', () => {
    const k = [{ leverancierId: '901', code: '4711', variantId: 'v1', factor: 24, actief: true }, { leverancierId: '901', code: '4712', variantId: 'v2', factor: 24, actief: false }];
    it('ART-02 slaagt: een bevestigde koppeling geeft artikel, variant en factor', () => {
        expect(zoekOpCode('901', '4711', k, [blondFles, dubbel])).toEqual({ variant: blondFles, factor: 24 });
    });
    it('ART-02 faalt: een code aan een beëindigde koppeling geeft geen treffer', () => {
        expect(zoekOpCode('901', '4712', k, [blondFles, dubbel])).toBeNull();
    });
});

describe('ART-03 Naamvergelijker', () => {
    it('ART-03 slaagt: een naam die sterk lijkt en dezelfde verpakking heeft is een treffer', () => {
        expect(vergelijkNaam('Schoonoorder Blond fles 33 cl', [blondFles, dubbel]).soort).toBe('treffer');
    });
    it('ART-03 faalt: dezelfde naam maar blik in plaats van fles = nieuwe variant ter bevestiging', () => {
        expect(vergelijkNaam('Schoonoorder Blond blik 33cl', [blondFles])).toMatchObject({ soort: 'nieuwe_variant', artikelId: 'a1' });
    });
    const blondBlik: Variant = { ...blondFles, id: 'v3', naam: 'Schoonoorder Blond blik 33cl', verpakking: 'blik', barcode: null };
    it('"33 cl" zegt niets over blik of fles: dan is het twijfel, ook als er maar één bekend is', () => {
        expect(vergelijkNaam('Schoonoorder Blond 33cl', [blondFles])).toEqual({ soort: 'twijfel', kandidaten: [blondFles] });
        expect(vergelijkNaam('Schoonoorder Blond 24x33CL', [blondFles, blondBlik])).toMatchObject({ soort: 'twijfel', kandidaten: [{ id: 'v1' }, { id: 'v3' }] });
    });
    it('staat er wel blik of fles, dan is het precies die ene, in welke volgorde ze ook staan', () => {
        for (const lijst of [[blondFles, blondBlik], [blondBlik, blondFles]]) {
            expect(vergelijkNaam('Schoonoorder Blond BLIK 24x33CL', lijst)).toMatchObject({ soort: 'treffer', variant: { id: 'v3' } });
            expect(vergelijkNaam('Schoonoorder Blond flesjes 33 cl', lijst)).toMatchObject({ soort: 'treffer', variant: { id: 'v1' } });
        }
    });
    it('een andere maat is een ander product, en twee gelijke kandidaten is twijfel', () => {
        expect(vergelijkNaam('Schoonoorder Blond fles 75cl', [blondFles])).toMatchObject({ soort: 'nieuwe_variant', reden: '75 cl in plaats van 33 cl' });
        expect(vergelijkNaam('Schoonoorder Blond fles 33cl', [blondFles, { ...blondFles, id: 'v9' }]).soort).toBe('twijfel');
    });
});

describe('ART-04 Verpakkingslezer', () => {
    it('ART-04 slaagt: 2 dozen en factor 24 = 48 stuks', () => {
        expect(rekenOm(2, 'doos', { koppeling: 24, factuurInhoud: null })).toEqual({ stuks: 48, factor: 24, bron: 'koppeling' });
    });
    it('ART-04 faalt: 10 colli zonder factor = de vraag om de factor staat open (T09)', () => {
        expect(rekenOm(10, 'colli', { koppeling: null, factuurInhoud: null })).toHaveProperty('vraag');
    });
});

describe('ART-05 Productbeheerder', () => {
    it('ART-05 slaagt: één kandidaat en een bevestiging bij het uitpakken = bevestigd', () => {
        expect(bevestigVariant([blondFles], true)).toEqual({ status: 'bevestigd', variant: blondFles });
    });
    it('ART-05 faalt: twee kandidaten = concept, Mathijs kiest', () => {
        expect(bevestigVariant([blondFles, dubbel], true)).toEqual({ status: 'concept', keuzeVoor: 'mathijs' });
    });
});

describe('ART-06 Stamkaartbeheerder', () => {
    it('ART-06 slaagt: een bevestigd concept wordt artikelversie 1 met verkoop uit en leeg barcodevak', () => {
        expect(maakArtikelversie({ artikelId: 'a1', naam: 'Schoonoorder Blond', verpakking: 'fles', inhoudCl: 33, btwPct: 21, alcoholPct: null, bevestigd: true }))
            .toMatchObject({ versie: 1, verkoopActief: false, barcode: null });
    });
    it('ART-06 faalt: een teruggedraaide koppeling maakt open voorstellen verouderd en verplaatst geen voorraad (N14)', () => {
        const reg = new Register();
        reg.bied({ orgId: 'o', dossierId: 'D-0001', object: 'art:4711', taakId: 'PRIJS-06', versie: 1, team: 'T03', voorgangers: [] });
        reg.bied({ orgId: 'o', dossierId: 'D-0001', object: 'art:4712', taakId: 'PRIJS-06', versie: 1, team: 'T03', voorgangers: [] });
        const r = draaiKoppelingTerug(reg, 'D-0001', 'art:4711');
        expect(r.verouderd).toHaveLength(1);
        expect(r.voorraadMutaties).toBe(0);
    });
});

describe('ONTV-01 Ontvangstplanner', () => {
    it('ONTV-01 slaagt: factuur van 48 en geen eerdere ontvangst = 48 open', () => {
        expect(verwacht({ gefactureerd: 48, eerderOntvangen: 0 })).toEqual({ open: 48, telling: true });
    });
    it('ONTV-01 faalt: een factuur voor een levering die al helemaal binnen is = 0 open, geen telling', () => {
        expect(verwacht({ gefactureerd: 48, eerderOntvangen: 48 })).toEqual({ open: 0, telling: false });
    });
});

describe('ONTV-02 Locatieverdeler', () => {
    it('ONTV-02 slaagt: handelsartikel met plek winkel = alles naar de winkel', () => {
        expect(verdeelPlek(46, 'winkel')).toEqual({ per: { winkel: 46 } });
    });
    it('ONTV-02 faalt: geen plek = vraag, niets geboekt', () => {
        expect(verdeelPlek(46, null)).toHaveProperty('vraag');
    });
});

describe('ONTV-03 Teller', () => {
    it('ONTV-03 slaagt: 48 verwacht, 1 doos + 22 los = 46 en het scherm vraagt een hertelling', () => {
        expect(tel({ dozen: 1, los: 22, inhoud: 24 }, 48)).toEqual({ totaal: 46, hertellen: true });
    });
    it('ONTV-03 faalt: Weet ik niet = de voorraad blijft gelijk', () => {
        expect(tel({ weetIkNiet: true }, 48)).toEqual({ weetIkNiet: true });
    });
});

describe('ONTV-04 Partijregistrator', () => {
    it('ONTV-04 slaagt: lot en datum van het etiket staan bij de ontvangst met de naam van de teller', () => {
        expect(partij({ lot: 'L-TEST-7', datum: '2027-06-30' }, 'Jan')).toEqual({ lot: 'L-TEST-7', datum: '2027-06-30', teller: 'Jan' });
    });
    it('ONTV-04 faalt: geen datum op het etiket = leeg veld met de reden "staat er niet op"', () => {
        expect(partij('staat er niet op', 'Jan')).toEqual({ lot: null, datum: null, teller: 'Jan', reden: 'staat er niet op' });
    });
});

describe('ONTV-05 Schadecontroleur', () => {
    it('ONTV-05 slaagt: 2 kapotte flessen met foto = 46 heel, 2 kapot, 0 niet geleverd (T06)', () => {
        expect(schade({ aanwezig: 48, kapot: 2, geweigerd: 0, foto: true, verwacht: 48 })).toEqual({ heel: 46, kapot: 2, geweigerd: 0, nietGeleverd: 0 });
    });
    it('ONTV-05 faalt: kapot zonder foto kan niet worden opgeslagen', () => {
        expect(schade({ aanwezig: 48, kapot: 2, geweigerd: 0, foto: false, verwacht: 48 })).toHaveProperty('fout');
    });
});

describe('ONTV-06 Ontvangstvergelijker', () => {
    it('ONTV-06 slaagt: 48 verwacht en 46 heel = voorstel 46 en 2 open, één tik voor Mathijs (T05)', () => {
        expect(vergelijkOntvangst({ tellingId: 'T-1', verwacht: 48, heel: 46 }, new Set())).toMatchObject({ boek: 46, open: 2, naarMathijs: true, extra: 46 });
    });
    it('ONTV-06 faalt: dezelfde telling opnieuw = extra aantal 0', () => {
        const gedaan = new Set<string>();
        vergelijkOntvangst({ tellingId: 'T-1', verwacht: 48, heel: 46 }, gedaan);
        expect(vergelijkOntvangst({ tellingId: 'T-1', verwacht: 48, heel: 46 }, gedaan).extra).toBe(0);
    });
});

describe('ONTV-51 Barcode koppelen bij de scan', () => {
    it('ONTV-51 slaagt: eerste scan + tik van Mathijs = barcode gekoppeld', () => {
        const b = koppelBarcode({ code: '8719999990009', bron: 'scan', variantId: 'v9', bekend: new Map() });
        expect(b.soort).toBe('tik_mathijs');
        expect(koppelBarcode({ code: '8719999990009', bron: 'scan', variantId: 'v9', bekend: new Map(), tikMathijs: true }).soort).toBe('gekoppeld');
    });
    it('ONTV-51 faalt: een barcode die alleen op de factuur staat = barcodevak blijft leeg (N11)', () => {
        expect(koppelBarcode({ code: '8719999999999', bron: 'factuur', variantId: 'v1', bekend: new Map() }).soort).toBe('leeg');
    });
});

describe('VERSCHIL-01 Verschilberekenaar', () => {
    it('VERSCHIL-01 slaagt: 46 heel, 0 kapot van 48 = 2 niet geleverd, 0 afgekeurd', () => {
        expect(verschil({ verwacht: 48, aanwezig: 46, kapot: 0 })).toMatchObject({ nietGeleverd: 2, afgekeurd: 0 });
    });
    it('VERSCHIL-01 faalt: 48 aanwezig waarvan 2 kapot = 0 niet geleverd, 2 afgekeurd', () => {
        expect(verschil({ verwacht: 48, aanwezig: 48, kapot: 2 })).toMatchObject({ nietGeleverd: 0, afgekeurd: 2 });
    });
});

describe('VERSCHIL-02 Herteller', () => {
    it('VERSCHIL-02 slaagt: twee gelijke tellingen van 46 = het verschil van 2 staat vast', () => {
        expect(hertelling([{ aantal: 46, door: 'Jan' }, { aantal: 46, door: 'Jan' }], 48)).toEqual({ vast: 46, verschil: 2 });
    });
    it('VERSCHIL-02 faalt: tellingen van 46 en 47 = geen voorstel, een derde telling door een ander', () => {
        expect(hertelling([{ aantal: 46, door: 'Jan' }, { aantal: 47, door: 'Jan' }], 48)).toEqual({ derdeTelling: true, nietDoor: ['Jan'] });
    });
});

describe('Plafond (besluit Mathijs 21-12-2026)', () => {
    it('factuur gaat voor, anders pakbon, anders bestelling', () => {
        expect(kiesPlafond({ factuur: 48, pakbon: 50, bestelling: 60 })).toEqual({ aantal: 48, bron: 'factuur' });
        expect(kiesPlafond({ pakbon: 50, bestelling: 60 })).toEqual({ aantal: 50, bron: 'pakbon' });
        expect(kiesPlafond({ bestelling: 60 })).toEqual({ aantal: 60, bron: 'bestelling' });
    });
    it('geen bron = één tik van Mathijs', () => {
        expect(kiesPlafond({})).toHaveProperty('vraag');
        expect(kiesPlafond({ tikMathijs: 24 })).toEqual({ aantal: 24, bron: 'mathijs' });
    });
    it('de factuur komt later: verschil wordt gemeld, gelijk = geen melding', () => {
        expect(vergelijkAchteraf([{ product: 'Blond', aantal: 46 }], [{ product: 'Blond', aantal: 48 }])).toEqual([{ product: 'Blond', geboekt: 46, gefactureerd: 48, verschil: 2 }]);
        expect(vergelijkAchteraf([{ product: 'Blond', aantal: 48 }], [{ product: 'Blond', aantal: 48 }])).toEqual([]);
    });
});
