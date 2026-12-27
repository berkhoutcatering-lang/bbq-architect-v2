/** Van geteld naar geboekt. De database is hier nagemaakt; de echte regels staan in supabase/tests/lokaal. Alles verzonnen. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nepSupabase } from '../nepSupabase.test-helper';
import { boekLevering, boekzin, maakLeveringenAf, rondTellingAf } from './boeken';
import { OpslagFout } from './opslag';
import { legSchapVoor, zetSchap, type Zetuitslag } from './schapServer';
import { maakSchapstukken } from './schapStukken';

/* Wat die twee zelf doen staat in hun eigen tests. Hier gaat het om de volgorde en het vangnet. */
vi.mock('./schapServer', () => ({ legSchapVoor: vi.fn(), zetSchap: vi.fn() }));
vi.mock('./schapStukken', () => ({ maakSchapstukken: vi.fn() }));
const NIETS: Zetuitslag = { stand: 'klaar', gezet: 0, veranderd: false, vragen: 0 };

let nep: ReturnType<typeof nepSupabase>;
let roepen: string[];
let boekt: ((v: { p_gezien: unknown }) => void) | null;
let antwoord: Record<string, { data?: unknown; error?: { code: string; message: string } }>;
const sb = () => ({
    from: (t: string) => (nep.client as unknown as { from: (t: string) => unknown }).from(t),
    rpc: async (f: string, v: unknown) => { roepen.push(f); if (f === 'kantoor_levering_boek') boekt?.(v as { p_gezien: unknown }); return { data: antwoord[f]?.data ?? null, error: antwoord[f]?.error ?? null }; },
}) as never;
const zet = (modus: 'echt' | 'schaduw') => {
    roepen = []; boekt = null; antwoord = { kantoor_levering_boek: { data: { al_geboekt: false } }, kantoor_ontvangst_controleer: { data: { ok: true } } };
    nep = nepSupabase({
        kantoor_kettingsoorten: [{ soort: 'levering', modus, echt_periode: 'p1' }],
        kantoor_ketens: [{ id: 'k', organization_id: 'org', soort: 'levering', modus: 'echt', status: 'schaduw' }],
        voorraad_invoer: [{ id: 'inv', organization_id: 'org', status: 'concept', dossier_id: 'd', ketting_id: 'k', kantoor_echt_periode: 'p1', leverancier_naam: 'Test' }],
        voorraad_invoer_regels: [{ id: 'r', organization_id: 'org', invoer_id: 'inv', volgorde: 1, bron_naam: 'Testblond', ean: '1', winkel_product_id: 'p', omrekening: 12, afgetikt_at: 'x', ontvangen_aantal: 24, geteld_kapot: 0, gefactureerd_aantal: 24, overslaan: false }],
    });
};
const boek = () => boekLevering(sb(), 'org', 'inv');
beforeEach(() => {
    zet('echt'); vi.restoreAllMocks();
    vi.mocked(legSchapVoor).mockReset().mockImplementation(async (...a) => { roepen.push(`legSchapVoor ${a.slice(2).join(' ')}`); return 1; });
    vi.mocked(zetSchap).mockReset().mockImplementation(async () => { roepen.push('zetSchap'); return NIETS; });
    vi.mocked(maakSchapstukken).mockReset().mockImplementation(async (_, __, d) => { roepen.push(`maakSchapstukken ${d}`); return []; });
});
const NA = ['kantoor_ontvangst_controleer', 'zetSchap', 'maakSchapstukken d'];

describe('boekLevering', () => {
    it('kijkt het kantoor alleen mee, dan komt de boekfunctie er niet aan te pas', async () => {
        zet('schaduw');
        expect(await boek()).toEqual({ stand: 'schaduw' });
        nep.db.kantoor_kettingsoorten[0].modus = 'echt'; nep.db.voorraad_invoer[0].kantoor_echt_periode = 'vorige';
        expect(await boek()).toEqual({ stand: 'schaduw' });
        expect(await boekLevering(sb(), 'ander', 'inv')).toEqual({ stand: 'schaduw' });
        expect(roepen).toEqual([]);
    });
    it('legt eerst de vraag voor het schap neer, boekt dan, en zet daarna pas iets op de kassa', async () => {
        expect(await boek()).toEqual({ stand: 'geboekt', al: false, klopt: true, schap: NIETS });
        expect(roepen).toEqual(['legSchapVoor d inv true', 'kantoor_levering_boek', ...NA]);
        expect(nep.db.kantoor_ketens[0].status).toBe('klaar');
        expect(nep.db.kantoor_opdrachten.map((o) => o.wie)).toEqual(['barcodekoppelaar', 'ontvangstboeker', 'statuswachter', 'manager', 'ontvangstkeurder']);
    });
    it('nog een keer tikken: al geboekt, en geen tweede rij op het bord', async () => {
        await boek(); const n = nep.db.kantoor_opdrachten.length;
        antwoord.kantoor_levering_boek = { data: { al_geboekt: true } };
        nep.db.voorraad_invoer[0].status = 'geboekt'; roepen = [];
        expect(await boek()).toEqual({ stand: 'geboekt', al: true, klopt: true, schap: NIETS });
        expect(nep.db.kantoor_opdrachten).toHaveLength(n);
        /* Na het boeken staat de nieuwe inkoop al bij het product: dan geen vraag meer vooraf. */
        expect(roepen).toEqual(['kantoor_levering_boek', ...NA]);
    });
    it('lukt de vraag voor het schap niet, dan wordt er niet geboekt: anders is de oude inkoopprijs weg', async () => {
        vi.mocked(legSchapVoor).mockRejectedValue(new Error('plat'));
        await expect(boek()).rejects.toThrow('plat');
        expect(roepen).toEqual([]);
    });
    it('mislukt er na het boeken iets met het schap, dan blijft het geboekt en gaat de rest door', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.mocked(maakSchapstukken).mockRejectedValue(new Error('geen lettertype'));
        expect(await boek()).toEqual({ stand: 'geboekt', al: false, klopt: true, schap: NIETS });
        vi.mocked(zetSchap).mockRejectedValue(new Error('plat'));
        expect(await boek()).toEqual({ stand: 'geboekt', al: false, klopt: true, schap: null });
        expect(log.mock.calls.map((c) => c.join(' '))).toEqual(['[boeken] schapstukken geen lettertype', '[boeken] schap plat']);
    });
    it('kan het tekenen niet uitgesteld worden, dan staat het schap er toch', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        expect(await boekLevering(sb(), 'org', 'inv', () => { throw new Error('buiten een verzoek'); })).toMatchObject({ stand: 'geboekt', schap: NIETS });
    });
    it.each([{ stand: 'schaduw' }, { stand: 'niet_geboekt' }, { stand: 'wacht', waarom: 'X.' }] as Zetuitslag[])('staat het schap op $stand, dan worden er geen kaartjes gemaakt', async (z) => {
        vi.mocked(zetSchap).mockResolvedValue(z);
        expect(await boek()).toMatchObject({ schap: z });
        expect(maakSchapstukken).not.toHaveBeenCalled();
    });
    it('de kaartjes kunnen na het antwoord, het schap zelf niet', async () => {
        const straks: (() => Promise<unknown>)[] = [];
        await boekLevering(sb(), 'org', 'inv', (doe) => straks.push(doe));
        expect([roepen.at(-1), straks.length]).toEqual(['zetSchap', 1]);
        await straks[0]();
        expect(roepen.at(-1)).toBe('maakSchapstukken d');
    });
    it('zegt welke regels hij zag; hangt er net iets anders aan, dan kijkt en vraagt hij opnieuw vóór hij boekt', async () => {
        const gezien: unknown[] = [];
        boekt = (v) => {
            gezien.push(v.p_gezien);
            antwoord.kantoor_levering_boek = gezien.length === 1 ? { error: { code: 'WV055', message: 'x' } } : { data: { al_geboekt: false } };
            nep.db.voorraad_invoer_regels[0].winkel_product_id = 'ander';
        };
        expect(await boek()).toMatchObject({ stand: 'geboekt', al: false });
        expect(gezien).toEqual([[{ regel: 1, product: 'p', factor: 12 }], [{ regel: 1, product: 'ander', factor: 12 }]]);
        expect(roepen.slice(0, 4)).toEqual(['legSchapVoor d inv true', 'kantoor_levering_boek', 'legSchapVoor d inv true', 'kantoor_levering_boek']);
    });
    it('blijft er steeds iets veranderen, dan stopt hij en zegt hij dat', async () => {
        antwoord.kantoor_levering_boek = { error: { code: 'WV055', message: 'x' } };
        expect(await boek()).toEqual({ stand: 'wacht', waarom: expect.stringContaining('Tik zo nog eens op Klaar met tellen') });
        expect(roepen.filter((x) => x === 'kantoor_levering_boek')).toHaveLength(5);
    });
    it('staat er nog een vraag open bij de factuur, dan zegt hij dat, ook als het bij de vraag voor het schap al stopt', async () => {
        vi.mocked(legSchapVoor).mockRejectedValue(new OpslagFout('kantoor_taken_maak: x', 'WV020'));
        const open = { stand: 'wacht', waarom: 'Er staat nog een vraag open bij de factuur. Die vind je bij Besluiten.' };
        expect(await boek()).toEqual(open);
        zet('schaduw');
        expect(await rondTellingAf(sb(), 'org', 'd', 'inv', [{ regel: 1, naam: 'Testblond', gefactureerd: 24, ontvangen: 24, kapot: 0 }])).toEqual({ verschillen: 0, boeking: open, schapvraag: false });
        expect(roepen).toEqual([]);
    });
    it('lukt het opdrachtenbord niet, dan blijft de levering open en maakt de ronde van morgen het af, zonder dubbele rijen', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        const c = sb() as unknown as { from: (t: string) => Record<string, unknown> }, heel = c.from;
        c.from = (t) => (t === 'kantoor_opdrachten' ? { ...heel(t), upsert: () => ({ then: (ok: (v: unknown) => unknown) => ok({ data: null, error: { message: 'verbinding weg' } }) }) } : heel(t));
        expect(await boekLevering(c as never, 'org', 'inv')).toMatchObject({ stand: 'geboekt', klopt: true, schap: NIETS });
        expect([nep.db.kantoor_ketens[0].status, nep.db.kantoor_opdrachten ?? [], log.mock.calls.length]).toEqual(['schaduw', [], 1]);
        Object.assign(nep.db.voorraad_invoer[0], { status: 'geboekt', created_at: '2026-12-20T10:00:00Z' });
        expect(await maakLeveringenAf(sb(), new Date('2026-12-27T05:00:00Z'))).toBe(1);
        expect([nep.db.kantoor_ketens[0].status, nep.db.kantoor_opdrachten.length]).toEqual(['klaar', 5]);
        /* Viel alleen het afsluiten weg, dan staat het bord er al. */
        nep.db.kantoor_ketens[0].status = 'schaduw';
        await maakLeveringenAf(sb(), new Date('2026-12-27T05:00:00Z'));
        expect([nep.db.kantoor_ketens[0].status, nep.db.kantoor_opdrachten.length]).toEqual(['klaar', 5]);
    });
    it('viel het afsluiten weg na het boeken, dan maakt de ronde het af: één keer, en alleen wat geboekt is', async () => {
        antwoord.kantoor_levering_boek = { data: { al_geboekt: true } };
        Object.assign(nep.db.voorraad_invoer[0], { status: 'geboekt', created_at: '2026-12-20T10:00:00Z' });
        nep.db.kantoor_ketens.push({ id: 'k2', organization_id: 'org', soort: 'levering', modus: 'echt', status: 'schaduw' });
        nep.db.voorraad_invoer.push({ ...nep.db.voorraad_invoer[0], id: 'open', dossier_id: 'd2', ketting_id: 'k2', status: 'concept' });
        const nu = new Date('2026-12-27T05:00:00Z');
        expect(await maakLeveringenAf(sb(), nu)).toBe(1);
        expect(nep.db.kantoor_ketens.map((k) => k.status)).toEqual(['klaar', 'schaduw']);
        expect(nep.db.kantoor_opdrachten).toHaveLength(5);
        roepen = [];
        expect(await maakLeveringenAf(sb(), nu)).toBe(0);
        expect([roepen, nep.db.kantoor_opdrachten.length]).toEqual([[], 5]);
    });
    it('kijkt het kantoor intussen weer alleen mee, dan maakt de ronde niets af', async () => {
        zet('schaduw');
        Object.assign(nep.db.voorraad_invoer[0], { status: 'geboekt', created_at: '2026-12-20T10:00:00Z' });
        expect([await maakLeveringenAf(sb(), new Date('2026-12-27T05:00:00Z')), roepen, nep.db.kantoor_ketens[0].status]).toEqual([0, [], 'schaduw']);
    });
    it.each(['WV009', 'WV010', 'WV011', 'WV020', 'WV021', 'WV022', 'WV025', 'WV026', 'WV027', 'WV029', 'WV030', 'WV033'])('%s: niet geboekt, met de reden in gewone taal', async (code) => {
        antwoord.kantoor_levering_boek = { error: { code, message: 'geheime sql' } };
        const r = await boek();
        expect(r).toEqual({ stand: 'wacht', waarom: expect.stringMatching(/^[A-Z].*\.$/) });
        expect(JSON.stringify(r)).not.toContain('geheim');
        expect(nep.db.kantoor_ketens[0].status).toBe('schaduw');
    });
    it('een storing is geen antwoord: die komt eruit als fout', async () => {
        antwoord.kantoor_levering_boek = { error: { code: '57014', message: 'te lang' } };
        await expect(boek()).rejects.toThrow('57014');
    });
    it('gaat er na het boeken iets mis, dan blijft het geboekt en staat erbij wat er niet nagekeken is', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        antwoord.kantoor_ontvangst_controleer = { error: { code: 'X', message: 'weg' } };
        expect(await boek()).toEqual({ stand: 'geboekt', al: false, klopt: null, schap: NIETS });
        antwoord.kantoor_ontvangst_controleer = { data: { ok: false, boven_plafond: 1 } };
        expect(await boek()).toEqual({ stand: 'geboekt', al: false, klopt: false, schap: NIETS });
    });
    it('zegt het overal met dezelfde woorden', () => {
        const g = (schap: Zetuitslag | null, klopt: boolean | null = true) => boekzin({ stand: 'geboekt', al: false, klopt, schap });
        expect([boekzin({ stand: 'schaduw' }), g(NIETS), g(NIETS, null), g(NIETS, false), g(null), boekzin({ stand: 'wacht', waarom: 'X.' })])
            .toEqual(['', 'De levering staat in de voorraad.', expect.stringContaining('lukte nu niet'), expect.stringContaining('klopt niet'), 'De levering staat in de voorraad. Het schap bijwerken lukte nu niet. Het kantoor probeert het vanzelf opnieuw.', 'De levering is nog niet geboekt. X.']);
        expect([g({ ...NIETS, gezet: 1 }), g({ ...NIETS, gezet: 2, vragen: 1 }), g({ ...NIETS, vragen: 1 }), g(NIETS), g({ stand: 'wacht', waarom: 'Wacht nog.' }), g({ stand: 'schaduw' }), g({ stand: 'niet_geboekt' })]).toEqual([
            'De levering staat in de voorraad. Er staat 1 product klaar op de kassa.',
            'De levering staat in de voorraad. Er staan 2 producten klaar op de kassa. Kijk bij Besluiten wat er naar het schap mag.',
            'De levering staat in de voorraad. Kijk bij Besluiten wat er naar het schap mag.',
            'De levering staat in de voorraad.', 'De levering staat in de voorraad. Wacht nog.', 'De levering staat in de voorraad.', 'De levering staat in de voorraad.',
        ]);
    });
});

describe('maakLeveringenAf: het schap', () => {
    const nu = new Date('2026-12-27T05:00:00Z');
    const taak = (n: string, taakstatus: string, updated_at = '2026-12-20T10:00:00Z') => {
        nep.db.voorraad_invoer.push({ id: `i${n}`, organization_id: 'org', status: 'geboekt', dossier_id: `d${n}`, ketting_id: 'dicht', created_at: '2026-10-01T10:00:00Z' });
        (nep.db.kantoor_opdrachten ??= []).push({ id: `t${n}`, organization_id: 'org', dossier_id: `d${n}`, taak_id: 'SCHAP-01', taakstatus, updated_at });
    };
    beforeEach(() => { nep.db.kantoor_ketens.push({ id: 'dicht', organization_id: 'org', soort: 'levering', modus: 'echt', status: 'klaar' }); });
    const ronde = () => maakLeveringenAf(sb(), nu);

    it('maakt een ja dat bleef liggen af, en wat er nog aan kaartjes ontbrak; niet waar nooit iets gevraagd is', async () => {
        taak('1', 'goedgekeurd'); taak('2', 'uitgevoerd'); taak('3', 'bevestigd'); taak('4', 'akkoord_nodig'); taak('5', 'afgewezen'); taak('6', 'uitgevoerd', '2026-10-01T10:00:00Z');
        expect(await ronde()).toBe(0);
        expect([vi.mocked(zetSchap).mock.calls.map((c) => c[2]), vi.mocked(maakSchapstukken).mock.calls.map((c) => c[2])]).toEqual([['i1', 'i2', 'i3'], ['d1', 'd2', 'd3']]);
        expect(roepen.filter((x) => x.startsWith('kantoor_') || x.startsWith('leg'))).toEqual([]);
    });
    it('is de levering nog niet geboekt, dan gebeurt er niets', async () => {
        taak('1', 'goedgekeurd'); nep.db.voorraad_invoer.at(-1)!.status = 'concept';
        await ronde();
        expect(roepen).toEqual([]);
    });
    it('één die mislukt houdt de rest niet tegen, maar de ronde meldt het wel', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        taak('1', 'goedgekeurd'); taak('2', 'goedgekeurd');
        /* Deze staat nog open en boekt niet. */
        nep.db.voorraad_invoer[0] = { ...nep.db.voorraad_invoer[0], status: 'geboekt', created_at: '2026-12-20T10:00:00Z' };
        antwoord.kantoor_levering_boek = { error: { code: '57014', message: 'te lang' } };
        vi.mocked(zetSchap).mockImplementation(async (_, __, id) => { if (id === 'i1') throw new Error('plat'); return NIETS; });
        await expect(ronde()).rejects.toThrow('2 keer niet');
        expect(vi.mocked(maakSchapstukken).mock.calls.map((c) => c[2])).toEqual(['d2']);
        expect(log).toHaveBeenCalledTimes(2);
    });
});

describe('rondTellingAf', () => {
    const regel = { regel: 1, naam: 'Testblond', gefactureerd: 24, ontvangen: 24, kapot: 0 };
    it('klopt alles, dan wordt er meteen geboekt', async () => {
        expect(await rondTellingAf(sb(), 'org', 'd', 'inv', [regel])).toEqual({ verschillen: 0, boeking: { stand: 'geboekt', al: false, klopt: true, schap: NIETS }, schapvraag: false });
        expect(roepen.filter((x) => x.startsWith('leg'))).toEqual(['legSchapVoor d inv true']);
    });
    it('kijkt het kantoor alleen mee, dan ligt de vraag voor het schap er ook, en meer niet', async () => {
        zet('schaduw');
        expect(await rondTellingAf(sb(), 'org', 'd', 'inv', [regel])).toEqual({ verschillen: 0, boeking: { stand: 'schaduw' }, schapvraag: true });
        expect(roepen).toEqual(['legSchapVoor d inv false']);
    });
    it('is er een verschil, dan eerst de vraag en geen boeking', async () => {
        const c = sb() as unknown as { rpc: (f: string, v: { p_taken?: { taak_id: string; object: string }[] }) => Promise<unknown> }; const oud = c.rpc;
        c.rpc = async (f, v) => { if (f === 'kantoor_taken_maak') nep.db.kantoor_opdrachten = v.p_taken!.map((t, i) => ({ id: `t${i}`, organization_id: 'org', dossier_id: 'd', taak_id: t.taak_id, object: t.object, versie: 1, taakstatus: 'controle_nodig' })); return oud(f, v); };
        expect(await rondTellingAf(c as never, 'org', 'd', 'inv', [{ ...regel, ontvangen: 23 }])).toEqual({ verschillen: 1, boeking: null, schapvraag: true });
        expect(roepen).toEqual(['kantoor_taken_maak', 'kantoor_besluit_vraag', 'legSchapVoor d inv true']);
    });
});
