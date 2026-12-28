/**
 * Eén plek voor schaduw of echt (keuring 22 december, vraag "Staat schaduw op
 * één plek?"). De hoofdschakelaar is kantoor_kettingsoorten. Alle gegevens verzonnen.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { nepSupabase } from './nepSupabase.test-helper';
import { kies, laadWachtend, maakOchtendlijsten } from './ochtendlijst';
import { stuurOpenMeldingen } from './pusher';
import { laadModi, modusVan, standVan, zetOnbekendeMailOp } from './schaduw';

const UNIEK = {
    kantoor_lijsten: [['organization_id', 'datum']],
    kantoor_keuzes: [['organization_id', 'datum', 'keten_id'], ['organization_id', 'datum', 'positie']],
};
const ZEVEN_UUR = new Date('2026-12-22T06:00:00Z');
const ketting = (id: string, p: Record<string, unknown> = {}) => ({
    id, organization_id: 'org', soort: 'drank', titel: id, status: 'wacht_op_jou', modus: 'echt', akkoord_niveau: 2,
    plan: { leverancier: 'Test' }, created_at: `2026-12-1${id.slice(-1)}T05:00:00Z`, gepusht_at: null, ...p,
});
const telefoon = [{ id: 'p1', organization_id: 'org', user_id: 'eigenaar', endpoint: 'https://push.example/1', p256dh: 'x', auth: 'y' }];
const kantoor = (modus: string | null, ketens = [ketting('k1')]) => nepSupabase({
    organization_members: [{ organization_id: 'org', user_id: 'eigenaar', role: 'Admin', status: 'active' }],
    kantoor_ketens: ketens, kantoor_push_abonnementen: telefoon,
    kantoor_kettingsoorten: modus ? [{ soort: 'drank', modus }] : [],
}, UNIEK);

describe('De regel', () => {
    it('alleen echt als de schakelaar én de ketting op echt staan; onbekend is schaduw', () => {
        const aan = new Map([['drank', 'echt' as const]]), uit = new Map([['drank', 'schaduw' as const]]);
        expect(standVan(aan, { soort: 'drank', modus: 'echt' })).toBe('echt');
        expect(standVan(uit, { soort: 'drank', modus: 'echt' })).toBe('schaduw');
        expect(standVan(aan, { soort: 'drank', modus: 'schaduw' })).toBe('schaduw');
        expect(standVan(aan, { soort: 'twijfel', modus: 'echt' })).toBe('schaduw');
        for (const raar of [null, undefined, '', 'ECHT']) expect(standVan(aan, { soort: 'drank', modus: raar })).toBe('schaduw');
        expect(modusVan(aan, 'drank')).toBe('echt');
        expect(modusVan(aan, 'studio')).toBe('schaduw');
    });
    it('iets anders dan echt in de tabel is schaduw', async () => {
        const { client } = nepSupabase({ kantoor_kettingsoorten: [{ soort: 'a', modus: 'echt' }, { soort: 'b', modus: 'aan' }, { soort: 'c', modus: null }] });
        expect([...(await laadModi(client))]).toEqual([['a', 'echt'], ['b', 'schaduw'], ['c', 'schaduw']]);
    });
});

describe.each([['schaduw'], [null]])('Een lopende ketting die nog op echt staat, met de schakelaar op %s', (modus) => {
    it('telt als schaduw', async () => {
        const { client } = kantoor(modus);
        expect((await laadWachtend(client, 'org')).map((k) => k.modus)).toEqual(['schaduw']);
    });
    it('komt niet op de ochtendlijst en geeft geen melding', async () => {
        const { client, db } = kantoor(modus);
        const stuur = vi.fn(async () => ({ statusCode: 201 }));
        expect(await maakOchtendlijsten(client, stuur, ZEVEN_UUR)).toMatchObject({ keuzes: 0, gepusht: 0 });
        expect(await stuurOpenMeldingen(client, stuur, ZEVEN_UUR)).toMatchObject({ kettingen: 0, verstuurd: 0 });
        expect(stuur).not.toHaveBeenCalled();
        expect(db.kantoor_keuzes ?? []).toEqual([]);
    });
});

describe('De schakelaar gaat om terwijl er al een lijst ligt', () => {
    it('een tik verandert niets en zegt waarom', async () => {
        const { client, db } = kantoor('echt');
        await maakOchtendlijsten(client, null, ZEVEN_UUR);
        db.kantoor_kettingsoorten[0].modus = 'schaduw';
        const r = await kies(client, 'org', db.kantoor_keuzes[0].id as string, 'A');
        expect(r).toEqual({ ok: false, fout: 'Dit staat nu op schaduw. Er is niets veranderd.' });
        expect(db.kantoor_ketens[0].status).toBe('wacht_op_jou');
        expect(db.kantoor_keuzes[0].gekozen ?? null).toBeNull();
    });
    it('de melding die nog niet weg was, gaat niet meer weg, ook niet als je al iets koos', async () => {
        const { client, db } = kantoor('echt', [ketting('k1'), ketting('k2')]);
        await maakOchtendlijsten(client, null, ZEVEN_UUR);
        await kies(client, 'org', db.kantoor_keuzes[0].id as string, 'A');
        db.kantoor_kettingsoorten[0].modus = 'schaduw';
        const stuur = vi.fn(async () => ({ statusCode: 201 }));
        await maakOchtendlijsten(client, stuur, ZEVEN_UUR);
        expect(stuur).not.toHaveBeenCalled();
        expect(db.kantoor_lijsten[0].gepusht_at ?? null).toBeNull();
    });
});

it('wat je al koos, ook "later", komt niet meer in de melding', async () => {
    const { client, db } = kantoor('echt');
    await maakOchtendlijsten(client, null, ZEVEN_UUR);
    await kies(client, 'org', db.kantoor_keuzes[0].id as string, 'C');
    const stuur = vi.fn(async () => ({ statusCode: 201 }));
    await maakOchtendlijsten(client, stuur, ZEVEN_UUR);
    expect(stuur).not.toHaveBeenCalled();
});

describe('De schakelaar is even niet te lezen', () => {
    const hapert = (client: unknown, keer: number) => {
        const echt = client as { from(t: string): unknown };
        return { from: (t: string) => (t === 'kantoor_kettingsoorten' && keer-- > 0
            ? { select: async () => ({ data: null, error: { message: 'even weg' } }) } : echt.from(t)) } as never;
    };
    it('dan gebeurt er niets, en de volgende ronde maakt de lijst alsnog', async () => {
        const { client, db } = kantoor('echt');
        const wankel = hapert(client, 1);
        expect(await maakOchtendlijsten(wankel, null, ZEVEN_UUR)).toMatchObject({ mislukt: 1, lijsten: 0 });
        expect(db.kantoor_lijsten ?? []).toEqual([]);
        expect(await maakOchtendlijsten(wankel, null, ZEVEN_UUR)).toMatchObject({ mislukt: 0, lijsten: 1, keuzes: 1 });
    });
    it('een tik verandert dan niets', async () => {
        const { client, db } = kantoor('echt');
        await maakOchtendlijsten(client, null, ZEVEN_UUR);
        await expect(kies(hapert(client, 1), 'org', db.kantoor_keuzes[0].id as string, 'A')).rejects.toThrow('even weg');
        expect(db.kantoor_ketens[0].status).toBe('wacht_op_jou');
    });
});

describe('De schakelaar op echt', () => {
    it('nieuw echt werk komt door; oud schaduwwerk wordt niet alsnog echt', async () => {
        const { client, db } = kantoor('echt', [ketting('k1'), ketting('k2', { modus: 'schaduw' })]);
        const stuur = vi.fn(async () => ({ statusCode: 201 }));
        expect(await stuurOpenMeldingen(client, stuur, ZEVEN_UUR)).toMatchObject({ kettingen: 1, verstuurd: 1 });
        await maakOchtendlijsten(client, null, ZEVEN_UUR);
        expect(db.kantoor_keuzes.map((k) => k.keten_id)).toEqual(['k1']);
        expect(await kies(client, 'org', db.kantoor_keuzes[0].id as string, 'A')).toEqual({ ok: true, ketting: 'klaar' });
    });
});

it('niemand beslist zelf: alleen schaduw.ts leest de schakelaar of zoekt op modus', () => {
    const bestanden = (map: string): string[] => readdirSync(map).flatMap((n) => {
        const p = join(map, n);
        return statSync(p).isDirectory() ? bestanden(p) : /\.tsx?$/.test(n) && !/\.test/.test(n) ? [p] : [];
    });
    const zelf = bestanden('src').filter((p) => /kantoor_kettingsoorten['"`]|\.eq\(['"]modus['"]|modus: *['"]schaduw['"] as const/.test(readFileSync(p, 'utf8')));
    expect(zelf).toEqual([join('src', 'lib', 'kantoor', 'schaduw.ts')]);
});

describe('de knop voor onbekende mail', () => {
    it('zet alleen onbekende mail om; de andere proefstanden blijven zoals ze zijn', async () => {
        const { client, db } = nepSupabase({ kantoor_kettingsoorten: ['drank', 'twijfel', 'levering'].map((soort) => ({ soort, modus: 'schaduw' })) });
        await zetOnbekendeMailOp(client, 'echt');
        expect(db.kantoor_kettingsoorten.map((r) => r.modus)).toEqual(['schaduw', 'echt', 'schaduw']);
        await zetOnbekendeMailOp(client, 'schaduw');
        expect(db.kantoor_kettingsoorten.every((r) => r.modus === 'schaduw')).toBe(true);
    });
});
