import { describe, expect, it } from 'vitest';
import { formatEur } from '@/lib/format';
import { nepSupabase } from '../nepSupabase.test-helper';
import { laadNacht, nachtzin } from './nacht';

const NACHT = '2027-01-05T04:55:00Z';
const NU = new Date('2027-01-05T10:00:00Z');
const keten = (id: string, created_at: string, o = {}) => ({ id, organization_id: 'org', soort: 'levering', bron_type: 'kantoor_post', plan: { stap: 'geplaatst' }, created_at, updated_at: NACHT, ...o });
const mail = (id: string, created_at: string, o = {}) => ({ id, organization_id: 'org', user_id: 'ik', van_mij: false, created_at, ...o });

describe('het nachtrapport', () => {
    it('telt alleen de nacht, alleen jouw bedrijf en alleen wat echt gelezen is', async () => {
        const { client } = nepSupabase({
            kantoor_ketens: [keten('a', NACHT), keten('b', NACHT, { plan: { stap: 'gelezen' } }), keten('niet', NACHT, { plan: { stap: 'niet_gelezen' } }), keten('wachtte', '2027-01-02T04:55:00Z', { plan: { stap: 'geplaatst', sinds: NACHT } }), keten('eerder', NACHT, { plan: { stap: 'geplaatst', sinds: '2027-01-04T04:55:00Z' } }), keten('kopie', NACHT, { plan: { stap: 'geplaatst', overgenomen_van: 'a' } }), keten('ander', NACHT, { organization_id: 'x' }), keten('gisteren', '2027-01-04T22:30:00Z'), keten('overdag', '2027-01-05T09:00:00Z')],
            mail_berichten: [mail('1', NACHT), mail('2', NACHT, { van_mij: true }), mail('3', NACHT, { user_id: 'ander' }), mail('4', '2027-01-04T23:05:00Z')],
            ai_usage: [{ organization_id: 'org', created_at: NACHT, cost_eur_cents: 1, metadata: { kosten_eur: 0.28 } }, { organization_id: 'x', created_at: NACHT, cost_eur_cents: 900, metadata: null }],
        });
        expect(await laadNacht(client, 'org', NU, 'ik')).toEqual({ facturen: 3, mails: 2, eur: 0.28 });
        expect((await laadNacht(client, 'org', NU)).mails).toBeNull();
    });
    it('wat niet te lezen is staat er niet, en een rustige nacht heeft geen regel', () => {
        expect(nachtzin({ facturen: 4, mails: 12, eur: 0.28 })).toBe(`Vannacht: 4 facturen gelezen, 12 mails gesorteerd, ${formatEur(0.28)} aan AI.`);
        expect(nachtzin({ facturen: null, mails: 1, eur: null })).toBe('Vannacht: 1 mail gesorteerd.');
        expect([nachtzin({ facturen: 0, mails: 0, eur: 0.4 }), nachtzin(undefined)]).toEqual([null, null]);
    });
});
