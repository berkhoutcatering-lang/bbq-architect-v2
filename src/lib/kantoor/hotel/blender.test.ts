import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    ANKER, RIJEN, buisPunt, inVeelhoek, kortstePad, MAX_ZICHTBAAR, opPad, padLengte, rijVoorStatus, tekenVolgorde,
    voorgronden, zichtbarePoppen, type KamerBeeld,
} from './blender';

const map = path.resolve(__dirname, '../../../../public/beeld/blender/kamers');
const lees = (slug: string): KamerBeeld => JSON.parse(fs.readFileSync(path.join(map, `${slug}.json`), 'utf8'));
const V2 = ['penthouse', 'secretariaat', 'lobby', 'onderhoud', 'bibliotheek', 'factuur-prijs', 'ontvangst', 'bierkenner',
    'etalage', 'keuken', 'bestellen', 'cijfers', 'studio', 'beeld', 'klant', 'ideeen'];
const poppen = path.resolve(__dirname, '../../../../public/beeld/blender/poppetjes');

describe('rijVoorStatus', () => {
    it('volgt alleen de status van de opdracht', () => {
        expect(rijVoorStatus('bezig')).toBe('typen');
        expect(rijVoorStatus('wacht_op_jou')).toBe('hand-op');
        expect(rijVoorStatus('vast')).toBe('vast');
        expect(rijVoorStatus('klaar')).toBe('stempel');
        expect(rijVoorStatus('wacht')).toBe('bladeren');
        expect(rijVoorStatus(null)).toBe('koffie');
        expect(rijVoorStatus(null, { kamerUit: true })).toBe('slapen');
        expect(rijVoorStatus('bezig', { lopend: true })).toBe('lopen');
    });
});

describe('zichtbarePoppen', () => {
    it('toont hooguit vijf, wie iets van jou nodig heeft eerst', () => {
        const p = [
            { id: 'a', status: 'bezig' as const }, { id: 'b', status: null }, { id: 'c', status: 'wacht_op_jou' as const },
            { id: 'd', status: 'bezig' as const }, { id: 'e', status: 'vast' as const }, { id: 'f', status: 'wacht' as const },
            { id: 'g', status: 'bezig' as const },
        ];
        const z = zichtbarePoppen(p);
        expect(z).toHaveLength(MAX_ZICHTBAAR);
        expect(z.map((x) => x.id).slice(0, 2)).toEqual(['c', 'e']);
        expect(z.map((x) => x.id)).not.toContain('b');
    });
});

describe('opPad', () => {
    const pad = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }];
    it('loopt langs de stukken en weet de richting', () => {
        expect(padLengte(pad)).toBe(150);
        expect(opPad(pad, 50)).toMatchObject({ x: 50, y: 0, spiegel: false, klaar: false });
        expect(opPad(pad, 125)).toMatchObject({ x: 100, y: 25 });
        expect(opPad(pad, 999)).toMatchObject({ x: 100, y: 50, klaar: true });
        expect(opPad([{ x: 10, y: 0 }, { x: 0, y: 0 }], 5).spiegel).toBe(true);
    });
});

describe.each(V2)('kamer %s (Blender v2)', (slug) => {
    const k = lees(slug);

    it('heeft dag, avond, voorgronden, lagen, route, verboden en plekken', () => {
        expect(k.avond).toBe(`${slug}_avond.png`);
        expect(voorgronden(k).length).toBeGreaterThan(0);
        expect(k.lagen?.length).toBeGreaterThan(0);
        expect(k.looproute?.punten.length).toBeGreaterThan(5);
        expect(k.verboden?.length).toBeGreaterThan(0);
        expect(k.plekken?.length).toBeGreaterThan(0);
        for (const l of [...voorgronden(k), ...(k.lagen ?? [])]) {
            expect(fs.existsSync(path.join(map, l.bestand)), l.bestand).toBe(true);
            expect(fs.existsSync(path.join(map, l.bestand_avond)), l.bestand_avond).toBe(true);
            expect(l.id.startsWith(`${slug}.`)).toBe(true);
        }
    });

    it('elke plek heeft een bestaand sta-punt en elk punt is bereikbaar', () => {
        const ids = new Set(k.looproute!.punten.map((p) => p.id));
        for (const p of k.plekken!) {
            expect(ids.has(p.sta), p.id).toBe(true);
            expect(p.id.startsWith(`${slug}.`)).toBe(true);
            expect(kortstePad(k, 'ingang', p.sta), p.id).not.toBeNull();
        }
        for (const id of ids) expect(kortstePad(k, 'ingang', id), id).not.toBeNull();
    });

    it('routepunten liggen niet in een verboden vlak (behalve de zitplek)', () => {
        for (const p of k.looproute!.punten) {
            if (p.id.startsWith('zit')) continue;
            for (const v of k.verboden!) expect(inVeelhoek(p, v.punten), `${p.id} in ${v.id}`).toBe(false);
        }
    });

    it('zitten mag alleen als laatste stap', () => {
        if (k.zit.length === 0) return;
        const pad = kortstePad(k, 'ingang', 'zit_1')!;
        expect(pad.at(-1)).toBe('zit_1');
        expect(pad.at(-2)).toBe('stoel_1');
        const via = kortstePad(k, 'stoel_1', 'stoel_2')!;
        expect(via.some((id) => id.startsWith('zit'))).toBe(false);
    });

    it('stoel komt over een zittend poppetje heen, bureau niet', () => {
        if (k.zit.length === 0) return;
        const zit = k.zit[0];
        const volg = tekenVolgorde(k, [{ id: 'pop', y: zit.y }], new Set());
        const i = (id: string) => volg.findIndex((s) => (s.soort === 'pop' ? s.id : s.laag.id) === id);
        expect(i(`${slug}.stoel_1`)).toBeGreaterThan(i('pop'));
        expect(i(`${slug}.bureau_1`)).toBeLessThan(i('pop'));
    });

    it('een laag op een bureau komt boven dat bureau', () => {
        for (const l of k.lagen ?? []) {
            if (!l.op) continue;
            const meubel = voorgronden(k).find((v) => v.id === l.op)!;
            expect(l.z).toBeGreaterThan(meubel.z);
        }
    });

    it('buizenpost loopt van in via station naar uit', () => {
        const b = k.buizenpost!;
        expect(buisPunt(k, 'binnen', 0)).toEqual({ x: b.in.x, y: b.in.y });
        expect(buisPunt(k, 'binnen', 1)).toEqual({ x: b.station.x, y: b.station.y });
        expect(buisPunt(k, 'buiten', 1)).toEqual({ x: b.uit.x, y: b.uit.y });
    });
});

describe('poppetjes', () => {
    const namen = fs.readdirSync(poppen).filter((f) => f.endsWith('.json')).map((f) => f.replace('.json', ''));
    it('alle types staan erin, met 2 tot 3 kleuren per algemeen type', () => {
        for (const t of ['robot', 'manager', 'reviewer', 'monteur', 'postbode']) {
            const n = namen.filter((x) => x.startsWith(`${t}-`)).length;
            expect(n, t).toBeGreaterThanOrEqual(2);
            expect(n, t).toBeLessThanOrEqual(3);
        }
        expect(namen).toContain('mathijs');
        expect(namen).toContain('medewerker');
        expect(namen.filter((x) => !x.includes('-') && x !== 'mathijs' && x !== 'medewerker')).toHaveLength(14);
    });
    it.each(namen)('%s: 10 rijen, anker 128,244, hesje en sheet bestaan', (n) => {
        const j = JSON.parse(fs.readFileSync(path.join(poppen, `${n}.json`), 'utf8'));
        expect(j.rijen).toEqual([...RIJEN]);
        expect(j.anker).toEqual([ANKER.x, ANKER.y]);
        expect(j.cel).toBe(256);
        expect(fs.existsSync(path.join(poppen, `${n}.png`))).toBe(true);
        expect(fs.existsSync(path.join(poppen, 'hesje', `${n}.png`))).toBe(true);
    });
    it('schaduw bestaat', () => expect(fs.existsSync(path.join(poppen, 'schaduw.png'))).toBe(true));
});
