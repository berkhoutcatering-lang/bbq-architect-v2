/** De kaart "Naar het schap" zoals Mathijs hem ziet, met verzonnen leveringen en de echte regels. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AL_JA, OP, SCHAP, stukkenVan, VEL } from '@/app/e2e-test/besluiten/schap';
import type { Schapregel } from '@/lib/kantoor/dossier/schap';
import Besluiten, { type Acties } from './Besluiten';
import type { DossierBesluiten, Lijst } from './laad';
import { Klaar, Schap, type Schapdeel } from './Schap';
import { leesTikken, leesVak, losseWaarschuwing, openPerVak, type Tikken } from './schapvelden';

const tekst = (h: string) => h.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|').replace(/\u00a0/g, ' ');
const scherm = (o: Partial<Lijst>) => tekst(renderToStaticMarkup(createElement(Besluiten, { lijst: { kaarten: [], besluiten: [], leveranciers: [], echt: true, ...o }, acties: {} as Acties })));
const kaart = (x: Schapdeel['x'], o: Partial<Schapdeel> & { inLevering?: boolean } = {}) => tekst(renderToStaticMarkup(createElement(Schap, { x, bezig: false, acties: {} as never, tikken: {}, zetTikken: () => {}, kijk: null, doe: () => {}, net: false, ...o })));

describe('de kaart', () => {
    it('duurdere inkoop: oude en nieuwe prijs, marge, en één knop', () => {
        const h = kaart(SCHAP.duurder);
        for (const t of ['Testblond', '€ 4,50', 'was € 3,50', 'was € 1,60', '42%', '€ 0,15', '21%', '6,5%', '18+', 'Bierkast links', 'Geen goede foto', '|Ja, zet klaar|', '2 producten naar de kassa']) expect(h).toContain(t);
        expect(h).not.toContain('Bewaar en reken na');
    });
    it('nieuw bier waar iets mist: leeg en zichtbaar, geen ja-knop', () => {
        const h = kaart(SCHAP.mist);
        for (const t of ['Dit mist nog', 'het statiegeld en de plek in de winkel', 'Barcode: nog niet gescand. Dat kan bij Uitpakken, en na het boeken bij Winkel', 'Alcoholpercentage: onbekend', '|Statiegeld per stuk|', '|Plek in de winkel|', 'Vul eerst in wat er mist.']) expect(h).toContain(t);
        expect(h).not.toContain('Ja, zet klaar');
    });
    it('vulde hij het net in, dan mag hij ja zeggen', () => {
        expect(kaart(SCHAP.mist, { tikken: { 1: { statiegeld_cents: '0' } } })).toContain('|Ja, zet klaar|');
    });
    it('een deel kan mee: de rest blijft wachten', () => expect(kaart(SCHAP.deels)).toContain('1 product naar de kassa, 1 blijft wachten'));
    it('waarschuwing: staat bij het product, één keer, met de weg naar Uitpakken', () => {
        const h = kaart(SCHAP.waarschuwing);
        expect(h.match(/Er is al een product met deze naam/gi)).toHaveLength(1);
        expect(h).toContain('Naar Uitpakken');
    });
    it('na de vraag om nog eens te kijken: de uitleg bovenaan en een andere knop', () => {
        const h = kaart(SCHAP.waarschuwing, { kijk: 'Let op. Klopt het zo?' });
        expect(h.indexOf('Let op. Klopt het zo?')).toBeLessThan(h.indexOf('Testsaison'));
        expect(h).toContain('Ja, het klopt zo. Zet klaar');
    });
    it('op gewicht: oud en nieuw zijn te zien, er valt niets te kiezen, en Gezien is genoeg', () => {
        const h = kaart(SCHAP.gewicht);
        for (const t of ['Testkaas', '€ 2,40', 'was € 1,00', 'per 100 gram', 'kijk bij Winkel of € 2,50', 'Pas de prijs aan bij Winkel', '|Gezien|']) expect(h).toContain(t);
        expect(h).not.toMatch(/Ja, zet klaar|Vul eerst in|Niet naar het schap|Dit mist nog|Aanpassen/);
    });
    it('staat hij ook op de site, dan zegt de kaart dat de prijs daar ook verandert', () => {
        const h = kaart(SCHAP.site);
        expect(h).toMatch(/staat ook op de site: daar wordt het ook € 4,50 \(nu € 3,50\)/i);
        expect(h).toContain('Op de site verandert de prijs ook.'); expect(h).not.toContain('Op de site gaat niets live');
        expect(kaart(SCHAP.duurder)).toContain('Op de site gaat niets live');
    });
    it('al geboekt en toch een ander product: hij leest wat hij dan doet', () => {
        const zin = 'Is het toch een ander product, of staat het er al?';
        expect(kaart({ ...SCHAP.waarschuwing, geboekt: true })).toContain(zin); expect(kaart(SCHAP.waarschuwing)).not.toContain(zin); expect(kaart(SCHAP.duurder)).not.toContain(zin);
    });
    it('na het boeken alleen nog meekijken: hij moet het zelf doen en kan de kaart sluiten', () => {
        const h = kaart(AL_JA.nooit);
        expect(h).toContain('Pas ze zelf aan bij Winkel'); expect(h).toContain('|Sluit deze kaart|'); expect(h).not.toMatch(/alleen mee|Toch aanpassen/);
        expect(kaart({ ...AL_JA.nooit, boektZelf: true })).not.toContain('Sluit deze kaart');
    });
    it('al ja gezegd: geen vakken; tot het boeken kan hij er nog op terugkomen', () => {
        const h = kaart(AL_JA.goedgekeurd);
        expect(h).toContain('zodra de levering geboekt is'); expect(h).not.toMatch(/Ja, zet klaar|Aanpassen|Niet naar het schap|Sluit/); expect(h).toContain('|Toch aanpassen|');
        expect(kaart({ ...AL_JA.goedgekeurd, geboekt: true })).not.toContain('Toch aanpassen');
        const meekijken = kaart({ ...AL_JA.goedgekeurd, boektZelf: false });
        expect(meekijken).toContain('er gaat niets naar de kassa'); expect(meekijken).toContain('|Sluit deze kaart|');
    });
    it('wat bleef liggen: met de reden, zonder ja, en wat er al klaarstaat', () => {
        const h = kaart(AL_JA.wacht);
        for (const t of ['Dit bleef liggen.', 'Testaugurken', 'de prijs, het statiegeld en de plek in de winkel', 'Bewaar en vraag opnieuw', 'Laat dit zo, sluit de kaart', 'Al op het schap: 1 product', 'Op de kassa gezet voor € 2,25', 'Open om te printen']) expect(h).toContain(t);
        expect(h).not.toContain('Ja, zet klaar');
    });
    it('intussen veranderd: eerst het nieuwe voorstel', () => {
        const h = kaart(AL_JA.veranderd);
        expect(h).toContain('Laat het nieuwe voorstel zien'); expect(h).not.toMatch(/Testblond|Ja, zet klaar/);
    });
    it('kijkt het kantoor alleen mee, dan belooft de kaart geen kassa', () => expect(kaart({ ...SCHAP.duurder, boektZelf: false })).toContain('er gaat niets naar de kassa'));
});

describe('op de lijst', () => {
    const verschil = (ineens: string[]): DossierBesluiten => ({ dossierId: 'd9', titel: 'Brouwerij Test, factuur VF-7', besluiten: [{ id: 'x', versie: 1, vraag: 'Eentje te weinig?', waarschuwing: null }], ineens: ineens.map((besluitId) => ({ besluitId, versie: 1 })) });
    it('verschil en schap van één levering: één kaart, één ding, één ja', () => {
        const h = scherm({ besluiten: [verschil(['x', 's-d9'])], schap: [SCHAP.d9] });
        expect(h).toContain('Er wacht 1 ding op jou.'); expect(h.match(/factuur VF-7/g)).toHaveLength(1);
        expect(h.indexOf('1. De telling')).toBeLessThan(h.indexOf('2. Naar het schap'));
        expect(h.indexOf('2. Naar het schap')).toBeLessThan(h.indexOf('Alles zoals voorgesteld (2)'));
    });
    it('mag het schap niet mee, dan is er geen knop voor alles', () => expect(scherm({ besluiten: [verschil(['x'])], schap: [SCHAP.d9] })).not.toContain('Alles zoals voorgesteld'));
    it('een vraag en wat bleef liggen tellen mee, een ja dat nog loopt niet', () => {
        const h = scherm({ schap: [SCHAP.duurder, AL_JA.goedgekeurd, AL_JA.wacht], opSchap: OP });
        expect(h).toContain('Er wachten 2 dingen op jou.'); expect(h).toContain('Naar het schap, nog niet klaar');
        expect(scherm({ schap: [AL_JA.nooit] })).toContain('Er wacht 1 ding op jou.'); expect(scherm({ schap: [AL_JA.goedgekeurd] })).toContain('Er wacht niets op jou.'); expect(h).toContain('Brouwerij Test, factuur VF-20');
    });
});

it('wat er klaarligt: geen knop zonder bestand', () => {
    const h = (stukken: Parameters<typeof Klaar>[0]['stukken']) => tekst(renderToStaticMarkup(createElement(Klaar, { stukken })));
    expect(h([...stukkenVan('p', 'Testblond'), VEL(1)])).toMatch(/Open om te printen.*Testblond.*1 nog open.*Kassa.*Bekijk het kaartje.*conceptpagina staat klaar bij Webshop, nog niet live.*Naar Webshop.*Nog geen goedgekeurde foto/);
    expect(h(stukkenVan('p', 'Testblond').map((x) => ({ ...x, link: null, voorbeeld: false })))).not.toMatch(/Bekijk|conceptpagina/);
});

describe('wat er naar de server gaat', () => {
    const [r] = SCHAP.duurder.voorstel.regels;
    const lees = (w: Tikken[number], o: Partial<Schapregel> = {}) => leesTikken([{ ...r, ...o }], { 1: w });
    it('alleen wat echt anders is', () => {
        expect(lees({}).wijzigingen).toEqual([]);
        expect(lees({ prijs_cents: '4,50', btw_pct: '21', alcohol_pct: '6,5' }).wijzigingen).toEqual([]);
        expect(lees({ prijs_cents: '3,95', statiegeld_cents: '0' })).toEqual({ wijzigingen: [{ regel: 1, prijs_cents: 395, statiegeld_cents: 0 }], fout: false, eerstNarekenen: false });
    });
    it('leeg is nooit nul: het haalt alleen zijn eigen keuze weg, en dan eerst narekenen', () => {
        expect(lees({ prijs_cents: '', alcohol_pct: ' ' }).wijzigingen).toEqual([]);
        expect(lees({ prijs_cents: '' }, { zelf: { prijs_cents: 450 } })).toEqual({ wijzigingen: [{ regel: 1, prijs_cents: null }], fout: false, eerstNarekenen: true });
    });
    it('komt er door zijn btw een prijs bij, dan ziet hij die eerst', () => {
        expect(lees({ btw_pct: '9' }, { prijs_cents: null }).eerstNarekenen).toBe(true);
        expect(lees({ btw_pct: '9', prijs_cents: '2,00' }, { prijs_cents: null }).eerstNarekenen).toBe(false);
    });
    it.each([['prijs_cents', 'abc'], ['prijs_cents', '0'], ['prijs_cents', '-1'], ['alcohol_pct', '100'], ['btw_pct', '6']] as const)('%s "%s" kan niet', (vak, t) => {
        expect(leesVak(vak, t)).toBeUndefined(); expect(lees({ [vak]: t }).fout).toBe(true);
    });
});

it('hetzelfde lege vak bij veel producten is één regel', () => {
    const [r] = SCHAP.duurder.voorstel.regels, met = (naam: string, open: string[]) => ({ ...r, naam, open });
    expect(openPerVak([met('A', ['foto']), met('B', ['foto']), met('C', ['foto', 'iets']), met('D', ['foto']), met('E', [])], () => 'iets nieuws')).toEqual([{ vak: 'foto', wat: 'Geen goede foto', namen: '4 producten' }, { vak: 'iets', wat: 'Nog open: iets nieuws', namen: 'C' }]);
});
it('een waarschuwing die niet bij een product staat, blijft over', () => {
    expect(losseWaarschuwing('Er is iets veranderd na je ja. A: bij € 1,00 verdien je er niets aan.', [{ naam: 'A', let_op: ['Bij € 1,00 verdien je er niets aan.'] }])).toBe('Er is iets veranderd na je ja.');
    expect(losseWaarschuwing(null, [])).toBeNull();
});
