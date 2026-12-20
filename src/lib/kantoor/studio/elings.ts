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
import { terugPlakken, zetOpPlaat, zoekProduct } from './studio';
import { maatVan, TEMPLATES, type StudioTemplate } from './templates';

export interface StudioUitslag {
    png: Buffer;
    stap: 'gemini' | 'alleen-plaat';
    /** Het ruwe beeld van Gemini, voor de controle. */
    ruw?: Buffer;
    reden?: string;
}

/** Zo goed moeten de contouren van het product in het beeld van Gemini overeenkomen (0–1). */
const MIN_GELIJK = 0.55;

export async function studiofotoVoorBier(p: Pick<ElingsProduct, 'fotoUrl' | 'verpakking'>, inhoudCl: number, opties: { gemini?: typeof harmoniseer; template?: StudioTemplate; plaat?: Buffer } = {}): Promise<StudioUitslag> {
    if (!p.fotoUrl) throw new Error('geen foto bij Elings');
    const maat = maatVan(p.verpakking === 'fust' ? null : p.verpakking, inhoudCl);
    if (!maat) throw new Error(`geen standaardmaat voor ${p.verpakking ?? '?'} ${inhoudCl} cl`);
    const T = opties.template ?? TEMPLATES.bier;
    const bron = Buffer.from(await (await fetch(`${p.fotoUrl}${p.fotoUrl.includes('?') ? '&' : '?'}width=1600`)).arrayBuffer());
    const product = await knipProduct(bron);
    if (!product) throw new Error('product niet uit de foto te knippen (geen witte achtergrond?)');
    const plaat = opties.plaat ?? await readFile(join(process.cwd(), 'public', T.plaat));
    const op = await zetOpPlaat(product, plaat, T, maat, p.verpakking === 'blik');
    try {
        const g = await (opties.gemini ?? harmoniseer)(op.png, T.prompt);
        const plek = await zoekProduct(op, g, T);
        if (plek.score < MIN_GELIJK) return { png: op.png, ruw: g, stap: 'alleen-plaat', reden: `Gemini veranderde de vorm (gelijk ${plek.score.toFixed(2)})` };
        return { png: await terugPlakken(g, op, T, plek), ruw: g, stap: 'gemini', reden: `verschoven ${plek.dx},${plek.dy} · gelijk ${plek.score.toFixed(2)}` };
    } catch (e) {
        return { png: op.png, stap: 'alleen-plaat', reden: e instanceof Error ? e.message : String(e) };
    }
}
