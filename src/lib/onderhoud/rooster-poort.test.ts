/**
 * Een geplande taak die niet langs de inlogpoort komt, loopt nooit en zegt niets: Vercel krijgt een
 * doorverwijzing naar /login en het logboek blijft leeg. Zo stonden twee taken maandenlang stil.
 * Daarom: elke taak in vercel.json mag langs de poort, bestaat echt en schrijft onder zijn eigen naam.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import vercel from '../../../vercel.json';
import { bestandVoor } from './reparatie';
import { taakVanPad } from './taken';

const HOOFD = path.resolve(__dirname, '../../..');
const poort = /const PUBLIC_ROUTES\s*=\s*\[([^\]]*)\]/.exec(readFileSync(path.join(HOOFD, 'src/proxy.ts'), 'utf8'));
const open = Array.from((poort?.[1] ?? '').matchAll(/'([^']+)'/g), (m) => m[1]);
const magErlangs = (pad: string) => open.some((r) => (r.endsWith('/') ? pad.startsWith(r) : pad === r || pad.startsWith(`${r}/`)));

describe('elke geplande taak', () => {
    for (const pad of new Set(vercel.crons.map((c) => c.path.split('?')[0]))) {
        it(`${pad} komt langs de inlogpoort en schrijft in het logboek`, () => {
            const bestand = `src/app${pad}/route.ts`;
            expect(magErlangs(pad)).toBe(true);
            expect(existsSync(path.join(HOOFD, bestand))).toBe(true);
            expect(readFileSync(path.join(HOOFD, bestand), 'utf8')).toContain(`metLogboek('${taakVanPad(pad)}'`);
            expect(bestandVoor(taakVanPad(pad))).toBe(bestand);
        });
    }
});
