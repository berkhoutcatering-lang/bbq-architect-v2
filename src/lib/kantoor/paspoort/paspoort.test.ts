import { describe, expect, it } from 'vitest';
import {
    ALLEEN_JIJ, geldigeBron, keurGoed, leegPaspoort, magAgentSchrijven, naarWinkel, PaspoortFout, productVolledig, PRODUCT_VAKJES, tel, VAKJE_KEYS, zetVakje,
} from './vakjes';
import {
    cijferKanNiet, eigenVlees, keurCijfer, keurCombinatie, keurFeiten, keurSmaak, smaakKanNiet, tekstFouten, zelfdeSite,
    type CijferInvoer, type CombinatieInvoer, type FeitenInvoer, type SmaakInvoer,
} from './agents';
import { beginVakjes, pasToe, siteUitPaspoorten, splitsNaam } from './server';
import { verzamelGezien } from './claude';

const BRON = { url: 'https://www.outerrange.com/beer/in-the-steep', titel: 'In The Steep · Outer Range' };

describe('paspoort: vakjes', () => {
    it('nieuw paspoort: elk vakje leeg, geen Untappd-vakje', () => {
        const p = leegPaspoort();
        expect(Object.values(p).every((v) => v.status === 'leeg')).toBe(true);
        expect(VAKJE_KEYS.some((k) => /untappd/i.test(k))).toBe(false);
        expect(tel(p).leeg).toBe(VAKJE_KEYS.length);
    });

    it('allergenen, barcode, cijfer en proefnotitie: AI en code kunnen er niets in zetten', () => {
        for (const k of ALLEEN_JIJ) {
            expect(() => zetVakje(leegPaspoort(), k, { status: 'concept', waarde: 'x', door: 'claude' })).toThrow(PaspoortFout);
            expect(() => zetVakje(leegPaspoort(), k, { status: 'concept', waarde: 'x', door: 'code' })).toThrow(PaspoortFout);
        }
        expect(zetVakje(leegPaspoort(), 'allergenen', { status: 'klaar', waarde: ['gerst'], door: 'jij' }).allergenen.status).toBe('klaar');
        expect(ALLEEN_JIJ).toEqual(expect.arrayContaining(['allergenen', 'barcode', 'hb_cijfer', 'proefnotitie']));
    });

    it('alleen jij zet iets op klaar', () => {
        expect(() => zetVakje(leegPaspoort(), 'alcohol', { status: 'klaar', waarde: 6.5, door: 'claude' })).toThrow(/alleen jij/);
        const v = zetVakje(leegPaspoort(), 'alcohol', { status: 'concept', waarde: 6.5, door: 'claude', bron: BRON });
        expect(keurGoed(v, 'alcohol').alcohol).toMatchObject({ status: 'klaar', waarde: 6.5, bron: BRON, goedgekeurdDoor: 'jij' });
        expect(() => keurGoed(leegPaspoort(), 'alcohol')).toThrow(/leeg/);
    });

    it('geen waarde = leeg, nooit een gok', () => {
        expect(() => zetVakje(leegPaspoort(), 'stijl', { status: 'concept', waarde: '', door: 'claude' })).toThrow(/leeg/);
    });

    it('Untappd telt nooit als bron', () => {
        expect(geldigeBron({ url: 'https://untappd.com/b/x/1', titel: 'x' })).toBe(false);
        expect(geldigeBron({ url: 'https://www.untappd.com/b/x/1', titel: 'x' })).toBe(false);
        expect(() => zetVakje(leegPaspoort(), 'stijl', { status: 'concept', waarde: 'saison', door: 'claude', bron: { url: 'https://untappd.com/b', titel: 'u' } })).toThrow(/bron/);
        expect(geldigeBron(BRON)).toBe(true);
    });

    it('een agent overschrijft nooit wat jij klaar zette', () => {
        let v = zetVakje(leegPaspoort(), 'alcohol', { status: 'concept', waarde: 6.5, door: 'claude', bron: BRON });
        v = keurGoed(v, 'alcohol');
        expect(magAgentSchrijven(v, 'alcohol')).toBe(false);
        const { vakjes, overgeslagen } = pasToe(v, { alcohol: { status: 'concept', waarde: 7, bron: BRON }, stijl: { status: 'concept', waarde: 'IPA', bron: BRON } });
        expect(vakjes.alcohol.waarde).toBe(6.5);
        expect(vakjes.stijl.status).toBe('concept');
        expect(overgeslagen).toEqual(['alcohol']);
    });

    it('volledig = alle vakjes van Product en jou klaar', () => {
        let v = leegPaspoort();
        expect(productVolledig(v)).toBe(false);
        for (const k of PRODUCT_VAKJES) v = zetVakje(v, k, { status: 'klaar', waarde: k === 'allergenen' ? [] : 'x', door: 'jij' });
        expect(productVolledig(v)).toBe(true);
    });

    it('naar de winkel: alleen klare vakjes, alleen wat anders is', () => {
        let v = leegPaspoort();
        v = zetVakje(v, 'alcohol', { status: 'concept', waarde: 6.5, door: 'claude', bron: BRON });
        v = zetVakje(v, 'stijl', { status: 'concept', waarde: 'saison', door: 'claude', bron: BRON });
        v = keurGoed(v, 'stijl');
        v = zetVakje(v, 'allergenen', { status: 'klaar', waarde: ['gerst'], door: 'jij' });
        const rij = { alcohol_pct: null, lekker_bij: null, kenmerken: { stijl: 'saison', verpakking: { soort: 'blik', cl: 44 } }, allergenen: null };
        const { update, wijzigingen } = naarWinkel(v, rij);
        expect(update).toEqual({ allergenen: ['gerst'] });
        expect(wijzigingen.map((w) => w.veld)).toEqual(['allergenen']);
    });
});

describe('Feitenzoeker', () => {
    const invoer: FeitenInvoer = { naam: 'In The Steep DDH Strata', brouwerij: 'Outer Range', hint: { alcohol: 6.5, stijl: 'IPA', cl: 44, bron: 'factuur' } };
    const gezien = [
        BRON,
        { url: 'https://www.outerrange.com/', titel: 'Outer Range' },
        { url: 'https://elingscraftbeer.shop/products/in-the-steep', titel: 'Elings' },
    ];
    const goed = {
        brouwer_site: 'https://www.outerrange.com/',
        alcohol: { waarde: 6.5, bron_url: BRON.url },
        stijl: { waarde: 'Hazy IPA', bron_url: BRON.url },
        inhoud_cl: { waarde: [44], bron_url: BRON.url },
        brouwer_smaak: { tekst: 'Zacht, sappig, tropisch fruit.', bron_url: BRON.url },
        twijfel: [],
    };

    it('alles van de brouwer: drie concepten met bron, plus de smaak voor de Smaakschrijver', () => {
        const u = keurFeiten(goed, invoer, gezien);
        expect(u.alcohol).toMatchObject({ status: 'concept', waarde: 6.5, bron: BRON });
        expect(u.stijl).toMatchObject({ status: 'concept', waarde: 'hazy IPA' });
        expect(u.inhoud_cl).toMatchObject({ status: 'concept', waarde: 44 });
        expect(u.stijl.extra).toMatchObject({ brouwer_smaak: 'Zacht, sappig, tropisch fruit.' });
    });

    it('bron van een winkel telt niet: leeg', () => {
        const u = keurFeiten({ ...goed, alcohol: { waarde: 6.5, bron_url: 'https://elingscraftbeer.shop/products/in-the-steep' } }, invoer, gezien);
        expect(u.alcohol).toMatchObject({ status: 'leeg', melding: 'bron is niet van de brouwer' });
    });

    it('een verzonnen link (niet uit de zoektocht) telt niet', () => {
        const u = keurFeiten({ ...goed, alcohol: { waarde: 6.5, bron_url: 'https://www.outerrange.com/verzonnen' } }, invoer, gezien);
        expect(u.alcohol.status).toBe('leeg');
    });

    it('brouwer en factuur zeggen iets anders: leeg, jij kijkt op het etiket', () => {
        const u = keurFeiten({ ...goed, alcohol: { waarde: 7.2, bron_url: BRON.url } }, invoer, gezien);
        expect(u.alcohol.status).toBe('leeg');
        expect(u.alcohol.melding).toMatch(/7,2%.*6,5%/);
    });

    it('maat niet bij de brouwer: leeg; brouwer kent maar één maat en geen hint: die maat', () => {
        expect(keurFeiten({ ...goed, inhoud_cl: { waarde: [33], bron_url: BRON.url } }, invoer, gezien).inhoud_cl.status).toBe('leeg');
        const zonderHint = { ...invoer, hint: {} };
        expect(keurFeiten({ ...goed, inhoud_cl: { waarde: [33], bron_url: BRON.url } }, zonderHint, gezien).inhoud_cl).toMatchObject({ status: 'concept', waarde: 33 });
        expect(keurFeiten({ ...goed, inhoud_cl: { waarde: [33, 44], bron_url: BRON.url } }, zonderHint, gezien).inhoud_cl.status).toBe('leeg');
    });

    it('niets gevonden: alles leeg met melding', () => {
        const u = keurFeiten({ brouwer_site: null, alcohol: null, stijl: null, inhoud_cl: null }, invoer, gezien);
        expect([u.alcohol.status, u.stijl.status, u.inhoud_cl.status]).toEqual(['leeg', 'leeg', 'leeg']);
        expect(keurFeiten('rommel', invoer, gezien).alcohol.status).toBe('leeg');
    });

    it('boven 15%: wel het feit, met een melding', () => {
        const u = keurFeiten({ ...goed, alcohol: { waarde: 16, bron_url: BRON.url } }, { ...invoer, hint: {} }, gezien);
        expect(u.alcohol).toMatchObject({ status: 'concept', waarde: 16, melding: expect.stringMatching(/15%/) });
    });

    it('zelfde site: subdomein telt mee', () => {
        expect(zelfdeSite('https://shop.outerrange.com/x', 'https://www.outerrange.com')).toBe(true);
        expect(zelfdeSite('https://outerrange.com.nep.nl/', 'https://outerrange.com')).toBe(false);
    });
});

describe('Smaakschrijver', () => {
    const invoer: SmaakInvoer = { naam: 'X', stijl: 'saison', alcohol: 6.5, brouwerSmaak: 'Droog, kruidig, citrus.', brouwerBron: BRON, proefnotitie: null };
    it('zonder brouwer en zonder proefnotitie: niet draaien', () => {
        expect(smaakKanNiet({ ...invoer, brouwerSmaak: null })).toMatch(/proef/);
        expect(smaakKanNiet(invoer)).toBeNull();
    });
    it('goede stippen en tekst: concept met bron', () => {
        const u = keurSmaak({ palet: { bitter: 3, zoet: 1, moutig: 2, fruitig: 4, zuur: 2, body: 2 }, tekst: 'Goudgeel en fris. Droog met wat peper en citroen. De afdronk is kort en kurkdroog.' }, invoer);
        expect(u.smaakprofiel).toMatchObject({ status: 'concept', bron: BRON });
        expect(u.smaaktekst.status).toBe('concept');
    });
    it('stip 6 of een verboden woord: leeg', () => {
        const u = keurSmaak({ palet: { bitter: 6, zoet: 1, moutig: 2, fruitig: 4, zuur: 2, body: 2 }, tekst: 'Een heerlijk fris bier met veel citrus en een droge afdronk erachteraan.' }, invoer);
        expect(u.smaakprofiel.status).toBe('leeg');
        expect(u.smaaktekst).toMatchObject({ status: 'leeg', melding: expect.stringMatching(/heerlijk/) });
    });
    it('tekstFouten: hele woorden en uitroeptekens', () => {
        expect(tekstFouten('Lekker!')).toEqual(['uitroepteken']);
        expect(tekstFouten('delicaat bier')).toEqual([]);
        expect(tekstFouten('uit de  buurt')).toEqual(['uit de buurt']);
    });
});

describe('Combinatiemaker', () => {
    const vlees = eigenVlees([
        { id: 'a', naam: 'Droge worst met BBQ-kruiden', type: 'worst' },
        { id: 'b', naam: 'Droge worst, hapje (plank)', type: 'worst' },
        { id: 'c', naam: 'Opa\'s droge worst, 3 stuks', type: 'worst' },
        { id: 'd', naam: 'Picanha', type: 'vleeswaar' },
        { id: 'e', naam: 'Oude kaas', type: 'kaas' },
    ]);
    const invoer: CombinatieInvoer = { naam: 'X', stijl: 'saison', palet: { bitter: 3 }, smaaktekst: 't', vlees };
    it('eigen vlees: zonder plank, hapjes, stukspakken en kaas', () => {
        expect(vlees.map((v) => v.id)).toEqual(['a', 'd']);
    });
    it('alleen vlees uit de lijst', () => {
        expect(keurCombinatie({ product_id: 'zz', tekst: 'Lekker bij de picanha', reden: 'r' }, invoer).combinatie.status).toBe('leeg');
        expect(keurCombinatie({ product_id: 'd', tekst: 'Lekker bij de picanha van de grill', reden: 'Vet en rook tegen de bittere afdronk.' }, invoer).combinatie)
            .toMatchObject({ status: 'concept', waarde: { product_id: 'd', product_naam: 'Picanha' } });
    });
});

describe('Cijfervoorsteller', () => {
    const invoer: CijferInvoer = { naam: 'X', stijl: null, palet: null, smaaktekst: null, proefnotitie: null, verkoopprijsCents: 450, verkocht28d: 3, andereCijfers: [] };
    it('zonder proefnotitie geen voorstel', () => {
        expect(cijferKanNiet(invoer)).toMatch(/proef/);
        expect(cijferKanNiet({ ...invoer, proefnotitie: 'top' })).toBeNull();
    });
    it('cijfer 1-10 met één decimaal, nooit met een Untappd-reden', () => {
        expect(keurCijfer({ cijfer: 8.46, reden: 'Past goed bij de brisket en loopt al.' }).cijfervoorstel).toMatchObject({ status: 'concept', waarde: { cijfer: 8.5 } });
        expect(keurCijfer({ cijfer: 11, reden: 'Te hoog cijfer hier.' }).cijfervoorstel.status).toBe('leeg');
        expect(keurCijfer({ cijfer: 8, reden: 'Op Untappd scoort hij hoog.' }).cijfervoorstel.status).toBe('leeg');
    });
});

describe('server: zuivere delen', () => {
    it('naam splitsen op de punt', () => {
        expect(splitsNaam({ naam: 'Berghoeve · Woeste Groond', kenmerken: {} })).toEqual({ brouwerij: 'Berghoeve', naam: 'Woeste Groond' });
        expect(splitsNaam({ naam: 'Vrolijcke Joncker Gulle Joncker', kenmerken: {} })).toEqual({ brouwerij: null, naam: 'Vrolijcke Joncker Gulle Joncker' });
    });
    it('begin: naam en brouwerij van code; bestaande allergenen alleen als concept van jou', () => {
        const v = beginVakjes({ id: '1', naam: 'Berghoeve · Woeste Groond', type: 'bier', kenmerken: { verpakking: { soort: 'fles', cl: 33 } }, alcohol_pct: null, lekker_bij: null, allergenen: ['gerst'], winkelprijs_incl_cents: null, inkoop_excl_cents: null });
        expect(v.brouwerij).toMatchObject({ status: 'concept', waarde: 'Berghoeve', door: 'code' });
        expect(v.verpakking).toMatchObject({ status: 'concept', waarde: 'fles' });
        expect(v.allergenen).toMatchObject({ status: 'concept', door: 'jij' });
        expect(v.alcohol.status).toBe('leeg');
    });
    it('bekende site van een brouwer: uit een eerdere bron, alleen bij dezelfde brouwerij', () => {
        let v = zetVakje(leegPaspoort(), 'brouwerij', { status: 'concept', waarde: 'Berghoeve', door: 'code' });
        v = zetVakje(v, 'alcohol', { status: 'concept', waarde: 7, door: 'claude', bron: { url: 'https://www.berghoevebrouwerij.nl/product/woeste-groond/', titel: 'W' } });
        expect(siteUitPaspoorten([{ vakjes: v }], 'berghoeve')).toBe('https://www.berghoevebrouwerij.nl');
        expect(siteUitPaspoorten([{ vakjes: v }], 'De Kwint')).toBeNull();
    });
    it('gezien: zoekresultaten, gelezen pagina en citaten; nooit Untappd', () => {
        const g = verzamelGezien([
            { type: 'web_search_tool_result', content: [{ url: 'https://a.nl/', title: 'A' }, { url: 'https://untappd.com/b/1', title: 'U' }] },
            { type: 'web_fetch_tool_result', content: { url: 'https://a.nl/bier', content: { title: 'Bier' } } },
            { type: 'text', citations: [{ url: 'https://a.nl/bier', title: 'Bier' }] },
        ]);
        expect(g.map((b) => b.url)).toEqual(['https://a.nl/', 'https://a.nl/bier']);
    });
});
