import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { opPlank, strak } from '../studio/keten/opPlank';
import { clUit, fotoFouten, type Fotooordeel } from './foto';
import { keurKenner, type KennerInvoer } from './feiten';
import { marktprijs } from './markt';

const U = 'https://brouwer.test/bier', i: KennerInvoer = { naam: 'Proef', brouwerij: 'Brouwer', alcoholPct: 6, inhoudCl: 33, verpakking: 'blik', eten: ['Drentse droge worst'] };
const goed = () => ({
    alcohol: 6, inhoud_cl: [33], brouwerij: 'Brouwer', stijl: 'Blond', plaats: 'Proefstad', land: 'België', ibu: null, gebrouwen_met: ['hop'],
    brouwerij_tekst: 'Een kleine brouwerij in Proefstad die sinds 2010 bier maakt.', oorsprong: 'Een blond bier zoals het in België al lang gemaakt wordt.', smaak: 'Goudgeel bier met de geur van brood en een droge afdronk.',
    palet: { bitter: 2, zoet: 3, moutig: 3, fruitig: 2, zuur: 1, body: 3 }, lekker_bij: 'Drentse droge worst', bronnen: { smaak: U, brouwerij: U, oorsprong: U, alcohol: U },
    allergenen_letterlijk: { tekst: 'Bevat gerst', url: U }, ingredienten_letterlijk: null,
});
const keur = (over: object = {}) => keurKenner({ ...goed(), ...over }, i, [{ url: U, titel: '' }] as never);

describe('de Bierkenner', () => {
    it('goed antwoord met echte bronnen', () => { const u = keur(); expect(u).toMatchObject({ goed: true, fouten: [], stijl: 'Blond', lekkerBij: 'Drentse droge worst', allergenen: { tekst: 'Bevat gerst', url: U } }); });
    it.each([
        ['ander alcoholpercentage', { alcohol: 7 }, /7% alcohol, bij ons 6%/],
        ['alcohol niet gevonden', { alcohol: null }, /niet gevonden/],
        ['alleen een andere maat', { inhoud_cl: [44] }, /44 cl/],
        ['een verzonnen link', { bronnen: { smaak: 'https://nep.test', brouwerij: U, oorsprong: U, alcohol: U } }, /bron voor de smaak/],
        ['een palet dat niet compleet is', { palet: { bitter: 2 } }, /palet/],
        ['een te korte tekst', { smaak: 'Lekker.' }, /te kort/],
        ['geen stijl', { stijl: null }, /bierstijl/],
        ['geen antwoord', { alcohol: undefined, palet: undefined, bronnen: undefined }, /geen echte bron/],
    ])('%s: afgekeurd', (_, over, zin) => { const u = keur(over); expect(u.goed).toBe(false); expect(u.fouten.join(' ')).toMatch(zin); });
    it('eten dat we niet verkopen en allergenen zonder echte link vallen weg', () => {
        expect(keur({ lekker_bij: 'Kaviaar', allergenen_letterlijk: { tekst: 'Bevat gerst', url: 'https://nep.test' } })).toMatchObject({ goed: true, lekkerBij: null, allergenen: null });
    });
    it('niets terug is geen crash', () => { expect(keurKenner(null, i, []).goed).toBe(false); });
});

describe('de foto', () => {
    const o: Fotooordeel = { zelfde_bier: true, naam_gelezen: 'Proef', inhoud_gelezen: '330 ml', alcohol_gelezen: 6, oz_of_pint: false, watermerk: false, iets_ervoor: false, scherp: 92, echt: 90, gebreken: [] };
    const w = { naam: 'Proef', brouwerij: 'Brouwer', inhoudCl: 33, alcoholPct: 6 };
    it('goed is goed', () => expect(fotoFouten(o, w)).toEqual([]));
    it.each([[{ zelfde_bier: false }], [{ oz_of_pint: true }], [{ watermerk: true }], [{ iets_ervoor: true }], [{ inhoud_gelezen: '44 cl' }], [{ alcohol_gelezen: 8 }], [{ scherp: 60 }], [{ echt: 50 }], [{ watermerk: undefined }]])('%o wordt afgekeurd', (over) => expect(fotoFouten({ ...o, ...over } as Fotooordeel, w)).toHaveLength(1));
    it('geen oordeel is geen foto', () => expect(fotoFouten(null, w)).toHaveLength(1));
    it('leest de inhoud', () => expect(['330 ml', '33cl', '0,33 L', '12 fl oz', null].map(clUit)).toEqual([33, 33, 33, null, null]));
    it('zet een product op de plank, altijd in dezelfde maat', async () => {
        const blik = await sharp({ create: { width: 600, height: 1100, channels: 4, background: { r: 200, g: 40, b: 40, alpha: 1 } } }).png().toBuffer();
        const uit = await opPlank(await strak(blik), { hoogteCm: 11.5, diameterCm: 6.6 }, true), m = await sharp(uit).metadata();
        expect([m.width, m.height]).toEqual([1024, 1536]);
        expect(await opPlank(await strak(blik), { hoogteCm: 11.5, diameterCm: 6.6 }, true)).toEqual(uit);
    });
});

it('winkelprijs: Mister Hop, anders het midden van minstens twee', () => {
    const p = (winkel: string, prijs_cents: number) => ({ winkel, prijs_cents });
    expect(marktprijs([p('Mister Hop', 350), p('A', 500)])).toBe(350);
    expect(marktprijs([p('A', 400), p('B', 460)])).toBe(430);
    expect(marktprijs([p('A', 400)])).toBe(null);
});

describe('winkelprijzen lezen', () => {
    it('laat een link die jij stopte helemaal weg, ook wat er eerder gelezen is', async () => {
        const { leesBronnen } = await import('./markt');
        const rij = (url: string, gezien_op: string, gestopt: boolean) => ({ bier: 'proefbier', winkel: url, url, prijs_cents: 300, gezien_op, gestopt });
        const rijen = [rij('a', '2026-12-20', false), rij('a', '2026-12-27', true), rij('b', '2026-12-27', false)];
        const q: Record<string, unknown> = {}; for (const k of ['select', 'eq', 'gte', 'in', 'order']) q[k] = () => q;
        q.range = async (a: number) => ({ data: a ? [] : rijen, error: null });
        const uit = await leesBronnen({ from: () => q } as never, 'org', new Date('2026-12-31'));
        expect(uit.data.map((r) => r.winkel)).toEqual(['b']);
    });
});
