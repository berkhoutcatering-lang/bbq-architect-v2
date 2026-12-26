import { beforeEach, describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import type { VraagKamer } from '../kamers/claude';

const nep = vi.hoisted(() => ({ create: vi.fn(), opties: vi.fn(), log: vi.fn() }));
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create: nep.create }; constructor(o: unknown) { nep.opties(o); } } }));
vi.mock('@/lib/aiUsageServer', () => ({ logAiUsageServer: nep.log }));

import { kamerClaude, KAMER_MODEL } from '../kamers/claude';
import { kijkbeeld, KIJKER_MODEL, KIJKER_SCHEMA, kijkNaarFoto, stelAf } from './kijker';

const foto = (b = 2400, h = 3200) => sharp({ create: { width: b, height: h, channels: 3, background: '#665544' } });
const goed = {
    oordeel: 'Donkere fles.', producten: 1, product: { x: 300, y: 100, b: 300, h: 1000 }, etiket: { y0: 600, y1: 900 }, neutraal: { x: 90, y: 1180 },
    witbalans: 0.5, lichtProduct: 1.1, lichtAchtergrond: 0.1, schaduw: 0.2, verzadiging: 1.1,
};
const antwoordt = (json: unknown) => vi.fn<VraagKamer>(async () => ({ json, tekst: '', kostenCents: 1 }));

describe('Fotokijker', () => {
    it('rekent pixels om naar delen van de foto', async () => {
        const r = await kijkNaarFoto(antwoordt(goed), await foto().jpeg().toBuffer(), 'drank');
        expect(r.standen.product).toEqual({ x: 300 / 900, y: 100 / 1200, b: 300 / 900, h: 1000 / 1200 });
        expect(r.standen.etiket).toEqual({ y0: 0.5, y1: 0.75 });
        expect(r.standen.neutraal).toEqual({ x: 0.1, y: 1180 / 1200 });
        expect(r.voorstel.lichtProduct).toBe(1.1);
        expect(r.meldingen).toEqual([]);
    });

    it('stuurt de foto klein, rechtop en zonder gegevens van de telefoon', async () => {
        const bron = await foto().withExif({ IFD0: { Make: 'Telefoon' } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
        const k = await kijkbeeld(bron), m = await sharp(k.jpeg).metadata();
        expect([k.b, k.h, m.width, m.height]).toEqual([1200, 900, 1200, 900]);
        expect(m.exif).toBeUndefined();
    });

    it('noemt de testfoto nooit en laat het eigen voorbeeld weg', async () => {
        const v = antwoordt(goed), bron = await foto().jpeg().toBuffer();
        await kijkNaarFoto(v, bron, 'drank');
        await kijkNaarFoto(v, bron, 'drank', { zonderVoorbeeld: 'vault-city' });
        const [a, b] = v.mock.calls.map(([o]) => o);
        expect(JSON.stringify([a.systeem, a.vraag])).not.toMatch(/kwint|1\.25|zwart op zwart/i);
        expect(a.vraag).toContain('0.72');
        expect(a.vraag).toContain('900 pixels breed en 1200 pixels hoog');
        expect(b.vraag).not.toContain('0.72');
        expect(b.vraag).toContain('0.78');
    });

    it('gebruikt geen onzinplekken', async () => {
        const r = await kijkNaarFoto(antwoordt({ ...goed, product: { x: 850, y: 100, b: 400, h: 2000 }, etiket: { y0: 900, y1: 600 }, neutraal: { x: -5, y: 10 } }), await foto().jpeg().toBuffer(), 'drank');
        expect(r.standen.product!.x + r.standen.product!.b).toBeCloseTo(1);
        expect(r.standen.etiket).toBeNull();
        expect(r.standen.neutraal).toBeNull();
        const leeg = await kijkNaarFoto(antwoordt({ ...goed, product: { x: 2000, y: 0, b: 10, h: 10 } }), await foto().jpeg().toBuffer(), 'drank');
        expect(leeg.standen.product).toBeNull();
        expect(leeg.meldingen).toHaveLength(1);
    });

    it('zoekt de witte plek nooit op het product', async () => {
        const r = await kijkNaarFoto(antwoordt({ ...goed, neutraal: { x: 400, y: 700 } }), await foto().jpeg().toBuffer(), 'drank');
        expect(r.standen).toMatchObject({ neutraal: null, witbalans: 0 });
        expect(r.meldingen).toHaveLength(1);
    });

    it('komt met de antwoorden van de drie proeven dicht bij wat Mathijs goedkeurde', () => {
        const basis = { product: null, etiket: null, neutraal: { x: 0, y: 1 }, witbalans: 0.4, verzadiging: 1.03 };
        for (const [ai, goedgekeurd] of [[[0.95, 0.1, 0.16], [1.25, 0.15, 0.22]], [[0.45, 0.05, 0.08], [0.72, 0.12, 0.1]], [[0.45, 0.05, 0.11], [0.78, 0.12, 0.14]]]) {
            const s = stelAf({ ...basis, lichtProduct: ai[0], lichtAchtergrond: ai[1], schaduw: ai[2] }, 'drank');
            [s.lichtProduct, s.lichtAchtergrond, s.schaduw].forEach((v, i) => expect(Math.abs(v - goedgekeurd[i])).toBeLessThan(0.04));
            expect(s.witbalans).toBe(0.52);
        }
    });

    it('maakt kaas en vlees niet lichter of feller dan de AI voorstelde', () => {
        for (const soort of ['kaas', 'vlees', 'onbekend'] as const) expect(stelAf({ product: null, etiket: null, neutraal: null, witbalans: 0.4, lichtProduct: 0.3, lichtAchtergrond: 0.1, schaduw: 0.1, verzadiging: 1.1 }, soort))
            .toMatchObject({ witbalans: 0, lichtProduct: 0.3, lichtAchtergrond: 0.1, schaduw: 0.1, verzadiging: 1 });
    });

    it('geeft bij de tweede poging de reden mee', async () => {
        const v = antwoordt(goed), r = await kijkNaarFoto(v, await foto().jpeg().toBuffer(), 'drank');
        await kijkNaarFoto(v, await foto().jpeg().toBuffer(), 'drank', { terug: { voorstel: r.voorstel, reden: 'te licht' } });
        expect(v.mock.calls[0][0].vraag).not.toContain('afgekeurd');
        expect(v.mock.calls[1][0].vraag).toMatch(/"lichtProduct":1\.1.*afgekeurd: "te licht"/);
    });

    it('een onvolledig antwoord is een fout', async () => {
        const bron = await foto().jpeg().toBuffer();
        await expect(kijkNaarFoto(antwoordt(null), bron, 'drank')).rejects.toThrow();
        await expect(kijkNaarFoto(antwoordt({ ...goed, schaduw: undefined }), bron, 'drank')).rejects.toThrow();
    });
});

describe('kamerClaude', () => {
    const wie = { orgId: 'o', userId: null, kamer: 'beeld', agent: 'fotokijker' };
    const bericht = (stop_reason: string) => ({ stop_reason, content: [{ type: 'text', text: '{"a":1}' }], usage: { input_tokens: 2000, output_tokens: 2000 } });
    beforeEach(() => { nep.create.mockReset(); nep.opties.mockReset(); nep.log.mockReset().mockResolvedValue(undefined); });

    it('laat bestaande aanroepen precies zoals ze waren', async () => {
        nep.create.mockResolvedValue(bericht('max_tokens'));
        const r = await kamerClaude(wie)({ systeem: 's', vraag: 'v' });
        expect(r.json).toEqual({ a: 1 });
        expect(nep.create).toHaveBeenCalledWith({
            model: KAMER_MODEL, max_tokens: 1500, system: [{ type: 'text', text: 's', cache_control: { type: 'ephemeral' } }],
            messages: [{ role: 'user', content: [{ type: 'text', text: 'v' }] }],
        });
        expect(nep.opties.mock.calls[0][0]).not.toHaveProperty('maxRetries');
    });

    it('geeft model, denkstand, schema en meer beelden door', async () => {
        nep.create.mockResolvedValue(bericht('end_turn'));
        const beeld = { mediaType: 'image/jpeg' as const, base64: 'x' };
        await kamerClaude(wie)({ systeem: 's', vraag: 'v', beeld: [beeld, beeld], model: KIJKER_MODEL, effort: 'medium', schema: KIJKER_SCHEMA });
        const o = nep.create.mock.calls[0][0];
        expect(o.model).toBe('claude-sonnet-5-6');
        expect(o.output_config).toEqual({ effort: 'medium', format: { type: 'json_schema', schema: KIJKER_SCHEMA } });
        expect(o.messages[0].content.map((c: { type: string }) => c.type)).toEqual(['image', 'image', 'text']);
        expect(nep.opties.mock.calls[0][0]).toHaveProperty('maxRetries', 0);
    });

    it.each(['max_tokens', 'refusal', 'schema_enforcement_failed'])('met schema is %s een fout, en de kosten staan toch genoteerd', async (reden) => {
        nep.create.mockResolvedValue(bericht(reden));
        await expect(kamerClaude(wie)({ systeem: 's', vraag: 'v', schema: KIJKER_SCHEMA })).rejects.toThrow(reden);
        expect(nep.log).toHaveBeenCalledOnce();
        expect(nep.log.mock.calls[0][0].cost_eur_cents).toBeGreaterThan(0);
    });
});
