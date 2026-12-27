/** Prijskaartje, sitetekst en foto na het ja op het schap. Alles verzonnen; de bestandsopslag is nagemaakt. */
import { existsSync } from 'node:fs';
import sharp from 'sharp';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { landcode } from '../content/kaartje';
import { nepSupabase } from '../nepSupabase.test-helper';
import { leesSchapstukken, maakSchapstukken, type Stukregel } from './schapStukken';

const ORG = '00000000-0000-4000-8000-000000000001', ANDER = '00000000-0000-4000-8000-000000000002', D = 'dossier-1', SLEUTEL = `dossier:${D}`;
const A = '00000000-0000-4000-8000-00000000000a', B = '00000000-0000-4000-8000-00000000000b';
type Rij = Record<string, unknown>;

const smaak = { bitter: 1, fruitig: 4, zuur: 0, geroosterd: 2, zoet: 4, kruidig: 2 };
const klaar = (waarde: unknown) => ({ status: 'klaar', waarde, door: 'jij' });
const VOL = { land: klaar('België'), smaakprofiel: klaar(smaak), smaaktekst: klaar('Vol en warm, met karamel en een vleugje kruid.'), combinatie: klaar({ tekst: 'Lekker bij de proefworst' }), inhoud_cl: klaar(33) };
const FOTO = { basis: `${ORG}/oud-1`, breedte: 640, hoogte: 800, maten: [{ w: 640, h: 800 }], formaten: ['webp'] };
const bier = (id: string, naam: string, over: Rij = {}): Rij => ({
    id, organization_id: ORG, naam: `Proefbrouwerij · ${naam}`, type: 'bier', slug: `proef-${naam.toLowerCase()}`, kenmerken: { brouwerij: 'Proefbrouwerij', stijl: 'Blond', verpakking: { soort: 'fles', cl: 33 } },
    goedgekeurd: {}, alcohol_pct: '6.50', lekker_bij: null, winkelprijs_incl_cents: 350, statiegeld_cents: 10, btw_pct: 21, foto: null, pagina_status: 'concept', ...over,
});
const gezet = (product_id: string, van: number | null, naar: number, actief = van !== null) => ({ regel: 1, product_id, voor: { prijs_cents: van, actief }, na: { prijs_cents: naar, actief: true } });
const taak = (regels: unknown[], over: Rij = {}): Rij => ({ organization_id: ORG, dossier_id: D, taak_id: 'SCHAP-01', object: 'schap#1', taakstatus: 'uitgevoerd', bewijs: { uitgevoerd: { regels, overgeslagen: [] } }, ...over });
const fotorij = (product: string, over: Rij = {}, maat = { b: 1000, h: 1250 }): Rij => ({
    id: `foto-${product.at(-1)}`, organization_id: ORG, levering_sleutel: 'shoot:x', product_sleutel: `${product}:f`, soort: 'foto', status: 'goedgekeurd', titel: 'Foto', bestand_pad: `${ORG}/shoot/f/na.jpg`, updated_at: '2026-12-20T10:00:00.000Z',
    inhoud: { product: { id: product, naam: 'x' }, maat, keuze: 'na' }, ...over,
});

let echtePlaat: Buffer;
function wereld(o: { producten?: Rij[]; taken?: Rij[]; vakjes?: Record<string, Rij>; concepten?: Rij[]; modus?: string } = {}) {
    const { client, db } = nepSupabase({
        winkel_producten: o.producten ?? [bier(A, 'Blond')], kantoor_opdrachten: o.taken ?? [taak([gezet(A, null, 350)])],
        product_paspoort: Object.entries(o.vakjes ?? { [A]: VOL }).map(([product_id, vakjes]) => ({ organization_id: ORG, product_id, vakjes })), kantoor_concepten: o.concepten ?? [],
        voorraad_invoer: [{ id: 'i1', organization_id: ORG, dossier_id: D, status: 'geboekt', ketting_id: 'k1', kantoor_echt_periode: 'p1' }],
        kantoor_kettingsoorten: [{ soort: 'levering', modus: o.modus ?? 'echt', echt_periode: 'p1' }], kantoor_ketens: [{ id: 'k1', organization_id: ORG, soort: 'levering', modus: 'echt' }],
    }, { kantoor_concepten: [['levering_sleutel', 'soort', 'product_sleutel']] });
    const bestanden = new Map<string, Buffer>([[`kantoor-concepten/${ORG}/shoot/f/na.jpg`, echtePlaat]]);
    const w = { db, bestanden, stuk: null as null | ((pad: string) => boolean), bij: null as null | ((pad: string) => void) };
    const storage = { from: (bak: string) => ({
        download: async (pad: string) => { const b = bestanden.get(`${bak}/${pad}`); return b ? { data: new Blob([new Uint8Array(b)]), error: null } : { data: null, error: { message: 'weg' } }; },
        upload: async (pad: string, data: Buffer) => { w.bij?.(pad); if (w.stuk?.(pad)) return { data: null, error: { message: 'opslag doet het niet' } }; bestanden.set(`${bak}/${pad}`, data); return { data: {}, error: null }; },
    }) };
    return { ...w, w, sb: { from: (client as unknown as { from: unknown }).from, storage } as unknown as SupabaseClient };
}
const kort = (r: Stukregel[], id: string | null = A) => Object.fromEntries(r.filter((x) => x.product_id === id).map((x) => [x.stuk, x.stand]));
const zin = (r: Stukregel[], stuk: string, id: string | null = A) => r.find((x) => x.stuk === stuk && x.product_id === id)?.zin ?? '';
const eigen = (db: Record<string, Rij[]>) => db.kantoor_concepten.filter((c) => c.levering_sleutel === SLEUTEL);

describe('stukken voor het schap', () => {
    const net = vi.fn(async () => { throw new Error('geen internet in deze test'); });
    beforeEach(async () => { vi.stubGlobal('fetch', net); vi.spyOn(console, 'error').mockImplementation(() => {}); echtePlaat ??= await sharp({ create: { width: 1000, height: 1250, channels: 3, background: '#553311' } }).jpeg().toBuffer(); });
    afterEach(() => { expect(net).not.toHaveBeenCalled(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

    it('nieuw bier: kaartje, sitetekst en printvel als concept, en de goedgekeurde foto bij het product', async () => {
        const { sb, db, bestanden } = wereld({ concepten: [fotorij(A)] });
        expect(kort(await leesSchapstukken(sb, ORG, D))).toEqual({ kaartje: 'nog_niet', site: 'mist', foto: 'nog_niet' });
        const uit = await maakSchapstukken(sb, ORG, D);
        expect(kort(uit)).toEqual({ kaartje: 'klaar', site: 'klaar', foto: 'klaar' });
        expect(kort(uit, null)).toEqual({ printvel: 'klaar' });
        expect(await leesSchapstukken(sb, ORG, D)).toEqual(uit);
        expect(eigen(db).map((c) => [c.soort, c.product_sleutel, c.status, c.ai_model])).toEqual([['kaartje', A, 'concept', null], ['site', A, 'concept', null], ['kaartje', null, 'concept', null]]);
        expect(eigen(db)[0].inhoud).toMatchObject({ naam: 'Blond', brouwerij: 'Proefbrouwerij', land: 'BE', stijl: 'Blond', prijs: 3.5, alc: 6.5, inhoud: 33, smaak, verhaal: '' });
        expect(eigen(db)[1].inhoud).toMatchObject({ slug: 'proef-blond', naam: 'Proefbrouwerij · Blond', pagina_status: 'concept', lekker_bij: 'Lekker bij de proefworst' });
        const kaart = uit.find((r) => r.stuk === 'kaartje')!, vel = uit.find((r) => r.stuk === 'printvel')!;
        expect((await sharp(bestanden.get(`kantoor-concepten/${kaart.bestand_pad}`)!).metadata()).format).toBe('png');
        expect(bestanden.get(`kantoor-concepten/${vel.bestand_pad}`)!.subarray(0, 5).toString()).toBe('%PDF-');
        const p = db.winkel_producten[0], f = p.foto as typeof FOTO;
        expect(f).toEqual({ basis: `${ORG}/proef-blond-${Date.parse('2026-12-20T10:00:00.000Z')}`, breedte: 960, hoogte: 1200, maten: [{ w: 640, h: 800 }, { w: 960, h: 1200 }], formaten: ['webp'] });
        for (const m of f.maten) expect(bestanden.has(`winkel-fotos/${f.basis}-${m.w}.webp`)).toBe(true);
        /* Alleen de foto kwam bij het product; prijs, tekst, stand en alles wat van het etiket komt niet. */
        expect({ ...p, foto: null }).toEqual(bier(A, 'Blond'));
    });

    it('nog eens aanroepen verandert niets, ook niet als er twee tegelijk lopen', async () => {
        const { sb, db, bestanden } = wereld({ concepten: [fotorij(A)] });
        const samen = await Promise.all([maakSchapstukken(sb, ORG, D), maakSchapstukken(sb, ORG, D)]);
        const eerst = await maakSchapstukken(sb, ORG, D);
        for (const u of samen) expect(kort(u)).toEqual(kort(eerst));
        const was = structuredClone(db), hoeveel = bestanden.size;
        expect(await maakSchapstukken(sb, ORG, D, [{ product_id: A }])).toEqual(eerst);
        expect(db).toEqual(was); expect(bestanden.size).toBe(hoeveel); expect(eigen(db)).toHaveLength(3);
    });

    it('ontbreekt er iets, dan komt er niets en staat er in gewone woorden wat', async () => {
        const vakjes = { ...VOL, land: undefined, smaaktekst: { status: 'concept', waarde: 'Nog niet nagekeken.' }, smaakprofiel: klaar({ bitter: 2, zoet: 3, moutig: 4, fruitig: 2, zuur: 1, body: 4 }) };
        const { sb, db } = wereld({ producten: [bier(A, 'Blond', { kenmerken: {} })], vakjes: { [A]: vakjes } });
        const uit = await maakSchapstukken(sb, ORG, D);
        expect(eigen(db)).toEqual([]);
        expect(kort(uit)).toEqual({ kaartje: 'mist', site: 'mist', foto: 'mist' });
        expect(zin(uit, 'kaartje')).toBe('Nog geen prijskaartje. Dit ontbreekt: het land, de bierstijl en de smaakstippen voor geroosterd en kruidig.');
        expect(zin(uit, 'site')).toBe('Nog geen sitetekst. Dit ontbreekt: de bierstijl, de smaaktekst (nog niet door jou goedgekeurd) en een foto bij het product. De conceptpagina is nog niet te bekijken: vul bij Webshop eerst brouwerij, stijl en verpakking in.');
        expect(uit.find((r) => r.stuk === 'site')!.voorbeeld).toBe(false);
        expect(zin(uit, 'foto')).toContain('Nog geen goedgekeurde foto');
    });

    it('zonder paspoort en zonder prijs staat er ook gewoon wat er mist', async () => {
        const { sb } = wereld({ vakjes: {}, producten: [bier(A, 'Blond', { winkelprijs_incl_cents: null })] });
        expect(zin(await maakSchapstukken(sb, ORG, D), 'kaartje')).toContain('er staat nu geen prijs bij het product');
    });

    it('een proefkaart telt alleen mee als Mathijs hem goedkeurde', async () => {
        const kenmerken = { brouwerij: 'Proefbrouwerij', stijl: 'Blond', verpakking: null, proefkaart: { land: 'Nederland', smaak: 'Fris en droog.' } }, vakjes = { [A]: { smaakprofiel: klaar(smaak) } };
        const zonder = wereld({ vakjes, producten: [bier(A, 'Blond', { kenmerken })] });
        expect(zin(await maakSchapstukken(zonder.sb, ORG, D), 'kaartje')).toContain('het land');
        const met = wereld({ vakjes, producten: [bier(A, 'Blond', { kenmerken, goedgekeurd: { proefkaart: { door: 'x', op: '2026-12-01' } } })] });
        expect(kort(await maakSchapstukken(met.sb, ORG, D)).kaartje).toBe('klaar');
        expect(eigen(met.db)[0].inhoud).toMatchObject({ land: 'NL' });
    });

    it('alleen een nieuw product of een andere prijs krijgt een kaartje; andere soorten zeggen wat er wel kan', async () => {
        const C = '00000000-0000-4000-8000-00000000000c';
        const { sb, db } = wereld({ producten: [bier(A, 'Blond', { foto: FOTO }), bier(B, 'Tripel', { foto: FOTO, pagina_status: 'live' }), bier(C, 'Worst', { type: 'worst', slug: 'proefworst' })], vakjes: { [A]: VOL, [B]: VOL }, taken: [taak([gezet(A, 350, 350), gezet(B, 300, 350), gezet(C, null, 350)])] });
        const uit = await maakSchapstukken(sb, ORG, D);
        expect(kort(uit, A)).toEqual({ foto: 'klaar' });
        expect(kort(uit, B)).toEqual({ kaartje: 'klaar', site: 'niet_nodig', foto: 'klaar' });
        expect(kort(uit, C)).toEqual({ kaartje: 'mist', site: 'mist', foto: 'mist' });
        expect(zin(uit, 'kaartje', C)).toContain('alleen prijskaartjes voor bier');
        expect(eigen(db).map((c) => c.product_sleutel)).toEqual([B, null]);
        expect(db.winkel_producten.map((p) => p.foto)).toEqual([FOTO, FOTO, null]);
    });

    it.each([['goedkeurde', true], ['met de hand wijzigde', false]])('een kaartje dat hij %s, blijft zoals het is; met een oude prijs zegt het scherm dat', async (_n, goed) => {
        const { sb, db } = wereld({ producten: [bier(A, 'Blond', { foto: FOTO })] });
        await maakSchapstukken(sb, ORG, D);
        const kaart = eigen(db)[0];
        Object.assign(kaart, goed ? { status: 'goedgekeurd' } : { inhoud: { ...(kaart.inhoud as Rij), verhaal: 'Mijn eigen zin.' } });
        const was = structuredClone(kaart);
        expect(kort(await maakSchapstukken(sb, ORG, D)).kaartje).toBe('klaar');
        /* Ronde 2 van dezelfde levering met een andere prijs. */
        db.winkel_producten[0].winkelprijs_incl_cents = 395; db.kantoor_opdrachten.push({ ...taak([gezet(A, 350, 395)]), id: 't2' });
        const uit = await maakSchapstukken(sb, ORG, D);
        expect(eigen(db)[0]).toEqual(was);
        expect(zin(uit, 'kaartje')).toContain('Op dit prijskaartje staat € 3,50, maar de prijs is nu € 3,95.');
        expect(uit.find((r) => r.stuk === 'kaartje')!.bestand_pad).toBeNull();
        expect(kort(uit, null)).toEqual({ printvel: 'mist' });
    });

    it('zat hij er niet aan, dan krijgt het kaartje in een volgende ronde de nieuwe prijs', async () => {
        const { sb, db } = wereld({ producten: [bier(A, 'Blond', { foto: FOTO })] });
        const [oud] = await maakSchapstukken(sb, ORG, D);
        db.winkel_producten[0].winkelprijs_incl_cents = 395; db.kantoor_opdrachten.push({ ...taak([gezet(A, 350, 395)]), id: 't2' });
        expect(kort(await leesSchapstukken(sb, ORG, D)).kaartje).toBe('nog_niet');
        const uit = await maakSchapstukken(sb, ORG, D);
        expect([kort(uit).kaartje, kort(uit, null).printvel, eigen(db).length]).toEqual(['klaar', 'klaar', 3]);
        expect(eigen(db)[0].inhoud).toMatchObject({ prijs: 3.95 });
        expect(uit[0].concept_id).toBe(oud.concept_id);
        /* Een nieuw bestand: het oude wordt nooit overschreven. */
        expect(uit[0].bestand_pad).not.toBe(oud.bestand_pad);
    });

    it('veranderde de prijs buiten deze levering om, dan maakt het kantoor hier niets en waarschuwt het', async () => {
        const { sb, db } = wereld({ producten: [bier(A, 'Blond', { foto: FOTO })] });
        await maakSchapstukken(sb, ORG, D);
        db.winkel_producten[0].winkelprijs_incl_cents = 425;
        const was = structuredClone(eigen(db)), uit = await maakSchapstukken(sb, ORG, D);
        expect(eigen(db)).toEqual(was);
        expect(zin(uit, 'kaartje')).toBe('Na deze levering is de prijs veranderd: de prijs is nu € 4,25. Daarvoor maakt het kantoor hier geen prijskaartje. Gebruik het oude kaartje niet.');
        expect(kort(uit, null)).toEqual({ printvel: 'mist' });
    });

    it('afgekeurd blijft afgekeurd', async () => {
        const { sb, db } = wereld({ producten: [bier(A, 'Blond', { foto: FOTO })] });
        await maakSchapstukken(sb, ORG, D);
        for (const c of eigen(db)) c.status = 'afgekeurd';
        const was = structuredClone(eigen(db)), uit = await maakSchapstukken(sb, ORG, D);
        expect(eigen(db)).toEqual(was);
        expect([...uit.map((r) => r.stand)]).toEqual(['mist', 'mist', 'klaar', 'mist']);
    });

    it('keurt hij goed terwijl het kantoor net bijwerkt, dan wint zijn keuze', async () => {
        const { sb, db, w } = wereld({ producten: [bier(A, 'Blond', { foto: FOTO })] });
        await maakSchapstukken(sb, ORG, D);
        db.winkel_producten[0].winkelprijs_incl_cents = 395; db.kantoor_opdrachten.push({ ...taak([gezet(A, 350, 395)]), id: 't2' });
        w.bij = (pad) => { if (pad.includes('/kaartje-')) Object.assign(eigen(db)[0], { status: 'goedgekeurd', updated_at: 'net' }); };
        await maakSchapstukken(sb, ORG, D);
        expect(eigen(db)[0]).toMatchObject({ status: 'goedgekeurd', inhoud: { prijs: 3.5 } });
    });

    it('lukt één stuk niet, dan gaat de rest door en maakt de volgende ronde het af', async () => {
        const { sb, db, w } = wereld({ producten: [bier(A, 'Blond', { foto: FOTO }), bier(B, 'Tripel')], vakjes: { [A]: VOL, [B]: VOL }, taken: [taak([gezet(A, null, 350), gezet(B, null, 350)])], concepten: [fotorij(B)] });
        w.stuk = (pad) => pad.includes(`kaartje-${A}`) || pad.endsWith('-960.webp');
        const uit = await maakSchapstukken(sb, ORG, D);
        expect(kort(uit, A)).toEqual({ kaartje: 'nog_niet', site: 'klaar', foto: 'klaar' });
        expect(kort(uit, B)).toEqual({ kaartje: 'klaar', site: 'mist', foto: 'nog_niet' });
        expect(zin(uit, 'kaartje')).toContain('nog niet gelukt');
        expect(db.winkel_producten[1].foto).toBeNull();
        w.stuk = null;
        const daarna = await maakSchapstukken(sb, ORG, D);
        expect(daarna.map((r) => r.stand)).toEqual(Array(7).fill('klaar'));
        expect(eigen(db)).toHaveLength(5);
        expect(eigen(db).find((c) => c.product_sleutel === null)!.inhoud).toMatchObject({ aantal: 2 });
    });

    it('foto: alleen goedgekeurd, van dit product en dit bedrijf; een bestaande foto en een product op de site blijven zoals ze zijn', async () => {
        const nooit = async (concepten: Rij[], over: Rij = {}) => { const x = wereld({ concepten, producten: [bier(A, 'Blond', over)] }); const uit = await maakSchapstukken(x.sb, ORG, D); return [kort(uit).foto, x.db.winkel_producten[0].foto, [...x.bestanden.keys()].filter((k) => k.startsWith('winkel-fotos')).length]; };
        expect(await nooit([fotorij(A, { status: 'concept' })])).toEqual(['mist', null, 0]);
        expect(await nooit([fotorij(A, { status: 'afgekeurd' })])).toEqual(['mist', null, 0]);
        expect(await nooit([fotorij(B)])).toEqual(['mist', null, 0]);
        expect(await nooit([fotorij(A, { organization_id: ANDER })])).toEqual(['mist', null, 0]);
        expect(await nooit([fotorij(A, {}, { b: 200, h: 300 })])).toEqual(['mist', null, 0]);
        expect(await nooit([fotorij(A, { bestand_pad: `${ANDER}/shoot/f/na.jpg` })])).toEqual(['nog_niet', null, 0]);
        expect(await nooit([fotorij(A)], { foto: FOTO })).toEqual(['klaar', FOTO, 0]);
        expect(await nooit([fotorij(A)], { pagina_status: 'live' })).toEqual(['mist', null, 0]);
    });

    it('haalt hij de foto weg, dan komt hij pas terug als hij er weer een goedkeurt', async () => {
        const { sb, db } = wereld({ concepten: [fotorij(A)] });
        expect(kort(await maakSchapstukken(sb, ORG, D)).foto).toBe('klaar');
        db.winkel_producten[0].foto = null;
        const uit = await maakSchapstukken(sb, ORG, D);
        expect([kort(uit).foto, db.winkel_producten[0].foto]).toEqual(['mist', null]);
        expect(zin(uit, 'foto')).toContain('weggehaald');
        db.kantoor_concepten[0].updated_at = '2026-12-21T10:00:00.000Z';
        expect(kort(await maakSchapstukken(sb, ORG, D)).foto).toBe('klaar');
    });

    it('zonder uitgevoerd schap, voor een ander bedrijf of in schaduw gebeurt er niets', async () => {
        for (const o of [{ taken: [taak([gezet(A, null, 350)], { taakstatus: 'goedgekeurd' })] }, { taken: [taak([gezet(A, null, 350)], { organization_id: ANDER })] }, { modus: 'schaduw' }]) {
            const { sb, db } = wereld({ ...o, concepten: [fotorij(A)] }), was = structuredClone(db);
            await maakSchapstukken(sb, ORG, D);
            expect(db).toEqual(was);
        }
        const { sb } = wereld();
        expect(await leesSchapstukken(sb, ANDER, D)).toEqual([]);
    });

    it('de regels van één ronde: alleen die producten', async () => {
        const { sb, db } = wereld({ producten: [bier(A, 'Blond', { foto: FOTO }), bier(B, 'Tripel', { foto: FOTO })], vakjes: { [A]: VOL, [B]: VOL }, taken: [taak([gezet(A, null, 350), gezet(B, null, 350)])] });
        const uit = await maakSchapstukken(sb, ORG, D, [{ product_id: B }, { product_id: 'niet-van-deze-levering' }]);
        expect([kort(uit, A).kaartje, kort(uit, B).kaartje]).toEqual(['nog_niet', 'klaar']);
        expect(eigen(db)).toHaveLength(3);
    });

    it('een databasefout gooit, zodat de aanroeper het hoort', async () => {
        const sb = { from: () => { const q: Rij = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { message: 'weg' } }).then(ok) }; for (const k of ['select', 'eq', 'in']) q[k] = () => q; return q; } } as unknown as SupabaseClient;
        await expect(leesSchapstukken(sb, ORG, D)).rejects.toThrow('schap lezen: weg');
    });

    it('land naar vlag, en de lettertypes van het kaartje zijn er', () => {
        expect(['België', 'nederland', 'be', ' IJsland '].map(landcode)).toEqual(['BE', 'NL', 'BE', 'IJsland']);
        expect(existsSync('public/fonts/kaartjes/bitter-800.ttf')).toBe(true);
    });
});
