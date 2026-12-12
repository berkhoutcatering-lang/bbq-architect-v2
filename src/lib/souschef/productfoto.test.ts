import { describe, expect, it } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { fotoOpslagSchema } from '@/lib/winkel/productsoorten';
import { fotoBasis, fotoMaten, fotoUitGesprek, plaatsProductfoto, telFotos, type PlaatsDeps } from './productfoto';

const ORG = '3f6f7bfd-4f0d-407e-b505-7c6ab0c2c879';
const beeld = (data: string): Anthropic.ImageBlockParam => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } });
const GESPREK: Anthropic.MessageParam[] = [
    { role: 'user', content: [{ type: 'text', text: 'Nu: …' }, beeld('EEN'), { type: 'text', text: 'Kijk' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'Een pot mosterd.' }] },
    { role: 'user', content: 'Zet hem bij de mosterd' },
    { role: 'user', content: [{ type: 'text', text: 'Nu: …' }, beeld('TWEE')] },
];

describe('fotoMaten', () => {
    it('liggende telefoonfoto: drie breedtes, eigen verhouding, niets afgesneden', () => {
        expect(fotoMaten(1600, 1200)).toEqual([{ w: 640, h: 480 }, { w: 960, h: 720 }, { w: 1024, h: 768 }]);
    });
    it('staande foto', () => {
        expect(fotoMaten(1200, 1600)).toEqual([{ w: 640, h: 853 }, { w: 960, h: 1280 }, { w: 1024, h: 1365 }]);
    });
    it('vergroot nooit: een kleine foto blijft zijn eigen breedte', () => {
        expect(fotoMaten(800, 800)).toEqual([{ w: 640, h: 640 }]);
        expect(fotoMaten(500, 700)).toEqual([{ w: 500, h: 700 }]);
    });
    it('te klein om te gebruiken: geen maten', () => {
        expect(fotoMaten(200, 300)).toEqual([]);
        expect(fotoMaten(0, 0)).toEqual([]);
    });
});

describe('fotoBasis', () => {
    it('gebruikt het adres van het product, met een tijdstempel', () => {
        expect(fotoBasis(ORG, 'naober-blond', 'Naober Blond', 1700000000000)).toBe(`${ORG}/naober-blond-1700000000000`);
    });
    it('zonder adres: de naam in kleine letters, zonder leestekens', () => {
        expect(fotoBasis(ORG, null, 'Oude Kaas 48+ (Boer Jan) é', 5)).toBe(`${ORG}/oude-kaas-48-boer-jan-e-5`);
        expect(fotoBasis(ORG, null, '···', 5)).toBe(`${ORG}/product-5`);
    });
    it('past in de regel van de fotokolom', () => {
        expect(fotoBasis(ORG, null, 'x'.repeat(400), 5)).toMatch(/^[0-9a-f-]{36}\/[a-z0-9-]+$/);
        expect(fotoBasis(ORG, null, 'x'.repeat(400), 5).length).toBeLessThanOrEqual(300);
    });
});

describe('fotos in het gesprek', () => {
    it('telt de fotos die Mathijs stuurde', () => {
        expect(telFotos(GESPREK)).toBe(2);
        expect(telFotos([])).toBe(0);
    });
    it('haalt de zoveelste foto terug', () => {
        expect(fotoUitGesprek(GESPREK, 1)).toEqual({ mediaType: 'image/jpeg', data: 'EEN' });
        expect(fotoUitGesprek(GESPREK, 2)?.data).toBe('TWEE');
        expect(fotoUitGesprek(GESPREK, 3)).toBeNull();
        expect(fotoUitGesprek(GESPREK, 0)).toBeNull();
    });
});

describe('plaatsProductfoto', () => {
    const velden = { product_id: '11111111-2222-4333-8444-555555555555', naam: 'Naober Blond', gesprek_id: '99999999-2222-4333-8444-555555555555', foto_nr: 2 };
    const product = { id: velden.product_id, naam: 'Naober Blond', type: 'bier', slug: 'naober-blond', heeftFoto: false, opSite: false };
    function deps(over: Partial<PlaatsDeps> = {}) {
        const log = { paden: [] as string[], gezet: [] as unknown[] };
        const d: PlaatsDeps = {
            orgId: ORG, nu: () => 1700000000000,
            product: async () => product,
            foto: async (g, nr) => (g === velden.gesprek_id && nr === 2 ? { data: Buffer.from('foto').toString('base64') } : null),
            versies: async () => [{ w: 640, h: 480, data: Buffer.from('a') }, { w: 960, h: 720, data: Buffer.from('b') }],
            upload: async (pad) => { log.paden.push(pad); return true; },
            zetFoto: async (id, foto) => { log.gezet.push({ id, foto }); return { ok: true, sein: null }; },
            ...over,
        };
        return { d, log };
    }

    it('bewaart elke maat en zet de foto bij het product, in de vorm die de winkel kent', async () => {
        const { d, log } = deps();
        expect(await plaatsProductfoto(velden, d)).toEqual({ ok: true, tekst: 'De foto staat bij Naober Blond.' });
        expect(log.paden).toEqual([`${ORG}/naober-blond-1700000000000-640.webp`, `${ORG}/naober-blond-1700000000000-960.webp`]);
        const gezet = log.gezet[0] as { id: string; foto: unknown };
        expect(gezet.id).toBe(velden.product_id);
        expect(fotoOpslagSchema.parse(gezet.foto)).toEqual({ basis: `${ORG}/naober-blond-1700000000000`, breedte: 960, hoogte: 720, maten: [{ w: 640, h: 480 }, { w: 960, h: 720 }], formaten: ['webp'] });
    });
    it('zegt het erbij als de website wordt bijgewerkt of niet te bereiken was', async () => {
        expect((await plaatsProductfoto(velden, deps({ zetFoto: async () => ({ ok: true, sein: 'verstuurd' }) }).d))).toMatchObject({ ok: true, tekst: expect.stringContaining('website wordt bijgewerkt') });
        expect((await plaatsProductfoto(velden, deps({ zetFoto: async () => ({ ok: true, sein: 'mislukt' }) }).d))).toMatchObject({ ok: true, tekst: expect.stringContaining('oude foto') });
    });
    it('product weg: niets bewaard', async () => {
        const { d, log } = deps({ product: async () => null });
        expect((await plaatsProductfoto(velden, d)).ok).toBe(false);
        expect(log.paden).toEqual([]);
    });
    it('foto nog niet in het gesprek: niets bewaard, wel een zin wat te doen', async () => {
        const { d, log } = deps({ foto: async () => null });
        expect(await plaatsProductfoto(velden, d)).toMatchObject({ ok: false, fout: expect.stringContaining('nog een keer op Ja') });
        expect(log.paden).toEqual([]);
    });
    it('foto te klein of onleesbaar: niets bewaard', async () => {
        const { d, log } = deps({ versies: async () => [] });
        expect((await plaatsProductfoto(velden, d)).ok).toBe(false);
        expect(log.paden).toEqual([]);
    });
    it('opslaan mislukt halverwege: het product houdt zijn oude foto', async () => {
        const { d, log } = deps({ upload: async (pad) => !pad.endsWith('-960.webp') });
        expect((await plaatsProductfoto(velden, d)).ok).toBe(false);
        expect(log.gezet).toEqual([]);
    });
    it('de winkel weigert de foto: de reden komt terug', async () => {
        const { d } = deps({ zetFoto: async () => ({ ok: false, fout: 'Log opnieuw in.' }) });
        expect(await plaatsProductfoto(velden, d)).toEqual({ ok: false, fout: 'Log opnieuw in.' });
    });
});
