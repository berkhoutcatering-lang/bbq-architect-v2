/** Onderdeel 2, blok 4: FOTO-01, 02, 04 t/m 07, 51, 52 en 53. Alleen logica en keuring; geen beeld door AI. */
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import type { Modus } from '../poortwachterServer';
import { etiketBesluit, Fotoarchief, FORMATEN, keurFotovondst, keurOpname, kiesBasisbeeld, maakFormaten, maakKandidaat, magKoppelen, meetBeeld, mensMoetKijken, opdrachtFoto, rolUit, snijkader, zoekFoto, type Archieffoto, type Basisbeeld } from './foto';
import { leesTerug, voerUit, type Akkoord } from './uitvoer';

const f = (o: Partial<Archieffoto> = {}): Archieffoto => ({ beeldId: 'B-17', artikelId: 'blond', verpakkingsversie: 1, versie: 1, status: 'goedgekeurd', ...o });
/** Verzonnen grenzen, alleen voor deze test. */
const grenzen = { helderheidMin: 60, scherpteMin: 50 };
const goed = { helderheid: 140, scherpte: 400 };
const svg = (vul: string, streep: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="600" height="900" fill="${vul}"/>${Array.from({ length: 30 }, (_, i) => `<rect x="${i * 20}" width="10" height="900" fill="${streep}"/>`).join('')}</svg>`);

describe('FOTO-01 Beeldbeheerder', () => {
    it('slaagt: goedgekeurd en dezelfde verpakkingsversie = hergebruik', () => expect(zoekFoto([f()], 'blond', 1)).toMatchObject({ soort: 'hergebruik', foto: { beeldId: 'B-17' } }));
    it('faalt: vorige verpakkingsversie of alleen concept = fototaak', () => { expect(zoekFoto([f()], 'blond', 2).soort).toBe('fototaak'); expect(zoekFoto([f({ status: 'concept' })], 'blond', 1).soort).toBe('fototaak'); });
});

describe('FOTO-02 Fotograaf', () => {
    const k = { artikelId: 'blond', verpakkingsversie: 1 };
    it('slaagt: scherp en heel etiket = origineel bij de variant; de meting ziet het verschil', async () => {
        expect(keurOpname({ foto: goed, etiketHelemaalInBeeld: true }, k, grenzen)).toEqual({ soort: 'origineel', ...k });
        const scherp = await sharp(svg('white', 'black')).png().toBuffer(), vaag = await sharp(scherp).blur(12).png().toBuffer();
        expect((await meetBeeld(scherp)).scherpte).toBeGreaterThan((await meetBeeld(vaag)).scherpte * 5);
    });
    it('faalt: half etiket of onscherp = nieuwe foto; weet ik niet of geen grens = naar Mathijs', () => {
        expect(keurOpname({ foto: goed, etiketHelemaalInBeeld: false }, k, grenzen).soort).toBe('nieuwe_foto');
        expect(keurOpname({ foto: { ...goed, scherpte: 3 }, etiketHelemaalInBeeld: true }, k, grenzen).soort).toBe('nieuwe_foto');
        expect(keurOpname({ weetIkNiet: true }, k, grenzen).soort).toBe('naar_mathijs');
        expect(keurOpname({ foto: goed, etiketHelemaalInBeeld: true }, k, null).soort).toBe('naar_mathijs');
    });
});

const fles33 = kiesBasisbeeld({ verpakking: 'fles', inhoudCl: 33 }) as Basisbeeld;
describe('FOTO-04 Fotobewerker', () => {
    const r = { origineelId: 'O-1', meting: goed, productRaaktRand: false, basisbeeld: fles33, grenzen, bestaand: null, opdrachtVanMathijs: false };
    it('slaagt: één kandidaat naast het origineel; nog een keer geeft dezelfde', () => {
        const u = maakKandidaat(r);
        expect(u).toMatchObject({ soort: 'kandidaat', nieuw: true, kandidaat: { origineelId: 'O-1', basisbeeld: 'fles-33' } });
        expect(maakKandidaat({ ...r, bestaand: { origineelId: 'O-1', nr: 1, basisbeeld: 'fles-33', status: 'concept' } })).toMatchObject({ nieuw: false });
    });
    it('faalt: te donker of afgesneden = geen kandidaat, terug naar FOTO-02', async () => {
        const donker = await meetBeeld(await sharp(svg('#080808', '#101010')).png().toBuffer());
        expect(maakKandidaat({ ...r, meting: donker })).toMatchObject({ soort: 'terug', naar: 'FOTO-02' });
        expect(maakKandidaat({ ...r, productRaaktRand: true })).toMatchObject({ soort: 'terug', naar: 'FOTO-02' });
    });
});

describe('FOTO-05 Etiketcontroleur', () => {
    it('slaagt: akkoord = te gebruiken; de eerste tien en elke twijfel gaan langs een mens', () => {
        expect(etiketBesluit('akkoord', null)).toMatchObject({ status: 'goedgekeurd', magGebruikt: true });
        expect([mensMoetKijken({ twijfelKeurmeester: false, alGekeurdeBieren: 9 }), mensMoetKijken({ twijfelKeurmeester: false, alGekeurdeBieren: 10 }), mensMoetKijken({ twijfelKeurmeester: true, alGekeurdeBieren: 50 })]).toEqual([true, false, true]);
    });
    it('faalt: kleur wijkt af = hersteltaak en nergens gebruikt', () => {
        expect(etiketBesluit('afkeur', 'kleur wijkt af')).toMatchObject({ status: 'afgekeurd', magGebruikt: false, hersteltaak: { reden: 'kleur wijkt af' } });
        expect(etiketBesluit('afkeur', '')).toMatchObject({ status: 'open', magGebruikt: false });
    });
});

describe('FOTO-06 Formaatbeheerder', () => {
    const product = { x: 600, y: 700, b: 400, h: 1100 };
    const maak = async (goedgekeurd: boolean, p = product) => maakFormaten({ beeldId: 'B-17', versie: 1, goedgekeurd, product: p, foto: await sharp({ create: { width: 1600, height: 2400, channels: 3, background: 'grey' } }).jpeg().toBuffer() });
    it('slaagt: 3 afgeleiden met dezelfde bronversie, op maat, met het hele product erin', async () => {
        const u = await maak(true);
        expect(u.formaten.map((x) => [x.formaat, x.bronBeeldId, x.bronversie])).toEqual([['web', 'B-17', 1], ['kassa', 'B-17', 1], ['sociaal', 'B-17', 1]]);
        for (const x of u.formaten) expect(await sharp(x.jpg).metadata()).toMatchObject({ width: FORMATEN[x.formaat].b, height: FORMATEN[x.formaat].h });
        for (const d of Object.values(FORMATEN)) { const k = snijkader(1600, 2400, d, product)!; expect(k.y <= 700 && k.y + k.h >= 1800 && k.x >= 0 && k.y >= 0 && k.y + k.h <= 2400).toBe(true); }
    });
    it('faalt: niet goedgekeurd = geen formaten; een te hoog product wordt niet afgesneden maar gemeld', async () => {
        expect((await maak(false)).formaten).toEqual([]);
        const u = await maak(true, { x: 500, y: 200, b: 500, h: 1700 });
        expect(u.formaten.map((x) => x.formaat)).toEqual(['web', 'sociaal']);
        expect(u.meldingen).toEqual(['kassa: het product past er niet helemaal in']);
    });
});

describe('FOTO-07 Fotokoppelaar', () => {
    const o = { sleutel: 'foto|blond|v1', actie: 'foto', bestemming: 'artikel:blond', versie: 1, wijziging: { artikelId: 'blond', beeldId: 'B-17', kanalen: ['web' as const, 'kassa' as const] } };
    const a: Akkoord = { besluitId: 'b4', actie: 'foto', bestemming: 'artikel:blond', versie: 1, door: 'mathijs' };
    const echt = { modi: new Map<string, Modus>([['drank', 'echt']]), soort: 'drank' };
    it('slaagt: akkoord en bevestigde variant = de variant wijst naar het beeld', () => {
        expect(magKoppelen(f(), { artikelId: 'blond', verpakkingsversie: 1 })).toBeNull();
        const s = new Fotoarchief(); voerUit(o, a, s, echt);
        expect(leesTerug(o.sleutel, s, (x) => x.blond?.web === 'B-17' && x.blond?.kassa === 'B-17').status).toBe('bevestigd');
    });
    it('faalt: nieuwere verpakkingsversie of afgekeurd beeld wordt niet gekoppeld', () => {
        expect(magKoppelen(f(), { artikelId: 'blond', verpakkingsversie: 2 })).toContain('verpakkingsversie');
        expect(magKoppelen(f({ status: 'afgekeurd' }), { artikelId: 'blond', verpakkingsversie: 1 })).toBeTruthy();
        expect(magKoppelen(f(), { artikelId: 'tripel', verpakkingsversie: 1 })).toBeTruthy();
    });
});

describe('FOTO-51 Fotozoeker (opdracht en keuring, vast antwoord)', () => {
    const z = { brouwer: 'Brouwerij Test', naam: 'Schoonoorder Blond', verpakking: 'fles', inhoudCl: 33, brouwerSite: 'https://brouwerij.test' };
    const goedAntwoord = { pagina: 'https://www.brouwerij.test/blond', foto: 'https://cdn.brouwerij.test/blond.jpg', verpakking: 'fles', inhoud_cl: 33 };
    const k = (o: object, gezien = [goedAntwoord.pagina]) => keurFotovondst(z, JSON.stringify({ ...goedAntwoord, ...o }), gezien, '2026-12-21');
    it('slaagt: precies deze verpakking = bron met link en datum', () => {
        expect(opdrachtFoto(z).systeem).toContain('Beschrijf of teken het etiket niet');
        expect(k({})).toMatchObject({ soort: 'bronfoto', pagina: goedAntwoord.pagina, datum: '2026-12-21' });
    });
    it('faalt: andere inhoud, andere site, Untappd of niet geopend = niet gevonden', () => {
        for (const o of [{ inhoud_cl: 75 }, { verpakking: 'blik' }, { pagina: null }]) expect(k(o).soort).toBe('niet_gevonden');
        for (const p of ['https://untappd.com/b', 'https://winkel.test/blond', 'https://nepbrouwerij.test/x']) expect(k({ pagina: p }, [p]).soort).toBe('niet_gevonden');
        expect(k({}, []).soort).toBe('niet_gevonden');
    });
});

describe('FOTO-52 Vormherkenner', () => {
    it('slaagt: fles 33 cl = basisbeeld fles 33; 33 cl blik volgt de verhouding', () => {
        expect(fles33.id).toBe('fles-33');
        expect(kiesBasisbeeld({ verpakking: 'blik', inhoudCl: 33, verhouding: 2.5 })).toMatchObject({ id: 'sleek-33' });
        expect(kiesBasisbeeld({ verpakking: 'blik', inhoudCl: 33, verhouding: 1.75 })).toMatchObject({ id: 'standaard-33' });
    });
    it('faalt: geen basisbeeld of twee mogelijke vormen = melding, geen gok', () => {
        for (const v of [{ verpakking: 'fles', inhoudCl: 25 }, { verpakking: 'vat', inhoudCl: 33 }, { verpakking: 'blik', inhoudCl: 33 }, { verpakking: null, inhoudCl: 33 }]) expect(kiesBasisbeeld(v)).toHaveProperty('melding');
    });
});

describe('FOTO-53 Etiket uitrollen', () => {
    // Een cilinder van 200 breed met verticale strepen die op het platte etiket even breed zijn.
    const W = 240, H = 40, R = 100, x0 = 20;
    const plat = (hoek: number) => (Math.floor(((hoek * R) + 1000) / 15) % 2 ? 230 : 20);
    const data = Buffer.alloc(W * H * 3, 128);
    for (let y = 0; y < H; y++) for (let x = 0; x < 200; x++) { const v = plat(Math.asin((x + 0.5 - R) / R)); data.fill(v, (y * W + x0 + x) * 3, (y * W + x0 + x) * 3 + 3); }
    const bron = { data, breedte: W, hoogte: H, kanalen: 3 as const }, etiket = { x: x0, y: 5, b: 200, h: 30, helemaalInBeeld: true };
    it('slaagt: recht etiket (strepen weer even breed) en alleen pixels uit de bron', () => {
        const u = rolUit(bron, etiket, [{ soort: 'rand_eraf', pct: 2, vast: true }]);
        if ('stop' in u) throw new Error(u.stop);
        const rij = Array.from({ length: u.breedte }, (_, i) => u.data[i * 3]);
        const lopen: number[] = []; let n = 1;
        for (let i = 1; i < rij.length; i++) if (rij[i] === rij[i - 1]) n++; else { lopen.push(n); n = 1; }
        const midden = lopen.slice(1);
        expect(midden.length).toBeGreaterThan(8);
        expect(Math.max(...midden) - Math.min(...midden)).toBeLessThanOrEqual(3);
        expect(new Set(rij)).toEqual(new Set([20, 230]));
        expect(u.toegepast).toBe(1);
    });
    it('faalt: een deel van het etiket ontbreekt = stop; zonder vastgezette regels alleen uitrollen', () => {
        expect(rolUit(bron, { ...etiket, helemaalInBeeld: false }, [])).toHaveProperty('stop');
        expect(rolUit(bron, { ...etiket, b: 400 }, [])).toHaveProperty('stop');
        expect(rolUit(bron, etiket, [{ soort: 'rand_eraf', pct: 10, vast: false }])).toMatchObject({ toegepast: 0, meldingen: [expect.stringContaining('geen etiketregels')] });
    });
});
