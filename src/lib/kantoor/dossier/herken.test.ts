import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { nepSupabase } from '../nepSupabase.test-helper';
import { eenKeerVragen, identiteiten, magToevoegen, naamOpPapier, voegToe, voorstelLeverancier, zoekLeverancier, type Bekend, type LevRij } from './herken';
import { draaiLevering, type Hulp } from './levering';
import { createHash } from 'node:crypto';

/* Verzonnen nummers. */
const lev = (id: number, naam: string, extra: Partial<LevRij> = {}): LevRij => ({ id, naam, kvk: null, btw_nummer: null, iban: null, archived_at: null, ...extra });
const KOP = { kvk: '12345678', btwNummer: 'NL999999999B01', iban: 'GB82 WEST 1234 5698 7654 32' };
const IBAN2 = 'DE89 3704 0044 0532 0130 00';
const bekend = (o: Partial<Bekend> = {}): Bekend => ({ alle: [], eigen: [{ kvk: '87654321' }], eerder: [], ...o });

describe('Van wie is deze factuur', () => {
    it('de naam telt alleen als hij bij de afzender én op het papier staat', () => {
        expect(naamOpPapier('De Kwint', null, 'Brouwerij de Kwint')).toBe('De Kwint');
        expect(naamOpPapier('De Kwint', null, 'Brouwerij Anders')).toBeNull();
        expect(naamOpPapier('Onbekend', 'a@b.test', 'De Kwint')).toBeNull();
    });
    it('herkent een leverancier aan zijn eerste factuur, ook zonder bewaarde nummers', () => {
        const b = bekend({ alle: [lev(1, 'De Kwint'), lev(2, 'Ander')], eerder: [{ leverancierId: 1, kop: KOP }, { leverancierId: 1, kop: { ...KOP, iban: IBAN2 } }] });
        expect(zoekLeverancier(KOP, b)).toMatchObject({ soort: 'gekoppeld', id: '1' });
        /* De eerste factuur is de maat, niet de laatste. */
        expect(zoekLeverancier({ ...KOP, iban: IBAN2 }, b)).toMatchObject({ soort: 'iban_afwijkend', id: '1' });
    });
    it('wat bij de leverancier staat gaat voor; een nummer van een ander, van ons of van een gearchiveerde telt niet', () => {
        const vast = bekend({ alle: [lev(1, 'A', { iban: IBAN2 })], eerder: [{ leverancierId: 1, kop: KOP }] });
        expect(identiteiten(vast)[0]).toMatchObject({ kvk: KOP.kvk, iban: IBAN2 });
        expect(identiteiten(bekend({ alle: [lev(1, 'A'), lev(2, 'B', { kvk: KOP.kvk })], eerder: [{ leverancierId: 1, kop: KOP }] }))[0].kvk).toBeNull();
        expect(identiteiten(bekend({ alle: [lev(1, 'A')], eigen: [{ kvk: KOP.kvk }], eerder: [{ leverancierId: 1, kop: KOP }] }))[0].kvk).toBeNull();
        expect(zoekLeverancier(KOP, bekend({ alle: [lev(1, 'A', { archived_at: 'x' })], eerder: [{ leverancierId: 1, kop: KOP }] })).soort).toBe('geen');
    });
    it('voegt alleen toe als alles klopt en er nog niemand op lijkt', () => {
        expect(magToevoegen('De Kwint', KOP, bekend({ alle: [lev(1, 'Slagerij Test')] }))).toBe(true);
        expect(magToevoegen(null, KOP, bekend())).toBe(false);
        expect(magToevoegen('Zomaar iemand', KOP, bekend())).toBe(false);
        expect(magToevoegen('De Kwint', { ...KOP, kvk: null, btwNummer: null }, bekend())).toBe(false);
        expect(magToevoegen('De Kwint', { ...KOP, kvk: '123' }, bekend())).toBe(false);
        expect(magToevoegen('De Kwint', { ...KOP, kvk: '87654321' }, bekend())).toBe(false);
        expect(magToevoegen('De Kwint', KOP, bekend({ alle: [lev(1, 'Brouwerij de Kwint')] }))).toBe(false);
        expect(magToevoegen('De Kwint', KOP, bekend({ alle: [lev(1, 'Kwint', { archived_at: 'x' })] }))).toBe(false);
        expect(magToevoegen('De Kwint', KOP, bekend({ alle: [lev(1, 'Ander', { archived_at: 'x', kvk: KOP.kvk })] }))).toBe(false);
    });
    it('zet een bekende zonder nummers klaar als vraag, maar kiest nooit bij twijfel', () => {
        const geen = { soort: 'geen' as const, reden: 'geen nummer bekend' };
        const een = [lev(1, 'Bierbrouwerij de Kwint'), lev(2, 'Slagerij Test')];
        expect(voorstelLeverancier('De Kwint', geen, een)).toBe(1);
        expect(voorstelLeverancier(null, geen, een)).toBeNull();
        expect(voorstelLeverancier('De Kwint', undefined, een)).toBeNull();
        expect(voorstelLeverancier('De Kwint', { soort: 'eigen_bedrijf' } as never, een)).toBeNull();
        expect(voorstelLeverancier('De Kwint', geen, [...een, lev(3, 'De Kwint Horeca', { archived_at: 'x' })])).toBeNull();
        for (const eigen of [{ kvk: '1' }, { btw_nummer: '1' }, { iban: '1' }, { archived_at: 'x' }]) expect(voorstelLeverancier('De Kwint', geen, [lev(1, 'De Kwint', eigen)])).toBeNull();
        /* En koppelen op naam gebeurt nog steeds niet. */
        expect(zoekLeverancier(KOP, bekend({ alle: een })).soort).toBe('geen');
    });
    it('was een ander net voor, dan geen tweede en geen fout', async () => {
        const sb = { from: () => ({ insert: () => ({ select: async () => ({ data: null, error: { code: '23505', message: 'dubbel' } }) }) }) } as unknown as SupabaseClient;
        expect(await voegToe(sb, 'org', 'De Kwint')).toBeNull();
    });
    it('vraagt dezelfde nummers één keer; andere nummers blijven een eigen vraag', () => {
        const n = (o = {}) => ({ kvk: '12345678', btw: null as string | null, iban: null as string | null, ...o });
        const rijen = [{ l: 1, nieuweNummers: n() }, { l: 1, nieuweNummers: n({ iban: 'X1' }) }, { l: 1, nieuweNummers: n({ iban: 'X 1' }) }, { l: 1, nieuweNummers: n({ iban: 'X2' }) }, { l: 2, nieuweNummers: n() }, { l: 3, nieuweNummers: null }];
        expect(eenKeerVragen(rijen, (r) => r.l).map((r) => r.nieuweNummers !== null)).toEqual([false, true, false, true, true, false]);
    });
});

/* ---------- de hele ronde ---------- */

const PAPIER = ['Brouwerij de Kwint', 'KvK 12345678', 'NL999999999B01'];
const bytes = (t: string) => Buffer.from(`%PDF-1.7 ${t}`);
const hash = (t: string) => createHash('sha256').update(bytes(t)).digest('hex');
const LEZING = { kop: { ...KOP, iban: null, factuurnummer: 'K-1' }, regels: [], credit: false };

function wachtend(o: { leveranciers?: LevRij[]; papier?: string[]; plan?: Record<string, unknown>[]; dossier?: Record<string, unknown>; rpc?: Record<string, unknown>; aantal?: number; weg?: boolean } = {}) {
    const n = o.aantal ?? 1;
    const reeks = Array.from({ length: n }, (_, i) => i + 1);
    const { client, db } = nepSupabase({
        mail_berichten: reeks.map((i) => ({ id: `m${i}`, organization_id: 'org', user_id: 'u', gmail_id: `g${i}`, van_naam: 'De Kwint', van_email: 'x@kwint.test', onderwerp: 'Factuur', ontvangen_at: '2026-10-01T08:00:00Z', map: 'facturen', heeft_bijlage: true })),
        leveranciers: (o.leveranciers ?? []).map((l) => ({ ...l, organization_id: 'org' })), settings: [], kantoor_kettingsoorten: [],
        kantoor_post: reeks.map((i) => ({ id: `p${i}`, organization_id: 'org', bericht_id: `gmail:g${i}`, hash: hash(`${i}`) })),
        kantoor_ketens: reeks.map((i) => ({ id: `k${i}`, organization_id: 'org', soort: 'levering', bron_type: 'kantoor_post', bron_id: `p${i}`, created_at: `2026-12-2${i}T05:00:00Z`, plan: { stap: 'geplaatst', dossier_id: `d${i}`, lezing: LEZING, koppeling: { soort: 'geen', reden: '' }, ...o.plan?.[i - 1] } })),
        kantoor_dossiers: reeks.map((i) => ({ id: `d${i}`, organization_id: 'org', status: 'wacht_op_leverancier', soort: 'inkoopfactuur', vraag: null, leverancier_id: null, ...o.dossier })),
    });
    const geroepen: string[] = [];
    /* Een leverancier heeft een gewoon getal als nummer; de nep-database geeft tekst. */
    const van = (client as unknown as { from: (t: string) => { insert: (r: object) => unknown } }).from;
    (client as unknown as { from: unknown }).from = (t: string) => {
        const q = van(t);
        if (t !== 'leveranciers') return q;
        const zet = q.insert;
        q.insert = (r) => zet({ id: 101 + db.leveranciers.length, ...r });
        return q;
    };
    let gmail = 0;
    const sb = client as unknown as SupabaseClient & { rpc: unknown };
    sb.rpc = (async (f: string, a: Record<string, unknown>) => {
        geroepen.push(f);
        if (f === 'kantoor_taken_maak') return { data: 1, error: null };
        if (f !== 'kantoor_dossier_leverancier') throw new Error(`onverwacht: ${f}`);
        if (o.rpc) return o.rpc;
        Object.assign(db.kantoor_dossiers.find((d) => d.id === a.p_dossier_id)!, { leverancier_id: a.p_leverancier_id, status: 'open' });
        return { data: { ok: true }, error: null };
    }) as never;
    const hulp: Hulp = {
        haalBijlagen: async (m) => { gmail++; return o.weg ? [] : [{ naam: 'f.pdf', mime: 'application/pdf', bytes: bytes(m.gmail_id.slice(1)) }]; },
        leesPaginas: async () => [o.papier ?? PAPIER], magLezen: async () => null, leesAi: async () => { throw new Error('nooit betalen'); },
    };
    return { db, geroepen, gmail: () => gmail, plan: (i = 0) => db.kantoor_ketens[i].plan as Record<string, unknown>, draai: () => draaiLevering(sb, hulp, { nu: new Date('2026-12-23T05:00:00Z') }) };
}

describe('Wachtende facturen zoeken zelf hun leverancier', () => {
    it('opent de factuur, voegt de leverancier toe zonder nummers en koppelt; de tweede volgt op nummer', async () => {
        const t = wachtend({ aantal: 2 });
        expect(await t.draai()).toMatchObject({ herkend: 2, mislukt: 0, kosten_cents: 0 });
        expect(t.db.leveranciers).toHaveLength(1);
        expect(t.db.leveranciers[0]).toMatchObject({ organization_id: 'org', naam: 'De Kwint', type: 'inkoop' });
        expect(t.db.leveranciers[0]).not.toHaveProperty('kvk');
        expect([t.plan(0).koppeling, t.plan(1).koppeling]).toMatchObject([{ soort: 'gekoppeld', via: 'papier' }, { soort: 'gekoppeld', via: 'kvk' }]);
        expect(t.geroepen).toEqual(['kantoor_dossier_leverancier', 'kantoor_taken_maak', 'kantoor_dossier_leverancier', 'kantoor_taken_maak']);
        expect(await t.draai()).toMatchObject({ herkend: 0 });
        expect(t.gmail()).toBe(2);
    });
    it('staat de naam er niet op, lijkt er al een op of is het bestand weg: het blijft een vraag en de mail gaat maar één keer open', async () => {
        for (const o of [{ papier: ['Iets anders'] }, { leveranciers: [lev(5, 'Brouwerij De Kwint')] }, { weg: true }]) {
            const t = wachtend(o);
            await t.draai(); await t.draai();
            expect([t.gmail(), t.geroepen, t.db.leveranciers.length]).toEqual([1, [], o.leveranciers?.length ?? 0]);
        }
    });
    it('stond de factuur er al, dan geen taken; die vraag is voor Mathijs', async () => {
        const t = wachtend({ leveranciers: [lev(5, 'X', { kvk: KOP.kvk })], rpc: { data: { ok: false, botst_met: 'd9' }, error: null } });
        await t.draai();
        expect(t.geroepen).toEqual(['kantoor_dossier_leverancier']);
        const open = wachtend({ dossier: { vraag: 'zelfde factuur' } });
        await open.draai();
        expect([open.gmail(), open.geroepen]).toEqual([0, []]);
    });
    it('wat Mathijs dubbel noemde blijft liggen, en zijn eigen keuze net ervoor is geen fout', async () => {
        const d = wachtend({ plan: [{ dubbel: { door: 'u', op: 'x' } }] });
        await d.draai();
        expect(d.gmail()).toBe(0);
        const t = wachtend({ leveranciers: [lev(5, 'X', { kvk: KOP.kvk })], rpc: { data: null, error: { code: '22023', message: 'wacht niet' } } });
        expect(await t.draai()).toMatchObject({ herkend: 0, mislukt: 0 });
    });
    it('een ander rekeningnummer dan bekend: niet koppelen, wel waarschuwen', async () => {
        const t = wachtend({ leveranciers: [lev(5, 'X', { kvk: KOP.kvk, iban: IBAN2 })], plan: [{ lezing: { ...LEZING, kop: { ...LEZING.kop, iban: KOP.iban } } }] });
        await t.draai();
        expect([t.plan().koppeling, t.geroepen]).toMatchObject([{ soort: 'iban_afwijkend' }, []]);
    });
    it('ging het koppelen na het toevoegen mis, dan volgende keer dezelfde leverancier', async () => {
        const rpc = { data: null as unknown, error: { code: 'XX000', message: 'weg' } as unknown };
        const t = wachtend({ rpc });
        expect(await t.draai()).toMatchObject({ mislukt: 1 });
        Object.assign(rpc, { data: { ok: true }, error: null });
        expect(await t.draai()).toMatchObject({ herkend: 1, mislukt: 0 });
        expect(t.db.leveranciers).toHaveLength(1);
    });
});
