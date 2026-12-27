import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { kiesUitsnede, MATEN, RUIMTE, snijdUit, type Situatie } from './uitsnijden';

const FOTO = { b: 1666, h: 2212 };
/** Kaders uit de opdracht; de wig is die van de goedgekeurde bewerking. */
const s = (x: number, y: number, b: number, h: number, x0 = 0, x1 = FOTO.b): Situatie => ({ ...FOTO, product: { x, y, b, h }, bruikbaar: { x0, x1 } });
const VAULT = s(600, 780, 500, 1225, 21, 1663), KWINT = s(640, 205, 470, 1705, 39, 1657), PEYNAC = s(530, 165, 530, 1945, 34, 1661);
const maat = (n: string) => MATEN.find((m) => m.naam === n)!;
const kort = (sit: Situatie, n: string) => { const u = kiesUitsnede(sit, maat(n)); return u.ok === false ? 'nee' : u.uitsnede.ruimteVoorLogo || maat(n).boven === null ? 'ja' : 'zonder logo'; };

describe('de tabel uit de opdracht', () => {
    it.each([
        ['Vault City', VAULT, ['ja', 'ja', 'ja', 'nee']],
        ['De Kwint', KWINT, ['zonder logo', 'zonder logo', 'nee', 'nee']],
        ['Dom Peynac', PEYNAC, ['nee', 'nee', 'nee', 'nee']],
    ] as const)('%s', (_, sit, verwacht) => {
        expect(MATEN.map((m) => kort(sit, m.naam))).toEqual(verwacht);
        /* Zelfde foto op telefoonformaat (12 megapixel): zelfde uitkomst, en de banner valt nu af op het product. */
        const k = 4016 / FOTO.h, p = sit.product;
        const groot: Situatie = { b: 3024, h: 4016, product: { x: p.x * k, y: p.y * k, b: p.b * k, h: p.h * k }, bruikbaar: { x0: Math.ceil(sit.bruikbaar.x0 * k), x1: Math.floor(sit.bruikbaar.x1 * k) } };
        expect(MATEN.map((m) => kort(groot, m.naam))).toEqual(verwacht);
        expect(kiesUitsnede(groot, maat('banner'))).toEqual({ ok: false, reden: 'het product past er niet helemaal in' });
    });
});

describe('regels', () => {
    it('elke uitsnede bevat het hele product met ruimte, en nooit de wig', () => {
        let geteld = 0;
        for (let x = 0; x <= 1200; x += 150) for (let y = 0; y <= 1500; y += 150) for (const [b, h] of [[300, 300], [500, 1200], [900, 500], [460, 700]]) for (const m of MATEN) {
            const sit = s(x, y, b, h, 40, 1640), u = kiesUitsnede(sit, m);
            if (u.ok === false) continue;
            geteld++;
            const v = u.uitsnede.vlak, boven = u.uitsnede.ruimteVoorLogo ? m.boven! : RUIMTE, e = 1e-6;
            expect(v.x).toBeGreaterThanOrEqual(40);
            expect(v.x + v.b).toBeLessThanOrEqual(1640);
            expect(v.y).toBeGreaterThanOrEqual(0);
            expect(v.y + v.h).toBeLessThanOrEqual(FOTO.h);
            expect(x - v.x).toBeGreaterThanOrEqual(RUIMTE * v.b - e);
            expect(v.x + v.b - x - b).toBeGreaterThanOrEqual(RUIMTE * v.b - e);
            expect(y - v.y).toBeGreaterThanOrEqual(boven * v.h - e);
            expect(v.y + v.h - y - h).toBeGreaterThanOrEqual(RUIMTE * v.h - e);
            expect(v.b).toBeGreaterThanOrEqual(m.b); // nooit vergroten
            expect(Math.abs(v.h / v.b - m.h / m.b)).toBeLessThan(0.001); // nooit uitrekken
        }
        expect(geteld).toBeGreaterThan(100);
    });
    it('te kleine foto: geen vergroting, wel een reden', () => {
        const u = kiesUitsnede({ b: 900, h: 1200, product: { x: 300, y: 400, b: 200, h: 300 }, bruikbaar: { x0: 0, x1: 900 } }, maat('post'));
        expect(u).toEqual({ ok: false, reden: 'de foto is te klein (nodig: 1080 × 1350 pixels)' });
    });
    it('dichtbij: alleen dan mag de rand door het product, en dan is er geen plek voor het logo', () => {
        const vol = s(0, 0, 1666, 2212);
        expect(kiesUitsnede(vol, maat('post')).ok).toBe(false);
        const u = kiesUitsnede(vol, maat('post'), true);
        expect(u.ok && u.uitsnede.ruimteVoorLogo).toBe(false);
        expect(u.ok).toBe(true);
    });
});

it('levert elke maat op de pixel, zonder lege rand, en meldt wat afvalt', async () => {
    const rgb = Buffer.alloc(FOTO.b * FOTO.h * 3, 120);
    for (let y = 0; y < FOTO.h; y++) rgb.fill(0, y * FOTO.b * 3, (y * FOTO.b + 21) * 3); // de lege wig links
    const p = VAULT.product, uit = await snijdUit({ rgb, ...FOTO, bruikbaar: VAULT.bruikbaar, product: { x: p.x / FOTO.b, y: p.y / FOTO.h, b: p.b / FOTO.b, h: p.h / FOTO.h } });
    expect(uit.beelden.map((k) => k.naam)).toEqual(['post', 'story', 'vierkant']);
    expect(uit.meldingen).toEqual(['Geen banner: de foto is te klein (nodig: 1800 × 1200 pixels).']);
    for (const k of uit.beelden) {
        const m = await sharp(k.jpeg).metadata(), st = await sharp(k.jpeg).stats();
        expect([m.width, m.height]).toEqual([maat(k.naam).b, maat(k.naam).h]);
        expect(st.channels[0].min).toBeGreaterThan(110);
    }
});
