/**
 * Van een bier bij Elings naar een studiofoto in de huisstijl van de site.
 * Gemini mag mislukken of het product verschuiven: dan blijft het beeld van
 * stap 1 (echt product op de plaat) staan, en dat staat in de uitslag.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { knipProduct } from '../studiofoto';
import type { ElingsProduct } from '../elings';
import { harmoniseer } from './gemini';
import { terugPlakken, verschuiving, zetOpPlaat } from './studio';
import { maatVan, TEMPLATES } from './templates';

export interface StudioUitslag {
    png: Buffer;
    stap: 'gemini' | 'alleen-plaat';
    reden?: string;
}

/** Hoeveel Gemini het product mag verplaatsen (gemiddeld verschil 0–255, na vervagen). */
const MAX_VERSCHUIVING = 22;

export async function studiofotoVoorBier(p: Pick<ElingsProduct, 'fotoUrl' | 'verpakking'>, inhoudCl: number, opties: { gemini?: typeof harmoniseer } = {}): Promise<StudioUitslag> {
    if (!p.fotoUrl) throw new Error('geen foto bij Elings');
    const maat = maatVan(p.verpakking === 'fust' ? null : p.verpakking, inhoudCl);
    if (!maat) throw new Error(`geen standaardmaat voor ${p.verpakking ?? '?'} ${inhoudCl} cl`);
    const T = TEMPLATES.bier;
    const bron = Buffer.from(await (await fetch(`${p.fotoUrl}${p.fotoUrl.includes('?') ? '&' : '?'}width=1600`)).arrayBuffer());
    const product = await knipProduct(bron);
    if (!product) throw new Error('product niet uit de foto te knippen (geen witte achtergrond?)');
    const plaat = await readFile(join(process.cwd(), 'public', T.plaat));
    const op = await zetOpPlaat(product, plaat, T, maat, p.verpakking === 'blik');
    try {
        const g = await (opties.gemini ?? harmoniseer)(op.png, T.prompt);
        const v = await verschuiving(op.png, g, T, op.kader);
        if (v > MAX_VERSCHUIVING) return { png: op.png, stap: 'alleen-plaat', reden: `Gemini verschoof het product (${v.toFixed(0)})` };
        return { png: await terugPlakken(g, op, T), stap: 'gemini' };
    } catch (e) {
        return { png: op.png, stap: 'alleen-plaat', reden: e instanceof Error ? e.message : String(e) };
    }
}
