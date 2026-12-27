/**
 * /inkoop: versturen naar de leverancier en wat er op de lijst staat, tegen een echte database met een verzonnen bedrijf.
 *
 *   TESTDB_ENV=tools/testdb/.api/ba.env npx vitest run src/app/inkoop/inkoop.db.test.ts
 *
 * Zonder TESTDB_ENV, of met een adres dat niet op deze computer staat, slaat hij zichzelf over. Er gaat nooit echt een mail weg.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createClient } from '@supabase/supabase-js';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildBestelvoorstel } from '@/lib/dal/bestelvoorstel';
import InkoopEmpty from './_components/InkoopEmpty';

type Antwoord = { data: unknown; error: null | { name: string; message: string; statusCode: number | null } };
/** `mail` = wat de nagespeelde mailserver doet. `sentStuk` laat het vastleggen na het mailen mislukken. */
const { deur } = vi.hoisted(() => ({ deur: { sb: null as never as import('@supabase/supabase-js').SupabaseClient, org: '', weg: 0, mail: null as never as () => Promise<Antwoord>, sentStuk: false } }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('resend', () => ({ Resend: class { emails = { send: () => deur.mail() }; } }));
vi.mock('@react-pdf/renderer', async (echt) => ({ ...(await echt() as object), renderToBuffer: async () => Buffer.from('pdf') }));
vi.mock('@/lib/supabase-server', () => ({
    createServiceSupabase: () => ({ storage: { from: () => ({ upload: async () => ({ error: null }), createSignedUrl: async () => ({ data: { signedUrl: 'http://pdf.test' } }) }) } }),
    createServerSupabase: async () => ({
        auth: { getUser: async () => ({ data: { user: { id: '00000000-0000-4000-8000-0000000000e9' } } }) },
        from: (t: string) => {
            if (t === 'organization_members') { const q: object = new Proxy({}, { get: (_, k) => (k === 'single' ? async () => ({ data: { organization_id: deur.org, role: 'Admin' } }) : k === 'then' ? undefined : () => q) }); return q; }
            const q = deur.sb.from(t);
            if (!deur.sentStuk || t !== 'concept_inkoop_orders') return q;
            const update = q.update.bind(q);
            return Object.assign(q, { update: (v: { status?: string }) => update((v.status === 'sent' ? { ...v, bestaat_niet: 1 } : v) as never) });
        },
    }),
}));

const env = process.env.TESTDB_ENV
    ? Object.fromEntries(readFileSync(process.env.TESTDB_ENV, 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
    : {};
const url: string = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const lokaal = /^http:\/\/(127\.0\.0\.1|localhost):\d+/.test(url);
const { sendOrderToSupplierAction, zetEigenAantallenAction } = await import('./actions');

describe.skipIf(!lokaal)('/inkoop (testdatabase)', () => {
    const sb = lokaal ? createClient(url, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }) : (null as never);
    const merk = `inkoopproef-${randomBytes(4).toString('hex')}`;
    const dag = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    let org = '', lev = 0;
    const zet = async (tabel: string, rij: object) => {
        const { data, error } = await sb.from(tabel).insert({ ...(tabel === 'organizations' ? {} : { organization_id: org }), ...rij }).select('id').single();
        if (error) throw new Error(`${tabel}: ${error.message}`);
        return data.id as never;
    };
    const leeg = async () => { for (const t of ['order_overrides', 'inkoop_order_lines', 'concept_inkoop_orders', 'stock_movements', 'inventory', 'events', 'gerechten']) { const { error } = await sb.from(t).delete().eq('organization_id', org); if (error) throw new Error(`${t}: ${error.message}`); } };
    const lijst = () => buildBestelvoorstel(sb, org, 14, { persistConcepts: false, plek: 'keuken' });
    const opLijst = async () => (await lijst()).per_leverancier.flatMap((l) => l.items.map((i) => `${i.qty} ${i.unit} ${i.naam}`)).sort();

    beforeAll(async () => {
        vi.stubEnv('RESEND_API_KEY', 'nep');
        org = await zet('organizations', { name: 'Inkoopproef Verzonnen', slug: merk });
        lev = await zet('leveranciers', { naam: 'Verzonnen Groothandel', email: 'orders@groot.example' });
        deur.sb = sb; deur.org = org;
    }, 60_000);
    afterEach(leeg);
    afterAll(async () => {
        vi.unstubAllEnvs();
        await sb.from('audit_log').delete().eq('organization_id', org);
        await sb.from('leveranciers').delete().eq('organization_id', org);
        const { error } = await sb.from('organizations').delete().eq('id', org);
        expect(error).toBeNull();
    }, 60_000);

    describe('versturen: niet zeker is niet hetzelfde als niet weg', () => {
        const goed = async (): Promise<Antwoord> => { deur.weg++; return { data: { id: 'x' }, error: null }; };
        const order = (window_start = dag(0)): Promise<string> => zet('concept_inkoop_orders', { leverancier_id: lev, window_start, window_end: dag(14) });
        const rij = async (id: string) => (await sb.from('concept_inkoop_orders').select('status, send_note').eq('id', id).single()).data!;
        const stuur = (concept_order_id: string, toch?: boolean) => sendOrderToSupplierAction({ concept_order_id, toch });
        beforeEach(async () => { Object.assign(deur, { weg: 0, mail: goed, sentStuk: false }); await zet('inventory', { naam: 'Proefzout', categorie: 'droog', unit: 'kg', current_stock: 1, min_stock: 0, par_level: 5, leverancier_id: lev, last_price_eur: 2 }); });

        it('gewoon versturen, en een duidelijke weigering laat hem weer los', async () => {
            const id = await order();
            deur.mail = async () => ({ data: null, error: { name: 'validation_error', message: 'domein niet goedgekeurd', statusCode: 403 } });
            expect(await stuur(id)).toMatchObject({ ok: true, email_delivered: false });
            expect(await rij(id)).toEqual({ status: 'concept', send_note: null });
            deur.mail = goed;
            expect(await stuur(id)).toMatchObject({ ok: true, email_delivered: true });
            expect((await rij(id)).status).toBe('sent');
        }, 60_000);

        it('geen antwoord of een storing: onzeker, en pas na "toch" gaat er nog een weg', async () => {
            for (const statusCode of [null, 500]) {
                const id = await order();
                deur.mail = async () => ({ data: null, error: { name: 'application_error', message: 'storing', statusCode } });
                expect(await stuur(id)).toMatchObject({ ok: false, misschien_weg: false, error: expect.stringContaining('We weten niet of de mail weg is') });
                expect(await rij(id)).toEqual({ status: 'concept', send_note: 'mailen:onzeker' });
                deur.mail = goed; deur.weg = 0;
                expect(await stuur(id)).toMatchObject({ ok: false, misschien_weg: true });
                expect(deur.weg).toBe(0);
                expect(await stuur(id, true)).toMatchObject({ ok: true, email_delivered: true });
                await sb.from('concept_inkoop_orders').delete().eq('id', id);
            }
        }, 60_000);

        it('de mail is weg maar vastleggen mislukt: dat staat er, en daarna eerst de vraag', async () => {
            const id = await order();
            deur.sentStuk = true;
            expect(await stuur(id)).toMatchObject({ ok: false, error: expect.stringContaining('De mail is weg') });
            deur.sentStuk = false;
            expect(await stuur(id)).toMatchObject({ ok: false, misschien_weg: true });
            /* Ook als het proces zelf stopte en het teken van een tijd terug is. */
            await sb.from('concept_inkoop_orders').update({ send_note: `mailen:${new Date(Date.now() - 200_000).toISOString()}` }).eq('id', id);
            expect(await stuur(id)).toMatchObject({ ok: false, misschien_weg: true });
            expect(deur.weg).toBe(1);
        }, 60_000);

        it('een bestelling van gisteren bij dezelfde leverancier gaat net weg, of is misschien al weg', async () => {
            const oud = await order(dag(-1)), id = await order();
            const teken = (send_note: string) => sb.from('concept_inkoop_orders').update({ send_note }).eq('id', oud);
            await teken(`mailen:${new Date().toISOString()}`);
            expect(await stuur(id, true)).toMatchObject({ ok: false, misschien_weg: false, error: expect.stringContaining('net een andere bestelling') });
            expect(await rij(id)).toEqual({ status: 'concept', send_note: null });
            await teken('mailen:onzeker');
            expect(await stuur(id)).toMatchObject({ ok: false, misschien_weg: true });
            expect(deur.weg).toBe(0);
            expect(await stuur(id, true)).toMatchObject({ ok: true, email_delivered: true });
            /* Beantwoord: de volgende keer niet weer dezelfde vraag. */
            expect((await rij(oud)).send_note).toBeNull();
        }, 60_000);
    });

    describe('de lijst', () => {
        /** Een klus over vijf dagen met 40 gasten; per gast 0,2 kg brisket en 0,1 kg kip, met 10% derving. */
        const klus = async () => {
            const ids: number[] = [];
            for (const naam of ['Proefbrisket', 'Proefkip']) ids.push(await zet('inventory', { naam, categorie: 'vlees', unit: 'kg', current_stock: 0, min_stock: 0, leverancier_id: lev, last_price_eur: 10 }));
            await zet('gerechten', { naam: 'Proefgerecht', ingredient_costs: [{ naam: 'Proefbrisket', qty_pp: 0.2, unit: 'kg', yield: 1 }, { naam: 'Proefkip', qty_pp: 0.1, unit: 'kg', yield: 1 }] });
            await zet('events', { name: 'Klus', date: dag(5), guests: 40, status: 'confirmed', menu: ['Proefgerecht'] });
            return ids;
        };

        it('dekt alleen een oude bestelling het tekort, dan zegt de lijst dat, en niet "Voorraad dekt alle events"', async () => {
            const ids = await klus();
            for (const inventory_id of ids) await zet('stock_movements', { inventory_id, type: 'count', qty: 0 });
            expect(await opLijst()).toEqual(['4.4 kg Proefkip', '8.8 kg Proefbrisket']);
            expect((await lijst()).door_onderweg).toEqual([]);
            const id: string = await zet('concept_inkoop_orders', { leverancier_id: lev, window_start: dag(-150), window_end: dag(-136), status: 'sent', sent_at: new Date(Date.now() - 150 * 86_400_000).toISOString() });
            for (const [n, inventory_id] of ids.entries()) await zet('inkoop_order_lines', { concept_order_id: id, inventory_id, naam: `Proef ${n}`, qty_needed: 10, qty_ordered: 10, unit: 'kg' });
            const s = await lijst();
            expect(s.per_leverancier).toEqual([]);
            expect([...s.door_onderweg].sort()).toEqual([...ids].sort());
            const scherm = renderToStaticMarkup(createElement(InkoopEmpty, { eventsInWindow: s.demand_meta.events_in_window_count, hasMenuItems: s.demand_meta.has_menu_items, onderweg: s.door_onderweg.length > 0 }));
            expect(scherm).toContain('Alles staat al onderweg');
            expect(scherm).not.toContain('Voorraad dekt');
        }, 60_000);

        it('ook wat je alleen altijd in huis wilt hebben en waar niets van ligt', async () => {
            const inventory_id: number = await zet('inventory', { naam: 'Proefzout', categorie: 'droog', unit: 'kg', current_stock: 0, min_stock: 0, par_level: 5, leverancier_id: lev });
            const id: string = await zet('concept_inkoop_orders', { leverancier_id: lev, window_start: dag(-150), window_end: dag(-136), status: 'sent', sent_at: new Date().toISOString() });
            await zet('inkoop_order_lines', { concept_order_id: id, inventory_id, naam: 'Proefzout', qty_needed: 5, qty_ordered: 5, unit: 'kg' });
            expect((await lijst()).door_onderweg).toEqual([inventory_id]);
        }, 60_000);

        it('nooit geteld: alles in één keer zelf ingevuld komt op de lijst; klopt er één niet, dan niets', async () => {
            const [brisket, kip] = await klus();
            const zonder = (await lijst()).keuken_zonder_aantal!;
            expect(zonder.map((z) => z.hooguit_nodig)).toEqual([8.8, 4.4]);
            const regels = [{ inventory_id: brisket, aantal: 8.8 }, { inventory_id: kip, aantal: 3 }];
            expect(await zetEigenAantallenAction({ regels: [...regels, { inventory_id: 999_999_999, aantal: 1 }] })).toMatchObject({ ok: false });
            expect(await opLijst()).toEqual([]);
            expect(await zetEigenAantallenAction({ regels })).toEqual({ ok: true });
            expect(await opLijst()).toEqual(['3 kg Proefkip', '8.8 kg Proefbrisket']);
            expect((await sb.from('concept_inkoop_orders').select('id').eq('organization_id', org)).data).toHaveLength(1);
        }, 60_000);
    });
});
