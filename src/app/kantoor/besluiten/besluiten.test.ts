/** De besluitenlijst: wat erop staat en wat een tik doet. Alles verzonnen. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nepSupabase } from '@/lib/kantoor/nepSupabase.test-helper';

let rol: string | null;
let nep: ReturnType<typeof nepSupabase>;
let antwoord: Record<string, { data?: unknown; error?: { code: string; message: string } }>;
const roepen: { wie: 'eigen' | 'server'; f: string; v: Record<string, unknown> }[] = [];
const bewaard: unknown[] = [];
let nu: { kvk: string; btw: string; iban: string };
const metRpc = (wie: 'eigen' | 'server') => ({
    from: (t: string) => (nep.client as unknown as { from: (t: string) => unknown }).from(t),
    auth: { getUser: async () => ({ data: { user: rol ? { id: 'u' } : null } }) },
    rpc: async (f: string, v: Record<string, unknown>) => { roepen.push({ wie, f, v }); const a = antwoord[f] ?? {}; return { data: a.data ?? null, error: a.error ?? null }; },
});
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/supabase-server', () => ({ createServerSupabase: async () => metRpc('eigen'), createServiceSupabase: () => metRpc('server') }));
vi.mock('@/app/leveranciers/nummers', () => ({ leesNummers: async () => ({ data: { naam: 'Testbrouwer', ...nu } }), bewaarNummers: async (v: unknown) => { bewaard.push(v); return { data: true }; } }));

import * as a from './actions';
import { laadLijst } from './laad';

const [D1, D2, K1, B1] = ['1', '2', '3', '4'].map((n) => `${n.repeat(8)}-1111-4111-8111-111111111111`);
const kop = { factuurnummer: 'VF-9', datum: '2026-12-20', totaalInclCents: 12100, kvk: '12345678', btwNummer: 'NL999999999B01', iban: 'GB82WEST12345698765432' };
beforeEach(() => {
    rol = 'Admin'; antwoord = {}; roepen.length = 0; bewaard.length = 0; nu = { kvk: '', btw: '', iban: '' };
    nep = nepSupabase({
        organization_members: [{ user_id: 'u', status: 'active', organization_id: 'org', role: 'Admin' }],
        kantoor_ketens: [
            { id: K1, organization_id: 'org', soort: 'levering', bron_type: 'kantoor_post', titel: 't', plan: { stap: 'geplaatst', dossier_id: D1, afzender: 'a@b.test', natelling: { sluit: true }, lezing: { kop, regels: [] } } },
            { id: 'claim', organization_id: 'org', soort: 'levering', bron_type: 'kantoor_hash', titel: 'claim', plan: { stap: 'vrij' } },
            { id: 'vreemd', organization_id: 'ander', soort: 'levering', bron_type: 'kantoor_post', titel: 'vreemd', plan: { stap: 'fout' } },
        ],
        leveranciers: [{ id: 1, organization_id: 'org', naam: 'Testbrouwer', kvk: '12345678', btw_nummer: null, iban: null, archived_at: null }, { id: 2, organization_id: 'org', naam: 'Oud', archived_at: '2026-01-01' }],
        kantoor_dossiers: [{ id: D1, organization_id: 'org', status: 'open', soort: 'inkoopfactuur', vraag: null, leverancier_id: 1, factuurnummer: 'VF-9' }],
    });
});

describe('laadLijst', () => {
    const laad = () => laadLijst(metRpc('server') as never, 'org');
    it('toont alleen facturen van deze organisatie, geen claims, en gearchiveerde leveranciers zijn niet te kiezen', async () => {
        const l = await laad();
        expect(l.kaarten.map((k) => k.id)).toEqual([K1]);
        expect(l.leveranciers).toEqual([{ id: 1, naam: 'Testbrouwer' }]);
    });
    it('stelt alleen nummers voor die bij de leverancier nog leeg zijn', async () => {
        expect((await laad()).kaarten[0].nieuweNummers).toEqual({ kvk: null, btw: kop.btwNummer, iban: kop.iban });
        Object.assign(nep.db.leveranciers[0], { btw_nummer: 'x', iban: 'y' });
        expect((await laad()).kaarten[0].nieuweNummers).toBeNull();
    });
    it('een dubbel-vraag krijgt zijn keuzes uit de database; een leesfout daar stopt', async () => {
        Object.assign(nep.db.kantoor_dossiers[0], { status: 'voorlopig', vraag: 'dezelfde?' });
        antwoord.kantoor_dossier_vragen = { data: [{ dossier: D2, vraag: 'dezelfde?' }] };
        expect((await laad()).kaarten[0]).toMatchObject({ vraag: 'dubbel', keuzes: [{ dossier: D2 }] });
        antwoord.kantoor_dossier_vragen = { error: { code: 'X', message: 'weg' } };
        await expect(laad()).rejects.toThrow('weg');
    });
});

describe('tikken', () => {
    it('alleen de eigenaar', async () => {
        nep.db.organization_members[0].role = 'Medewerker';
        for (const f of [() => a.kiesLeverancier({ dossierId: D1, leverancierId: 1 }), () => a.isAndere({ dossierId: D1, van: [D2] }), () => a.hoortBij({ dossierId: D1, levering: D2 }),
            () => a.bewaarFactuurnummers({ ketenId: K1 }), () => a.beslis({ id: B1, versie: 1, keuze: 'goedkeuren' }), () => a.allesGoed([{ id: B1, versie: 1 }])]) {
            expect(await f()).toEqual({ fout: 'Alleen de eigenaar kan dit beslissen.' });
        }
        expect([roepen, bewaard]).toEqual([[], []]);
    });
    it('leverancier kiezen gaat met de eigen login; daarna maakt de server de taken', async () => {
        antwoord.kantoor_dossier_leverancier = { data: { ok: true } };
        expect(await a.kiesLeverancier({ dossierId: D1, leverancierId: 1 })).toEqual({ ok: 'Leverancier bewaard.' });
        expect(roepen.map((r) => [r.wie, r.f])).toEqual([['eigen', 'kantoor_dossier_leverancier'], ['server', 'kantoor_taken_maak']]);
    });
    it('is er nog een vraag of staat hij er al, dan komen er geen taken', async () => {
        for (const [data, uit] of [[{ ok: false, botst_met: D2 }, 'fout'], [{ ok: false, vraag: 'x' }, 'ok']] as const) {
            antwoord.kantoor_dossier_leverancier = { data };
            expect(await a.kiesLeverancier({ dossierId: D1, leverancierId: 1 })).toHaveProperty(uit);
        }
        expect(roepen.filter((r) => r.wie === 'server')).toEqual([]);
    });
    it('mislukken de taken, dan is het antwoord toch bewaard', async () => {
        vi.spyOn(console, 'error').mockImplementationOnce(() => {});
        antwoord = { kantoor_dossier_los: { data: { ok: true } }, kantoor_taken_maak: { error: { code: 'X', message: 'weg' } } };
        expect(await a.isAndere({ dossierId: D1, van: [D2] })).toHaveProperty('ok');
    });
    it('fouten uit de database in gewone taal, nooit de technische tekst', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        for (const [code, stuk] of [['WV024', 'staat er al'], ['P0002', 'geen dossier'], ['22023', 'intussen veranderd'], ['99999', 'niet gelukt']]) {
            antwoord.kantoor_dossier_koppel = { error: { code, message: 'geheime sql' } };
            const r = await a.hoortBij({ dossierId: D1, levering: D2 });
            expect(r).toEqual({ fout: expect.stringContaining(stuk) });
            expect(JSON.stringify(r)).not.toContain('geheime');
        }
    });
    it('nummers van de factuur vullen alleen lege vakjes en komen nooit van het scherm', async () => {
        nu = { kvk: '87654321', btw: '', iban: 'OUD' };
        expect(await a.bewaarFactuurnummers({ ketenId: K1, iban: 'VALS' })).toHaveProperty('ok');
        expect(bewaard).toEqual([{ id: 1, kvk: '87654321', btw: kop.btwNummer, iban: 'OUD' }]);
    });
    it('geen nummers als het dossier van een ander is of nog geen leverancier heeft', async () => {
        expect(await a.bewaarFactuurnummers({ ketenId: D2 })).toHaveProperty('fout');
        nep.db.kantoor_dossiers[0].leverancier_id = null;
        expect(await a.bewaarFactuurnummers({ ketenId: K1 })).toHaveProperty('fout');
        expect(bewaard).toEqual([]);
    });
    it('beslissen gaat over precies de versie op het scherm, met de eigen login', async () => {
        antwoord.kantoor_besluit_kies = { data: { ok: true } };
        expect(await a.beslis({ id: B1, versie: 3, keuze: 'afwijzen', reden: ' te duur ' })).toEqual({ ok: 'Afgewezen.' });
        expect(roepen).toEqual([{ wie: 'eigen', f: 'kantoor_besluit_kies', v: { p_org: 'org', p_besluit: B1, p_versie: 3, p_keuze: 'afwijzen', p_reden: 'te duur' } }]);
        antwoord.kantoor_besluit_kies = { data: { ok: false, reden: 'veranderd' } };
        expect(await a.beslis({ id: B1, versie: 3, keuze: 'goedkeuren' })).toHaveProperty('fout');
        expect(await a.allesGoed([{ id: B1, versie: 1 }])).toEqual({ fout: '0 goedgekeurd, 1 niet: die is intussen veranderd.' });
    });
});
