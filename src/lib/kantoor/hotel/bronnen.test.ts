import { describe, expect, it } from 'vitest';
import { nepSupabase } from '../nepSupabase.test-helper';
import { laadBronnen } from './bronnen';
import { bouwStand } from './stand';

const NU = new Date('2026-12-22T19:00:00Z');
const TOEN = '2026-12-20T18:00:00Z';
const TEST = 'Elings · TEST kantoor — factuur Elings (niet echt)';
const keten = (id: string, o = {}) => ({ id, organization_id: 'org', soort: 'drank', titel: `Factuur ${id}`, status: 'wacht_op_jou', modus: 'schaduw', plan: {}, created_at: TOEN, updated_at: TOEN, ...o });
const bon = (id: string, keten_id: string, onderwerp: string) => ({ id, organization_id: 'org', keten_id, taak_id: null, kamer: 'ontvangst', wie: 'manager', onderwerp, status: 'wacht_op_jou', kosten_cents: null, fout: null, created_at: TOEN, updated_at: TOEN });
const invoer = (o = {}) => ({ organization_id: 'org', status: 'concept', ketting_id: null, dossier_id: null, ...o });

async function kamer(tabellen: Record<string, Record<string, unknown>[]>, drank = 'schaduw', slug = 'ontvangst') {
    const { client } = nepSupabase({ kantoor_kettingsoorten: [{ soort: 'drank', modus: drank }, { soort: 'levering', modus: 'schaduw' }], ...tabellen });
    const b = await laadBronnen(client, 'org', NU);
    return { b, k: bouwStand(b).kamers.find((x) => x.slug === slug)! };
}

describe('wat het hotel ophaalt', () => {
    it('schaduw is proef; echt is alleen echt als de schakelaar én de ketting dat zijn', async () => {
        expect((await kamer({ kantoor_ketens: [keten('a')] })).k.lampje).toBe('proef');
        expect((await kamer({ kantoor_ketens: [keten('a', { modus: 'echt' })] })).k.lampje).toBe('proef');
        expect((await kamer({ kantoor_ketens: [keten('a', { modus: 'echt' })] }, 'echt')).k.lampje).toBe('wacht_op_jou');
    });
    it('een uitpaklijst van proefwerk wacht niet op jou, een echte wel', async () => {
        const proef = await kamer({ kantoor_ketens: [keten('a')], voorraad_invoer: [invoer({ ketting_id: 'a' })] });
        expect([proef.b.teUitpakken, proef.k.lampje]).toEqual([0, 'proef']);
        const echt = await kamer({ kantoor_ketens: [keten('a', { modus: 'echt' })], voorraad_invoer: [invoer({ ketting_id: 'a' })] }, 'echt');
        expect([echt.b.teUitpakken, echt.k.lampje]).toEqual([1, 'wacht_op_jou']);
    });
    it('een telling van een gelezen factuur moet jij doen, ook in schaduw; gewone invoer telt niet mee', async () => {
        const t = await kamer({ kantoor_ketens: [keten('f', { soort: 'levering', status: 'schaduw' })], voorraad_invoer: [invoer({ ketting_id: 'f', dossier_id: 'd' }), invoer()] });
        expect([t.b.teUitpakken, t.k.lampje]).toEqual([1, 'wacht_op_jou']);
    });
    it('de testfactuur staat nergens, ook niet als werkbon', async () => {
        const t = await kamer({ kantoor_ketens: [keten('t', { titel: TEST })], kantoor_opdrachten: [bon('b', 't', TEST)] });
        expect([t.b.ketens, t.b.opdrachten, t.k.bord]).toEqual([[], [], []]);
        const gewoon = await kamer({ kantoor_ketens: [keten('a')], kantoor_opdrachten: [bon('b', 'a', 'Factuur a')] });
        expect(gewoon.k).toMatchObject({ lampje: 'proef', bord: [{ onderwerp: 'Factuur a' }] });
    });
});
