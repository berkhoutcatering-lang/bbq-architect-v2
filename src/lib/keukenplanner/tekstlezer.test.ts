import { describe, expect, it } from 'vitest';
import { bewerkingVan, leesStappen, leesTemperatuur, leesTijd, stappenVoorstel } from './tekstlezer';
import { minutenZin } from './duur';
import { stappenUitTekst } from './stappenUitTekst';

/* Alle recepten hieronder zijn verzonnen. */

describe('stappenUitTekst', () => {
    it('ziet "10-12 uur" vooraan niet aan voor een nummer', () => {
        expect(stappenUitTekst('10-12 uur roken op 110 graden\n2 - 3 uur rusten\n1. 200 g ui snijden')).toEqual(['10-12 uur roken op 110 graden', '2 - 3 uur rusten', '200 g ui snijden']);
        expect(stappenUitTekst('1.5 liter water koken\n2) Zout erbij')).toEqual(['1.5 liter water koken', 'Zout erbij']);
    });
    it('breekt een zin niet af op "ca." of "min." en laat geen los nummer achter', () => {
        expect(stappenUitTekst('Bak ca. 20 minuten. Laat min. 5 minuten rusten.')).toEqual(['Bak ca. 20 minuten.', 'Laat min. 5 minuten rusten.']);
        expect(stappenUitTekst('1. Snijd de ui. 2. Meng alles.')).toEqual(['Snijd de ui.', 'Meng alles.']);
    });
});

describe('leesTijd', () => {
    it('leest een tijd die maar één ding kan betekenen', () => {
        expect(leesTijd('Roken, 8 uur').min).toBe(480);
        expect(leesTijd('Laat 45 minuten rusten').min).toBe(45);
        expect(leesTijd('ca. 20 min. sudderen').min).toBe(20);
        expect(leesTijd('1,5 uur stoven').min).toBe(90);
        expect(leesTijd('3 dagen pekelen').min).toBe(4320);
    });
    it.each([['Rook 3 uur op 110 graden', 180], ['Kook 200 g rijst 12 minuten', 12], ['Bak het brood in 30 minuten gaar', 30], ['Laat daarna nog 10 minuten rusten', 10], ['Duur: 45 minuten snijden', 45], ['Oven 180 graden, bak 30 minuten', 30], ['Laat 2 uur afgedekt staan', 120]])('leest gewoon door: %s', (zin, min) => expect(leesTijd(zin)).toEqual({ min, let: null }));
    it.each([
        ['van-tot', 'Rook 2 tot 3 uur'], ['van-tot met streep', '10-12 uur roken'], ['van-tot met eenheid', '2 uur tot 3 uur garen'], ['à', '5 à 6 uur roken'],
        ['twee tijden', 'Rook 4 uur en laat 1 uur rusten'], ['uur en minuten', '1 uur en 30 minuten garen'], ['herhaling', 'Spuit elke 30 minuten nat'], ['herhaling in woorden', 'Draai om het half uur en elk uur'],
        ['woorden', 'Marineer een nacht'], ['half uur', 'Laat een half uur rusten'], ['anderhalf naast een getal', 'Rook 3 uur en dan anderhalf uur ingepakt'],
        ['klok', 'Om 8 uur aanzetten'], ['klok met minuten', 'Aansteken 16.30 uur'], ['grens', 'Binnen 2 uur terugkoelen'], ['minstens', 'Minimaal 4 uur marineren'], ['min.', 'min. 4 uur marineren'], ['tot', 'Marineer tot 4 uur'],
        ['na', 'Na 20 minuten omdraaien'], ['per kant', 'Gril 3 minuten per kant'], ['beide kanten', 'Bak aan beide kanten 3 minuten'], ['per kilo', 'Rook 90 minuten per kilo'], ['maal', 'Grill 2 x 5 minuten'],
        ['vooraf', '30 minuten vooraf uit de koeling'], ['houdbaarheid', '3 dagen houdbaar in de koeling'], ['bewaren', 'Bewaar 2 dagen gekoeld'],
        ['bewaartijd', 'Bewaartijd 3 dagen koelen'], ['THT', 'Koelen: 3 dagen THT'], ['vacuüm', 'Vacuüm 5 dagen in de koelkast'], ['voor het uitserveren', 'Rook 6 uur voor het uitserveren'], ['voor het feest', 'Begin 6 uur voor het feest met roken'],
        ['voordat', 'Haal het vlees 1 uur voordat je gaat roken uit de koeling'], ['voordat bij dezelfde bewerking', 'Marineer het vlees 1 uur voordat je het rookt'], ['na het snijden', 'Serveer 30 minuten na het snijden'], ['klok zonder om', 'Start 8 uur met roken'],
        ['uur en los getal', 'Kook 1 uur 30'], ['plus', 'Kook 5+5 minuten'], ['tweemaal', 'Kook tweemaal 10 minuten'], ['herhaal', 'Kook 10 minuten en herhaal dit 3 keer'], ['nog eens', 'Kook 10 minuten, draai om en kook nog eens'], ['om en om', 'Bak ze 3 minuten om en om'], ['de eerste', 'Kook 1e 10 minuten op hoog'],
        ['per stuk', 'Rook 4 uur per brisket'], ['per pond', 'Rook 1 uur per pond'], ['schuine streep', 'Rook 1 uur/kg'], ['van-tot in woorden', 'Marineer twee à 3 uur'], ['ander getal', 'Snijd in 3 stukken en bak 10 minuten'],
        ['of tot de kern', 'Rook 3 uur of tot de kern 88 is'], ['langer', 'Bak 5 minuten langer als het nodig is'], ['extra', 'Bak nog 5 minuten extra'], ['één week', 'Marineer 1 week'], ['uurtjes', 'Rook 3 uurtjes'], ['kort geschreven', 'Bak 1u30'], ['kort in minuten', 'Bak 90m'], ['woord dat we niet kennen', 'Rook 3 uur volgens schema'],
        ['nooit', 'Kook nooit 10 minuten'], ['kleiner dan', 'Rook < 3 uur'], ['komma als klok', 'Kook 1,30 uur'], ['verpakking', 'Kook de pasta 2 minuten onder de aangegeven tijd'],
    ])('laat leeg bij twijfel: %s', (_soort, zin) => {
        const t = leesTijd(zin);
        expect(t.min).toBeNull();
        expect(t.let).toBeTruthy();
    });
    it('zonder tijd geen getal en geen opmerking', () => expect(leesTijd('Snijd de ui fijn')).toEqual({ min: null, let: null }));
});

describe('leesTemperatuur', () => {
    it.each([['Roken op 110 °C', 110], ['Oven op 180 graden', 180], ['Oven op 180°', 180], ['Frituur op 175°C', 175], ['Rook 3 uur op 110 graden', 110], ['Rook bij 110°C tot het vlees 92 is', 110], ['Oven 180 graden, bak 30 minuten', 180], ['Vet op 180 graden', 180], ['Verwarm de oven voor op ca. 200 graden', 200], ['BBQ: 120 °C', 120]])('%s', (zin, uit) => expect(leesTemperatuur(zin)).toBe(uit));
    it.each(['Rook op 110 °C tot 88 °C', 'Rook 110-120 graden', 'Tussen 110 en 120 graden', 'Tot kern 88 °C', 'Kerntemperatuur 63 graden', 'Rook tot 88 graden', 'Boven 63 graden houden', 'Terugkoelen naar 4 graden', 'Snijd 200 g ui',
        'Eraf bij 92 graden', 'Haal eraf op 92°C', 'Haal van de smoker bij 92 graden', 'Vlees moet 74 graden zijn', 'Bereikt het vlees 74 graden, inpakken', 'Rook het vlees en pak het in bij 74 graden', 'Gaar bij 63 graden', 'Als het 88 graden is, eraf halen', 'Rook tot een temperatuur van 92 graden',
        'Terugkoelen naar 40 graden', 'Bewaar op 60 graden', 'Warmhouden op 65 graden', 'Draai het vlees 180 graden', 'Snijd onder een hoek van 45 graden', 'Zet weg op 65 graden',
        'Smoker op 225 °F, 6 uur roken', 'Smoker op 225°F', 'Rook op 225 graden Fahrenheit', 'Rook op 225 graden F', 'Rook de ham op 72 graden binnenin', 'Rook de zalm op 52 graden van binnen', 'Braad op 55 graden rosé', 'Garen op 80 graden vleestemperatuur'])('leeg bij %s', (zin) => expect(leesTemperatuur(zin)).toBeNull());
});

describe('bewerkingVan', () => {
    it.each([['Snijd de ui fijn', 'snijden'], ['Ui snipperen', 'snipperen'], ['Rook het vlees', 'roken'], ['Rook 8 uur', 'roken'], ['Laat de saus sudderen', 'sudderen'], ['Fruit snijden', 'snijden'], ['8 uur smoken', 'roken']])('%s', (zin, uit) => expect(bewerkingVan(zin)).toBe(uit));
    it.each(['Zet alles klaar', 'Snijd de ui en meng de saus', 'Voeg vloeibare rook toe', 'Grill op temperatuur brengen', 'Giet de pekel weg', 'Snijd in plakken en bak 10 minuten'])('leeg bij %s', (zin) => expect(bewerkingVan(zin)).toBeNull());
});

describe('leesStappen', () => {
    it('neemt eerst de bouwstenen en dan het stappenplan van het gerecht', () => {
        const v = leesStappen({ naam: 'Proefschotel', porties: 12, bereidingswijze: 'Wordt niet gelezen.', battlePlan: ['1. Broodje snijden', ' '], bouwstenen: [{ naam: 'Proefsaus', stappen: ['Meng alles', 'Laat 30 minuten koelen'] }, { naam: 'Zonder tekst', stappen: null }] });
        expect(v.porties).toBe(12);
        expect(v.componenten).toEqual([{ naam: 'Proefsaus' }]);
        expect(v.stappen.map((s) => [s.volgnummer, s.tekst, s.voorComponent])).toEqual([[1, 'Meng alles', 'Proefsaus'], [2, 'Laat 30 minuten koelen', 'Proefsaus'], [3, 'Broodje snijden', null]]);
        expect(v.stappen[1]).toMatchObject({ bewerking: 'koelen', passiefMin: 30, actiefMin: null });
    });
    it('leest ook een stappenplan dat als tekst bewaard is, en stappen als blokjes', () => {
        expect(leesStappen({ naam: 'P', battlePlan: '["Ui snijden","Mengen"]' }).stappen.map((s) => s.tekst)).toEqual(['Ui snijden', 'Mengen']);
        expect(leesStappen({ naam: 'P', battlePlan: [{ tekst: 'Ui snijden' }, { anders: 1 }, 7] }).stappen.map((s) => s.tekst)).toEqual(['Ui snijden']);
    });
    it('zonder bereiding geen stappen', () => expect(leesStappen({ naam: 'P', bereidingswijze: '  ', battlePlan: [], bouwstenen: [] }).stappen).toEqual([]));
});

describe('stappenVoorstel', () => {
    it('vult de kern, houdbaarheid en allergenen nooit; die blijven in de zin staan', () => {
        const [stap] = stappenVoorstel({ naam: 'P', bereidingswijze: 'Rook op 110 °C tot kern 88 °C. Bevat mosterd. 3 dagen houdbaar.' });
        expect(stap).toEqual({ nr: 1, tekst: 'Rook op 110 °C tot kern 88 °C.', bouwsteen: null, bewerking: null, actiefMin: null, passiefMin: null, tempC: null, toezicht: false, na: null, let: null });
    });
    it('de controle vult twijfel niet alsnog in', () => {
        expect(stappenVoorstel({ naam: 'P', bereidingswijze: 'Oven eerst op 180 graden, daarna 200 °C' })[0].tempC).toBeNull();
        expect(stappenVoorstel({ naam: 'P', bereidingswijze: 'Garen tot 88 °C' })[0].tempC).toBeNull();
    });
    it('zegt het als er een tijd staat waarvan niet duidelijk is of het werk of wachten is', () => {
        expect(stappenVoorstel({ naam: 'P', bereidingswijze: 'Zet 20 minuten weg' })[0]).toMatchObject({ actiefMin: null, passiefMin: null, let: 'Er staat 20 min; is dat werk of wachten?' });
    });
    it('proeven en garneren komen na de stap ervoor', () => {
        expect(stappenVoorstel({ naam: 'P', battlePlan: ['Saus mengen', 'Garneer het bord'] }).map((s) => s.na)).toEqual([null, 1]);
    });
});

/* Het "klaar als" van stap 6: tien gerechten, en elke tijd die nergens staat blijft leeg. */
describe('tien verzonnen gerechten', () => {
    const TIEN: [string, string, (number | null)[]][] = [
        ['Proefribben', '1. Vlies verwijderen\n2. Rook 3 uur op 110 graden\n3. 2 tot 3 uur ingepakt garen\n4. Aflakken', [null, 180, null, null]],
        ['Proefburger', 'Vorm de burgers. Grill de burgers 6 minuten. Laat 2 minuten rusten.', [null, 6, 2]],
        ['Proefsalade', 'Snijd de komkommer. Meng de dressing 5 minuten. Garneer met kruiden.', [null, 5, null]],
        ['Proefbrisket', 'Kruid het vlees\nRook 12 uur\nLaat minimaal 1 uur rusten\nSnijd in plakken', [null, 720, null, null]],
        ['Proefsoep', 'Snipper de ui\nLaat 45 minuten sudderen\nPureer glad', [null, 45, null]],
        ['Proefkip', 'Marineer een nacht\nGrill op hoog vuur\nTot kern 75 °C', [null, null, null]],
        ['Proefzalm', 'Pekel de zalm 4 uur\nDroog dep en laat drogen\nRook 90 minuten', [240, null, 90]],
        ['Proefbonen', 'Week de bonen 12 uur\nKook 1,5 uur', [720, 90]],
        ['Proefbrood', 'Kneed 10 minuten\nLaat 1 uur rijzen\nBak 25-30 minuten', [10, 60, null]],
        ['Proeftoetje', 'Alles klaarzetten\nServeer koud', [null, null]],
    ];
    it.each(TIEN)('%s', (naam, bereidingswijze, tijden) => {
        const stappen = stappenVoorstel({ naam, bereidingswijze });
        expect(stappen.map((s) => s.actiefMin ?? s.passiefMin)).toEqual(tijden);
        for (const s of stappen) {
            expect([s.actiefMin, s.passiefMin]).not.toContain(0);
            /* De zin staat er nog precies zo als in het recept. */
            expect(bereidingswijze).toContain(s.tekst);
        }
    });
});

it('minuten in gewone taal', () => expect([5, 60, 90, 480, 1440, 4320].map(minutenZin)).toEqual(['5 min', '1 uur', '1 uur 30 min', '8 uur', '1 dag', '3 dagen']));
