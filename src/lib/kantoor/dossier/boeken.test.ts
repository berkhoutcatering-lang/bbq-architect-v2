/** Van geteld naar geboekt. De database is hier nagemaakt; de echte regels staan in supabase/tests/lokaal. Alles verzonnen. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nepSupabase } from '../nepSupabase.test-helper';
import { boekLevering, boekzin, maakLeveringenAf, rondTellingAf } from './boeken';

let nep: ReturnType<typeof nepSupabase>;
let roepen: string[];
let antwoord: Record<string, { data?: unknown; error?: { code: string; message: string } }>;
const sb = () => ({
    from: (t: string) => (nep.client as unknown as { from: (t: string) => unknown }).from(t),
    rpc: async (f: string) => { roepen.push(f); return { data: antwoord[f]?.data ?? null, error: antwoord[f]?.error ?? null }; },
}) as never;
const zet = (modus: 'echt' | 'schaduw') => {
    roepen = []; antwoord = { kantoor_ontvangst_boek_v2: { data: { al_geboekt: false } }, kantoor_ontvangst_controleer: { data: { ok: true } } };
    nep = nepSupabase({
        kantoor_kettingsoorten: [{ soort: 'levering', modus, echt_periode: 'p1' }],
        kantoor_ketens: [{ id: 'k', organization_id: 'org', soort: 'levering', modus: 'echt', status: 'schaduw' }],
        voorraad_invoer: [{ id: 'inv', organization_id: 'org', dossier_id: 'd', ketting_id: 'k', kantoor_echt_periode: 'p1', leverancier_naam: 'Test' }],
        voorraad_invoer_regels: [{ id: 'r', organization_id: 'org', invoer_id: 'inv', volgorde: 1, bron_naam: 'Testblond', ean: '1', winkel_product_id: 'p', afgetikt_at: 'x', ontvangen_aantal: 24, geteld_kapot: 0, gefactureerd_aantal: 24, overslaan: false }],
    });
};
const boek = () => boekLevering(sb(), 'org', 'inv');
beforeEach(() => { zet('echt'); vi.restoreAllMocks(); });

describe('boekLevering', () => {
    it('kijkt het kantoor alleen mee, dan komt de boekfunctie er niet aan te pas', async () => {
        zet('schaduw');
        expect(await boek()).toEqual({ stand: 'schaduw' });
        nep.db.kantoor_kettingsoorten[0].modus = 'echt'; nep.db.voorraad_invoer[0].kantoor_echt_periode = 'vorige';
        expect(await boek()).toEqual({ stand: 'schaduw' });
        expect(await boekLevering(sb(), 'ander', 'inv')).toEqual({ stand: 'schaduw' });
        expect(roepen).toEqual([]);
    });
    it('boekt, kijkt het na, sluit de ketting en zet de kamer Ontvangst op klaar', async () => {
        expect(await boek()).toEqual({ stand: 'geboekt', al: false, klopt: true });
        expect(roepen).toEqual(['kantoor_ontvangst_boek_v2', 'kantoor_ontvangst_controleer']);
        expect(nep.db.kantoor_ketens[0].status).toBe('klaar');
        expect(nep.db.kantoor_opdrachten.map((o) => o.wie)).toEqual(['barcodekoppelaar', 'ontvangstboeker', 'statuswachter', 'manager', 'ontvangstkeurder']);
    });
    it('nog een keer tikken: al geboekt, en geen tweede rij op het bord', async () => {
        await boek(); const n = nep.db.kantoor_opdrachten.length;
        antwoord.kantoor_ontvangst_boek_v2 = { data: { al_geboekt: true } };
        expect(await boek()).toEqual({ stand: 'geboekt', al: true, klopt: true });
        expect(nep.db.kantoor_opdrachten).toHaveLength(n);
    });
    it('viel het afsluiten weg na het boeken, dan maakt de ronde het af: één keer, en alleen wat geboekt is', async () => {
        antwoord.kantoor_ontvangst_boek_v2 = { data: { al_geboekt: true } };
        Object.assign(nep.db.voorraad_invoer[0], { status: 'geboekt', created_at: '2026-12-20T10:00:00Z' });
        nep.db.kantoor_ketens.push({ id: 'k2', organization_id: 'org', soort: 'levering', modus: 'echt', status: 'schaduw' });
        nep.db.voorraad_invoer.push({ ...nep.db.voorraad_invoer[0], id: 'open', ketting_id: 'k2', status: 'concept' });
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
        antwoord.kantoor_ontvangst_boek_v2 = { error: { code, message: 'geheime sql' } };
        const r = await boek();
        expect(r).toEqual({ stand: 'wacht', waarom: expect.stringMatching(/^[A-Z].*\.$/) });
        expect(JSON.stringify(r)).not.toContain('geheim');
        expect(nep.db.kantoor_ketens[0].status).toBe('schaduw');
    });
    it('een storing is geen antwoord: die komt eruit als fout', async () => {
        antwoord.kantoor_ontvangst_boek_v2 = { error: { code: '57014', message: 'te lang' } };
        await expect(boek()).rejects.toThrow('57014');
    });
    it('gaat er na het boeken iets mis, dan blijft het geboekt en staat erbij wat er niet nagekeken is', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        antwoord.kantoor_ontvangst_controleer = { error: { code: 'X', message: 'weg' } };
        expect(await boek()).toEqual({ stand: 'geboekt', al: false, klopt: null });
        antwoord.kantoor_ontvangst_controleer = { data: { ok: false, boven_plafond: 1 } };
        expect(await boek()).toEqual({ stand: 'geboekt', al: false, klopt: false });
    });
    it('zegt het overal met dezelfde woorden', () => {
        expect([boekzin({ stand: 'schaduw' }), boekzin({ stand: 'geboekt', al: true, klopt: true }), boekzin({ stand: 'geboekt', al: false, klopt: null }), boekzin({ stand: 'geboekt', al: false, klopt: false }), boekzin({ stand: 'wacht', waarom: 'X.' })])
            .toEqual(['', 'De levering staat in de voorraad.', expect.stringContaining('lukte nu niet'), expect.stringContaining('klopt niet'), 'De levering is nog niet geboekt. X.']);
    });
});

describe('rondTellingAf', () => {
    const regel = { regel: 1, naam: 'Testblond', gefactureerd: 24, ontvangen: 24, kapot: 0 };
    it('klopt alles, dan wordt er meteen geboekt', async () => {
        expect(await rondTellingAf(sb(), 'org', 'd', 'inv', [regel])).toEqual({ verschillen: 0, boeking: { stand: 'geboekt', al: false, klopt: true } });
    });
    it('is er een verschil, dan eerst de vraag en geen boeking', async () => {
        const c = sb() as unknown as { rpc: (f: string, v: { p_taken?: { taak_id: string; object: string }[] }) => Promise<unknown> }; const oud = c.rpc;
        c.rpc = async (f, v) => { if (f === 'kantoor_taken_maak') nep.db.kantoor_opdrachten = v.p_taken!.map((t, i) => ({ id: `t${i}`, organization_id: 'org', dossier_id: 'd', taak_id: t.taak_id, object: t.object, versie: 1, taakstatus: 'controle_nodig' })); return oud(f, v); };
        expect(await rondTellingAf(c as never, 'org', 'd', 'inv', [{ ...regel, ontvangen: 23 }])).toEqual({ verschillen: 1, boeking: null });
        expect(roepen).toEqual(['kantoor_taken_maak', 'kantoor_besluit_vraag']);
    });
});
