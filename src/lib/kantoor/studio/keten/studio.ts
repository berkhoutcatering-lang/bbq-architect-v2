/**
 * De Studio-ketting (manager = software): Opzetter → Belichter → Rechtzetter →
 * Keurmeester. Hooguit twee pogingen; twee keer afgekeurd = op Mathijs' lijst.
 * Slaat zelf niets op en publiceert niets.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BIER_SETS, welkBlik, type BierSet } from '../fotograaf';
import { knipBron, vormKlopt } from './knipper';
import { BELICHTERS, belichterPrompt, geminiBelichter, kiesBelichterModel, type Belichter, type BelichterModel } from './belichter';
import { beoordeel, foutenUitMetingen, foutenUitOordeel, meet, type Keuring } from './keurmeester';
import { zetOp, type Verpakking } from './opzetter';
import { zetRecht } from './rechtzetter';
import sharp from 'sharp';

/** Prijzen per miljoen tokens (USD) voor de kostenschatting; de Kostenteller meet het echt. */
export const CLAUDE_PRIJS = { in: 3, uit: 15 } as const;
export const USD_NAAR_EUR = 0.92;

export interface Poging { jpg: Buffer; keuring: Keuring; ruw?: Buffer }
export interface StudioUitslag {
    goed: boolean;
    beste: Poging;
    pogingen: Poging[];
    kosten: { usd: number; eur: number; gemini: number; claudeTokens: { in: number; uit: number } };
    opzet: Buffer;
    vulPct: number;
    /** Het fotomodel; null als er geen Gemini gebruikt is (droog of bewaard beeld). */
    model: BelichterModel | null;
}

export interface StudioOpties {
    set?: BierSet;
    pogingen?: number;
    belichter?: Belichter;
    /** Fotomodel voor deze foto; anders de instelling op de server. */
    model?: string | null;
    /** false = geen Claude-oordeel (gratis proef). */
    oordeel?: boolean;
    beoordeel?: typeof beoordeel;
}

export async function maakStudiofoto(bronFoto: Buffer, v: Verpakking, o: StudioOpties = {}): Promise<StudioUitslag> {
    // Eerst het model: een typefout mag niets kosten.
    const model = o.belichter ? null : kiesBelichterModel(o.model);
    const product = await knipBron(bronFoto, v.verpakking);
    if (!product) throw new Error('product niet uit de bronfoto te knippen (geen effen achtergrond?)');
    if (v.verpakking === 'blik') {
        const maat = welkBlik(v.inhoudCl, product.hoogte / product.breedte);
        if (!vormKlopt(product, maat.diameterMm / maat.hoogteMm)) {
            throw new Error(`uitgeknipte vorm past niet bij een ${maat.naam} (${(product.breedte / product.hoogte).toFixed(2)} i.p.v. ${(maat.diameterMm / maat.hoogteMm).toFixed(2)}): bron onbruikbaar`);
        }
    }
    const setFoto = await readFile(join(process.cwd(), 'public', BIER_SETS[o.set ?? 'olijf-staal']));
    const op = await zetOp(product, setFoto, v);
    const uitsnede = await sharp(op.opzet).extract({ left: op.uitsnede.x, top: op.uitsnede.y, width: op.uitsnede.b, height: op.uitsnede.h }).jpeg({ quality: 95 }).toBuffer();
    const bron = await sharp(product.data, { raw: { width: product.breedte, height: product.hoogte, channels: 4 } }).png().toBuffer();
    const belichter = o.belichter ?? geminiBelichter(model!);
    const max = Math.min(2, o.pogingen ?? 2);
    const pogingen: Poging[] = [];
    let gemini = 0;
    const tokens = { in: 0, uit: 0 };
    for (let i = 0; i < max; i++) {
        const ruw = await belichter(uitsnede, belichterPrompt(v.verpakking));
        if (model) gemini++;
        const r = await zetRecht(op, ruw);
        const metingen = await meet(op, r);
        const fouten = foutenUitMetingen(metingen, +(op.vul * 100).toFixed(1));
        let oordeel;
        // Claude alleen als de code-metingen goed zijn: anders is het geld weg.
        if (!fouten.length && o.oordeel !== false) {
            const b = await (o.beoordeel ?? beoordeel)(r.jpg, bron);
            tokens.in += b.tokens.in; tokens.uit += b.tokens.uit;
            oordeel = b.oordeel ?? undefined;
            fouten.push(...foutenUitOordeel(b.oordeel));
        }
        pogingen.push({ jpg: r.jpg, ruw, keuring: { goed: !fouten.length, fouten, metingen, oordeel } });
        if (!fouten.length) break;
    }
    const goede = pogingen.find((p) => p.keuring.goed);
    const usd = gemini * (model ? BELICHTERS[model] : 0) + (tokens.in * CLAUDE_PRIJS.in + tokens.uit * CLAUDE_PRIJS.uit) / 1e6;
    return {
        goed: !!goede,
        beste: goede ?? pogingen.reduce((a, b) => (b.keuring.fouten.length < a.keuring.fouten.length ? b : a)),
        pogingen,
        kosten: { usd: +usd.toFixed(3), eur: +(usd * USD_NAAR_EUR).toFixed(3), gemini, claudeTokens: tokens },
        opzet: op.opzet,
        vulPct: +(op.vul * 100).toFixed(1),
        model,
    };
}
