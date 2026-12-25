/**
 * De ophaaltijd zetten tegen een echte database, met verzonnen bestellingen.
 *
 * Draait alleen met de lokale testdatabase (tools/testdb):
 *
 *   npm --prefix tools/testdb run opnieuw && npm --prefix tools/testdb run seed
 *   npm --prefix tools/testdb run api        # op de voorgrond
 *   TESTDB_ENV=tools/testdb/.api/ba.env npx vitest run src/lib/bestellingen/ophaaltijd.db.test.ts
 *
 * Zonder TESTDB_ENV, of met een adres dat niet op deze computer staat, slaat
 * hij zichzelf over.
 */
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Tenant, WinkelStore } from '@/lib/winkel/store';
import { BESTELLIJST_KOLOMMEN, bouwBestellijst, type BestelOrderRij } from './bestellijst';
import type { zetOphaaltijdVan as ZetOphaaltijd } from './ophaaltijd';

const env = process.env.TESTDB_ENV
    ? Object.fromEntries(readFileSync(process.env.TESTDB_ENV, 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
    : {};
const url: string = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const lokaal = /^http:\/\/(127\.0\.0\.1|localhost):\d+/.test(url);

describe.skipIf(!lokaal)('ophaaltijd zetten (testdatabase)', () => {
    /* Zonder typen van de database: elke tabel is hier een losse rij. */
    const sb = lokaal ? createClient(url, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }) : (null as never);
    let zet: typeof ZetOphaaltijd;
    let plaats: typeof import('@/lib/winkel/plaatsing').plaatsBestelling;
    let store: WinkelStore;
    let tenant: Tenant;
    let artikel: string;
    /* Elke test een eigen dag, ver weg, zodat runs elkaar niet raken. */
    let dagNr = Math.floor(Math.random() * 3000);
    const nieuweDag = () => new Date(Date.UTC(2031, 0, 1 + dagNr++)).toISOString().slice(0, 10);

    beforeAll(async () => {
        const { data: org } = await sb.from('organizations').select('id, slug').eq('slug', 'e2e-hop-en-bites').single();
        process.env.NEXT_PUBLIC_SUPABASE_URL = url;
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
        process.env.SUPABASE_SERVICE_ROLE_KEY = env.SUPABASE_SERVICE_ROLE_KEY;
        ({ zetOphaaltijdVan: zet } = await import('./ophaaltijd'));
        ({ plaatsBestelling: plaats } = await import('@/lib/winkel/plaatsing'));
        const { maakSupabaseStore } = await import('@/lib/winkel/supabaseStore');
        store = maakSupabaseStore(sb);
        tenant = (await store.laadTenant(org!.slug))!;
        const { data: a, error } = await sb.from('winkel_artikelen').select('id').eq('organization_id', org!.id).limit(1).single();
        if (error) throw error;
        artikel = a!.id;
    });

    async function moment(dag: string, van: string | null, groep = 'op-maat'): Promise<string> {
        const { data, error } = await sb.from('winkel_momenten').insert({ organization_id: tenant.orgId, groep, datum: dag, van, actief: true }).select('id').single();
        if (error) throw error;
        return data!.id;
    }
    async function bestelling(momentId: string, dag: string, extra: Record<string, unknown> = {}): Promise<number> {
        const { data: o, error } = await sb.from('winkel_orders').insert({
            organization_id: tenant.orgId, nummer: `T-${randomBytes(4).toString('hex')}`, sleutel: randomBytes(12).toString('hex'), terug_url: '', token: randomBytes(16).toString('hex'),
            status: 'betaald', leverwijze: 'afhalen', moment_id: momentId, contact_naam: 'Proefklant', contact_email: '', subtotaal_cents: 4500, leverkosten_cents: 0, totaal_cents: 4500,
            btw_cents: { 9: 372 }, betaalwijze: 'bij_afhalen', nu_te_betalen_cents: 0, rest_cents: 4500, reservering_tot: new Date().toISOString(), bron: 'telefoon', ...extra,
        }).select('id, token').single();
        if (error) throw error;
        const { error: rFout } = await sb.from('winkel_order_regels').insert({
            organization_id: tenant.orgId, order_id: o!.id, artikel_id: artikel, slug: 'op-maat', naam: 'Borrelplank', aantal: 1, eenheid: 'stuk', stuk_cents: 4500, bedrag_cents: 4500,
            btw_pct: 9, btw_cents: { 9: 372 }, moment_id: momentId, klaar_op: dag, afhaalmoment_tekst: 'Afhalen',
        });
        if (rFout) throw rFout;
        if ((extra.status ?? 'betaald') === 'betaald') {
            const uit = await plaats(store, tenant, (await store.vindOrderOpToken(tenant.orgId, o!.token))!);
            if (uit.fout) throw new Error(uit.fout);
        }
        return o!.id;
    }
    async function stand(orderId: number) {
        const { data } = await sb.from('winkel_orders').select('updated_at, winkel_momenten(van, datum), winkel_order_regels(klaar_op, afhaalmoment_tekst, moment_id, event_id, winkel_momenten(van), events(start_time, date, winkel_moment_id, guests))').eq('id', orderId).single();
        return data as unknown as {
            updated_at: string; winkel_momenten: { van: string | null; datum: string };
            winkel_order_regels: { klaar_op: string; afhaalmoment_tekst: string; moment_id: string; event_id: number; winkel_momenten: { van: string | null }; events: { start_time: string | null; date: string; winkel_moment_id: string; guests: number } }[];
        };
    }

    it('de enige bestelling op dat moment: het moment en de agenda krijgen de tijd', async () => {
        const dag = nieuweDag();
        const id = await bestelling(await moment(dag, null), dag);
        const voor = await stand(id);
        expect(await zet(sb, store, tenant, { orderId: id, dag, tijd: '16:00' })).toEqual({ ok: true, letOp: null });
        const na = await stand(id);
        const r = na.winkel_order_regels[0]!;
        expect(r.winkel_momenten.van).toBe('16:00:00');
        expect(na.winkel_momenten.van).toBe('16:00:00');
        expect(r.events.start_time).toMatch(/^16:00/);
        expect(r.afhaalmoment_tekst).toMatch(/ om 16:00$/);
        expect([r.klaar_op, r.moment_id, r.event_id]).toEqual([dag, voor.winkel_order_regels[0]!.moment_id, voor.winkel_order_regels[0]!.event_id]);
        expect(na.updated_at > voor.updated_at).toBe(true);
    });

    it('meer bestellingen op dat moment: alleen deze verhuist, de ander blijft zonder tijd', async () => {
        const dag = nieuweDag();
        const m = await moment(dag, null);
        const [a, b] = [await bestelling(m, dag), await bestelling(m, dag)];
        expect(await zet(sb, store, tenant, { orderId: a, dag, tijd: '10:30' })).toEqual({ ok: true, letOp: null });
        const [na, ander] = [await stand(a), await stand(b)];
        expect(na.winkel_order_regels[0]!.winkel_momenten.van).toBe('10:30:00');
        expect(na.winkel_momenten.van).toBe('10:30:00');
        expect(na.winkel_order_regels[0]!.events.start_time).toMatch(/^10:30/);
        expect(ander.winkel_order_regels[0]!.winkel_momenten.van).toBeNull();
        expect(na.winkel_order_regels[0]!.event_id).not.toBe(ander.winkel_order_regels[0]!.event_id);
        /* Elk event telt weer alleen zijn eigen bestelling. */
        expect(na.winkel_order_regels[0]!.events.guests).toBe(ander.winkel_order_regels[0]!.events.guests);
    });

    it('er is al een moment met die tijd: daar komt hij bij, geen dubbel moment', async () => {
        const dag = nieuweDag();
        const [los, vier] = [await moment(dag, null), await moment(dag, '16:00:00')];
        await bestelling(vier, dag);
        const id = await bestelling(los, dag);
        expect(await zet(sb, store, tenant, { orderId: id, dag, tijd: '16:00' })).toEqual({ ok: true, letOp: null });
        expect((await stand(id)).winkel_order_regels[0]!.moment_id).toBe(vier);
        const { data } = await sb.from('winkel_momenten').select('id').eq('organization_id', tenant.orgId).eq('datum', dag).eq('van', '16:00:00');
        expect(data).toHaveLength(1);
    });

    it('de tijd weer weghalen', async () => {
        const dag = nieuweDag();
        const id = await bestelling(await moment(dag, '12:00:00'), dag);
        expect(await zet(sb, store, tenant, { orderId: id, dag, tijd: null })).toEqual({ ok: true, letOp: null });
        const r = (await stand(id)).winkel_order_regels[0]!;
        expect([r.winkel_momenten.van, r.events.start_time]).toEqual([null, null]);
        expect(r.afhaalmoment_tekst).not.toMatch(/ om /);
    });

    it('blijft af van een vaste afhaaldag van de website', async () => {
        const dag = nieuweDag();
        const id = await bestelling(await moment(dag, null, 'kerst-box'), dag);
        expect(await zet(sb, store, tenant, { orderId: id, dag, tijd: '16:00' })).toMatchObject({ ok: false });
        expect((await stand(id)).winkel_order_regels[0]!.winkel_momenten.van).toBeNull();
    });

    it('blijft af van een kassabestelling, een andere winkel en een dag zonder deze bestelling', async () => {
        const dag = nieuweDag();
        const m = await moment(dag, null);
        const kassa = await bestelling(m, dag, { status: 'bestelling', bron: 'toonbank' });
        const eigen = await bestelling(m, dag);
        expect(await zet(sb, store, tenant, { orderId: kassa, dag, tijd: '16:00' })).toMatchObject({ ok: false });
        expect(await zet(sb, store, { ...tenant, orgId: '00000000-0000-0000-0000-000000000001' }, { orderId: eigen, dag, tijd: '16:00' })).toMatchObject({ ok: false });
        expect(await zet(sb, store, tenant, { orderId: eigen, dag: nieuweDag(), tijd: '16:00' })).toMatchObject({ ok: false });
    });

    it('de bestellijst leest de bestelling met tijd, en klaarzetten komt erop terug', async () => {
        const dag = nieuweDag();
        const id = await bestelling(await moment(dag, '16:00:00'), dag);
        const lees = async () => {
            const { data, error } = await sb.from('winkel_orders').select(BESTELLIJST_KOLOMMEN).eq('organization_id', tenant.orgId).gte('winkel_order_regels.klaar_op', dag).lte('winkel_order_regels.klaar_op', dag);
            if (error) throw error;
            return bouwBestellijst(data as unknown as BestelOrderRij[], dag).dagen[0]!.bestellingen;
        };
        expect(await lees()).toMatchObject([{ orderId: id, naam: 'Proefklant', tijd: '16:00', tijdZelf: true, staatKlaar: false }]);
        const { data: r } = await sb.from('winkel_order_regels').select('id').eq('order_id', id).single();
        for (const klaar of [true, false]) {
            const { error } = await sb.rpc('winkel_zet_klaargezet', { p_org: tenant.orgId, p_regel_id: r!.id, p_klaargezet: klaar });
            expect(error).toBeNull();
            expect((await lees())[0]!.staatKlaar).toBe(klaar);
        }
    });
});
