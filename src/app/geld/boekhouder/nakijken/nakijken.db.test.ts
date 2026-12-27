/**
 * Het vierde kwartaal van open bon tot pakket: de echte acties en route tegen een echte database, met verzonnen gegevens.
 *
 *   npm --prefix tools/testdb run sql -- "$PWD/tools/testdb/mensen.sql"
 *   TESTDB_ENV=tools/testdb/.api/ba.env npx vitest run src/app/geld/boekhouder/nakijken/nakijken.db.test.ts
 *
 * Zonder TESTDB_ENV, of met een adres dat niet op deze computer staat, slaat hij zichzelf over.
 */
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NAKIJK_KOLOMMEN, nakijkBon, perKwartaal, watMist, type BonRijRuw } from '@/lib/bonnenNakijken';
import { pdfTekst } from '@/test/pdfTekst';

const { deur } = vi.hoisted(() => ({ deur: { sb: null as unknown, wie: '' } }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/supabase-server', () => ({
    createServiceSupabase: () => deur.sb,
    createServerSupabase: async () => {
        const sb = deur.sb as SupabaseClient;
        return { auth: { getUser: async () => ({ data: { user: { id: deur.wie } } }) }, from: (t: string) => sb.from(t), rpc: (f: string, p: object) => sb.rpc(f, p) };
    },
}));

const env = process.env.TESTDB_ENV
    ? Object.fromEntries(readFileSync(process.env.TESTDB_ENV, 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
    : {};
const url: string = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const lokaal = /^http:\/\/(127\.0\.0\.1|localhost):\d+/.test(url);
const { bevestigBon, trekIn } = await import('./actions');
const { POST: download, GET: bekijk } = await import('@/app/api/boekhouder/pakket/route');
const { GET: cijfers, POST: sluitOfOpen } = await import('@/app/api/boekhouder/afsluiten/route');
const { PATCH: stapel } = await import('@/app/api/boekhouder/bonnen/route');
/* Uit tools/testdb/mensen.sql. */
const MEDEWERKER = '00000000-0000-4000-8000-0000000000e3', ANDER_BEDRIJF = '00000000-0000-4000-8000-0000000000e4';

function alsGebruiker(id: string): SupabaseClient {
    const { jwt_secret } = JSON.parse(readFileSync(join(dirname(process.env.TESTDB_ENV!), 'geheim.json'), 'utf8'));
    const deel = (x: object) => Buffer.from(JSON.stringify(x)).toString('base64url');
    const nu = Math.floor(Date.now() / 1000), romp = `${deel({ alg: 'HS256', typ: 'JWT' })}.${deel({ sub: id, role: 'authenticated', aud: 'authenticated', iat: nu, exp: nu + 600 })}`;
    const Authorization = `Bearer ${romp}.${createHmac('sha256', jwt_secret).update(romp).digest('base64url')}`;
    return createClient(url, env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false }, global: { headers: { Authorization } } });
}

describe.skipIf(!lokaal)('vierde kwartaal nakijken (testdatabase)', () => {
    const sb = lokaal ? createClient(url, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }) : (null as never);
    /* Een jaar dat voorbij is: een bon in de toekomst mag niet bevestigd worden. */
    const jaar = 2020 + Math.floor(Math.random() * 6);
    let org = '';
    const id: Record<string, number> = {};
    const zet = async (tabel: string, rij: object) => {
        const { data, error } = await sb.from(tabel).insert(rij).select('id').single();
        if (error) throw new Error(`${tabel}: ${error.message}`);
        return data.id as number;
    };
    const lees = async () => ((await (deur.sb as SupabaseClient).from('bonnen').select(NAKIJK_KOLOMMEN).eq('organization_id', org).gte('datum', `${jaar}-10-01`).lte('datum', `${jaar}-12-31`)).data as unknown as BonRijRuw[]).map((r) => nakijkBon(r));
    const een = async (naam: string) => (await lees()).find((b) => b.id === id[naam])!;
    const kwartaal = async () => (await (await bekijk(new NextRequest(`http://proef.test/api?quarter=${jaar}-Q4`))).json()).voorbeeld as { regels: [string, string][]; nakijken: string[]; blokkade: string | null };
    const pakket = async () => {
        const r = await download(new NextRequest('http://proef.test/api', { method: 'POST', body: JSON.stringify({ quarter: `${jaar}-Q4` }) }));
        return { status: r.status, j: await r.json() as { error?: string; pdf_data_url: string; btw_af_te_dragen: number } };
    };
    const ruimOp = async () => {
        await sb.from('boekhouder_pakketten').delete().eq('organization_id', org).eq('period_year', jaar);
        await sb.from('bonnen').update({ locked_at: null }).eq('organization_id', org).gte('datum', `${jaar}-01-01`).lte('datum', `${jaar}-12-31`);
        for (const t of ['bonnen', 'facturen']) await sb.from(t).delete().eq('organization_id', org).gte('datum', `${jaar}-01-01`).lte('datum', `${jaar}-12-31`);
        for (const t of ['btw_aangiftes', 'maand_afsluitingen']) await sb.from(t).delete().eq('organization_id', org).eq('jaar', jaar);
        await sb.from('pos_orders').delete().eq('org_id', org).gte('created_at', `${jaar}-01-01`).lte('created_at', `${jaar}-12-31`);
    };

    beforeAll(async () => {
        org = (await sb.from('organizations').select('id').eq('slug', 'e2e-hop-en-bites').single()).data!.id;
        await ruimOp();
        deur.wie = (await sb.from('organization_members').select('user_id').eq('organization_id', org).eq('role', 'Admin').eq('status', 'active').limit(1).single()).data!.user_id;
        deur.sb = alsGebruiker(deur.wie);
        const bon = (winkel: string, datum: string, o: object) => zet('bonnen', { organization_id: org, winkel, datum, btw_laag_bedrag: 0, btw_hoog_bedrag: 0, ai_classify_status: 'pending', ...o });
        id.goed = await bon('Proefgroothandel', `${jaar}-10-05`, { netto_bedrag: 200, btw_laag_bedrag: 18, totaal_bedrag: 218, rgs_code: 'WKprIng' });
        /* Het totaal is zonder btw gelezen en de kostensoort ontbreekt. */
        id.fout = await bon('Proefverpakking', `${jaar}-11-12`, { netto_bedrag: 100, btw_hoog_bedrag: 21, totaal_bedrag: 100 });
        id.verlegd = await bon('Proefsoftware', `${jaar}-12-31`, { netto_bedrag: 50, totaal_bedrag: 50, rgs_code: 'WBedKostOv' });
        const f = (nummer: string, datum: string, prijs: number, btw: number) => zet('facturen', { organization_id: org, nummer: `K${jaar}-${nummer}`, client_naam: 'Proefklant', datum, vervaldatum: datum, status: 'verzonden', items: [{ qty: 1, prijs, btw, desc: 'Proef' }] });
        await f('1', `${jaar}-10-01`, 1000, 9);
        await f('2', `${jaar}-12-31`, 100, 21);
        await f('3', `${jaar}-09-30`, 999, 21); // het kwartaal ervoor
        const o = await zet('pos_orders', { org_id: org, status: 'paid', created_at: `${jaar}-12-05T12:00:00Z`, paid_at: `${jaar}-12-05T12:00:00Z` });
        await zet('pos_order_items', { order_id: o, org_id: org, name: 'Broodje', btw_rate: 9, line_excl_cents: 10000, line_btw_cents: 900 });
    });
    afterAll(async () => { if (lokaal) await ruimOp(); });

    it('zet de drie bonnen klaar, zegt wat er mist en houdt het pakket tegen', async () => {
        const [g] = perKwartaal(await lees());
        expect([g.sleutel, g.open.map((b) => b.id)]).toEqual([`${jaar}-4`, [id.goed, id.fout, id.verlegd]]);
        expect(watMist(g.open[1], '2026-12-27').filter((m) => m.nodig).map((m) => m.id)).toEqual(['telt', 'rgs']);
        const v = await kwartaal();
        expect(v.blokkade).toContain('3 bonnen hebben nog geen kostensoort');
        expect(v.nakijken).toContain('Btw op 2 bonnen is nog niet bevestigd en telt niet mee: € 39,00.');
        expect((await pakket()).status).toBe(400);
    });

    it('weigert wat niet klopt en laat de bon dan ongemoeid', async () => {
        const b = await een('fout');
        const basis = { bonId: b.id, versie: b.versie, datum: b.datum, totaal: 121, netto: 100, btw9: 0, btw21: 21, verlegd: null, rgs: 'WKprVerp', zakelijkPct: 100 };
        expect(await bevestigBon({ ...basis, totaal: 100 })).toMatchObject({ ok: false });
        expect(await bevestigBon({ ...basis, rgs: '' })).toEqual({ ok: false, fout: 'Kies een kostensoort.' });
        expect(await bevestigBon({ ...basis, versie: '2001-01-01T00:00:00Z' })).toMatchObject({ ok: false, fout: expect.stringContaining('intussen veranderd') });
        expect(await bevestigBon([basis, basis])).toMatchObject({ ok: false });
        expect(await een('fout')).toEqual(b);
    });

    it('een medewerker en iemand van een ander bedrijf bevestigen niets en draaien niets terug', async () => {
        const b = await een('goed'), eigenaar = deur.sb, wie = deur.wie;
        const klopt = { bonId: b.id, versie: b.versie, datum: b.datum, totaal: 218, netto: 200, btw9: 18, btw21: 0, verlegd: null, rgs: 'WKprIng', zakelijkPct: 100 };
        for (const ander of [MEDEWERKER, ANDER_BEDRIJF]) {
            expect((await sb.from('organization_members').select('user_id').eq('user_id', ander)).data, 'draai eerst tools/testdb/mensen.sql').toHaveLength(1);
            deur.wie = ander; deur.sb = alsGebruiker(ander);
            expect(await bevestigBon(klopt)).toMatchObject({ ok: false });
            expect(await trekIn(b.id)).toMatchObject({ ok: false });
        }
        deur.sb = eigenaar; deur.wie = wie;
        expect(await een('goed')).toEqual(b);
    });

    it('in een vastgezet kwartaal of een afgesloten maand komt er geen bon bij', async () => {
        const los = await zet('bonnen', { organization_id: org, winkel: 'Proefpomp', datum: null, netto_bedrag: 100, btw_laag_bedrag: 0, btw_hoog_bedrag: 21, totaal_bedrag: 121, ai_classify_status: 'pending' });
        const versie = async () => (await sb.from('bonnen').select('updated_at').eq('id', los).single()).data!.updated_at as string;
        const klopt = { bonId: los, totaal: 121, netto: 100, btw9: 0, btw21: 21, verlegd: null, rgs: 'WBedKostOv', zakelijkPct: 100 };
        await sb.from('btw_aangiftes').insert({ organization_id: org, jaar, kwartaal: 3, periode_start: `${jaar}-07-01`, periode_eind: `${jaar}-09-30`, rubrieken: {}, saldo: 0, meta: {}, vastgezet_by: deur.wie });
        await sb.from('maand_afsluitingen').insert({ organization_id: org, jaar, maand: 6, afgesloten_by: deur.wie });
        expect(await bevestigBon({ ...klopt, versie: await versie(), datum: `${jaar}-09-15` })).toMatchObject({ ok: false, fout: expect.stringContaining('al vastgezet') });
        expect(await bevestigBon({ ...klopt, versie: await versie(), datum: `${jaar}-06-30` })).toMatchObject({ ok: false, fout: expect.stringContaining('afgesloten') });
        expect((await sb.from('bonnen').select('datum, voorbelasting_bevestigd').eq('id', los).single()).data).toEqual({ datum: null, voorbelasting_bevestigd: false });
        /* Een open maand mag wel, en dan staat de datum die hij invulde er ook echt. */
        expect(await bevestigBon({ ...klopt, versie: await versie(), datum: `${jaar}-04-02`, rgs: 'WPriv', zakelijkPct: 0 })).toEqual({ ok: true });
        expect((await sb.from('bonnen').select('datum, voorbelasting_bevestigd, zakelijk_pct').eq('id', los).single()).data).toEqual({ datum: `${jaar}-04-02`, voorbelasting_bevestigd: true, zakelijk_pct: 0 });
    });

    it('bevestigt één bon per keer, ook bij twee keer tikken maar één keer', async () => {
        const g = await een('goed'), f = await een('fout'), v = await een('verlegd');
        const klopt = { bonId: g.id, versie: g.versie, datum: g.datum, totaal: 218, netto: 200, btw9: 18, btw21: 0, verlegd: null, rgs: 'WKprIng', zakelijkPct: 100 };
        const dubbel = await Promise.all([bevestigBon(klopt), bevestigBon(klopt)]);
        expect(dubbel.filter((r) => r.ok)).toHaveLength(1);
        expect((await lees()).filter((b) => b.bevestigd).map((b) => b.id)).toEqual([g.id]);
        expect(await trekIn(g.id)).toEqual({ ok: true });
        expect((await een('goed')).bevestigd).toBe(false);
        expect(await bevestigBon({ ...klopt, versie: (await een('goed')).versie })).toEqual({ ok: true });
        expect(await bevestigBon({ bonId: f.id, versie: f.versie, datum: f.datum, totaal: 121, netto: 100, btw9: 0, btw21: 21, verlegd: null, rgs: 'WKprVerp', zakelijkPct: 50 })).toEqual({ ok: true });
        expect(await bevestigBon({ bonId: v.id, versie: v.versie, datum: v.datum, totaal: 50, netto: 50, btw9: 0, btw21: 0, verlegd: 'buiten_eu', rgs: 'WBedKostOv', zakelijkPct: 100 })).toEqual({ ok: true });
        expect(perKwartaal(await lees())).toEqual([]);
    });

    it('het pakket klopt met de hand nagerekend', async () => {
        /* Verkoop: 1000 + 90, 100 + 21, kassa 100 + 9 = 1320. Verschuldigd: 90 + 21 + 9 + verlegd 10,50 = 130,50.
           Terug: 18 + de helft van 21 + verlegd 10,50 = 39. Afdragen: 91,50. */
        const v = await kwartaal();
        expect(v.blokkade).toBeNull();
        expect(v.regels).toContainEqual(['Inkoopbonnen (3)', '€ 389,00']);
        expect(v.regels).toContainEqual(['Totaal verkoop', '€ 1.320,00']);
        expect(v.nakijken.some((z) => z.includes('nog niet bevestigd'))).toBe(false);
        const { kwartalen } = await (await cijfers(new NextRequest(`http://proef.test/api?year=${jaar}`))).json() as { kwartalen: { na_te_kijken: number; rubrieken: { rubriek_4a: { omzet: number; btw: number }; rubriek_5a: number; rubriek_5b: number } }[] };
        expect(kwartalen[3].rubrieken).toMatchObject({ rubriek_4a: { omzet: 50, btw: 10.5 }, rubriek_5a: 130.5, rubriek_5b: 39 });
        expect(kwartalen[3].na_te_kijken).toBe(0);
        /* De privé-bon van april geeft niets terug. */
        expect(kwartalen[1].rubrieken.rubriek_5b).toBe(0);
        const p = await pakket();
        expect(p.j.error).toBeUndefined();
        expect(p.j.btw_af_te_dragen).toBe(91.5);
        const pdf = (await pdfTekst(p.j.pdf_data_url.slice(p.j.pdf_data_url.indexOf('base64,') + 7))).join(' ');
        expect(pdf).toContain(`K${jaar}-1`);
        expect(pdf).toContain(`K${jaar}-2`);
        expect(pdf).not.toContain(`K${jaar}-3`);
        expect(pdf).toContain('Totaal verkoop (incl. btw) € 1.320,00');
    });

    it('na het pakket zit alles op slot en kan er niets meer veranderen', async () => {
        const b = await een('goed');
        expect(b.opSlot).toBe(true);
        expect(await trekIn(b.id)).toMatchObject({ ok: false });
        expect(await bevestigBon({ bonId: b.id, versie: b.versie, datum: b.datum, totaal: 218, netto: 200, btw9: 18, btw21: 0, verlegd: null, rgs: 'WKprIng', zakelijkPct: 0 })).toMatchObject({ ok: false });
        expect((await een('goed')).zakelijkPct).toBe(100);
    });

    const maand = async (m: number, action: 'sluit' | 'heropen') => { const r = await sluitOfOpen(new NextRequest('http://proef.test/api', { method: 'POST', body: JSON.stringify({ jaar, maand: m, action }) })); return { status: r.status, j: await r.json() as { ok?: boolean; error?: string } }; };
    const opSlot = async (tabel: string, m: number) => (await sb.from(tabel).select('id').eq('organization_id', org).gte('datum', `${jaar}-${m}-01`).lte('datum', `${jaar}-${m}-${m === 11 ? 30 : 31}`).not('locked_at', 'is', null)).data!.length;

    it('van slot halen haalt de bonnen er echt af, alleen voor de eigenaar en alleen die maand', async () => {
        expect([await opSlot('bonnen', 10), await opSlot('facturen', 10), await opSlot('bonnen', 11)]).toEqual([1, 1, 1]);
        const eigenaar = deur.sb, wie = deur.wie;
        for (const ander of [MEDEWERKER, ANDER_BEDRIJF]) {
            deur.wie = ander; deur.sb = alsGebruiker(ander);
            await maand(10, 'heropen'); await maand(10, 'sluit');
        }
        deur.sb = eigenaar; deur.wie = wie;
        expect([await opSlot('bonnen', 10), await opSlot('facturen', 10)]).toEqual([1, 1]);
        expect((await sb.from('maand_afsluitingen').select('id').eq('organization_id', org).eq('jaar', jaar).eq('maand', 10)).data).toEqual([]);
        expect(await maand(10, 'heropen')).toEqual({ status: 200, j: { ok: true } });
        expect([await opSlot('bonnen', 10), await opSlot('facturen', 10), await opSlot('bonnen', 11)]).toEqual([0, 0, 1]);
        /* En daarna kan hij weer: terugdraaien, sluiten, openen en opnieuw bevestigen. */
        expect(await trekIn(id.goed)).toEqual({ ok: true });
        expect(await maand(10, 'sluit')).toMatchObject({ status: 200 });
        expect([await opSlot('bonnen', 10), await opSlot('facturen', 10)]).toEqual([1, 1]);
        expect(await maand(10, 'heropen')).toMatchObject({ status: 200 });
        const b = await een('goed');
        expect(await bevestigBon({ bonId: b.id, versie: b.versie, datum: b.datum, totaal: 218, netto: 200, btw9: 18, btw21: 0, verlegd: null, rgs: 'WKprIng', zakelijkPct: 50 })).toEqual({ ok: true });
        /* Het logboek van de database onthoudt wie hem terugdraaide en opnieuw bevestigde. */
        const log = (await sb.from('audit_log').select('user_id, changes').eq('record_table', 'bonnen').eq('record_id', b.id).eq('action', 'update').order('id')).data!;
        expect(log.filter((r) => r.changes.voorbelasting_bevestigd).map((r) => [r.user_id === deur.wie, r.changes.voorbelasting_bevestigd.after]).slice(-2)).toEqual([[true, false], [true, true]]);
    });

    it('van of naar prive: de bevestiging gaat eraf en het zakelijke deel past zich aan', async () => {
        const naar = async (rgs_code: string) => { const r = await stapel(new NextRequest('http://proef.test/api', { method: 'PATCH', body: JSON.stringify({ id: id.goed, action: 'set_category', rgs_code }) })); expect(r.status).toBe(200); const b = await een('goed'); return [b.bevestigd, b.zakelijkPct]; };
        expect(await naar('WKprVerp')).toEqual([true, 50]);
        expect(await naar('WPriv')).toEqual([false, 0]);
        expect(await naar('WKprIng')).toEqual([false, 100]);
    });

    it('in een vastgezet kwartaal gaat er niets open en niets terug', async () => {
        const b = await een('goed');
        await bevestigBon({ bonId: b.id, versie: b.versie, datum: b.datum, totaal: 218, netto: 200, btw9: 18, btw21: 0, verlegd: null, rgs: 'WKprIng', zakelijkPct: 100 });
        await sb.from('btw_aangiftes').insert({ organization_id: org, jaar, kwartaal: 4, periode_start: `${jaar}-10-01`, periode_eind: `${jaar}-12-31`, rubrieken: {}, saldo: 0, meta: {}, vastgezet_by: deur.wie });
        expect(await trekIn(b.id)).toMatchObject({ ok: false, fout: expect.stringContaining('al vastgezet') });
        expect(await maand(11, 'heropen')).toMatchObject({ status: 409 });
        expect([(await een('goed')).bevestigd, await opSlot('bonnen', 11)]).toEqual([true, 1]);
    });
});
