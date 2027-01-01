import { describe, expect, it } from 'vitest';
import { meetPartij, telPartij } from './inpaktafel';

const bak: [string, number][] = [['Vlees', 190], ['Aardappel', 160], ['Groente', 100]];
const gram = ['21300', '17920', '11200'];
const telling = { gevuld: '112', apart: '6', gelabeld: '106', herdruk: '2', reserveringen: '10' };

describe('Netto gewogen onderdelen voor bakken van 450 g', () => {
    it('rekent komma, punt en grammen exact om naar 112 hele bakken', () => {
        const partij = meetPartij(bak, ['21,3', '17.920', '11,2'], 'kg');
        expect(partij).toEqual(meetPartij(bak, gram, 'g'));
        expect(partij).toEqual({ max: 112, regels: [
            { naam: 'Vlees', per: 190, gram: 21300, capaciteit: 112, over: 20 },
            { naam: 'Aardappel', per: 160, gram: 17920, capaciteit: 112, over: 0 },
            { naam: 'Groente', per: 100, gram: 11200, capaciteit: 112, over: 0 },
        ] });
    });
    it('één gram te weinig van één onderdeel begrenst de hele partij, ook bij genoeg totaalgewicht', () => {
        const partij = meetPartij(bak, ['21300', '17919', '11200'], 'g');
        expect(partij?.max).toBe(111);
        expect(partij?.regels.map(r => [r.capaciteit, r.over])).toEqual([[112, 210], [111, 159], [112, 100]]);
    });
    it('verliest geen gram bij de omzetting van 1,001 kg', () => {
        const partij = meetPartij([['Kruiden', 7], ['Vlees', 443]], ['1,001', '63.349'], 'kg');
        expect(partij?.max).toBe(143);
        expect(partij?.regels.map(r => r.over)).toEqual([0, 0]);
    });
    it('kan ook uitkomen op nul hele bakken', () => {
        expect(meetPartij(bak, ['189', '160', '100'], 'g')?.max).toBe(0);
    });
    it('weigert ongeldige recepten en ontbrekende of extra metingen', () => {
        for (const per of [189, 191, 0, -1, 190.5, NaN, Infinity]) {
            const tweede = per === 189 || per === 191 ? 160 : 350 - per;
            expect(meetPartij([['A', per], ['B', tweede], ['C', 100]], gram, 'g')).toBeNull();
        }
        expect(meetPartij([], [], 'g')).toBeNull();
        expect(meetPartij(bak, gram.slice(1), 'g')).toBeNull();
        expect(meetPartij(bak, [...gram, '1'], 'g')).toBeNull();
    });
    it('weigert halve grammen, te precieze kilo’s en dubbelzinnige invoer', () => {
        for (const tekst of ['', '-1', '1e3', '1 kg', '1.2,3', '1,2345', '12.3', '11,2']) {
            expect(meetPartij(bak, [tekst, '160', '100'], 'g')).toBeNull();
        }
        for (const tekst of ['', '-1', '1e3', '1 kg', '1.2,3', '1,2345', '0.0001']) {
            expect(meetPartij(bak, ['21', tekst, '11'], 'kg')).toBeNull();
        }
    });
});

describe('Fysiek getelde bakken', () => {
    it('telt alleen unieke gelabelde bakken, ook als er vaker is herdrukt', () => {
        for (const herdruk of ['0', '2', '999999']) {
            expect(telPartij(112, { ...telling, herdruk })).toEqual({ fout: null, nodig: 106, verschil: 0, vrij: 96 });
        }
    });
    it('laat minder gevulde bakken toe en telt volledig apart gezette bakken niet als vrij', () => {
        expect(telPartij(112, { ...telling, gevuld: '1', apart: '1', gelabeld: '0', reserveringen: '0' }))
            .toEqual({ fout: null, nodig: 0, verschil: 0, vrij: 0 });
    });
    for (const [gelabeld, verschil] of [['105', 1], ['107', -1]] as const) {
        it(`blokkeert vrije voorraad bij ${gelabeld} gelabelde bakken`, () => {
            const r = telPartij(112, { ...telling, gelabeld });
            expect(r).toMatchObject({ nodig: 106, verschil, vrij: null });
            expect(r.fout).toBeTruthy();
        });
    }
    it('houdt een tekort zichtbaar en accepteert precies genoeg voorraad', () => {
        expect(telPartij(112, { ...telling, reserveringen: '106' })).toMatchObject({ fout: null, vrij: 0 });
        const r = telPartij(112, { ...telling, reserveringen: '107' });
        expect(r).toMatchObject({ nodig: 106, verschil: 0, vrij: -1 });
        expect(r.fout).toBeTruthy();
    });
    it('weigert nul, meer dan de capaciteit en meer apart dan gevuld', () => {
        for (const invoer of [{ gevuld: '0', apart: '0' }, { gevuld: '113' }, { apart: '113' }]) {
            const r = telPartij(112, { ...telling, ...invoer });
            expect(r).toMatchObject({ nodig: null, verschil: null, vrij: null });
            expect(r.fout).toBeTruthy();
        }
    });
    it('controleert elk veld en houdt het benodigde aantal zichtbaar zodra dat bekend is', () => {
        for (const veld of Object.keys(telling)) {
            for (const waarde of ['', '-1', '11,2', '1.5', '1e2', '1000000']) {
                const r = telPartij(112, { ...telling, [veld]: waarde });
                expect(r.nodig).toBe(veld === 'gevuld' || veld === 'apart' ? null : 106);
                expect(r.vrij).toBeNull();
                expect(r.fout).toBeTruthy();
            }
        }
    });
    it('aanvaardt de bovengrens zonder afronden', () => {
        expect(telPartij(999999, { gevuld: '999999', apart: '0', gelabeld: '999999', herdruk: '0', reserveringen: '999999' }))
            .toEqual({ fout: null, nodig: 999999, verschil: 0, vrij: 0 });
    });
});
