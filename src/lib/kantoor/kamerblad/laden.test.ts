import { describe, expect, it } from 'vitest';
import { nepSupabase } from '../nepSupabase.test-helper';
import { laadBlad } from './laden';

const NU = new Date('2026-12-31T09:00:00Z');
const lijst = (id: string, o: object = {}) => ({ id, organization_id: 'org', status: 'concept', leverancier_naam: `Proef ${id}`, datum: '2026-12-29', geboekt_at: null, created_at: '2026-12-29T09:00:00Z', ketting_id: null, dossier_id: null, ...o });

async function uitpakken(modus: string, ...voorraad_invoer: object[]) {
    const { client } = nepSupabase({
        concept_inkoop_orders: [], leveranciers: [], voorraad_invoer: voorraad_invoer as never,
        kantoor_kettingsoorten: [{ soort: 'drank', modus }],
        kantoor_ketens: [{ id: 'proef', organization_id: 'org', soort: 'drank', modus: 'schaduw' }, { id: 'echt', organization_id: 'org', soort: 'drank', modus: 'echt' }],
    });
    const blokken = await laadBlad('ontvangst', { sb: client, svc: client, orgId: 'org', nu: NU });
    return JSON.stringify(blokken.find((b) => b.kop === 'Nog uitpakken') ?? null);
}

describe('Ontvangst: nog uitpakken', () => {
    it('een lijst die het kantoor op proef klaarzette staat er niet; eigen invoer en een gelezen factuur wel', async () => {
        const uit = await uitpakken('schaduw', lijst('A', { ketting_id: 'proef' }), lijst('B'), lijst('C', { ketting_id: 'proef', dossier_id: 'd' }));
        expect([uit.includes('Proef A'), uit.includes('Proef B'), uit.includes('Proef C')]).toEqual([false, true, true]);
    });
    it('draait de ketting echt, dan staat zijn lijst er wel', async () => {
        expect(await uitpakken('echt', lijst('A', { ketting_id: 'echt' }))).toContain('Proef A');
        expect(await uitpakken('schaduw', lijst('A', { ketting_id: 'echt' }))).toBe('null');
    });
    it('zonder serversleutel gokt hij niet', async () => {
        const { client } = nepSupabase({});
        await expect(laadBlad('ontvangst', { sb: client, svc: null, orgId: 'org', nu: NU })).rejects.toThrow('serversleutel');
    });
});
