import { beforeAll, describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import type { VraagKamer } from '../kamers/claude';
import type { FotoInhoud } from './gedeeld';
import { KEUR, keur, meetFouten } from './keurder';
import { meet } from './meten';
import { BIER, nep, ORG } from './nep.testhulp';
import { kiesFoto, laadFotos, startUpload, verwerkUpload } from './opslag';
import { verbeterFoto, type Betaald } from './slim';

const B = 1200, H = 1500;
let blik: Buffer;
beforeAll(async () => {
    /* Een getekend blik op een lichte plank. */
    blik = await sharp(Buffer.from(`<svg width="${B}" height="${H}"><rect width="100%" height="100%" fill="#2b2622"/><rect y="1250" width="100%" height="250" fill="#b5ad98"/><rect x="450" y="450" width="300" height="850" rx="20" fill="#a03020"/><rect x="450" y="750" width="300" height="300" fill="#d8d0b8"/></svg>`)).jpeg({ quality: 95 }).toBuffer();
});
const KIJK = { oordeel: 'Wat donker.', producten: 1, product: { x: 350, y: 350, b: 260, h: 700 }, etiket: { y0: 600, y1: 840 }, neutraal: { x: 100, y: 1100 }, witbalans: 0.4, lichtProduct: 0.4, lichtAchtergrond: 0.05, schaduw: 0.1, verzadiging: 1.05 };
const OK = { nep: false, kleurzweem: false, rand: false, slechterLeesbaar: false, veranderd: false, reden: '', advies: '' };
const NEE = { ...OK, nep: true, reden: 'Veel te licht.', advies: 'Zet een lamp achter de fles.' };
const zegt = (...a: unknown[]) => { let i = 0; return vi.fn<VraagKamer>(async () => ({ json: a[Math.min(i++, a.length - 1)], tekst: '', kostenCents: 1 })); };
const team = (k: VraagKamer, b: VraagKamer, mag = true): Betaald => ({ kijker: k, keurder: b, mag: vi.fn(async () => mag) });
async function klaar() {
    const n = nep(), s = await startUpload(n.sb, ORG, { productId: BIER.id, heic: false });
    n.bestanden.set(s.jpeg.pad, blik);
    const { id } = await verwerkUpload(n.sb, ORG, { fotoId: s.fotoId, dag: s.dag, productId: BIER.id, heic: false });
    const rij = n.tabellen.kantoor_concepten![0]! as Record<string, unknown> & { inhoud: FotoInhoud };
    return { n, id, rij };
}

/* Deze proeven rekenen aan echte foto's. Is de computer druk, dan is twintig seconden te kort. */
describe('beter bewerken met AI', { timeout: 90_000 }, () => {
    it('goed in één keer: nieuwe versie, oude bestanden blijven staan', async () => {
        const { n, id, rij } = await klaar(), k = zegt(KIJK), b = zegt(OK), origineel = rij.inhoud.paden.origineel;
        await kiesFoto(n.sb, ORG, id, 'geen');
        expect(await verbeterFoto(n.sb, ORG, id, team(k, b))).toEqual({ goedgekeurd: true });
        expect([k.mock.calls.length, b.mock.calls.length]).toEqual([1, 1]);
        expect(b.mock.calls[0][0].beeld).toHaveLength(2);
        expect(rij).toMatchObject({ status: 'concept', inhoud: { keuze: null, ai: { pogingen: 1, goedgekeurd: true, kostenCents: 2, oordeel: 'Wat donker.' } } });
        expect(rij.inhoud.paden.origineel).toBe(origineel);
        expect(rij.inhoud.paden.na).toMatch(/na-1\.jpg$/);
        expect(rij.bestand_pad).toBe(rij.inhoud.paden.na);
        expect(n.bestanden.size).toBe(7);
        expect(rij.inhoud.bytes).toBe([...n.bestanden.values()].reduce((t, x) => t + x.length, 0));
        /* Voor en na zijn even groot en even breed als de maat zegt, anders verspringt de schuif. */
        const [v, w, groot] = await Promise.all([rij.inhoud.paden.voorKlein, rij.inhoud.paden.naKlein, rij.inhoud.paden.na].map((p) => sharp(n.bestanden.get(p)!).metadata()));
        expect([v.width, v.height]).toEqual([w.width, w.height]);
        expect([groot.width, groot.height]).toEqual([rij.inhoud.maat.b, rij.inhoud.maat.h]);
        const [f] = await laadFotos(n.sb, ORG);
        expect(f!.ai?.goedgekeurd).toBe(true);
        expect(new Set(n.schrijft)).toEqual(new Set(['kantoor_concepten']));
    });

    it('afgekeurd: één keer terug met de reden, daarna houdt het op', async () => {
        const { n, id, rij } = await klaar(), k = zegt(KIJK), b = zegt(NEE), was = { ...rij.inhoud.paden };
        expect(await verbeterFoto(n.sb, ORG, id, team(k, b))).toEqual({ goedgekeurd: false });
        expect([k.mock.calls.length, b.mock.calls.length]).toEqual([2, 2]);
        expect(k.mock.calls[1][0].vraag).toContain('Veel te licht.');
        expect(rij.inhoud.paden).toEqual(was);
        expect(rij.inhoud.ai).toMatchObject({ pogingen: 2, goedgekeurd: false, reden: 'Veel te licht.', advies: 'Zet een lamp achter de fles.', kostenCents: 4 });
        await expect(verbeterFoto(n.sb, ORG, id, team(k, b))).rejects.toThrow('al twee keer');
        expect(k).toHaveBeenCalledTimes(2);
    });

    it('de tweede poging kan alsnog goed zijn', async () => {
        const { n, id, rij } = await klaar();
        expect(await verbeterFoto(n.sb, ORG, id, team(zegt(KIJK), zegt(NEE, OK)))).toEqual({ goedgekeurd: true });
        expect(rij.inhoud.ai).toMatchObject({ pogingen: 2, goedgekeurd: true, reden: null });
    });

    it('een storing telt als poging en verandert de foto niet', async () => {
        const { n, id, rij } = await klaar(), was = { ...rij.inhoud.paden }, stuk = vi.fn<VraagKamer>(async () => { throw new Error('529'); });
        for (let i = 0; i < 2; i++) await expect(verbeterFoto(n.sb, ORG, id, team(stuk, zegt(OK)))).rejects.toThrow('geen bruikbaar antwoord');
        await expect(verbeterFoto(n.sb, ORG, id, team(stuk, zegt(OK)))).rejects.toThrow('al twee keer');
        expect(stuk).toHaveBeenCalledTimes(2);
        expect(rij.inhoud.paden).toEqual(was);
    });

    it('zonder budget wordt er niets betaald en telt er geen poging', async () => {
        const { n, id, rij } = await klaar(), k = zegt(KIJK);
        await expect(verbeterFoto(n.sb, ORG, id, team(k, zegt(OK), false))).rejects.toThrow('budget');
        expect(k).not.toHaveBeenCalled();
        expect(rij.inhoud.ai).toBeUndefined();
    });

    it('twee keer tegelijk drukken betaalt maar één keer', async () => {
        const { n, id } = await klaar(), k = zegt(KIJK), b = zegt(OK);
        const r = await Promise.allSettled([verbeterFoto(n.sb, ORG, id, team(k, b)), verbeterFoto(n.sb, ORG, id, team(k, b))]);
        expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
        expect(k).toHaveBeenCalledTimes(1);
    });

    it('geen product in beeld: stoppen, niet nog eens betalen', async () => {
        const { n, id, rij } = await klaar(), k = zegt({ ...KIJK, product: null }), b = zegt(OK);
        expect(await verbeterFoto(n.sb, ORG, id, team(k, b))).toEqual({ goedgekeurd: false });
        expect([k.mock.calls.length, b.mock.calls.length]).toEqual([1, 0]);
        expect(rij.inhoud.ai!.reden).toContain('niet duidelijk');
    });

    it('een ander bedrijf kan er niet bij', async () => {
        const { n, id } = await klaar(), k = zegt(KIJK);
        await expect(verbeterFoto(n.sb, 'org-b', id, team(k, zegt(OK)))).rejects.toThrow('bestaat niet meer');
        expect(k).not.toHaveBeenCalled();
    });
});

describe('Beeldkeurder meet', () => {
    const b = 200, h = 300, masker = { data: Uint8Array.from({ length: b * h }, (_, i) => (i % b >= 70 && i % b < 130 && i >= 60 * b && i < 260 * b ? 1 : 0)), b, h, deel: 0.2 };
    const vlak = (f: (x: number, y: number) => number[]) => Uint8Array.from({ length: b * h * 3 }, (_, i) => f(Math.floor(i / 3) % b, Math.floor(i / 3 / b))[i % 3]);
    const voor = vlak(() => [90, 80, 60]), alles = { y0: 0, y1: 1 }, wit = [1, 1, 1];

    it('gelijk lichter maken is in orde', () => {
        const m = meet(voor, vlak(() => [118, 105, 79]), b, h, masker, wit, alles);
        expect(meetFouten({ uitgebeten: { voor: 0, na: 0 }, gemeten: m })).toEqual([]);
    });
    it('ziet een lichte rand', () => {
        const m = meet(voor, vlak((x, y) => (x >= 60 && x < 140 && y >= 50 && y < 270 ? [110, 98, 74] : [90, 80, 60])), b, h, masker, wit, alles);
        expect(m.rand).toBeGreaterThan(KEUR.rand);
    });
    it('ziet een andere kleur op het etiket, en alleen daar', () => {
        const na = vlak((x, y) => (y >= 100 && y < 200 ? [105, 78, 55] : [90, 80, 60]));
        expect(meet(voor, na, b, h, masker, wit, { y0: 0.35, y1: 0.65 }).kleur).toBeGreaterThan(KEUR.kleur);
        expect(meet(voor, na, b, h, masker, wit, { y0: 0.7, y1: 0.85 }).kleur).toBeLessThan(KEUR.kleur);
    });
    it('uitgebeten telt alleen als de bewerking het deed', () => {
        expect(meetFouten({ uitgebeten: { voor: 0.001, na: 0.02 }, gemeten: null })).toHaveLength(1);
        expect(meetFouten({ uitgebeten: { voor: 0.02, na: 0.02 }, gemeten: null })).toEqual([]);
    });
    it('een gemeten fout kost geen AI-blik', async () => {
        const v = zegt(OK);
        expect(await keur(v, { uitgebeten: { voor: 0, na: 0.02 }, gemeten: null }, Buffer.from('a'), Buffer.from('b'))).toMatchObject({ goed: false, kostenCents: 0 });
        expect(v).not.toHaveBeenCalled();
    });
    it('afkeuren zonder uitleg krijgt toch een reden', async () => {
        const r = await keur(zegt({ ...OK, rand: true }), { uitgebeten: { voor: 0, na: 0 }, gemeten: null }, Buffer.from('a'), Buffer.from('b'));
        expect(r).toMatchObject({ goed: false, reden: 'er is een zichtbare rand om het product' });
    });
});
