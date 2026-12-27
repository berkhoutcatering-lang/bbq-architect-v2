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
    it('ons eigen nummer, een nummer van een ander of een nummer dat niet klopt wordt niet voorgesteld; de rest wel', async () => {
        nep.db.settings = [{ organization_id: 'org', kvk: null, btw: null, btw_nummer: '999999999 B01', iban: null }];
        expect((await laad()).kaarten[0].nieuweNummers).toEqual({ kvk: null, btw: null, iban: kop.iban });
        nep.db.leveranciers[1].iban = kop.iban;
        expect((await laad()).kaarten[0].nieuweNummers).toBeNull();
        nep.db.leveranciers[1].iban = null;
        nep.db.leveranciers[0].archived_at = '2026-12-01';
        expect((await laad()).kaarten[0].nieuweNummers).toBeNull();
    });
    it('kent hij de leverancier van naam maar niet van nummer, dan staat die klaar in de vraag', async () => {
        Object.assign(nep.db.kantoor_dossiers[0], { status: 'wacht_op_leverancier', leverancier_id: null });
        nep.db.leveranciers.push({ id: 9, organization_id: 'org', naam: 'Brouwerij de Kwint', kvk: null, btw_nummer: null, iban: null, archived_at: null });
        const plan = nep.db.kantoor_ketens[0].plan as Record<string, unknown>;
        Object.assign(plan, { op_papier: 'De Kwint', koppeling: { soort: 'geen' } });
        expect((await laad()).kaarten[0]).toMatchObject({ vraag: 'leverancier', leverancier: null, voorstel: 9 });
        /* Stonden er op een eerdere factuur met die naam andere nummers, dan zet het kantoor niets klaar en zegt het waarom. */
        const kop = (plan.lezing as { kop: Record<string, unknown> }).kop;
        nep.db.kantoor_ketens.push({ ...nep.db.kantoor_ketens[0], id: 'eerder', plan: { stap: 'geplaatst', op_papier: 'De Kwint', lezing: { kop: { ...kop, kvk: '11112222' }, regels: [] } } });
        const na = (await laad()).kaarten.find((k) => k.id !== 'eerder')!;
        expect([na.voorstel, na.punten.at(-1)]).toEqual([null, expect.stringContaining('andere nummers')]);
        nep.db.kantoor_ketens.pop();
        plan.op_papier = null;
        expect((await laad()).kaarten[0].voorstel).toBeNull();
    });
    it('honderden facturen gaan in groepjes, en geen enkele mist zijn dossier', async () => {
        const uuid = (n: number) => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`;
        nep.db.kantoor_dossiers = Array.from({ length: 250 }, (_, n) => ({ id: uuid(n), organization_id: 'org', status: 'open', soort: 'inkoopfactuur', vraag: null, leverancier_id: 1, factuurnummer: `F${n}` }));
        nep.db.kantoor_ketens = nep.db.kantoor_dossiers.map((d, n) => ({ id: `k${n}`, organization_id: 'org', soort: 'levering', bron_type: 'kantoor_post', titel: 't', created_at: '2026-12-22', plan: { stap: 'geplaatst', dossier_id: d.id } }));
        const l = await laad();
        expect(l.kaarten.filter((k) => k.dossierId && k.leverancier === 'Testbrouwer')).toHaveLength(250);
    });
    it('de lange code van een dossier staat nooit op het scherm', async () => {
        Object.assign(nep.db.kantoor_dossiers[0], { status: 'voorlopig', vraag: 'x' });
        antwoord.kantoor_dossier_vragen = { data: [{ dossier: D2, vraag: `hoort factuur VF-9 bij de levering die al geboekt is (dossier ${D2})?` }] };
        expect((await laad()).kaarten[0].keuzes[0].vraag).toBe('hoort factuur VF-9 bij de levering die al geboekt is?');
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
            () => a.isDubbel({ ketenId: K1 }), () => a.bewaarFactuurnummers({ ketenId: K1 }), () => a.beslis({ id: B1, versie: 1, keuze: 'goedkeuren' }), () => a.allesGoed([{ id: B1, versie: 1 }])]) {
            expect(await f()).toEqual({ fout: 'Alleen de eigenaar kan dit beslissen.' });
        }
        expect([roepen, bewaard]).toEqual([[], []]);
    });
    it('leverancier kiezen gaat met de eigen login; daarna maakt de server de taken', async () => {
        antwoord.kantoor_dossier_leverancier = { data: { ok: true } };
        expect(await a.kiesLeverancier({ dossierId: D1, leverancierId: 1 })).toEqual({ ok: 'Leverancier bewaard.' });
        expect(roepen).toHaveLength(2);
        expect(roepen.map((r) => [r.wie, r.f])).toEqual([['eigen', 'kantoor_dossier_leverancier'], ['server', 'kantoor_taken_maak']]);
    });
    it('een creditnota krijgt geen taken: die wordt niet uitgepakt', async () => {
        nep.db.kantoor_dossiers[0].soort = 'creditnota';
        antwoord.kantoor_dossier_leverancier = { data: { ok: true } };
        expect(await a.kiesLeverancier({ dossierId: D1, leverancierId: 1 })).toEqual({ ok: 'Leverancier bewaard.' });
        expect(roepen.filter((r) => r.wie === 'server')).toEqual([]);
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
    it('een factuur zonder nummer blijft wachten: dat staat erbij, en er komen geen taken', async () => {
        nep.db.kantoor_dossiers[0].status = 'voorlopig';
        antwoord = { kantoor_dossier_leverancier: { data: { ok: true } }, kantoor_dossier_los: { data: { ok: true } } };
        for (const r of [await a.kiesLeverancier({ dossierId: D1, leverancierId: 1 }), await a.isAndere({ dossierId: D1, van: [D2] })]) expect(r).toEqual({ ok: expect.stringContaining('Zonder factuurnummer') });
        expect(roepen.filter((r) => r.wie === 'server')).toEqual([]);
    });
    it('koppelen gaat naar de levering zelf, ook als de andere factuur daar al aan hangt, en maakt daarna de taken', async () => {
        nep.db.kantoor_dossiers.push({ id: D2, organization_id: 'org', hoort_bij: B1 });
        expect(await a.hoortBij({ dossierId: D1, levering: D2 })).toHaveProperty('ok');
        expect(roepen.map((r) => [r.wie, r.f, r.v.p_levering])).toEqual([['eigen', 'kantoor_dossier_koppel', B1], ['server', 'kantoor_taken_maak', undefined]]);
    });
    it('dubbel gemaild: na een tik van de lijst, het stuk blijft bewaard', async () => {
        expect(await a.isDubbel({ ketenId: K1 })).toHaveProperty('fout');
        Object.assign(nep.db.kantoor_dossiers[0], { status: 'wacht_op_leverancier', leverancier_id: null, vraag: 'zelfde factuur' });
        expect(await a.isDubbel({ ketenId: K1 })).toHaveProperty('ok');
        expect(nep.db.kantoor_ketens[0].plan).toMatchObject({ dossier_id: D1, lezing: { kop }, dubbel: { door: 'u' } });
        expect((await laadLijst(metRpc('server') as never, 'org')).kaarten[0]).toMatchObject({ stand: 'dubbel', vraag: null, nieuweNummers: null });
    });
    it('fouten uit de database in gewone taal, nooit de technische tekst', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        expect(await a.hoortBij({ dossierId: D1, levering: D2 })).toEqual({ fout: expect.stringContaining('buiten het kantoor om') });
        nep.db.kantoor_dossiers.push({ id: D2, organization_id: 'org', hoort_bij: null });
        for (const [code, stuk] of [['WV024', 'staat er al'], ['P0002', 'intussen veranderd'], ['22023', 'intussen veranderd'], ['99999', 'niet gelukt']]) {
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

describe('een gemist gegeven zelf invullen', () => {
    const regel = { nr: 1, omschrijving: 'Testbier', aantal: 2, eenheid: 'doos', inhoud: 24, prijsCents: null, regeltotaalCents: 10000, btwPct: 21 };
    const zet = (plan: object = {}) => Object.assign(nep.db.kantoor_ketens[0], { updated_at: 'nu', plan: { stap: 'geplaatst', dossier_id: D1, natelling: { sluit: false, waar: ['x'] },
        lezing: { kop: { ...kop, totaalExclCents: 10000, btwCents: [{ pct: 21, cents: 2100 }] }, regels: [regel], nietGevonden: [] }, ...plan } });
    const vul = (waarde: string) => a.vulFactuurIn({ ketenId: K1, antwoorden: [{ veld: 'regel1.prijsCents', waarde }] });
    it('bewaart het antwoord, rekent na en onthoudt wie het was', async () => {
        zet();
        expect(await vul('50,00')).toEqual({ ok: expect.stringContaining('telt nu op') });
        expect(nep.db.kantoor_ketens[0].plan).toMatchObject({ natelling: { sluit: true }, verbeterd: [{ veld: 'regel1.prijsCents', oud: null, nieuw: 5000, wie: 'u' }] });
        expect(roepen).toEqual([]);
    });
    it('een fout getal wordt bewaard maar sluit niet; onzin verandert niets', async () => {
        zet(); expect(await vul('5,00')).toEqual({ ok: expect.stringContaining('nog niet op') });
        zet(); const voor = JSON.stringify(nep.db.kantoor_ketens[0]);
        expect(await vul('vijf')).toHaveProperty('fout');
        expect(JSON.stringify(nep.db.kantoor_ketens[0])).toBe(voor);
    });
    it('is er tussendoor iets veranderd, dan wint dat', async () => {
        zet(); let keer = 0;
        Object.defineProperty(nep.db.kantoor_ketens[0], 'updated_at', { enumerable: true, get: () => (keer++ ? 'later' : 'nu') });
        const voor = JSON.stringify(nep.db.kantoor_ketens[0].plan);
        expect(await vul('50,00')).toHaveProperty('fout');
        expect(JSON.stringify(nep.db.kantoor_ketens[0].plan)).toBe(voor);
    });
    it('niet voor een medewerker, een andere organisatie of een factuur die al klopt', async () => {
        zet({ natelling: { sluit: true } }); expect(await vul('50,00')).toHaveProperty('fout');
        zet(); nep.db.kantoor_ketens[0].organization_id = 'ander'; expect(await vul('50,00')).toHaveProperty('fout');
        nep.db.kantoor_ketens[0].organization_id = 'org'; nep.db.organization_members[0].role = 'Medewerker';
        expect(await vul('50,00')).toEqual({ fout: 'Alleen de eigenaar kan dit beslissen.' });
    });
});

describe('wasAlIngevoerd', () => {
    const Z = '55555555-1111-4111-8111-111111111111';
    const doe = () => a.wasAlIngevoerd({ ketenId: K1, invoerId: Z });
    const plan = () => nep.db.kantoor_ketens[0].plan as { al_ingevoerd?: unknown; lezing?: unknown };
    beforeEach(() => { nep.db.voorraad_invoer = [{ id: Z, organization_id: 'org', dossier_id: null }]; nep.db.kantoor_ketens[0].updated_at = 't0'; });
    it('onthoudt welke ontvangst het was, raakt de factuur niet, en de knop om klaar te zetten verdwijnt', async () => {
        expect(await doe()).toHaveProperty('ok');
        expect(plan()).toMatchObject({ al_ingevoerd: { door: 'u', invoer_id: Z }, lezing: { kop } });
        expect((await laadLijst(metRpc('server') as never, 'org')).kaarten[0]).toMatchObject({ magKlaar: false, alIngevoerd: Z });
        expect(roepen.filter((r) => r.f !== 'kantoor_besluiten_lees').map((r) => r.f)).not.toContain('kantoor_telling_klaarzetten');
    });
    it.each([
        ['een medewerker', () => { rol = 'Medewerker'; nep.db.organization_members[0].role = 'Medewerker'; }],
        ['een ontvangst van een ander bedrijf', () => { nep.db.voorraad_invoer[0].organization_id = 'ander'; }],
        ['een levering van het kantoor zelf', () => { nep.db.voorraad_invoer[0].dossier_id = D2; }],
        ['de factuur staat intussen al klaar', () => { nep.db.voorraad_invoer.push({ id: 'k', organization_id: 'org', dossier_id: D1 }); }],
    ])('%s: niets bewaard', async (_, zet) => { zet(); expect(await doe()).toHaveProperty('fout'); expect(plan().al_ingevoerd).toBeUndefined(); });
});
