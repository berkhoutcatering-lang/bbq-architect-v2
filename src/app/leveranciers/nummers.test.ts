/** Nummers van een leverancier lezen en bewaren. Alle gegevens verzonnen. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

let rol: string | null;
let rijen: Record<string, unknown>[];
let leesfout: Record<string, boolean>;
let eigen: Record<string, unknown> | null;
let schrijffout: { code?: string; message: string } | null;
let tussendoor: boolean;
const geschreven: { waarden: Record<string, unknown>; filter: Record<string, unknown> }[] = [];

function tabel(t: string) {
    const filter: Record<string, unknown> = {};
    let waarden: Record<string, unknown> | null = null;
    const uit = () => {
        if (waarden) { if (tussendoor) return { data: [], error: null }; if (!schrijffout) geschreven.push({ waarden, filter }); return { data: schrijffout ? null : [{ id: 1 }], error: schrijffout }; }
        if (leesfout[t]) return { data: null, error: { message: 'even weg' } };
        if (t === 'organization_members') return { data: rol ? [{ organization_id: 'org', role: rol }] : [], error: null };
        if (t === 'settings') return { data: eigen ? [eigen] : [], error: null };
        return { data: rijen, error: null };
    };
    const q: Record<string, unknown> = {
        eq: (k: string, v: unknown) => { filter[k] = v; return q; }, is: (k: string, v: unknown) => { filter[k] = v; return q; }, update: (w: Record<string, unknown>) => { waarden = w; return q; },
        maybeSingle: async () => { const u = uit(); return { ...u, data: (u.data as unknown[] | null)?.[0] ?? null }; },
        then: (ok: (v: unknown) => unknown) => Promise.resolve(uit()).then(ok),
    };
    for (const f of ['select', 'limit']) q[f] = () => q;
    return q;
}
vi.mock('@/lib/supabase-server', () => ({ createServerSupabase: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u' } } }) }, from: tabel }) }));

import { bewaarNummers, leesNummers } from './nummers';

const OUD = 'GB82 WEST 1234 5698 7654 32';
const NIEUW = 'DE89 3704 0044 0532 0130 00';
beforeEach(() => {
    eigen = { kvk: '11111111', btw: '', btw_nummer: 'NL000000001B01', iban: 'NL91 ABNA 0417 1643 00' }; tussendoor = false;
    rol = 'Admin'; leesfout = {}; schrijffout = null; geschreven.length = 0;
    rijen = [{ id: 1, naam: 'Testbrouwer', kvk: null, btw_nummer: null, iban: OUD }, { id: 2, naam: 'Testgroothandel', kvk: '12345678', btw_nummer: null, iban: null }];
});

describe('leesNummers', () => {
    it('geeft de nummers van deze leverancier', async () => { expect(await leesNummers(1)).toEqual({ data: { naam: 'Testbrouwer', kvk: '', btw: '', iban: OUD } }); });
    it('alleen voor de eigenaar', async () => { rol = 'Medewerker'; expect(await leesNummers(1)).toEqual({ error: 'Alleen de eigenaar kan deze nummers invullen.' }); });
    it('leesfout is geen leeg formulier', async () => { leesfout.leveranciers = true; expect(await leesNummers(1)).toEqual({ error: 'Ik kan de gegevens nu niet lezen. Probeer het zo nog eens.' }); });
    it('een leverancier die er niet is', async () => { expect(await leesNummers(9)).toEqual({ error: 'Deze leverancier is niet gevonden.' }); });
});

describe('bewaarNummers', () => {
    it('bewaart zoals ingevoerd, leeg wordt leeg, en alleen bij de eigen organisatie', async () => {
        expect(await bewaarNummers({ id: 1, kvk: ' 8765 4321 ', btw: '', iban: OUD })).toEqual({ data: true });
        expect(geschreven).toEqual([{ waarden: { kvk: '8765 4321', btw_nummer: null, iban: OUD }, filter: { id: 1, organization_id: 'org', iban: OUD } }]);
    });
    it('een medewerker kan niets bewaren', async () => { rol = 'Medewerker'; expect(await bewaarNummers({ id: 1, kvk: '87654321', btw: '', iban: OUD })).toHaveProperty('error'); expect(geschreven).toEqual([]); });
    it('een fout nummer, ons eigen nummer of dat van een ander wordt niet bewaard', async () => {
        for (const kvk of ['123', '11111111', '1234 5678']) expect(await bewaarNummers({ id: 1, kvk, btw: '', iban: OUD })).toHaveProperty('fouten.kvk');
        expect(geschreven).toEqual([]);
    });
    it('een ander rekeningnummer vraagt eerst om bevestiging', async () => {
        expect(await bewaarNummers({ id: 1, kvk: '', btw: '', iban: NIEUW })).toEqual({ vraag: { oud: OUD, nieuw: NIEUW } });
        expect(geschreven).toEqual([]);
        expect(await bewaarNummers({ id: 1, kvk: '', btw: '', iban: NIEUW, ibanVan: OUD })).toEqual({ data: true });
    });
    it('een bevestiging geldt alleen voor het nummer dat je zag', async () => {
        rijen[0].iban = 'FR14 2004 1010 0505 0001 3M02 606';
        expect(await bewaarNummers({ id: 1, kvk: '', btw: '', iban: NIEUW, ibanVan: OUD })).toHaveProperty('vraag');
        expect(geschreven).toEqual([]);
    });
    it('alleen spaties anders is geen ander rekeningnummer; een eerste nummer ook niet', async () => {
        expect(await bewaarNummers({ id: 1, kvk: '', btw: '', iban: OUD.replace(/ /g, '') })).toEqual({ data: true });
        rijen[0].iban = null;
        expect(await bewaarNummers({ id: 1, kvk: '', btw: '', iban: NIEUW })).toEqual({ data: true });
    });
    it('kunnen we de andere of onze eigen nummers niet lezen, dan bewaren we niets', async () => {
        for (const t of ['leveranciers', 'settings']) { leesfout = { [t]: true }; expect(await bewaarNummers({ id: 1, kvk: '87654321', btw: '', iban: OUD })).toEqual({ error: 'Ik kan de gegevens nu niet lezen. Probeer het zo nog eens.' }); }
        expect(geschreven).toEqual([]);
    });
    it('ons eigen btw-nummer uit Instellingen telt ook, ook als het websiteveld leeg is', async () => {
        eigen = { kvk: '11111111', btw: 'NL000000002B01', btw_nummer: '', iban: 'NL91 ABNA 0417 1643 00' };
        expect(await bewaarNummers({ id: 1, kvk: '', btw: '000000002B01', iban: OUD })).toHaveProperty('fouten.btw');
    });
    it('ons btw-nummer op de website telt ook, als Instellingen een ander heeft', async () => {
        eigen = { ...eigen, btw: 'NL000000002B01' };
        expect(await bewaarNummers({ id: 1, kvk: '', btw: '000000001B01', iban: OUD })).toHaveProperty('fouten.btw');
    });
    it('staan onze eigen nummers nergens, dan kunnen we niet controleren en bewaren we niets', async () => {
        for (const e of [null, { kvk: '11111111', btw: 'NL000000001B01', btw_nummer: null, iban: '' }, { kvk: '', btw: ' ', btw_nummer: null, iban: '' }]) { eigen = e; expect(await bewaarNummers({ id: 1, kvk: '87654321', btw: '', iban: OUD })).toEqual({ error: 'Vul eerst je eigen KvK, btw-nummer en IBAN in bij Instellingen. Anders kan ik niet zien of je per ongeluk je eigen nummer invult.' }); }
        expect(geschreven).toEqual([]);
    });
    it('een dubbel nummer bij een gearchiveerde leverancier wordt ook gezien', async () => {
        rijen[1].archived_at = '2026-01-01';
        expect(await bewaarNummers({ id: 1, kvk: '12345678', btw: '', iban: OUD })).toEqual({ fouten: { kvk: 'Dit nummer staat al bij Testgroothandel (gearchiveerd).' } });
        expect(await leesNummers(2)).toHaveProperty('error');
    });
    it('is het rekeningnummer tussendoor veranderd, dan bewaren we niets', async () => {
        tussendoor = true;
        expect(await bewaarNummers({ id: 1, kvk: '87654321', btw: '', iban: OUD })).toEqual({ error: 'De gegevens zijn intussen veranderd. Er is niets bewaard. Open de leverancier opnieuw.' });
    });
    it('een harde spatie uit een pdf wordt een gewone spatie', async () => {
        await bewaarNummers({ id: 1, kvk: '8765\u00a04321', btw: '', iban: OUD });
        expect(geschreven[0].waarden.kvk).toBe('8765 4321');
    });
    it('weigert de database, dan zeggen we dat', async () => {
        schrijffout = { code: '42501', message: 'intern' };
        expect(await bewaarNummers({ id: 1, kvk: '87654321', btw: '', iban: OUD })).toEqual({ error: 'Opslaan is niet gelukt. Er is niets veranderd.' });
    });
});
