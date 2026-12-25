/**
 * De vier kantoorvragen tegen een echte database, met verzonnen facturen en prijzen.
 *
 *   TESTDB_ENV=tools/testdb/.api/ba.env npx vitest run src/lib/souschef/kantoorLezen.db.test.ts
 *
 * Zonder TESTDB_ENV, of met een adres dat niet op deze computer staat, slaat hij zichzelf over.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { laadBord, laadBtw, laadFacturen, laadPrijzen } from './kantoorLezen';

const env = process.env.TESTDB_ENV
    ? Object.fromEntries(readFileSync(process.env.TESTDB_ENV, 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
    : {};
const url: string = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const lokaal = /^http:\/\/(127\.0\.0\.1|localhost):\d+/.test(url);
const NU = new Date('2026-12-25T10:00:00Z');

describe.skipIf(!lokaal)('kantoorvragen (testdatabase)', () => {
    const sb = lokaal ? createClient(url, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }) : (null as never);
    const merk = `proef-${randomBytes(4).toString('hex')}`;
    let org = '';

    beforeAll(async () => {
        const { data, error } = await sb.from('organizations').select('id').eq('slug', 'e2e-hop-en-bites').single();
        if (error) throw error;
        org = data!.id;
    });

    it('facturen: een verstuurde factuur staat erin met btw en te laat', async () => {
        const { error } = await sb.from('facturen').insert({ organization_id: org, nummer: merk, status: 'verzonden', client_naam: 'Proefklant', datum: '2026-12-01', vervaldatum: '2026-12-20', items: [{ desc: 'Proef', qty: 2, prijs: 50, btw: 21 }] });
        if (error) throw error;
        const u = await laadFacturen(sb, org, NU);
        expect(u.van_klanten.open.find((f) => f.nummer === merk)).toMatchObject({ klant: 'Proefklant', bedrag_incl_btw: '€ 121,00', dagen_te_laat: 5 });
        expect(typeof u.inkoop).toBe('object');
    });

    it('prijzen: zoekt op naam en ziet de stijging', async () => {
        const { data: l, error: lf } = await sb.from('leveranciers').insert({ organization_id: org, naam: `Handel ${merk}` }).select('id').single();
        if (lf) throw lf;
        const { data: p, error: pf } = await sb.from('supplier_products').insert({ organization_id: org, supplier_id: l!.id, name: `Kaas ${merk}`, supplier_sku: merk, identity_key: merk, active: true, price_cents: 1100, unit: 'kg' }).select('id').single();
        if (pf) throw pf;
        const rij = (prijs: number, dag: string, nu: boolean) => ({ organization_id: org, supplier_product_id: p!.id, regular_price_ex_vat: prijs, effective_price_ex_vat: prijs, price_basis: 'package', captured_at: `${dag}T10:00:00Z`, is_current: nu });
        const { error } = await sb.from('supplier_product_prices').insert([rij(10, '2026-07-01', false), rij(11, '2026-09-01', true)]);
        if (error) throw error;
        expect(await laadPrijzen(sb, org, merk)).toMatchObject({ producten: 1, aantal_duurder: 1, laatst_bijgewerkt: '2026-09-01', duurder: [{ product: `Kaas ${merk}`, leverancier: `Handel ${merk}`, was: '€ 10,00', nu: '€ 11,00', verschil: '+10,0%' }] });
        await expect(laadPrijzen(sb, org, '')).resolves.toMatchObject({ gezocht_in: expect.stringContaining('gekoppeld') });
    });

    it('btw en kantoor geven een antwoord zonder fout', async () => {
        expect(await laadBtw(sb, org, {}, NU)).toMatchObject({ kwartaal: '4e kwartaal 2026', uiterlijk_indienen: '2027-01-31', loopt_nog: true });
        expect(await laadBord(sb, org)).toMatchObject({ wacht_op_mathijs: expect.any(Array), kamers: expect.any(Array) });
    });
});
