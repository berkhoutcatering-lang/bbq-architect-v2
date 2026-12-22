import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { bezetting, hotelView, kamerView, popVoor } from './bezetting';
import { kortstePad, MAX_ZICHTBAAR } from './blender';
import { HOTEL_KAMERS, isAvond, plaatsen, type AppKamer } from './plaatsen';
import { KAMERS, kamerVan } from './register';
import { bordNu, bouwStand, type OpdrachtRij } from './stand';
import { rondeBronnen } from './voorbeeldRonde';
import { voorbeeldBronnen } from './voorbeeld';

const NU = new Date('2026-12-22T09:00:00Z');
const map = path.resolve(__dirname, '../../../../public/beeld/hotel');
const kamerBeeld = (s: string): AppKamer => JSON.parse(fs.readFileSync(path.join(map, 'kamers', `${s}.json`), 'utf8'));
const rij = (wie: string, status: OpdrachtRij['status'], extra: Partial<OpdrachtRij> = {}): OpdrachtRij => ({
    id: `${wie}-${status}-${extra.created_at ?? ''}`, keten_id: 'k', kamer: 'factuur-prijs', wie, onderwerp: 'x', status, kosten_cents: 0, fout: null, created_at: NU.toISOString(), ...extra,
});

describe('welk poppetje bij welke taak', () => {
    const fp = kamerVan('factuur-prijs')!;
    it('software is een robot, AI het gezicht van de kamer, controle de reviewer', () => {
        expect(popVoor(fp, 'artikelmatcher')).toMatchObject({ soort: 'software', sheet: expect.stringMatching(/^robot-/) });
        expect(popVoor(fp, 'factuurlezer')).toMatchObject({ soort: 'ai', sheet: 'bram', rol: 'Factuurlezer' });
        expect(popVoor(fp, 'factuurkeurder').sheet).toMatch(/^reviewer-/);
        expect(popVoor(fp, 'manager').sheet).toMatch(/^manager-/);
        expect(popVoor(fp, 'medewerker').sheet).toBe('medewerker');
        expect(popVoor(kamerVan('onderhoud')!, 'logboeklezer').sheet).toMatch(/^monteur-/);
    });
    it('geen software-rol heeft een gezicht met naam, geen AI-rol met een gezicht is een robot', () => {
        for (const k of KAMERS) for (const a of k.agents) {
            const p = popVoor(k, a.id);
            if (!a.ai) expect(p.sheet, a.id).toMatch(/^(robot|monteur)-/);
        }
    });
    it('twee AI-taken in een kamer: het gezicht toont de dringendste, de andere telt als buiten beeld', () => {
        const b = bezetting(fp, bordNu([rij('factuurlezer', 'bezig'), rij('marktprijszoeker', 'vast')], NU));
        expect(b.zichtbaar).toHaveLength(1);
        expect(b.zichtbaar[0]).toMatchObject({ id: 'bram', status: 'vast', rol: 'Marktprijszoeker' });
        expect(b.buitenBeeld).toBe(1);
    });
});

describe('elk onderdeel heeft een eigen kamer', () => {
    it('elke kamer uit het register staat in het gebouw, met tekening', () => {
        for (const k of KAMERS) expect(HOTEL_KAMERS as readonly string[], k.slug).toContain(k.slug);
        for (const s of HOTEL_KAMERS) for (const f of [`${s}.webp`, `${s}_avond.webp`, `${s}-lagen.webp`, `${s}-lagen_avond.webp`]) expect(fs.existsSync(path.join(map, 'kamers', f)), f).toBe(true);
    });
    it('elke AI-rol heeft een gezicht, nooit een robot', () => {
        for (const k of KAMERS) for (const a of k.agents.filter((x) => x.ai)) expect(popVoor(k, a.id).sheet, `${k.slug} ${a.id}`).not.toMatch(/^(robot|monteur)-/);
    });
    it('een volle kamer past: vijf poppetjes op eigen plekken', () => {
        for (const k of KAMERS) {
            const st = (['bezig', 'vast', 'wacht_op_jou', 'klaar', 'wacht', 'bezig', 'bezig'] as const);
            const b = bezetting(k, bordNu([...k.agents.map((a) => a.id), k.reviewer.id, 'manager'].map((w, i) => rij(w, st[i % st.length], { id: `${k.slug}${i}` })), NU));
            const p = plaatsen(kamerBeeld(k.slug), b.zichtbaar);
            expect(new Set(p.map((x) => x.punt)).size, k.slug).toBe(p.length);
        }
    });
});

describe('bord', () => {
    it('een tweede poging vervangt de eerste, en klaar van gisteren is weg', () => {
        const b = bordNu([
            rij('factuurlezer', 'vast', { created_at: '2026-12-22T07:00:00Z' }), rij('factuurlezer', 'klaar', { created_at: '2026-12-22T08:00:00Z' }),
            rij('margebewaker', 'klaar', { created_at: '2026-12-21T08:00:00Z' }),
        ], NU);
        expect(b.map((x) => [x.wie, x.status])).toEqual([['factuurlezer', 'klaar']]);
    });
    it('leeg bord: lege, rustige kamers, ook als geplande taken wel gedraaid hebben', () => {
        const s = bouwStand({ ...voorbeeldBronnen(NU), opdrachten: [], keuzes: [] });
        for (const v of hotelView(s)) { expect(v.poppen, v.slug).toEqual([]); expect(v.lagen).toEqual([]); }
        expect(kamerView('secretariaat', s).zin).toBe('Rustig');
    });
    it('leeg bord, maar een taak is stuk of er ligt een levering: nooit "Rustig"', () => {
        const s = bouwStand({ ...voorbeeldBronnen(NU), opdrachten: [], teUitpakken: 1, bolletjes: [{ taak: 'onderhoud', kleur: 'rood', reden: 'Mislukt: timeout', laatsteRun: null }] });
        expect(kamerView('ontvangst', s)).toMatchObject({ zin: 'Wacht op jou', lampje: 'wacht_op_jou', poppen: [] });
        expect(kamerView('onderhoud', s)).toMatchObject({ zin: 'Iets zit vast', lampje: 'vast', letOp: 'Mislukt: timeout', poppen: [] });
    });
});

describe('plaatsen in de getekende kamers', () => {
    const stappen = rondeBronnen(NU).map((r) => hotelView(bouwStand(r.bronnen)));
    it.each(stappen.map((v, i) => [i, v] as const))('stap %i: hooguit vijf, elk op een eigen, bereikbare plek', (_i, views) => {
        for (const v of views) {
            const k = kamerBeeld(v.slug);
            const p = plaatsen(k, v.poppen);
            expect(p.length).toBeLessThanOrEqual(MAX_ZICHTBAAR);
            expect(new Set(p.map((x) => x.punt)).size, v.slug).toBe(p.length);
            for (const x of p) if (x.punt !== 'baas') expect(kortstePad(k, 'voor_m', x.punt), `${v.slug} ${x.punt}`).not.toBeNull();
            for (const q of v.poppen) expect(fs.existsSync(path.join(map, 'poppetjes', `${q.sheet}.webp`)), q.sheet).toBe(true);
            for (const l of v.lagen) expect(k.stukken.some((s) => s.id === l), l).toBe(true);
        }
    });
    it('elke rol in deze kamers heeft een beeld in de app', () => {
        for (const s of HOTEL_KAMERS) {
            const k = kamerVan(s);
            if (!k) continue;
            for (const wie of [...k.agents.map((a) => a.id), k.reviewer.id, 'manager', 'medewerker', 'mathijs']) {
                const f = `${popVoor(k, wie).sheet}.webp`;
                expect(fs.existsSync(path.join(map, 'poppetjes', f)), f).toBe(true);
            }
        }
    });
    it('avond is van 18:00 tot 07:00', () => {
        expect(isAvond(new Date('2026-12-22T16:59:00Z'))).toBe(false);
        expect(isAvond(new Date('2026-12-22T17:00:00Z'))).toBe(true);
        expect(isAvond(new Date('2026-12-22T05:59:00Z'))).toBe(true);
    });
});
