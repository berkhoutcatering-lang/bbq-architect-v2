/**
 * De week klaarzetten tegen een echte database, met verzonnen bestellingen.
 *
 *   TESTDB_ENV=tools/testdb/.api/ba.env npx vitest run src/lib/kantoor/week/laden.db.test.ts
 *
 * Zonder TESTDB_ENV, of met een adres dat niet op deze computer staat, slaat hij zichzelf over.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { amsterdamDag, plusDagen } from '@/lib/today/vandaagBlokken';

const env = process.env.TESTDB_ENV
    ? Object.fromEntries(readFileSync(process.env.TESTDB_ENV, 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
    : {};
const url: string = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const lokaal = /^http:\/\/(127\.0\.0\.1|localhost):\d+/.test(url);
const sb = lokaal ? createClient(url, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }) : (null as never);
let org = '';
vi.mock('@/app/verkoop/toonbank/_lib/lid', () => ({ toonbankLid: async () => ({ supabase: sb, user: null, orgId: org, isAdmin: true }) }));

describe.skipIf(!lokaal)('de week klaarzetten (testdatabase)', () => {
    const merk = `proef-${randomBytes(4).toString('hex')}`;
    /* Morgen: dan valt het maken altijd in deze week, op welke dag de test ook draait. Tien stuks: dan is het een groep. */
    const nu = new Date(), vandaag = amsterdamDag(nu), dag = plusDagen(vandaag, 1);
    let artikel = '';
    let laden: typeof import('./laden');
    let acties: typeof import('@/app/kantoor/week/actions');

    beforeAll(async () => {
        const { data, error } = await sb.from('organizations').select('id').eq('slug', 'e2e-hop-en-bites').single();
        if (error) throw error;
        org = data!.id;
        const { data: a, error: aFout } = await sb.from('winkel_artikelen').select('id').eq('organization_id', org).limit(1).single();
        if (aFout) throw aFout;
        artikel = a!.id;
        [laden, acties] = await Promise.all([import('./laden'), import('@/app/kantoor/week/actions')]);
    });

    async function bestelling(naam: string): Promise<number> {
        const { data: m, error: mFout } = await sb.from('winkel_momenten').insert({ organization_id: org, groep: `week-${randomBytes(3).toString('hex')}`, datum: dag, van: null, actief: true }).select('id').single();
        if (mFout) throw mFout;
        const { data: o, error } = await sb.from('winkel_orders').insert({
            organization_id: org, nummer: `W-${randomBytes(4).toString('hex')}`, sleutel: randomBytes(12).toString('hex'), terug_url: '', token: randomBytes(16).toString('hex'),
            status: 'betaald', leverwijze: 'afhalen', moment_id: m!.id, contact_naam: naam, contact_email: 'proef@example.com', subtotaal_cents: 4500, leverkosten_cents: 0, totaal_cents: 4500,
            btw_cents: { 9: 372 }, betaalwijze: 'bij_afhalen', nu_te_betalen_cents: 0, rest_cents: 4500, reservering_tot: nu.toISOString(), bron: 'telefoon',
        }).select('id').single();
        if (error) throw error;
        const { error: rFout } = await sb.from('winkel_order_regels').insert({
            organization_id: org, order_id: o!.id, artikel_id: artikel, slug: 'op-maat', naam: 'Borrelplank', aantal: 10, eenheid: 'stuk', stuk_cents: 450, bedrag_cents: 4500,
            btw_pct: 9, btw_cents: { 9: 372 }, moment_id: m!.id, klaar_op: dag, afhaalmoment_tekst: 'Afhalen',
        });
        if (rFout) throw rFout;
        return o!.id;
    }
    const week = () => laden.laadWeek(sb, org, nu);

    it('voorstellen, op een dag zetten, afvinken en niet dubbel', async () => {
        const id = await bestelling(merk);
        const voor = await week();
        expect(voor.mist).toEqual([]);
        const v = voor.voorstellen.find((x) => x.orderId === id)!;
        expect(v).toMatchObject({ titel: merk, wat: '10× Borrelplank', ophaaldag: dag });

        const zet = { klussen: [{ sleutel: v.sleutel, dag: v.dagen[0] }] };
        expect(await acties.verdeelKlussen(zet)).toEqual({ data: { gezet: 1, overgeslagen: 0 } });
        expect(await acties.verdeelKlussen(zet)).toHaveProperty('error');

        const na = await week();
        expect(na.voorstellen.some((x) => x.orderId === id)).toBe(false);
        const klus = na.klussen.find((k) => k.orderId === id)!;
        expect(klus).toMatchObject({ ophaaldag: dag, klaar: false });
        expect(await acties.zetKlusKlaar({ id: klus.id, klaar: true })).toEqual({ data: { klaar: true } });
        expect((await week()).klussen.find((k) => k.orderId === id)!.klaar).toBe(true);

        /* Geannuleerd: dan verdwijnt de klus, ook al staat de taak er nog. */
        await sb.from('winkel_orders').update({ status: 'geannuleerd' }).eq('id', id);
        expect((await week()).klussen.some((k) => k.orderId === id)).toBe(false);
    });

    it('niet nodig, en toch weer wel', async () => {
        const id = await bestelling(merk);
        const v = (await week()).voorstellen.find((x) => x.orderId === id)!;
        expect(await acties.verdeelKlussen({ klussen: [{ sleutel: v.sleutel, dag: null }] })).toEqual({ data: { gezet: 0, overgeslagen: 1 } });
        const na = await week();
        expect(na.voorstellen.some((x) => x.orderId === id)).toBe(false);
        expect(na.overgeslagen).toBeGreaterThan(0);
        expect(await acties.stelOpnieuwVoor()).toEqual({ data: { ok: true } });
        expect((await week()).voorstellen.some((x) => x.orderId === id)).toBe(true);
    });

    it('allergieën: één keer gevraagd is onthouden', async () => {
        const id = await bestelling(merk);
        expect((await week()).allergie.find((a) => a.orderId === id)).toMatchObject({ email: 'proef@example.com', gevraagd: null });
        expect(await acties.markeerGevraagd({ orderId: id })).toEqual({ data: { ok: true } });
        expect(await acties.markeerGevraagd({ orderId: id })).toEqual({ data: { ok: true } });
        expect((await week()).allergie.find((a) => a.orderId === id)!.gevraagd).toBe(vandaag);
        const { count } = await sb.from('prep_tasks').select('id', { count: 'exact', head: true }).eq('organization_id', org).eq('batch_key', `allergie:${id}`);
        expect(count).toBe(1);
        expect(await laden.laadWeekOrder(sb, org, id, vandaag)).toMatchObject({ id, contact_naam: merk });
    });

    it('besteldagen bewaren en een ronde afvinken en terugzetten', async () => {
        const { data: l, error } = await sb.from('leveranciers').insert({ organization_id: org, naam: `Handel ${merk}` }).select('id').single();
        if (error) throw error;
        expect(await acties.zetBesteltijd({ leverancierId: l!.id, dagen: [2, 4], tijd: '15:00', levertijd: 2 })).toEqual({ data: { ok: true } });
        expect((await week()).blad!.leveranciers.find((x) => x.id === l!.id)).toMatchObject({ tijd: { dagen: [2, 4], tijd: '15:00' }, levertijd: 2 });
        const stand = async () => (await sb.from('prep_tasks').select('status').eq('organization_id', org).eq('batch_key', `bestelronde:${l!.id}:${vandaag}`)).data;
        for (const [klaar, status] of [[true, 'done'], [false, 'skipped'], [true, 'done']] as const) {
            expect(await acties.rondeKlaar({ leverancierId: l!.id, dag: vandaag, klaar })).toEqual({ data: { ok: true } });
            expect(await stand()).toEqual([{ status }]);
        }
        expect(await acties.zetBesteltijd({ leverancierId: l!.id, dagen: [], tijd: null, levertijd: null })).toEqual({ data: { ok: true } });
    });
});
