/** De besluitenlijst: wat erop staat en wat een tik doet. Alles verzonnen. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nepSupabase } from '@/lib/kantoor/nepSupabase.test-helper';

let rol: string | null;
let nep: ReturnType<typeof nepSupabase>;
let antwoord: Record<string, { data?: unknown; error?: { code: string; message: string } }>;
const roepen: { wie: 'eigen' | 'server'; f: string; v: Record<string, unknown> }[] = [];
const bewaard: unknown[] = [];
let nu: { kvk: string; btw: string; iban: string };
let bewaarFout: string | null;
let boek: unknown;
const GEBOEKT = { stand: 'geboekt', al: false, klopt: true, schap: { stand: 'klaar', gezet: 0, veranderd: false, vragen: 0 } };
const geboekt: unknown[] = [];
let schap: Schaplevering[];
let stukken: Partial<Stukregel>[] | 'stuk';
let wijzig: Wijziguitslag;
let sluit: Awaited<ReturnType<typeof import('@/lib/kantoor/dossier/schapServer').sluitSchap>>;
const gewijzigd: unknown[] = [];
const links = vi.fn(async (paden: string[]) => ({ data: paden.map((path) => ({ path, signedUrl: `https://link.test/${path}` })), error: null }));
const metRpc = (wie: 'eigen' | 'server') => ({
    from: (t: string) => (nep.client as unknown as { from: (t: string) => unknown }).from(t),
    storage: { from: () => ({ createSignedUrls: links }) },
    auth: { getUser: async () => ({ data: { user: rol ? { id: 'u' } : null } }) },
    rpc: async (f: string, v: Record<string, unknown>) => { roepen.push({ wie, f, v }); const a = antwoord[f] ?? {}; return { data: a.data ?? null, error: a.error ?? null }; },
});
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/supabase-server', () => ({ createServerSupabase: async () => metRpc('eigen'), createServiceSupabase: () => metRpc('server') }));
vi.mock('@/app/leveranciers/nummers', () => ({ leesNummers: async () => ({ data: { naam: 'Testbrouwer', ...nu } }), bewaarNummers: async (v: unknown) => { bewaard.push(v); return bewaarFout ? { error: bewaarFout } : { data: true }; } }));
vi.mock('@/lib/kantoor/dossier/boeken', async (echt) => ({ ...(await echt<typeof import('@/lib/kantoor/dossier/boeken')>()), boekLevering: async (_: unknown, org: string, id: string) => { geboekt.push([org, id]); if (boek === 'stuk') throw new Error('weg'); return boek; } }));
vi.mock('@/lib/kantoor/dossier/schapServer', () => ({
    leesSchap: async (_: unknown, __: string, id?: string) => schap.filter((x) => !id || x.invoerId === id),
    leveringenVan: async (_: unknown, __: string, ids: string[]) => [...new Set(schap.filter((x) => ids.includes(x.besluitId)).map((x) => x.invoerId))],
    wijzigSchap: async (_: unknown, __: string, v: unknown) => { gewijzigd.push(v); return wijzig; },
    sluitSchap: async (_: unknown, __: string, v: unknown) => { gewijzigd.push(v); return sluit; },
}));
vi.mock('@/lib/kantoor/dossier/schapStukken', () => ({ leesSchapstukken: async () => { if (stukken === 'stuk') throw new Error('weg'); return stukken; } }));

import type { Schaplevering, Wijziguitslag } from '@/lib/kantoor/dossier/schapServer';
import type { Stukregel } from '@/lib/kantoor/dossier/schapStukken';
import * as a from './actions';
import Besluiten, { type Acties } from './Besluiten';
import { laadLijst } from './laad';

const [D1, D2, K1, B1] = ['1', '2', '3', '4'].map((n) => `${n.repeat(8)}-1111-4111-8111-111111111111`);
const kop = { factuurnummer: 'VF-9', datum: '2026-12-20', totaalInclCents: 12100, kvk: '12345678', btwNummer: 'NL999999999B01', iban: 'GB82WEST12345698765432' };
beforeEach(() => {
    schap = []; stukken = []; sluit = { ok: true }; gewijzigd.length = 0; links.mockClear();
    rol = 'Admin'; antwoord = {}; roepen.length = 0; bewaard.length = 0; geboekt.length = 0; bewaarFout = null; boek = GEBOEKT; nu = { kvk: '', btw: '', iban: '' };
    nep = nepSupabase({
        organization_members: [{ user_id: 'u', status: 'active', organization_id: 'org', role: 'Admin' }],
        kantoor_ketens: [
            { id: K1, organization_id: 'org', soort: 'levering', bron_type: 'kantoor_post', titel: 't', updated_at: 't0', plan: { stap: 'geplaatst', dossier_id: D1, afzender: 'a@b.test', natelling: { sluit: true }, lezing: { kop, regels: [] } } },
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
        for (const f of [() => a.kiesLeverancier({ dossierId: D1, leverancierId: 1 }), () => a.isAndere({ dossierId: D1, van: [D2] }), () => a.hoortBij({ ketenId: K1, dossierId: D1, levering: D2 }),
            () => a.leverancierTerug({ dossierId: D1 }), () => a.tochNiet({ ketenId: K1 }), () => a.opnieuwLezen({ ketenId: K1 }), () => a.wasAlIngevoerd({ ketenId: K1, invoerId: D2 }), () => a.zetKlaar({ ketenId: K1 }),
            () => a.isDubbel({ ketenId: K1 }), () => a.bewaarFactuurnummers({ ketenId: K1 }), () => a.beslis({ id: B1, versie: 1, keuze: 'goedkeuren' }), () => a.allesGoed([{ id: B1, versie: 1 }]),
            () => a.jaSchap({ besluitId: B1, versie: 1 }), () => a.neeSchap({ besluitId: B1, versie: 1 }), () => a.kijkOpnieuw({ besluitId: B1, versie: 1 }), () => a.sluitKaart({ besluitId: B1, versie: 1 }), () => a.schapstukken({ dossierId: D1 })]) {
            expect(await f()).toEqual({ fout: 'Alleen de eigenaar kan dit beslissen.' });
        }
        expect([roepen, bewaard, gewijzigd, geboekt]).toEqual([[], [], [], []]);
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
    it('dezelfde levering: de database kiest welke blijft, en de factuur die eraan hangt krijgt zijn taken', async () => {
        nep.db.kantoor_dossiers.push({ id: D2, organization_id: 'org', status: 'open', soort: 'inkoopfactuur' });
        antwoord.kantoor_dossier_zelfde = { data: { ok: true, factuur: D2, levering: D1 } };
        expect(await a.hoortBij({ ketenId: K1, dossierId: D1, levering: D2 })).toHaveProperty('ok');
        expect(roepen.filter((r) => r.f !== 'kantoor_zelf_binnen').map((r) => [r.wie, r.f, r.v.p_a ?? r.v.p_dossier, r.v.p_b])).toEqual([['eigen', 'kantoor_dossier_zelfde', D1, D2], ['server', 'kantoor_taken_maak', D2, undefined]]);
    });
    it('dezelfde levering, maar buiten het kantoor om geboekt: onthouden bij de factuur, en er komt geen telling', async () => {
        nep.db.voorraad_invoer = [{ id: D2, organization_id: 'org', dossier_id: null, status: 'geboekt' }];
        Object.assign(nep.db.kantoor_dossiers[0], { status: 'voorlopig', vraag: 'is al geboekt zonder dossier op 01-12-2026: is dit dezelfde levering?' });
        expect(await a.hoortBij({ ketenId: K1, dossierId: D1, levering: D2 })).toEqual({ ok: expect.stringContaining('niet dubbel') });
        expect([roepen, nep.db.kantoor_ketens[0].plan]).toEqual([[], expect.objectContaining({ al_ingevoerd: expect.objectContaining({ invoer_id: D2 }) })]);
        expect((await laadLijst(metRpc('server') as never, 'org')).kaarten[0]).toMatchObject({ vraag: null, magKlaar: false, alIngevoerd: D2 });
    });
    it('dezelfde levering, terwijl hij al geteld werd: eerst gaat de telling eraf, dan pas is het bewaard', async () => {
        nep.db.voorraad_invoer = [{ id: D2, organization_id: 'org', dossier_id: null, status: 'geboekt' }, { id: 'telling', organization_id: 'org', dossier_id: D1, status: 'concept' }];
        const doe = () => a.hoortBij({ ketenId: K1, dossierId: D1, levering: D2 });
        antwoord.kantoor_dossier_al_ingevoerd = { error: { code: 'WV034', message: 'deze levering is al geboekt' } };
        expect(await doe()).toHaveProperty('fout');
        expect((nep.db.kantoor_ketens[0].plan as { al_ingevoerd?: unknown }).al_ingevoerd).toBeUndefined();
        antwoord = {}; roepen.length = 0;
        /* Wat de database doet: de telling vervalt. */
        const echt = nep.db.voorraad_invoer[1]; Object.defineProperty(antwoord, 'kantoor_dossier_al_ingevoerd', { get: () => { echt.status = 'verworpen'; return { data: { ok: true } }; } });
        expect(await doe()).toEqual({ ok: expect.stringContaining('niet dubbel') });
        expect(roepen).toEqual([{ wie: 'eigen', f: 'kantoor_dossier_al_ingevoerd', v: { p_org: 'org', p_dossier: D1, p_invoer: D2 } }]);
        expect(nep.db.kantoor_ketens[0].plan).toMatchObject({ al_ingevoerd: { invoer_id: D2 } });
    });
    it('nee, een andere levering: dat antwoord gaat eerst naar het dossier, anders houdt het boeken hem later tegen', async () => {
        (nep.db.kantoor_ketens[0].plan as { lezing: { regels: object[] } }).lezing.regels = [{ nr: 1, omschrijving: 'Testbier', aantal: 2, eenheid: 'doos', inhoud: 24, prijsCents: 5000, regeltotaalCents: 10000, btwPct: 21 }];
        antwoord.kantoor_telling_klaarzetten = { data: { ok: true, invoer_id: 'i', nieuw: true } };
        expect(await a.zetKlaar({ ketenId: K1, apart: D2 })).toEqual({ ok: 'Staat klaar bij Uitpakken.' });
        expect(roepen.map((x) => [x.wie, x.f])).toEqual([['eigen', 'kantoor_dossier_apart'], ['server', 'kantoor_zelf_binnen'], ['server', 'kantoor_taken_maak'], ['server', 'kantoor_telling_klaarzetten']]);
        expect(roepen[0].v).toEqual({ p_org: 'org', p_dossier: D1, p_invoer: D2 });
        roepen.length = 0; antwoord.kantoor_dossier_apart = { error: { code: 'P0002', message: 'niet gevonden' } };
        expect(await a.zetKlaar({ ketenId: K1, apart: D2 })).toHaveProperty('fout');
        expect(roepen.map((x) => x.f)).toEqual(['kantoor_dossier_apart']);
    });
    it('dubbel gemaild: na een tik van de lijst, het stuk blijft bewaard', async () => {
        expect(await a.isDubbel({ ketenId: K1 })).toHaveProperty('fout');
        Object.assign(nep.db.kantoor_dossiers[0], { status: 'wacht_op_leverancier', leverancier_id: null, vraag: 'zelfde factuur' });
        expect(await a.isDubbel({ ketenId: K1 })).toHaveProperty('ok');
        expect(nep.db.kantoor_ketens[0].plan).toMatchObject({ dossier_id: D1, lezing: { kop }, dubbel: { door: 'u' } });
        expect((await laadLijst(metRpc('server') as never, 'org')).kaarten[0]).toMatchObject({ stand: 'dubbel', vraag: null, nieuweNummers: null });
        /* Vergissing: de vraag komt terug, en wat er stond is na te lezen. */
        expect(await a.tochNiet({ ketenId: K1 })).toHaveProperty('ok');
        expect(nep.db.kantoor_ketens[0].plan).toMatchObject({ teruggedraaid: [{ wat: 'dubbel', was: { door: 'u' }, door: 'u' }] });
        expect(nep.db.kantoor_ketens[0].plan).not.toHaveProperty('dubbel');
        expect((await laadLijst(metRpc('server') as never, 'org')).kaarten[0]).toMatchObject({ vraag: 'leverancier', vraagtekst: 'zelfde factuur' });
        expect(await a.tochNiet({ ketenId: K1 })).toHaveProperty('fout');
    });
    it('een factuurnummer dat een jaar later terugkomt: ook dan kan hij dubbel zijn', async () => {
        Object.assign(nep.db.kantoor_dossiers[0], { status: 'voorlopig', vraag: 'factuurnummer VF-9 was er ook al op 20-12-2025, deze is van 20-12-2026: is dit dezelfde factuur?' });
        expect(await a.isDubbel({ ketenId: K1 })).toHaveProperty('ok');
    });
    describe('verkeerde leverancier', () => {
        const terug = () => a.leverancierTerug({ dossierId: D1 });
        it('gaat met de eigen login, en meldt dat de telling weg is', async () => {
            antwoord.kantoor_dossier_terug = { data: { ok: true, leverancier_was: 1, telling_weg: true } };
            expect(await terug()).toEqual({ ok: expect.stringContaining('telling is vervallen') });
            expect(roepen.map((r) => [r.wie, r.f, r.v.p_dossier])).toEqual([['eigen', 'kantoor_dossier_terug', D1]]);
            expect(bewaard).toEqual([]);
        });
        it('haalt alleen de nummers weg die van deze factuur kwamen en er nog zo staan', async () => {
            nu = { kvk: '87654321', btw: '', iban: '' };
            await a.bewaarFactuurnummers({ ketenId: K1 });
            expect(nep.db.kantoor_ketens[0].plan).toMatchObject({ nummers_bewaard: { leverancier_id: 1, kvk: null, btw: kop.btwNummer, iban: kop.iban } });
            nu = { kvk: '87654321', btw: kop.btwNummer, iban: 'NL02TEST0123456789' };
            antwoord.kantoor_dossier_terug = { data: { ok: true, leverancier_was: 1, telling_weg: false } };
            expect(await terug()).toEqual({ ok: 'Teruggedraaid. Kies nu de goede leverancier.' });
            expect(bewaard.at(-1)).toEqual({ id: 1, kvk: '87654321', btw: '', iban: 'NL02TEST0123456789', ibanVan: 'NL02TEST0123456789' });
            expect(nep.db.kantoor_ketens[0].plan).toMatchObject({ teruggedraaid: [{ wat: 'leverancier', was: { btw: kop.btwNummer } }] });
            expect(nep.db.kantoor_ketens[0].plan).not.toHaveProperty('nummers_bewaard');
        });
        it('lukt dat niet, dan is de leverancier wel terug en staat erbij wat hij zelf moet doen', async () => {
            await a.bewaarFactuurnummers({ ketenId: K1 });
            nu = { kvk: kop.kvk, btw: kop.btwNummer, iban: kop.iban }; bewaarFout = 'x';
            antwoord.kantoor_dossier_terug = { data: { ok: true, leverancier_was: 1, telling_weg: false } };
            expect(await terug()).toEqual({ ok: expect.stringContaining('Haal ze daar zelf weg') });
        });
        it('is er al op geboekt, dan blijft alles staan', async () => {
            antwoord.kantoor_dossier_terug = { error: { code: 'WV034', message: 'geheime sql' } };
            expect(await terug()).toEqual({ fout: expect.stringContaining('al op geboekt') });
        });
        it('daarna kiest hij opnieuw; het kantoor stelt niets voor en vraagt niet of het dezelfde is', async () => {
            Object.assign(nep.db.kantoor_dossiers[0], { status: 'wacht_op_leverancier', leverancier_id: null, vraag: 'leverancier teruggedraaid: van wie is deze factuur?' });
            Object.assign(nep.db.kantoor_ketens[0].plan as object, { op_papier: 'Testbrouwer', koppeling: { soort: 'geen' } });
            expect((await laadLijst(metRpc('server') as never, 'org')).kaarten[0]).toMatchObject({ vraag: 'leverancier', vraagtekst: null, teruggedraaid: true, voorstel: null, magTerug: false });
        });
    });
    it('fouten uit de database in gewone taal, nooit de technische tekst', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        for (const [code, stuk] of [['WV024', 'staat er al'], ['P0002', 'intussen veranderd'], ['22023', 'intussen veranderd'], ['WV034', 'al op geboekt'], ['99999', 'niet gelukt']]) {
            antwoord.kantoor_dossier_zelfde = { error: { code, message: 'geheime sql' } };
            const r = await a.hoortBij({ ketenId: K1, dossierId: D1, levering: D2 });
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
        antwoord.kantoor_besluit_tik = { data: { ok: false, reden: 'veranderd', uitgevoerd: false } };
        expect(await a.beslis({ id: B1, versie: 3, keuze: 'goedkeuren' })).toHaveProperty('fout');
        expect(await a.allesGoed([{ id: B1, versie: 1 }])).toEqual({ fout: '0 goedgekeurd, 1 niet. Die is intussen veranderd.' });
        expect(geboekt).toEqual([]);
    });
    describe('goedkeuren en boeken', () => {
        const goed = () => a.beslis({ id: B1, versie: 3, keuze: 'goedkeuren' });
        it('kijkt het kantoor alleen mee, dan wordt er niets geboekt', async () => {
            antwoord.kantoor_besluit_tik = { data: { ok: true, uitgevoerd: false } };
            expect(await goed()).toEqual({ ok: 'Goedgekeurd.' });
            expect(geboekt).toEqual([]);
        });
        it('is het uitgevoerd, dan boekt het kantoor die levering en zegt wat er gebeurde', async () => {
            antwoord.kantoor_besluit_tik = { data: { ok: true, uitgevoerd: true, invoer_id: D2 } };
            expect(await goed()).toEqual({ ok: 'Goedgekeurd. De levering staat in de voorraad.' });
            expect(geboekt).toEqual([['org', D2]]);
            boek = { stand: 'wacht', waarom: 'Een verschil heeft nog geen akkoord.' };
            expect(await goed()).toEqual({ ok: 'Goedgekeurd. De levering is nog niet geboekt. Een verschil heeft nog geen akkoord.' });
            boek = { ...GEBOEKT, klopt: false };
            expect(await goed()).toEqual({ ok: expect.stringContaining('nacontrole') });
        });
        it('een storing bij het boeken neemt het antwoord niet terug', async () => {
            vi.spyOn(console, 'error').mockImplementationOnce(() => {});
            antwoord.kantoor_besluit_tik = { data: { ok: true, uitgevoerd: true, invoer_id: D2 } }; boek = 'stuk';
            expect(await goed()).toEqual({ ok: expect.stringContaining('Je antwoord is bewaard') });
        });
        it('alles goed: elke levering één keer, en een weigering met de echte reden', async () => {
            antwoord.kantoor_besluit_tik = { data: { ok: true, uitgevoerd: true, invoer_id: D2 } };
            expect(await a.allesGoed([{ id: B1, versie: 1 }, { id: K1, versie: 1 }])).toEqual({ ok: '2 goedgekeurd. De levering staat in de voorraad.' });
            expect(geboekt).toEqual([['org', D2]]);
            antwoord.kantoor_besluit_tik = { error: { code: 'WV022', message: 'geheime sql' } };
            const r = await a.allesGoed([{ id: B1, versie: 1 }]);
            expect(r).toEqual({ fout: expect.stringContaining('nooit meer dan de factuur') });
            expect(JSON.stringify(r)).not.toContain('geheime');
        });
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

describe('de telling op de kaart', () => {
    const laad = async (rijen: object[]) => { (nep.db.kantoor_ketens[0].plan as { lezing: { regels: object[] } }).lezing.regels = [{ nr: 1, omschrijving: 'Testbier', aantal: 2, eenheid: 'doos', inhoud: 24, prijsCents: 5000, regeltotaalCents: 10000, btwPct: 21 }]; nep.db.voorraad_invoer = [{ id: 'v', organization_id: 'org', dossier_id: D1, ...rijen[0] }]; return (await laadLijst(metRpc('server') as never, 'org')).kaarten[0]; };
    const af = { afgetikt_at: 'x', overslaan: false };
    it.each([
        ['nog bezig', { status: 'concept', voorraad_invoer_regels: [af, { afgetikt_at: null, overslaan: false }] }, { telling: 'v', tellingStand: 'open', magTerug: true }],
        ['alles geteld', { status: 'concept', voorraad_invoer_regels: [af, { afgetikt_at: null, overslaan: true }] }, { telling: 'v', tellingStand: 'geteld', magTerug: true }],
        ['geboekt', { status: 'geboekt', voorraad_invoer_regels: [af] }, { telling: 'v', tellingStand: 'geboekt', magTerug: false }],
        ['teruggedraaid', { status: 'verworpen', voorraad_invoer_regels: [af] }, { telling: null, tellingStand: null, magKlaar: true, regels: [{ omschrijving: 'Testbier' }] }],
    ])('%s', async (_, rij, uit) => { expect(await laad([rij])).toMatchObject(uit); });
    it('zegt of leveringen op echt staan', async () => {
        expect((await laadLijst(metRpc('server') as never, 'org')).echt).toBe(false);
        nep.db.kantoor_kettingsoorten = [{ soort: 'levering', modus: 'echt' }];
        expect((await laadLijst(metRpc('server') as never, 'org')).echt).toBe(true);
    });
});

describe('geteld, en leveringen staan op echt', () => {
    const regel = (o: object = {}) => ({ afgetikt_at: 'x', overslaan: false, winkel_product_id: 'p', gefactureerd_aantal: 24, nieuw: null, ...o });
    const zet = (regels: object[], o: object = {}) => {
        Object.assign(nep.db.kantoor_ketens[0], { modus: 'echt' }); Object.assign(nep.db.kantoor_dossiers[0], { modus: 'echt' }); nep.db.leveranciers[0] = { ...nep.db.leveranciers[0], btw_nummer: 'x', iban: 'y' };
        nep.db.kantoor_kettingsoorten = [{ soort: 'levering', modus: 'echt', echt_periode: 'T2' }];
        nep.db.voorraad_invoer = [{ id: 'v', organization_id: 'org', dossier_id: D1, status: 'concept', ketting_id: K1, kantoor_echt_periode: 'T2', voorraad_invoer_regels: regels, ...o }];
    };
    const verschil = (voorstel: object) => { nep.db.kantoor_keuzes = [{ id: B1, organization_id: 'org', versie: 1, actie: 'verschil_akkoord', bestemming: 'kantoor_verschil_akkoord', vraag: 'Klopt dit?', waarschuwing: 'let op', urgentie: 'vandaag', gekozen: null, voorstel, 'taak.taakstatus': 'akkoord_nodig', taak: { id: 't', dossier_id: D1, kamer: 'T04', taak_id: 'VERSCHIL-01', taakstatus: 'akkoord_nodig' } }]; };
    const laad = () => laadLijst(metRpc('server') as never, 'org');
    const scherm = async () => renderToStaticMarkup(createElement(Besluiten, { lijst: await laad(), acties: {} as Acties }));
    it.each([
        ['niets meer open', [regel()], /Klaar met tellen/],
        ['het aantal op de factuur is onbekend', [regel(), regel({ gefactureerd_aantal: null })], /1 regel is niet bekend hoeveel/],
        ['een regel zonder product', [regel({ winkel_product_id: null }), regel({ winkel_product_id: null, nieuw: true })], /1 regel is nog geen product/],
    ])('%s: hij wacht op jou en zegt wat er moet', async (_, regels, tekst) => {
        zet(regels);
        const [k] = (await laad()).kaarten;
        expect([k.afmaken, k.waarom]).toEqual([true, [expect.stringMatching(tekst)]]);
        const h = await scherm();
        expect(h).toContain('Er wacht 1 ding op jou.'); expect(h).toContain('nog niet geboekt'); expect(h).toMatch(tekst);
    });
    it('dezelfde factuur in twee mails: hij wacht één keer', async () => {
        zet([regel()]); nep.db.kantoor_ketens[0].created_at = '2027-01-05T08:00:00Z'; nep.db.kantoor_ketens.push({ ...nep.db.kantoor_ketens[0], id: 'tweede', created_at: '2027-01-04T08:00:00Z' });
        expect((await laad()).kaarten.map((k) => k.afmaken)).toEqual([true, false]);
    });
    it('nog niet alles geteld, of het kantoor kijkt alleen mee: dan wacht dat niet op jou', async () => {
        zet([regel(), regel({ afgetikt_at: null })]);
        expect((await laad()).kaarten[0]).toMatchObject({ afmaken: false, waarom: [] });
        zet([regel()]); nep.db.kantoor_kettingsoorten[0].modus = 'schaduw';
        expect((await laad()).kaarten[0]).toMatchObject({ afmaken: false, waarom: [], alleenGekeken: false });
    });
    it('ligt er nog een vraag over een verschil, dan staat er niet "tik op Klaar", en hij telt één keer', async () => {
        zet([regel()]); verschil({ geteld: 20, gefactureerd: 24 });
        expect((await laad()).kaarten[0]).toMatchObject({ afmaken: false, waarom: [expect.stringMatching(/vraag over een verschil/)] });
        const h = await scherm();
        expect(h).toContain('Er wacht 1 ding op jou.'); expect(h).not.toContain('Klaar met tellen'); expect(h).toContain('>Goed<');
    });
    it('meer geteld dan op de factuur: geen knop Goed die toch niet kan, wel opnieuw laten tellen', async () => {
        zet([regel()]); verschil({ geteld: 25, gefactureerd: 24 });
        expect((await laad()).besluiten[0].besluiten[0].teVeel).toBe(true);
        const h = await scherm();
        expect(h).toContain('Opnieuw laten tellen'); expect(h).not.toContain('>Goed<');
        /* In schaduw gaat het nergens over boeken: daar kan hij gewoon Goed zeggen. */
        nep.db.kantoor_kettingsoorten[0].modus = 'schaduw';
        expect((await laad()).besluiten[0].besluiten[0].teVeel).toBeUndefined();
    });
    it.each([['een andere periode', { kantoor_echt_periode: 'T1' }, 'echt'], ['nooit op echt', { kantoor_echt_periode: null }, 'echt'], ['het dossier begon in schaduw', {}, 'schaduw']])('klaargezet toen het kantoor alleen meekeek (%s): hij zegt dat je hem zelf invoert', async (_, o, modus) => {
        zet([regel()], o); nep.db.kantoor_dossiers[0].modus = modus;
        expect((await laad()).kaarten[0]).toMatchObject({ alleenGekeken: true, waarom: [expect.stringMatching(/Voer hem zelf in/)] });
        const h = await scherm();
        expect(h).toContain('href="/voorraad/ontvangst"'); expect(h).not.toContain('Klaar met tellen');
    });
    it('alleen meegekeken en onder een ander nummer zelf ingevoerd: hij kan hem afsluiten zonder nog eens in te voeren', async () => {
        zet([regel()], { kantoor_echt_periode: 'T1', created_at: '2027-01-04T08:00:00Z' });
        const eigen = (id: string, o: object = {}) => ({ id, organization_id: 'org', dossier_id: null, status: 'geboekt', leverancier_id: 1, factuurnummer: 'PAKBON-77', geboekt_at: '2027-01-04T23:30:00Z', ...o });
        nep.db.voorraad_invoer.push(eigen('na'), eigen('zonder', { leverancier_id: null, factuurnummer: null }), eigen('voor', { geboekt_at: '2027-01-02T08:00:00Z' }), eigen('ander', { leverancier_id: 2 }), eigen('open', { status: 'concept' }));
        expect((await laad()).kaarten[0].zelfNa).toEqual([{ id: 'na', tekst: 'Al ingevoerd op 05-01-2027 als PAKBON-77' }, { id: 'zonder', tekst: 'Al ingevoerd op 05-01-2027' }]);
        expect(await scherm()).toContain('Al ingevoerd op 05-01-2027 als PAKBON-77');
    });
    it('te veel geteld bij een aantal dat hij zelf invulde: eerst dat aantal nakijken', async () => {
        zet([regel({ volgorde: 1, zelf: 'u' }), regel({ volgorde: 2 })]); verschil({ regel: 1, geteld: 48, gefactureerd: 24 });
        expect(await scherm()).toContain('href="/m/uitpakken/v">Klopt het niet?');
        zet([regel({ volgorde: 1 }), regel({ volgorde: 2, zelf: 'u' })]); verschil({ regel: 1, geteld: 48, gefactureerd: 24 });
        expect(await scherm()).not.toContain('Klopt het niet?');
    });
    it('houdt een eigen ontvangst het boeken tegen, dan staat die vraag op de lijst met twee antwoorden', async () => {
        zet([regel()]);
        antwoord.kantoor_boekvragen = { data: [{ dossier: D2, vraag: 'een levering is al geboekt zonder dossier op 27-12-2026: is dit dezelfde levering?' }] };
        expect((await laad()).kaarten[0]).toMatchObject({ vraag: 'dubbel', keuzes: [{ dossier: D2, zelfdeFactuur: false }], waarom: [expect.stringMatching(/vraag hierboven/)] });
        const h = await scherm();
        expect(h).toContain('Ja, dezelfde levering'); expect(h).toContain('Nee, een andere');
        expect(roepen.filter((x) => x.f === 'kantoor_boekvragen').every((x) => x.wie === 'server' && x.v.p_dossier === D1)).toBe(true);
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
    it('was het een bestelling die hij zelf binnen boekte, dan staat dat erbij en is er geen kapotte link', async () => {
        nep.db.voorraad_invoer = [];
        /* De database kent hem niet bij dit dossier: dan is het geen levering. */
        antwoord.kantoor_zelf_binnen = { data: [] };
        expect(await doe()).toHaveProperty('fout');
        antwoord.kantoor_zelf_binnen = { data: [{ ontvangst: K1 }] };
        expect(await doe()).toHaveProperty('fout');
        antwoord.kantoor_zelf_binnen = { data: [{ ontvangst: Z }] };
        expect(await doe()).toHaveProperty('ok');
        expect(plan()).toMatchObject({ al_ingevoerd: { invoer_id: Z, bestelling: true } });
        const l = await laadLijst(metRpc('server') as never, 'org');
        expect(l.kaarten[0]).toMatchObject({ magKlaar: false, alIngevoerd: Z, alBesteld: true });
        const s = renderToStaticMarkup(createElement(Besluiten, { lijst: l, acties: {} as Acties }));
        expect(s).toContain('Deze levering zette je zelf al bij je voorraad.');
        expect(s).toContain('Toch een andere levering');
        expect(s).not.toContain('/voorraad/ontvangst/');
    });
    it.each([
        ['een medewerker', () => { rol = 'Medewerker'; nep.db.organization_members[0].role = 'Medewerker'; }],
        ['een ontvangst van een ander bedrijf', () => { nep.db.voorraad_invoer[0].organization_id = 'ander'; }],
        ['een levering van het kantoor zelf', () => { nep.db.voorraad_invoer[0].dossier_id = D2; }],
        ['de factuur staat intussen al klaar', () => { nep.db.voorraad_invoer.push({ id: 'k', organization_id: 'org', dossier_id: D1, status: 'concept' }); }],
    ])('%s: niets bewaard', async (_, zet) => { zet(); expect(await doe()).toHaveProperty('fout'); expect(plan().al_ingevoerd).toBeUndefined(); });
});

describe('naar het schap', () => {
    const S1 = '55555555-1111-4111-8111-111111111111', S2 = '66666666-1111-4111-8111-111111111111';
    const kaart = (o: object = {}) => ({ vraag: 'Naar het schap: Testbier voor € 3,95. Goed zo?', waarschuwing: null, regels: [{ gaat_mee: true }], ...o }) as unknown as Schaplevering['kaart'];
    const rij = (o: object = {}) => ({ dossierId: D1, invoerId: D2, stand: 'vraag', besluitId: S1, versie: 1, voorstel: {}, kaart: kaart(), kanJa: true, veranderd: false, meldingen: [], bleef: [], gedaan: [], afdelingen: [], op: new Date().toISOString(), ...o }) as unknown as Schaplevering;
    const besluit = (id: string, actie: string) => ({ id, organization_id: 'org', versie: 1, actie, bestemming: 'x', vraag: 'Klopt dit?', waarschuwing: null, urgentie: 'vandaag', gekozen: null, voorstel: { geteld: 20, gefactureerd: 24 }, 'taak.taakstatus': 'akkoord_nodig', taak: { id: `t${id}`, dossier_id: D1, kamer: 'T04', taak_id: 'X', taakstatus: 'akkoord_nodig' } });
    const laad = () => laadLijst(metRpc('server') as never, 'org');
    const uitslag = (o: object = {}) => ({ ok: true, besluitId: S1, versie: 1, veranderd: false, kaart: kaart(), ...o }) as unknown as Wijziguitslag;
    const ja = (o: object = {}) => a.jaSchap({ besluitId: S1, versie: 1, wijzigingen: [], ...o });
    const goedgekeurd = () => roepen.filter((r) => r.f === 'kantoor_besluit_tik').map((r) => [r.wie, r.v.p_besluit, r.v.p_versie]);
    beforeEach(() => { schap = [rij()]; wijzig = uitslag(); antwoord.kantoor_besluit_tik = { data: { ok: true, uitgevoerd: false } }; nep.db.kantoor_keuzes = [besluit(S1, 'schap')]; });

    describe('de lijst', () => {
        it('het schap is een eigen kaart, geen gewone vraag', async () => {
            const l = await laad();
            expect(l.besluiten).toEqual([]);
            expect(l.schap).toMatchObject([{ titel: 'Testbrouwer, factuur VF-9', besluitId: S1, geboekt: false, boektZelf: false, stukken: [] }]);
        });
        it('één ja neemt de verschillen en het schap van dezelfde levering mee', async () => {
            nep.db.kantoor_keuzes.push(besluit(B1, 'verschil_akkoord'));
            const ineens = async () => { const [d] = (await laad()).besluiten; return [d.besluiten.map((b) => b.id), d.ineens.map((i) => i.besluitId)]; };
            expect(await ineens()).toEqual([[B1], [B1, S1]]);
            for (const o of [{ kaart: kaart({ waarschuwing: 'Let op.' }) }, { kanJa: false }, { stand: 'goedgekeurd' }, { dossierId: D2 }]) { schap = [rij(o)]; expect(await ineens()).toEqual([[B1], [B1]]); }
        });
        it('geboekt en op echt: dat staat op de kaart', async () => {
            for (const x of [nep.db.kantoor_dossiers[0], nep.db.kantoor_ketens[0]]) Object.assign(x, { modus: 'echt' });
            nep.db.kantoor_kettingsoorten = [{ soort: 'levering', modus: 'echt', echt_periode: 'T2' }];
            nep.db.voorraad_invoer = [{ id: D2, organization_id: 'org', dossier_id: D1, status: 'geboekt', ketting_id: K1, kantoor_echt_periode: 'T2', voorraad_invoer_regels: [] }];
            expect((await laad()).schap).toMatchObject([{ geboekt: true, boektZelf: true }]);
        });
        it('een ja terwijl het kantoor alleen meekijkt gaat na twee maanden uit beeld; een vraag, of wat al geboekt is, niet', async () => {
            const op = new Date(Date.now() - 61 * 86_400_000).toISOString(), n = async (o: object) => { schap = [rij({ op, ...o })]; return (await laad()).schap!.length; };
            expect([await n({ stand: 'goedgekeurd' }), await n({ stand: 'goedgekeurd', op: new Date().toISOString() }), await n({})]).toEqual([0, 1, 1]);
            nep.db.voorraad_invoer = [{ id: D2, organization_id: 'org', dossier_id: D1, status: 'geboekt', ketting_id: K1, voorraad_invoer_regels: [] }];
            expect(await n({ stand: 'goedgekeurd' })).toBe(1);
        });
        it('de stukken staan erbij met een tijdelijke link, nooit naar een bestand van een ander', async () => {
            schap = [rij({ gedaan: [{ naam: 'x' }] })]; stukken = [{ bestand_pad: 'org/a.pdf' }, { bestand_pad: 'ander/b.pdf' }, { bestand_pad: null }];
            expect((await laad()).schap![0].stukken!.map((x) => x.link)).toEqual(['https://link.test/org/a.pdf', null, null]);
            expect(links).toHaveBeenCalledWith(['org/a.pdf'], 3600);
        });
        it('zijn de stukken niet te lezen, dan blijft de lijst staan en zegt hij dat hij het niet weet', async () => {
            vi.spyOn(console, 'error').mockImplementationOnce(() => {});
            schap = [rij({ gedaan: [{ naam: 'x' }] })]; stukken = 'stuk';
            expect((await laad()).schap![0].stukken).toBeNull();
        });
        it('wat helemaal op het schap staat komt één keer terug, tot twee maanden later', async () => {
            const t = (dagen: number, o: object = {}) => ({ organization_id: 'org', dossier_id: D1, taak_id: 'SCHAP-01', taakstatus: 'bevestigd', updated_at: new Date(Date.now() - dagen * 86_400_000).toISOString(), ...o });
            nep.db.kantoor_opdrachten = [t(1), t(2), t(1, { organization_id: 'ander' })];
            expect((await laad()).opSchap).toEqual([]);
            schap = [];
            expect((await laad()).opSchap).toMatchObject([{ dossierId: D1, titel: 'Testbrouwer, factuur VF-9' }]);
            nep.db.kantoor_opdrachten = [t(61), t(1, { taakstatus: 'akkoord_nodig' }), t(1, { taak_id: 'VERSCHIL-01' })];
            expect((await laad()).opSchap).toEqual([]);
        });
    });

    describe('Ja, zet klaar', () => {
        it('bewaart eerst zijn wijzigingen, keurt dan met zijn eigen login die versie goed, en boekt daarna', async () => {
            wijzig = uitslag({ besluitId: S2, versie: 2 }); schap = [rij({ besluitId: S2 })];
            boek = { stand: 'geboekt', al: true, klopt: true, schap: { stand: 'klaar', gezet: 1, veranderd: false, vragen: 0 } };
            const r = await ja({ wijzigingen: [{ product: 'p', prijs_cents: 395 }] });
            expect(gewijzigd).toEqual([{ besluitId: S1, versie: 1, wijzigingen: [{ product: 'p', prijs_cents: 395 }] }]);
            expect(goedgekeurd()).toEqual([['eigen', S2, 2]]);
            expect(geboekt).toEqual([['org', D2]]);
            expect(r).toEqual({ ok: expect.stringMatching(/^Bewaard\..*1 product/) });
        });
        it.each([
            ['een verouderde kaart', { ok: false, reden: 'veranderd' }, { fout: expect.any(String) }],
            ['een waarde die niet kan', { ok: false, reden: 'ongeldig' }, { fout: 'Deze waarde kan niet.' }],
            ['een voorstel dat intussen anders is', { ok: true, veranderd: true, besluitId: S2, versie: 2 }, { kijk: expect.stringContaining('intussen veranderd') }],
            ['niets dat mee kan', { ok: true, veranderd: false, besluitId: S1, versie: 1, kaart: { waarschuwing: 'x', regels: [{ gaat_mee: false }] } }, { kijk: expect.stringContaining('Vul eerst in') }],
            ['niets meer te vragen', { ok: true, veranderd: true, besluitId: null, versie: null, kaart: null }, { ok: 'Er is niets meer te vragen.' }],
        ])('%s: er wordt niets goedgekeurd en niets geboekt', async (_, w, uit) => {
            wijzig = w as unknown as Wijziguitslag;
            expect(await ja()).toEqual(uit);
            expect([goedgekeurd(), geboekt]).toEqual([[], []]);
        });
        it('komt er door zijn wijziging een waarschuwing bij, dan vraagt hij het nog een keer; wat hij al zag niet', async () => {
            const met = kaart({ waarschuwing: 'Je verkoopt onder de inkoop.' });
            wijzig = uitslag({ besluitId: S2, versie: 2, kaart: met });
            expect(await ja()).toEqual({ kijk: 'Let op. Je verkoopt onder de inkoop. Klopt het zo? Zeg dan nog een keer ja.' });
            expect(goedgekeurd()).toEqual([]);
            /* De tweede tik: dezelfde kaart, met de waarschuwing die hij nu voor zich heeft. */
            wijzig = uitslag({ kaart: met });
            expect(await ja()).toHaveProperty('ok');
            /* Een andere wijziging bij een waarschuwing die er al stond. */
            nep.db.kantoor_keuzes[0].waarschuwing = 'Je verkoopt onder de inkoop.'; wijzig = uitslag({ besluitId: S2, versie: 2, kaart: met }); schap = [rij({ besluitId: S2 })];
            expect(await ja()).toHaveProperty('ok');
        });
        it('wat er daarna gebeurde staat er eerlijk bij', async () => {
            const na = async (b: unknown) => { boek = b; return ja(); };
            expect(await na({ stand: 'schaduw' })).toEqual({ ok: 'Bewaard. Het kantoor kijkt nu alleen mee: er gaat niets naar de kassa.' });
            expect(await na({ stand: 'wacht', waarom: 'Een verschil wacht nog.' })).toEqual({ ok: 'Bewaard. Het gaat naar de kassa zodra de levering geboekt is. Een verschil wacht nog.' });
            expect(await na({ stand: 'geboekt', al: true, klopt: true, schap: { stand: 'klaar', gezet: 0, veranderd: true, vragen: 1 } })).toEqual({ kijk: expect.stringContaining('intussen veranderd') });
            expect(await na({ stand: 'geboekt', al: true, klopt: true, schap: null })).toEqual({ ok: expect.stringMatching(/schap bijwerken lukte nu niet/) });
            vi.spyOn(console, 'error').mockImplementationOnce(() => {});
            expect(await na('stuk')).toEqual({ ok: expect.stringContaining('Je ja is bewaard') });
        });
        it('lukt het goedkeuren niet, dan wordt er niets geboekt', async () => {
            antwoord.kantoor_besluit_tik = { data: { ok: false, reden: 'veranderd', uitgevoerd: false } };
            expect(await ja()).toHaveProperty('fout');
            expect(geboekt).toEqual([]);
        });
    });
    it('kijkOpnieuw bewaart alleen: geen ja en niets geboekt', async () => {
        expect(await a.kijkOpnieuw({ besluitId: S1, versie: 1, wijzigingen: [{ product: 'p' }] })).toEqual({ ok: 'Bewaard. Er is nog niets naar de kassa.' });
        expect(await a.kijkOpnieuw({ besluitId: S1, versie: 1 })).toEqual({ ok: 'Dit is het voorstel van nu.' });
        expect([gewijzigd.length, goedgekeurd(), geboekt]).toEqual([2, [], []]);
    });
    it('een kaart sluiten: wat er gebeurde staat er eerlijk bij, en er wordt niets goedgekeurd of geboekt', async () => {
        const doe = () => a.sluitKaart({ besluitId: S1, versie: 1 });
        expect(await doe()).toEqual({ ok: 'De kaart is weg. Aan de winkel is niets veranderd.' });
        expect(gewijzigd).toEqual([{ besluitId: S1, versie: 1 }]);
        sluit = { ok: false, reden: 'loopt' }; expect(await doe()).toEqual({ fout: expect.stringContaining('nog op de kassa') });
        sluit = { ok: false, reden: 'veranderd' }; expect(await doe()).toHaveProperty('fout');
        expect([goedgekeurd(), geboekt]).toEqual([[], []]);
    });
    it('Gezien is een nee met een vaste reden', async () => {
        antwoord.kantoor_besluit_kies = { data: { ok: true } };
        expect(await a.neeSchap({ besluitId: S1, versie: 1, gezien: true })).toEqual({ ok: 'Gezien. De prijs pas je aan bij Winkel.' });
        expect(roepen.map((r) => [r.v.p_keuze, r.v.p_reden])).toEqual([['afwijzen', 'Gezien. De winkelprijs kijkt hij zelf na.']]);
    });
    it('nee is nee, met de eigen login', async () => {
        antwoord.kantoor_besluit_kies = { data: { ok: false, reden: 'reden_nodig' } };
        expect(await a.neeSchap({ besluitId: S1, versie: 1 })).toEqual({ fout: 'Schrijf er kort bij waarom.' });
        antwoord.kantoor_besluit_kies = { data: { ok: true } }; roepen.length = 0;
        expect(await a.neeSchap({ besluitId: S1, versie: 1, reden: 'niet nu' })).toEqual({ ok: 'Dit gaat niet naar het schap.' });
        expect(roepen.map((r) => [r.wie, r.f, r.v.p_keuze, r.v.p_reden])).toEqual([['eigen', 'kantoor_besluit_kies', 'afwijzen', 'niet nu']]);
    });
    describe('Alles zoals voorgesteld', () => {
        it('gaat het schap mee, dan wordt die levering één keer geboekt', async () => {
            boek = { stand: 'geboekt', al: false, klopt: true, schap: { stand: 'klaar', gezet: 2, veranderd: false, vragen: 0 } };
            expect(await a.allesGoed([{ id: B1, versie: 1 }, { id: S1, versie: 1 }])).toEqual({ ok: expect.stringMatching(/^2 goedgekeurd\. De levering staat in de voorraad\. .*2 producten/) });
            expect(geboekt).toEqual([['org', D2]]);
        });
        it('kijkt het kantoor alleen mee, dan staat er dat er niets naar de kassa gaat', async () => {
            boek = { stand: 'schaduw' };
            expect(await a.allesGoed([{ id: B1, versie: 1 }, { id: S1, versie: 1 }])).toEqual({ ok: '2 goedgekeurd. Het kantoor kijkt nu alleen mee: er gaat niets naar de kassa.' });
        });
        it('kwam er intussen een waarschuwing op, dan gaat het schap niet mee en de rest wel', async () => {
            schap = [rij({ kaart: kaart({ waarschuwing: 'Let op.' }) })];
            expect(await a.allesGoed([{ id: B1, versie: 1 }, { id: S1, versie: 1 }])).toEqual({ fout: '1 goedgekeurd, 1 niet. Bij Naar het schap moet je zelf even kijken.' });
            expect(goedgekeurd()).toEqual([['eigen', B1, 1]]);
        });
    });
    it('de stukken van een levering die al op het schap staat', async () => {
        stukken = [{ bestand_pad: 'org/a.pdf' }];
        expect(await a.schapstukken({ dossierId: D1 })).toEqual({ data: [{ bestand_pad: 'org/a.pdf', link: 'https://link.test/org/a.pdf' }] });
    });
});
