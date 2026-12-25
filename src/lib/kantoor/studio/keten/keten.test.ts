import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { geminiUitsnede, productBreedte } from './opzetter';
import { knipBron, vormKlopt } from './knipper';
import { fotosVanPagina, fotoBruikbaar, groteVersie } from './fotozoeker';
import { bronSleutel } from './bronvastlegger';
import { foutenUitMetingen, foutenUitOordeel, isUitgebeten, type Metingen } from './keurmeester';
import { maakStudiofoto } from './studio';
import { droogBelichter, kiesBelichterModel, type Belichter } from './belichter';
import { BLIKKEN } from '../fotograaf';
import { bedrukking, etiketRijen, metaalRijen, staatGoed } from './rechtzetter';
import { kandidatenUitSerper, naamUitHandle, overzichtsblad } from './beeldzoeker';

/** Een nep-bronfoto: wit blik (wit etiket, blauwe banden, rode cirkel met "letters") op een wit vel. */
async function nepBlik(b = 900, h = 900): Promise<Buffer> {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${b}" height="${h}">
<rect width="${b}" height="${h}" fill="#fff"/>
<rect x="340" y="120" width="220" height="380" rx="18" fill="#c8c8c8"/>
<rect x="340" y="170" width="220" height="290" fill="#253c8c"/>
<ellipse cx="450" cy="315" rx="95" ry="140" fill="#f8f8f8"/>
<circle cx="450" cy="330" r="60" fill="#e0281c"/>
<rect x="410" y="320" width="80" height="16" fill="#fff"/>
<rect x="420" y="410" width="60" height="6" fill="#253c8c"/>
</svg>`;
    return sharp(Buffer.from(svg)).jpeg({ quality: 95 }).toBuffer();
}

/** Nep-Gemini: zoomt in rond de voet en schuift, zoals Gemini bij Hero deed. */
function zoomendeBelichter(s: number, schuif = -30): Belichter {
    return async (u, p) => {
        const d = await droogBelichter(u, p);
        const m = await sharp(d).metadata();
        const W = m.width!, H = m.height!;
        const g = await sharp(d).resize(Math.round(W * s), Math.round(H * s)).toBuffer();
        const x = Math.round((W * s - W) / 2), y = Math.max(0, Math.round((H * s - H) * 0.82) + schuif);
        return sharp(g).extract({ left: x, top: y, width: W, height: H }).resize(1024, 1536).jpeg().toBuffer();
    };
}

const goedOordeel = async () => ({ oordeel: { leesbaarheid: 95, druppels: 0, glans: 1, echtheid: 90, etiket_gelijk: true, verschillen: [] }, tokens: { in: 1000, uit: 50 } });

describe('Opzetter', () => {
    it('geeft Gemini een uitsnede waarin een laag 33cl-blik ~65% vult', () => {
        const k = { x: 625, y: 818, b: 350, h: 1150 }; // 48% van 2400
        const u = geminiUitsnede(k);
        expect(k.h / u.h).toBeGreaterThan(0.63);
        expect(k.h / u.h).toBeLessThan(0.67);
        expect(u.b / u.h).toBeCloseTo(2 / 3, 2);
        expect(u.y + u.h).toBeLessThanOrEqual(2400);
    });
    it('laat een groot blik (63%) in het hele beeld', () => {
        expect(geminiUitsnede({ x: 560, y: 468, b: 480, h: 1500 })).toEqual({ x: 0, y: 0, b: 1600, h: 2400 });
    });
    it('houdt het blik binnen 6% van de echte verhouding', () => {
        const m = BLIKKEN['standaard-33'];
        const echt = m.diameterMm / m.hoogteMm;
        expect(productBreedte(1000, m, echt * 1.3, 'blik')).toBe(Math.round(1000 * echt * 1.06));
        expect(productBreedte(1000, m, echt * 1.02, 'blik')).toBe(Math.round(1000 * echt * 1.02));
    });
});

describe('Knipper', () => {
    it('knipt een wit blik op een wit vel helemaal uit, niet alleen de rode cirkel', async () => {
        const k = await knipBron(await nepBlik());
        expect(k).not.toBeNull();
        expect(k!.breedte).toBeGreaterThan(210);
        expect(k!.hoogte).toBeGreaterThan(370);
    });
    it('laat een zachte schaduw onder het blik weg', async () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"><defs><radialGradient id="s"><stop offset="0" stop-color="#bbb"/><stop offset="1" stop-color="#fff"/></radialGradient></defs>
<rect width="900" height="900" fill="#fff"/><ellipse cx="450" cy="505" rx="200" ry="40" fill="url(#s)"/>
<rect x="340" y="120" width="220" height="380" rx="18" fill="#c8c8c8"/><rect x="340" y="170" width="220" height="290" fill="#253c8c"/></svg>`;
        const k = await knipBron(await sharp(Buffer.from(svg)).jpeg({ quality: 95 }).toBuffer());
        expect(k!.breedte).toBeLessThan(235);
        expect(k!.hoogte).toBeLessThan(395);
    });
    it('volgt bij een fles de hals, zonder wit papier mee te nemen', async () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="600" height="900" fill="#fff"/>
<path d="M270 100 H330 V260 Q390 340 390 420 V800 H210 V420 Q210 340 270 260 Z" fill="#6b3a10"/><rect x="210" y="500" width="180" height="200" fill="#1d6a80"/><rect x="210" y="560" width="60" height="6" fill="#fff"/></svg>`;
        const bron = await sharp(Buffer.from(svg)).jpeg({ quality: 95 }).toBuffer();
        const breedteOp = (k: { data: Buffer | Uint8Array; breedte: number }, y: number) => { let n = 0; for (let x = 0; x < k.breedte; x++) if (k.data[(y * k.breedte + x) * 4 + 3] > 128) n++; return n; };
        const fles = (await knipBron(bron, 'fles'))!, bol = (await knipBron(bron))!;
        expect(breedteOp(fles, 80)).toBeLessThan(70);
        expect(breedteOp(bol, 80)).toBeGreaterThan(80);
        expect(breedteOp(fles, 463)).toBeGreaterThan(170); // wit streepje in de rand van het etiket: gedicht
    });
    it('keurt een vorm af die niet bij het blik past', () => {
        const m = BLIKKEN['standaard-33'];
        expect(vormKlopt({ breedte: 190, hoogte: 200 }, m.diameterMm / m.hoogteMm)).toBe(false);
        expect(vormKlopt({ breedte: 220, hoogte: 380 }, m.diameterMm / m.hoogteMm)).toBe(true);
    });
});

describe('Studio-ketting (zonder AI)', () => {
    it('zet het echte etiket terug, ook als Gemini 8% inzoomt', async () => {
        const r = await maakStudiofoto(await nepBlik(), { verpakking: 'blik', inhoudCl: 33 }, { belichter: zoomendeBelichter(1.08), beoordeel: goedOordeel });
        const m = r.beste.keuring.metingen;
        expect(r.goed).toBe(true);
        expect(m.schaalPct).toBeGreaterThan(6);
        expect(m.schaalPct).toBeLessThan(10);
        expect(m.etiketGelijk).toBeGreaterThan(0.95);
        expect(m.vulPct).toBeCloseTo(47.9, 0);
        expect(m.voetPct).toBe(82);
        expect(m.tafelAfwijking).toBeLessThan(0.004);
        expect(r.pogingen).toHaveLength(1);
    }, 60000);
    it('keurt af en stopt na twee pogingen als Gemini te ver inzoomt', async () => {
        let n = 0;
        const r = await maakStudiofoto(await nepBlik(), { verpakking: 'blik', inhoudCl: 33 }, {
            belichter: async (u, p) => { n++; return zoomendeBelichter(1.4, 0)(u, p); }, beoordeel: goedOordeel,
        });
        expect(r.goed).toBe(false);
        expect(n).toBe(2);
    }, 60000);
    it('vraagt Claude niets als de code al afkeurt', async () => {
        let gevraagd = 0;
        await maakStudiofoto(await nepBlik(), { verpakking: 'blik', inhoudCl: 33 }, {
            pogingen: 1, belichter: zoomendeBelichter(1.4, 0), beoordeel: async () => { gevraagd++; return goedOordeel(); },
        });
        expect(gevraagd).toBe(0);
    }, 60000);
    it('weigert een bron waarvan de vorm niet klopt', async () => {
        const rond = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="#fff"/><circle cx="300" cy="300" r="150" fill="#e0281c"/></svg>')).jpeg().toBuffer();
        await expect(maakStudiofoto(rond, { verpakking: 'blik', inhoudCl: 33 }, { belichter: droogBelichter, oordeel: false })).rejects.toThrow(/bron onbruikbaar/);
    });
});

describe('Rechtzetter: natuurlijk of geplakt', () => {
    const goed = { sx: 1, sy: 1, dx: 0, dy: 0, gelijk: 0.93 };
    it('neemt de foto van het model alleen als basis als het product goed staat', () => {
        expect(staatGoed(goed, 1150)).toBe(true);
        expect(staatGoed({ ...goed, sx: 1.03 }, 1150)).toBe(false);
        expect(staatGoed({ ...goed, dy: 20 }, 1150)).toBe(false);
        expect(staatGoed({ ...goed, gelijk: 0.6 }, 1150)).toBe(false);
    });
    it('werkt natuurlijk bij een model dat niets verschuift, met het echte etiket', async () => {
        const r = await maakStudiofoto(await nepBlik(), { verpakking: 'blik', inhoudCl: 33 }, { belichter: droogBelichter, oordeel: false });
        expect(r.beste.keuring.metingen.manier).toBe('natuurlijk');
        expect(r.beste.keuring.metingen.etiketGelijk).toBeGreaterThan(0.95);
        expect(r.beste.keuring.fouten).toEqual([]);
    }, 60000);
    it('zet verkeerde letters van het model niet in de foto', async () => {
        const knoeier: Belichter = async (u, p) => {
            const d = await droogBelichter(u, p), m = await sharp(d).metadata();
            const [w, h] = [Math.round(m.width! * 0.1), Math.round(m.height! * 0.012)];
            const vlek = await sharp({ create: { width: w, height: h, channels: 3, background: '#000' } }).png().toBuffer();
            return sharp(d).composite([{ input: vlek, left: Math.round(m.width! / 2 - w / 2), top: Math.round(m.height! * 0.7) }]).jpeg().toBuffer();
        };
        const r = await maakStudiofoto(await nepBlik(), { verpakking: 'blik', inhoudCl: 33 }, { belichter: knoeier, oordeel: false });
        expect(r.beste.keuring.metingen.manier).toBe('natuurlijk');
        expect(r.beste.keuring.metingen.etiketGelijk).toBeGreaterThan(0.9);
    }, 60000);
    it('valt terug op de vaste set als het model inzoomt', async () => {
        const r = await maakStudiofoto(await nepBlik(), { verpakking: 'blik', inhoudCl: 33 }, { belichter: zoomendeBelichter(1.08), oordeel: false });
        expect(r.beste.keuring.metingen.manier).toBe('geplakt');
    }, 60000);
    it('herkent op een fles het etiket (kleur blijft) en het glas (kleur verandert)', () => {
        const b = 100, h = 400, bron = Buffer.alloc(b * h * 4, 255), foto = Buffer.alloc(b * h * 3);
        for (let y = 0; y < h; y++) for (let x = 0; x < b; x++) {
            const i = y * b + x, etiket = y >= 200 && y < 360;
            bron.set(etiket ? [40, 110, 130] : [230, 160, 20], i * 4);
            foto.set(etiket ? [30, 84, 100] : [120, 60, 20], i * 3); // etiket donkerder, glas bruin
        }
        const rij = etiketRijen(bron, foto, b, h);
        expect(rij[100]).toBe(0);
        expect(rij[280]).toBe(1);
        expect(rij[390]).toBe(0);
    });
    it('neemt het midden uit de bron en de rand en het metaal uit de foto', () => {
        const b = 200, h = 400, vol = Buffer.alloc(b * h * 4, 255), metaal = new Float32Array(h);
        metaal.fill(1, 0, 60);
        const m = bedrukking(vol, metaal, b, h);
        expect(m[200 * b + 100]).toBe(1);
        expect(m[200 * b]).toBe(0);
        expect(m[30 * b + 100]).toBe(0);
    });
});

describe('Keurmeester', () => {
    const basis: Metingen = { vulPct: 47.9, voetPct: 82, uitlijning: 0.9, schaalPct: 3, etiketGelijk: 0.99, glansPct: 0, tafelAfwijking: 0 };
    it('laat een goede foto door', () => expect(foutenUitMetingen(basis, 47.9)).toEqual([]));
    it('keurt maat, glans en een veranderd etiket af', () => {
        expect(foutenUitMetingen({ ...basis, vulPct: 52 }, 47.9).join()).toMatch(/Maat/);
        expect(foutenUitMetingen({ ...basis, glansPct: 9 }, 47.9).join()).toMatch(/Glans/);
        expect(foutenUitMetingen({ ...basis, etiketGelijk: 0.7 }, 47.9).join()).toMatch(/Etiket/);
    });
    it('telt alleen echt verlies als uitgebeten, niet wit dat al wit was', () => {
        expect(isUitgebeten(255, 248)).toBe(false); // Hero: wit etiket in warm licht
        expect(isUitgebeten(255, 120)).toBe(true); // rood of blauw dat wit wordt
        expect(isUitgebeten(240, 120)).toBe(false);
    });
    it('keurt op het oordeel van Claude af', () => {
        expect(foutenUitOordeel({ leesbaarheid: 95, druppels: 0, glans: 0, echtheid: 90, etiket_gelijk: false, verschillen: ['33cL ontbreekt'] }).join()).toMatch(/33cL ontbreekt/);
        expect(foutenUitOordeel({ leesbaarheid: 95, druppels: 0, glans: 0, echtheid: 60, etiket_gelijk: true, verschillen: [] }).join()).toMatch(/Echtheid/);
        expect(foutenUitOordeel(null)).toHaveLength(1);
    });
});

describe('Fotomodel', () => {
    it('keuze per foto gaat voor de server, en die voor de standaard', () => {
        expect(kiesBelichterModel(null, undefined)).toBe('gemini-nano-banana-3');
        expect(kiesBelichterModel(null, 'gemini-3-pro-image')).toBe('gemini-3-pro-image');
        expect(kiesBelichterModel('gemini-nano-banana-3', 'gemini-3-pro-image')).toBe('gemini-nano-banana-3');
    });
    it('weigert een onbekend model in plaats van stil iets anders te pakken', async () => {
        expect(() => kiesBelichterModel('nano-banana-9')).toThrow(/onbekend fotomodel/);
        await expect(maakStudiofoto(await nepBlik(), { verpakking: 'blik', inhoudCl: 33 }, { model: 'toString' })).rejects.toThrow(/onbekend fotomodel/);
    });
});

describe('Fotozoeker en Bronvastlegger', () => {
    it('haalt productfoto\'s van een pagina en laat logo\'s weg', () => {
        const html = `<meta property="og:image" content="//cdn.shopify.com/s/files/1/hero-33cl.jpg?v=1">
<img src="/assets/logo.png"><img data-src="https://shop.eu/media/catalog/product/h/e/hero.png">
<script>{"featured_image":"\\/\\/cdn.shopify.com\\/s\\/files\\/1\\/hero-front.jpg"}</script>`;
        expect(fotosVanPagina(html, 'https://shop.eu/p/hero')).toEqual([
            'https://cdn.shopify.com/s/files/1/hero-33cl.jpg?v=1&width=2000',
            'https://cdn.shopify.com/s/files/1/hero-front.jpg?width=2000',
            'https://shop.eu/media/catalog/product/h/e/hero.png',
        ]);
    });
    it('keurt een kleine of verkeerde foto af zonder AI', async () => {
        const g = { brouwerij: 'B', naam: 'H', inhoudCl: 33, verpakking: 'blik' as const };
        expect((await fotoBruikbaar(await nepBlik(), g)).reden).toMatch(/te klein/);
        const groot = await sharp(await nepBlik()).resize(1800, 1800).jpeg().toBuffer();
        expect(await fotoBruikbaar(groot, g)).toEqual({ ok: true, reden: 'bruikbaar' });
    });
    it('maakt een vaste sleutel per bier', () => {
        expect(bronSleutel({ brouwerij: 'Basqueland', naam: 'Hero', inhoudCl: 33 })).toBe('basqueland--hero--33cl');
        expect(bronSleutel({ brouwerij: 'Wild East', naam: 'Patience & Fortitude', inhoudCl: 47.3 })).toBe('wild-east--patience-fortitude--47_3cl');
    });
});

describe('Rechtzetter: blank metaal', () => {
    it('geeft hals en onderrand aan Gemini, het volle lijf blijft echt', () => {
        const b = 100, h = 200, rgba = new Uint8Array(b * h * 4);
        for (let y = 0; y < h; y++) {
            const breed = y < 30 ? 80 : y > 185 ? 85 : 100; // hals smaller, lijf vol, onderrand smaller
            for (let x = 0; x < breed; x++) rgba[(y * b + x + Math.round((b - breed) / 2)) * 4 + 3] = 255;
        }
        const w = metaalRijen(rgba, b, h);
        expect(w[5]).toBe(1);
        expect(w[100]).toBe(0);
        expect(w[34]).toBe(0);
        expect(w[198]).toBe(1);
    });
});

describe('Fotozoeker: grote versie', () => {
    it('vraagt de grote foto op', () => {
        expect(groteVersie('https://cdn.shopify.com/s/files/1/hero_600x.jpg?v=3')).toBe('https://cdn.shopify.com/s/files/1/hero.jpg?v=3&width=2000');
        expect(groteVersie('https://shop.es/wp-content/uploads/2026/01/hero-33cl-300x300.png')).toBe('https://shop.es/wp-content/uploads/2026/01/hero-33cl.png');
    });
});

describe('Beeldzoeker', () => {
    it('houdt alleen grote foto\'s van gewone winkels over, uniek', () => {
        const k = kandidatenUitSerper([
            { imageUrl: 'https://hoptimaal.nl/hero.jpg?v=1', imageHeight: 1200, imageWidth: 900, domain: 'hoptimaal.nl', link: 'https://hoptimaal.nl/p/hero' },
            { imageUrl: 'https://hoptimaal.nl/hero.jpg?v=2', imageHeight: 1200, domain: 'hoptimaal.nl' },
            { imageUrl: 'https://untappd.com/b/hero.jpg', imageHeight: 1500, domain: 'untappd.com' },
            { imageUrl: 'https://winkel.nl/klein.jpg', imageHeight: 300, domain: 'winkel.nl' },
            { imageUrl: 'https://elingscraftbeer.shop/hero.jpg', imageHeight: 900, domain: 'elingscraftbeer.shop' },
        ]);
        expect(k.map((x) => x.domein)).toEqual(['hoptimaal.nl']);
    });
    it('maakt een genummerd overzichtsblad', async () => {
        const f = await sharp({ create: { width: 300, height: 500, channels: 3, background: '#e0281c' } }).jpeg().toBuffer();
        const m = await sharp(await overzichtsblad([f, f, f, f])).metadata();
        expect(m.width).toBe(3 * 430 + 10);
        expect(m.height).toBe(2 * 430 + 10);
    });
});

describe('Beeldzoeker: naam en voorbeeld', () => {
    it('haalt de volledige naam uit de Elings-code', () => {
        expect(naamUitHandle('basqueland-hero-hazy-ipa-blik-24x33cl-006688', 'Basqueland')).toBe('hero hazy ipa');
        expect(naamUitHandle('outer-range-brewing-co-in-the-steep-ddh-strata-blik-12x44cl-017411', 'Outer Range')).toBe('in the steep ddh strata');
    });
    it('zet het voorbeeld R als eerste tegel', async () => {
        const f = await sharp({ create: { width: 300, height: 500, channels: 3, background: '#e0281c' } }).jpeg().toBuffer();
        const m = await sharp(await overzichtsblad([f, f, f], 420, f)).metadata();
        expect(m.height).toBe(2 * 430 + 10);
    });
    it('ziet een doorzichtige achtergrond als wit', async () => {
        const png = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"><rect x="340" y="120" width="220" height="380" rx="18" fill="#c8c8c8"/><rect x="340" y="170" width="220" height="290" fill="#253c8c"/></svg>')).png().toBuffer();
        const k = await knipBron(png);
        expect(k!.achtergrond).toEqual([255, 255, 255]);
        expect(k!.hoogte).toBeGreaterThan(370);
    });
});
