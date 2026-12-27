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

/** `stuk` laat de zoveelste vraag aan een tabel mislukken, zoals bij een storing. `ai` telt hoe vaak de nagemaakte AI gevraagd werd, `opslag` wat er aan bestanden bij en weg ging.
 *  `tussen` gebeurt één keer halverwege het opslaan, verwerken of classificeren van een bon: iemand anders is hem voor.
 *  `net` gebeurt één keer vlak voor de zoveelste vraag aan een tabel. */
const { deur } = vi.hoisted(() => ({ deur: { sb: null as unknown, baas: null as unknown, wie: '', stuk: null as ((naam: string, keer: number) => boolean) | null, keer: {} as Record<string, number>, ai: 0, opslag: [] as string[], tussen: null as (() => PromiseLike<unknown>) | null, net: null as { tabel: string; keer: number; doe: () => PromiseLike<unknown> } | null } }));
const tussendoor = async () => { const doe = deur.tussen; deur.tussen = null; await doe?.(); };
const naam = (t: string) => { deur.keer[t] = (deur.keer[t] ?? 0) + 1; return deur.stuk?.(t, deur.keer[t]) ? 'bestaat_niet' : t; };
/** Dezelfde vraag aan de database, maar vlak voordat hij weggaat gebeurt er eerst iets anders. */
const eerst = <T extends object>(vraag: T, doe: () => PromiseLike<unknown>): T => new Proxy(vraag, { get: (q, k) => {
    if (k === 'then') return (ok: (r: unknown) => unknown, nee: (e: unknown) => unknown) => Promise.resolve(doe()).then(() => q as unknown).then(ok, nee);
    const v = Reflect.get(q, k); return typeof v === 'function' ? (...a: unknown[]) => { const r = v.apply(q, a); return r && typeof r === 'object' ? eerst(r, doe) : r; } : v;
} });
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/supabase-server', () => ({
    createServiceSupabase: () => ({
        from: (t: string) => (deur.baas as SupabaseClient).from(naam(t)),
        storage: { from: () => ({
            upload: async (pad: string) => { await tussendoor(); if (naam('opslag') !== 'opslag') return { error: { message: 'vol' } }; deur.opslag.push(`erbij ${pad}`); return { error: null }; },
            remove: async (paden: string[]) => { deur.opslag.push(...paden.map((p) => `weg ${p}`)); return { error: null }; },
        }) },
    }),
    createServerSupabase: async () => {
        const sb = deur.sb as SupabaseClient;
        return { auth: { getUser: async () => ({ data: { user: { id: deur.wie } } }) },
            from: (t: string) => {
                if (t === 'leveranciers' && deur.tussen) return eerst(sb.from(t), tussendoor);
                const vraag = sb.from(naam(t)), net = deur.net;
                if (net?.tabel !== t || deur.keer[t] !== net.keer) return vraag;
                deur.net = null; return eerst(vraag, net.doe);
            }, rpc: (f: string, p: object) => sb.rpc(naam(f), p) };
    },
}));
vi.mock('@/lib/aiCostCap', () => ({ enforceAiCap: async () => null }));
vi.mock('@/lib/aiUsageServer', () => ({ logAiUsageServer: async () => {} }));
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create: async () => { deur.ai++; await tussendoor(); return { content: [{ type: 'text', text: '{"rgs_code":"WKprVerp","confidence":0.99}' }], usage: {} }; } }; } }));

const env = process.env.TESTDB_ENV
    ? Object.fromEntries(readFileSync(process.env.TESTDB_ENV, 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
    : {};
const url: string = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const lokaal = /^http:\/\/(127\.0\.0\.1|localhost):\d+/.test(url);
const { bevestigBon, trekIn } = await import('./actions');
const { POST: download, GET: bekijk } = await import('@/app/api/boekhouder/pakket/route');
const { GET: cijfers, POST: sluitOfOpen } = await import('@/app/api/boekhouder/afsluiten/route');
const { PATCH: stapel, GET: lijst } = await import('@/app/api/boekhouder/bonnen/route');
const { POST: classificeer } = await import('@/app/api/boekhouder/classify/route');
const { GET: aangiftes, POST: zetVast, DELETE: ontgrendel } = await import('@/app/api/financien/btw-aangifte/route');
const { deleteBonAction, removeBonFileAction, setBonLeverancierAction } = await import('@/app/archief/actions');
const { POST: bewaar } = await import('@/app/api/bonnen/commit/route');
const { bewaarBon } = await import('@/lib/server/bonCommit');
const { POST: verwerk } = await import('@/app/api/bon-process/route');
const { getWerkbank, searchBonnen } = await import('@/lib/dal/bonnen');
/* Uit tools/testdb/mensen.sql. */
const MEDEWERKER = '00000000-0000-4000-8000-0000000000e3', ANDER_BEDRIJF = '00000000-0000-4000-8000-0000000000e4', ANDERE_ORG = '00000000-0000-4000-8000-0000000000a4';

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
    /** Alleen voor deze proef: wat het verwerken en bewaren van een bon er zelf bij zet. */
    const ARTIKEL = `Proefartikel ${jaar}`, ZAAK = `Proefpomp ${jaar}`, NIEUW = `Proefnaam ${jaar}`;
    const zet = async (tabel: string, rij: object) => {
        const { data, error } = await sb.from(tabel).insert(rij).select('id').single();
        if (error) throw new Error(`${tabel}: ${error.message}`);
        return data.id as number;
    };
    const lees = async () => ((await (deur.sb as SupabaseClient).from('bonnen').select(NAKIJK_KOLOMMEN).eq('organization_id', org).gte('datum', `${jaar}-10-01`).lte('datum', `${jaar}-12-31`)).data as unknown as BonRijRuw[]).map((r) => nakijkBon(r));
    const een = async (naam: string) => (await lees()).find((b) => b.id === id[naam])!;
    const kwartaal = async () => (await (await bekijk(new NextRequest(`http://proef.test/api?quarter=${jaar}-Q4`))).json()).voorbeeld as { regels: [string, string][]; nakijken: string[]; blokkade: string | null };
    const pakket = async (extra: object = {}) => {
        const r = await download(new NextRequest('http://proef.test/api', { method: 'POST', body: JSON.stringify({ quarter: `${jaar}-Q4`, ...extra }) }));
        return { status: r.status, j: await r.json() as { error?: string; pdf_data_url: string; btw_af_te_dragen: number } };
    };
    const OPNIEUW = { opnieuw_vastleggen: true };
    const ruimOp = async () => {
        for (const o of [org, ANDERE_ORG]) await sb.from('boekhouder_pakketten').delete().eq('organization_id', o).eq('period_year', jaar);
        await sb.from('bonnen').update({ locked_at: null }).eq('organization_id', org).gte('datum', `${jaar}-01-01`).lte('datum', `${jaar}-12-31`);
        for (const t of ['stock_movements', 'price_history', 'inventory']) await sb.from(t).delete().eq('organization_id', org).in(t === 'inventory' ? 'id' : 'inventory_id', ((await sb.from('inventory').select('id').eq('organization_id', org).eq('naam', ARTIKEL)).data ?? []).map((r) => r.id));
        await sb.from('leveranciers').delete().eq('organization_id', org).in('naam', [NIEUW, ZAAK, 'Proefgroothandel']);
        for (const t of ['bonnen', 'facturen']) await sb.from(t).delete().eq('organization_id', org).gte('datum', `${jaar}-01-01`).lte('datum', `${jaar}-12-31`);
        for (const t of ['btw_aangiftes', 'maand_afsluitingen']) await sb.from(t).delete().eq('organization_id', org).eq('jaar', jaar);
        await sb.from('pos_orders').delete().eq('org_id', org).gte('created_at', `${jaar}-01-01`).lte('created_at', `${jaar}-12-31`);
    };

    beforeAll(async () => {
        deur.baas = sb; process.env.ANTHROPIC_API_KEY = 'proef';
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

    /** Doe iets terwijl de zoveelste vraag aan deze tabel mislukt (0 = elke). */
    const bijStoring = async <T,>(tabel: string, doe: () => Promise<T>, keer = 0): Promise<T> => {
        deur.keer = {}; deur.stuk = (t, k) => t === tabel && (!keer || k === keer);
        try { return await doe(); } finally { deur.stuk = null; }
    };
    const als = async <T,>(wie: string, doe: () => Promise<T>): Promise<T> => {
        const eigenaar = deur.sb, w = deur.wie;
        deur.wie = wie; deur.sb = alsGebruiker(wie);
        try { return await doe(); } finally { deur.sb = eigenaar; deur.wie = w; }
    };
    const patch = async (bon: number, action: string, extra: object = {}) => { const r = await stapel(new NextRequest('http://proef.test/api', { method: 'PATCH', body: JSON.stringify({ id: bon, action, ...extra }) })); const j = await r.json() as { error?: string; opnieuw_nakijken?: boolean }; return { status: r.status, fout: j.error, opnieuw: j.opnieuw_nakijken }; };
    const rij = async (bon: number) => (await sb.from('bonnen').select('*').eq('id', bon).maybeSingle()).data;
    const losseBon = (datum: string | null, o: object = {}) => zet('bonnen', { organization_id: org, winkel: 'Proefpomp', datum, netto_bedrag: 100, btw_laag_bedrag: 0, btw_hoog_bedrag: 21, totaal_bedrag: 121, ai_classify_status: 'pending', ...o });
    const invoer = (bonId: number, versie: string | null, datum: string) => ({ bonId, versie, datum, totaal: 121, netto: 100, btw9: 0, btw21: 21, verlegd: null, rgs: 'WBedKostOv', zakelijkPct: 100 });
    /** De eigenaar zegt ja. Alleen iemand die ingelogd is kan dat: de database zet er zelf bij wie het was. */
    const zegJa = async (bon: number) => { const { error } = await (deur.sb as SupabaseClient).from('bonnen').update({ voorbelasting_bevestigd: true }).eq('id', bon); if (error) throw new Error(error.message); };
    /** Een bon met kostensoort en bestand; `teltMee` is dezelfde bon, maar dan al bevestigd. */
    const nogNiet = (datum: string, o: object = {}) => losseBon(datum, { winkel: ZAAK, rgs_code: 'WBedKostOv', ai_classify_status: 'verified', status: 'bevestigd', file_path: `${org}/proef.pdf`, image_hash: `h-${datum}`, raw_analysis: [{ naam: ARTIKEL, aantal: 2, prijs: 10, btw_pct: 21 }], ...o });
    const teltMee = async (datum: string, o: object = {}) => { const bon = await nogNiet(datum, o); await zegJa(bon); return bon; };
    const antwoord = async (r: Response) => ({ status: r.status, j: await r.json() as { ok?: boolean; bon_id?: number; error?: string; message?: string } });
    /** Opnieuw gescand: andere bedragen en regels, met of zonder het bestand erbij. */
    const scanBody = (o: object) => ({
        bon_preview: { leverancier_naam: ZAAK, leverancier_id: null, datum: `${jaar}-01-09`, totaal_bedrag: 12.1, netto_bedrag: 10, btw_laag_bedrag: 0, btw_hoog_bedrag: 2.1 },
        items: [{ naam: ARTIKEL, aantal: 1, prijs: 10 }], image_hash: 'nieuw', mime_type: 'application/pdf', source_type: 'pdf', ...o,
    });
    const scan = async (o: object) => antwoord(await bewaar(new NextRequest('http://proef.test/api', { method: 'POST', body: JSON.stringify(scanBody(o)) })));
    const PDF = 'data:application/pdf;base64,cHJvZWY=';
    const verwerkt = async (bon_id: number) => antwoord(await verwerk(new NextRequest('http://proef.test/api', { method: 'POST', body: JSON.stringify({ bon_id }) })));
    const voorraad = async () => (await sb.from('inventory').select('current_stock').eq('organization_id', org).eq('naam', ARTIKEL)).data!.map((r) => Number(r.current_stock));
    /** De rij zonder de velden die deze stap mocht veranderen. */
    const zonder = (r: Record<string, unknown> | null, ...velden: string[]) => Object.fromEntries(Object.entries(r ?? {}).filter(([k]) => !velden.includes(k)));
    const pakketRij = async (o: object) => (await sb.from('boekhouder_pakketten').select('*').eq('organization_id', org).eq('period_year', jaar).match(o).single()).data;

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
    const opSlot = async (tabel: string, m: number) => (await sb.from(tabel).select('id').eq('organization_id', org).gte('datum', `${jaar}-${String(m).padStart(2, '0')}-01`).lte('datum', `${jaar}-${String(m).padStart(2, '0')}-${m === 2 ? 28 : m === 11 ? 30 : 31}`).not('locked_at', 'is', null)).data!.length;
    const allesOpSlot = async () => [await opSlot('bonnen', 10), await opSlot('facturen', 10), (await pakketRij({ period_type: 'kwartaal', period_quarter: 4 })).status];

    it('gaat er bij het van slot halen iets mis, dan zegt hij wat, en kan het daarna gewoon opnieuw', async () => {
        const stuk = (tabel: string, keer = 0) => bijStoring(tabel, () => maand(10, 'heropen'), keer);
        expect(await stuk('btw_aangiftes')).toMatchObject({ status: 500, j: { error: expect.stringContaining('niet te zien of dit kwartaal al vastgezet is') } });
        expect(await stuk('boekhouder_pakketten')).toMatchObject({ status: 500, j: { error: expect.stringContaining('niets van slot') } });
        expect(await allesOpSlot()).toEqual([1, 1, 'locked']);
        expect(await stuk('facturen')).toMatchObject({ status: 500, j: { error: expect.stringContaining('facturen kwamen niet van slot') } });
        expect(await allesOpSlot()).toEqual([1, 1, 'concept']);
        expect(await stuk('unlock_bon')).toMatchObject({ status: 500, j: { error: expect.stringContaining('1 bon bleef op slot') } });
        /* Zolang er een bon op slot zit, staat de knop er nog. */
        expect(await opSlot('bonnen', 10)).toBe(1);
        expect(await stuk('bonnen', 1)).toMatchObject({ status: 500, j: { error: expect.stringContaining('niet te zien of alle bonnen') } });
        expect(await opSlot('bonnen', 10)).toBe(1);
        expect(await stuk('bonnen', 2)).toMatchObject({ status: 500, j: { error: expect.stringContaining('niet te zien of alle bonnen') } });
        const laatste = await stuk('maand_afsluitingen');
        expect(laatste).toMatchObject({ status: 500, j: { error: expect.stringContaining('zijn van slot') } });
        /* Hier zette alleen het pakket de maand op slot: dan mag er niet staan dat hij afgesloten is. */
        expect(laatste.j.error).not.toContain('de maand staat nog op afgesloten');
        /* Terug naar hoe het was voor de proef hierna. */
        expect((await pakket(OPNIEUW)).j).toMatchObject({ opnieuw_vastgelegd: true, gewijzigd: false });
        expect(await allesOpSlot()).toEqual([1, 1, 'locked']);
    });

    it('van slot halen haalt de bonnen er echt af, alleen voor de eigenaar en alleen die maand', async () => {
        expect([await opSlot('bonnen', 10), await opSlot('facturen', 10), await opSlot('bonnen', 11)]).toEqual([1, 1, 1]);
        for (const ander of [MEDEWERKER, ANDER_BEDRIJF]) await als(ander, async () => { await maand(10, 'heropen'); await maand(10, 'sluit'); });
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
        const log = (await sb.from('audit_log').select('user_id, changes').eq('record_table', 'bonnen').eq('record_id', b.id).eq('action', 'update').order('changed_at')).data!;
        expect(log.filter((r) => r.changes.voorbelasting_bevestigd).map((r) => [r.user_id === deur.wie, r.changes.voorbelasting_bevestigd.after]).slice(-2)).toEqual([[true, false], [true, true]]);
    });

    it('van of naar prive: de bevestiging gaat eraf en het zakelijke deel past zich aan', async () => {
        const naar = async (rgs_code: string) => { const voor = (await een('goed')).bevestigd, r = await patch(id.goed, 'set_category', { rgs_code }); const b = await een('goed'); expect(r).toEqual({ status: 200, opnieuw: voor && !b.bevestigd ? true : undefined }); return [b.bevestigd, b.zakelijkPct]; };
        expect(await naar('WKprVerp')).toEqual([true, 50]);
        expect(await naar('WPriv')).toEqual([false, 0]);
        expect(await naar('WKprIng')).toEqual([false, 100]);
    });

    it('sluiten en van slot halen raakt alleen die maand, en een storing bij het sluiten zegt hij', async () => {
        const f = (datum: string) => zet('facturen', { organization_id: org, nummer: `K${jaar}-${datum}`, client_naam: 'Proefklant', datum: `${jaar}-${datum}`, vervaldatum: `${jaar}-${datum}`, status: 'verzonden', items: [] });
        for (const d of ['01-31', '02-01', '02-28', '03-01']) await f(d);
        await losseBon(`${jaar}-02-10`);
        const stand = async () => [await opSlot('facturen', 1), await opSlot('facturen', 2), await opSlot('facturen', 3), await opSlot('bonnen', 2)];
        expect((await bijStoring('maand_afsluitingen', () => maand(2, 'sluit'))).status).toBe(500);
        expect(await stand()).toEqual([0, 0, 0, 0]);
        for (const [tabel, na] of [['bonnen', [0, 2, 0, 0]], ['facturen', [0, 2, 0, 1]]] as const) {
            expect(await bijStoring(tabel, () => maand(2, 'sluit'))).toMatchObject({ status: 500, j: { error: expect.stringContaining('niet alles staat op slot') } });
            expect(await stand()).toEqual(na);
        }
        expect(await maand(2, 'sluit')).toEqual({ status: 200, j: { ok: true } });
        await sb.from('facturen').update({ locked_at: new Date().toISOString() }).eq('organization_id', org).in('datum', [`${jaar}-01-31`, `${jaar}-03-01`]);
        expect(await stand()).toEqual([1, 2, 1, 1]);
        expect(await maand(2, 'heropen')).toEqual({ status: 200, j: { ok: true } });
        expect(await stand()).toEqual([1, 0, 1, 0]);
    });

    it('na van slot halen legt het pakket de nieuwe cijfers vast; een pakket van een dichte maand houdt de zijne', async () => {
        const los = (o: object) => sb.from('boekhouder_pakketten').insert({ organization_id: org, period_year: jaar, status: 'locked', ...o });
        for (const o of [{ period_type: 'maand', period_month: 10 }, { period_type: 'maand', period_month: 11 }, { period_type: 'kwartaal', period_quarter: 3 }, { period_type: 'jaar', status: 'sent' }, { period_type: 'maand', period_month: 10, organization_id: ANDERE_ORG }]) expect((await los(o)).error).toBeNull();
        const b = await een('goed');
        expect(await bevestigBon({ bonId: b.id, versie: b.versie, datum: b.datum, totaal: 218, netto: 200, btw9: 18, btw21: 0, verlegd: null, rgs: 'WKprIng', zakelijkPct: 50 })).toEqual({ ok: true });
        await sb.from('boekhouder_pakketten').update({ sent_at: new Date().toISOString(), sent_to_email: 'boekhouder@voorbeeld.test' }).eq('organization_id', org).eq('period_year', jaar).eq('period_quarter', 4);
        expect(await pakketRij({ period_type: 'kwartaal', period_quarter: 4 })).toMatchObject({ status: 'concept', btw_voorbelasting_eur: 39 });

        /* Privé van de helft van 18: 9 minder terug. Zonder uitdrukkelijk ja van de eigenaar legt hij niets vast en gaat er niets op slot. */
        const cijfers = { toen: { btw_af_te_dragen_eur: 91.5, btw_voorbelasting_eur: 39 }, nu: { btw_af_te_dragen_eur: 100.5, btw_voorbelasting_eur: 30 } };
        expect(await pakket()).toMatchObject({ status: 409, j: { error: expect.stringContaining('anders dan toen'), al_vastgelegd: { ...cijfers, mag: true } } });
        expect(await als(MEDEWERKER, () => pakket(OPNIEUW))).toMatchObject({ status: 409, j: { error: expect.stringContaining('Alleen de eigenaar'), al_vastgelegd: { ...cijfers, mag: false } } });
        expect([await pakketRij({ period_type: 'kwartaal', period_quarter: 4 }), await opSlot('bonnen', 10), await opSlot('facturen', 10)]).toEqual([expect.objectContaining({ status: 'concept', btw_voorbelasting_eur: 39 }), 0, 0]);
        expect((await pakket(OPNIEUW)).j).toMatchObject({ regenerated: false, opnieuw_vastgelegd: true, gewijzigd: true, btw_af_te_dragen: 100.5 });
        expect(await pakketRij({ period_type: 'kwartaal', period_quarter: 4 })).toMatchObject({ status: 'locked', btw_voorbelasting_eur: 30, btw_af_te_dragen_eur: 100.5, sent_at: null, sent_to_email: null });
        expect([await opSlot('bonnen', 10), await opSlot('facturen', 10)]).toEqual([1, 1]);

        /* Nu is alles dicht. Komt er toch een bon bij, dan zegt hij dat en blijft staan wat vastligt. */
        const erbij = await losseBon(`${jaar}-11-20`);
        expect(await bevestigBon(invoer(erbij, (await rij(erbij))!.updated_at, `${jaar}-11-20`))).toEqual({ ok: true });
        expect((await pakket()).j).toMatchObject({ regenerated: true, gewijzigd: true, btw_af_te_dragen: 79.5 });
        expect(await pakketRij({ period_type: 'kwartaal', period_quarter: 4 })).toMatchObject({ bonnen_count: 3, btw_af_te_dragen_eur: 100.5 });
        expect((await rij(erbij))!.locked_at).toBeNull();
        await sb.from('bonnen').delete().eq('id', erbij);

        /* Alleen wat over die maand gaat komt open, en nooit iets van een ander bedrijf. */
        expect(await maand(10, 'heropen')).toMatchObject({ status: 200 });
        const standen = (await sb.from('boekhouder_pakketten').select('organization_id, period_type, period_month, period_quarter, status').in('organization_id', [org, ANDERE_ORG]).eq('period_year', jaar)).data!;
        expect(standen.map((r) => [r.organization_id === org, r.period_type, r.period_month ?? r.period_quarter, r.status]).map(String).sort()).toEqual([
            [false, 'maand', 10, 'locked'], [true, 'jaar', null, 'concept'], [true, 'kwartaal', 3, 'locked'], [true, 'kwartaal', 4, 'concept'], [true, 'maand', 10, 'concept'], [true, 'maand', 11, 'locked'],
        ].map(String));
    });

    it('van slot, weer gesloten zonder nieuw pakket en er kwam een bon bij: opnieuw maken zegt dat de cijfers anders zijn', async () => {
        expect(await maand(10, 'sluit')).toMatchObject({ status: 200 });
        const erbij = await losseBon(`${jaar}-12-15`);
        expect(await bevestigBon(invoer(erbij, (await rij(erbij))!.updated_at, `${jaar}-12-15`))).toEqual({ ok: true });
        expect(await pakket()).toMatchObject({ status: 409, j: { al_vastgelegd: { toen: { bonnen_count: 3 }, nu: { bonnen_count: 4 } } } });
        expect((await pakket(OPNIEUW)).j).toMatchObject({ opnieuw_vastgelegd: true, gewijzigd: true });
        expect(await pakketRij({ period_type: 'kwartaal', period_quarter: 4 })).toMatchObject({ status: 'locked', bonnen_count: 4 });
        /* Terug naar hoe het was voor de proeven hierna. */
        await sb.from('bonnen').delete().eq('id', erbij);
        expect(await maand(10, 'heropen')).toMatchObject({ status: 200 });
        expect(await opSlot('bonnen', 10)).toBe(0);
    });

    it('een bon die al bevestigd is wijzigt alleen de eigenaar', async () => {
        const voor = await rij(id.goed);
        expect(voor!.voorbelasting_bevestigd).toBe(true);
        await als(MEDEWERKER, async () => {
            for (const [actie, extra] of [['accept', {}], ['mark_twijfel', {}], ['set_category', { rgs_code: 'WPriv' }]] as const) expect(await patch(id.goed, actie, extra), actie).toEqual({ status: 403, fout: expect.stringContaining('Alleen de eigenaar') });
        });
        expect(await rij(id.goed)).toEqual(voor);
        /* Wat nog open staat mag hij wel, en een leverancier koppelen ook. */
        const los = await losseBon(`${jaar}-05-03`);
        await als(MEDEWERKER, async () => {
            expect(await patch(los, 'set_category', { rgs_code: 'WBedKostOv' })).toEqual({ status: 200 });
            expect(await patch(id.goed, 'link_leverancier')).toEqual({ status: 200 });
        });
        expect((await rij(id.goed))!.voorbelasting_bevestigd).toBe(true);
        for (const actie of ['mark_twijfel', 'link_leverancier']) expect(await patch(id.fout, actie), actie).toEqual({ status: 409, fout: expect.stringContaining('vergrendeld') });
        expect(await als(ANDER_BEDRIJF, () => patch(id.goed, 'mark_twijfel'))).toMatchObject({ status: 404 });
    });

    it('bij twijfel gaat de bevestiging eraf, en vastzetten zegt dat er nog een kostensoort open staat', async () => {
        const zet = async (accepteer = false) => { const r = await zetVast(new NextRequest('http://proef.test/api', { method: 'POST', body: JSON.stringify({ year: jaar, quarter: 4, accepteer_open_punten: accepteer }) })); return { status: r.status, j: await r.json() as { open_punten?: string[]; aangifte?: { id: string } } }; };
        expect(await patch(id.goed, 'mark_twijfel')).toEqual({ status: 200, opnieuw: true });
        expect(await rij(id.goed)).toMatchObject({ voorbelasting_bevestigd: false, ai_classify_status: 'twijfel', status: 'twijfel' });
        expect(await patch(id.goed, 'mark_twijfel')).toEqual({ status: 200 });
        const open = await zet();
        expect(open).toMatchObject({ status: 409, j: { open_punten: [expect.stringContaining('wacht nog op bevestiging'), expect.stringContaining('1 bon heeft nog geen kostensoort')] } });
        /* Opnieuw nagekeken: dan is er niets meer te melden, en loopt ook het pakket niet vast. */
        const b = await een('goed');
        expect(await bevestigBon({ bonId: b.id, versie: b.versie, datum: b.datum, totaal: 218, netto: 200, btw9: 18, btw21: 0, verlegd: null, rgs: 'WKprIng', zakelijkPct: 50 })).toEqual({ ok: true });
        const klaar = await zet();
        expect(klaar.status).toBe(200);
        expect((await kwartaal()).blokkade).toBeNull();
        await sb.from('btw_aangiftes').delete().eq('id', klaar.j.aangifte!.id);
    });

    it('opnieuw classificeren laat een bevestigde bon met rust', async () => {
        const vraag = async (...bon_ids: number[]) => { const r = await classificeer(new NextRequest('http://proef.test/api', { method: 'POST', body: JSON.stringify({ bon_ids }) })); return { status: r.status, j: await r.json() as { error?: string } }; };
        await sb.from('bonnen').update({ ai_classify_status: 'pending' }).eq('id', id.goed);
        const voor = await rij(id.goed), los = await losseBon(`${jaar}-05-04`);
        expect(voor!.voorbelasting_bevestigd).toBe(true);
        const wacht = (await getWerkbank(sb, org)).pending.map((b) => b.id);
        expect([wacht.includes(los), wacht.includes(id.goed)]).toEqual([true, false]);
        expect(await vraag(id.goed)).toMatchObject({ status: 400, j: { error: expect.stringContaining('al nagekeken') } });
        expect(deur.ai).toBe(0);
        expect(await vraag(id.goed, los)).toMatchObject({ status: 200 });
        expect(deur.ai).toBe(1);
        expect(await rij(id.goed)).toEqual(voor);
        expect(await rij(los)).toMatchObject({ rgs_code: 'WKprVerp', voorbelasting_bevestigd: false });
    });

    it('bevestigt hij de bon terwijl de AI nog kijkt, dan blijft zijn kostensoort staan', async () => {
        const bon = await nogNiet(`${jaar}-05-06`, { ai_classify_status: 'pending' });
        deur.tussen = () => zegJa(bon);
        await classificeer(new NextRequest('http://proef.test/api', { method: 'POST', body: JSON.stringify({ bon_ids: [bon] }) }));
        expect(deur.tussen).toBeNull();
        expect(await rij(bon)).toMatchObject({ rgs_code: 'WBedKostOv', ai_classify_status: 'pending', voorbelasting_bevestigd: true });
    });

    it('is de bon intussen bevestigd of op slot, dan verandert een klik in het boekhouderscherm niets', async () => {
        /** Vlak voor het wegschrijven gebeurt er iets anders met de bon: de tweede vraag aan de tabel. */
        const terwijl = async (doe: () => PromiseLike<unknown>, klik: () => Promise<unknown>) => { deur.keer = {}; deur.net = { tabel: 'bonnen', keer: 2, doe }; const uit = await klik(); expect(deur.net).toBeNull(); return uit; };
        const intussen = { status: 409, fout: expect.stringContaining('intussen veranderd') };
        const bon = await nogNiet(`${jaar}-05-07`);
        for (const [actie, extra] of [['accept', {}], ['mark_twijfel', {}], ['set_category', { rgs_code: 'WPriv' }]] as const) {
            expect(await terwijl(() => zegJa(bon), () => patch(bon, actie, extra)), actie).toEqual(intussen);
            expect(await rij(bon), actie).toMatchObject({ rgs_code: 'WBedKostOv', ai_classify_status: 'verified', zakelijk_pct: 100, voorbelasting_bevestigd: true });
            await trekIn(bon);
        }
        /* De toegangsregels van de database houden een bon op slot ook tegen. Met de serversleutel gelden die niet, dus dan telt alleen de controle van de route zelf. */
        const eigenaar = deur.sb; deur.sb = sb;
        try {
            for (const [actie, extra] of [['set_category', { rgs_code: 'WKprVerp' }], ['link_leverancier', { leverancier_naam: 'Proefgroothandel' }]] as const) {
                expect(await terwijl(() => sb.from('bonnen').update({ locked_at: new Date().toISOString() }).eq('id', bon), () => patch(bon, actie, extra)), actie).toEqual(intussen);
                expect(await rij(bon), actie).toMatchObject({ rgs_code: 'WBedKostOv', leverancier_id: null, locked_at: expect.any(String) });
                await sb.from('bonnen').update({ locked_at: null }).eq('id', bon);
            }
        } finally { deur.sb = eigenaar; }
    });

    it('wachtend telt precies de bonnen die de knop Classificeer meeneemt', async () => {
        const vraag = async (status: string) => await (await lijst(new NextRequest(`http://proef.test/api?month=${jaar}-03&status=${status}`))).json() as { counts: { total: number; pending: number }; rows: { id: number }[] };
        const wacht = [await losseBon(`${jaar}-03-03`), await losseBon(`${jaar}-03-04`, { ai_classify_status: null })];
        await teltMee(`${jaar}-03-05`, { ai_classify_status: 'pending' });
        await teltMee(`${jaar}-03-06`, { rgs_code: null, ai_classify_status: null });
        await losseBon(`${jaar}-03-07`, { ai_classify_status: 'twijfel' });
        expect((await vraag('alle')).counts).toMatchObject({ total: 5, pending: 2 });
        const wachtend = await vraag('pending');
        expect([wachtend.counts.total, wachtend.counts.pending, wachtend.rows.map((r) => r.id).sort()]).toEqual([2, 2, wacht.sort()]);
    });

    it('zonder versie is niet te zien of de bon veranderde, dus dan bevestigt hij niet', async () => {
        const bon = await losseBon(`${jaar}-05-05`);
        expect(await bevestigBon(invoer(bon, null, `${jaar}-05-05`))).toMatchObject({ ok: false, fout: expect.stringContaining('intussen veranderd') });
        expect((await rij(bon))!.voorbelasting_bevestigd).toBe(false);
    });

    it('is niet te zien wat er dicht is, dan verandert er niets', async () => {
        const voor = await rij(id.goed), weg = { bonId: id.goed };
        for (const tabel of ['maand_afsluitingen', 'btw_aangiftes']) {
            expect(await bijStoring(tabel, () => trekIn(id.goed)), tabel).toMatchObject({ ok: false, fout: expect.stringContaining('niet te lezen') });
            expect(await bijStoring(tabel, () => bevestigBon({ ...invoer(id.goed, voor!.updated_at, voor!.datum) })), tabel).toMatchObject({ ok: false, fout: expect.stringContaining('niet te zien') });
            expect(await bijStoring(tabel, () => patch(id.goed, 'mark_twijfel')), tabel).toMatchObject({ status: 503 });
            expect(await bijStoring(tabel, () => deleteBonAction(weg)), tabel).toMatchObject({ ok: false, error: expect.stringContaining('niet te zien') });
        }
        expect(await bijStoring('bonnen', () => bevestigBon(invoer(id.goed, voor!.updated_at, voor!.datum)), 1)).toMatchObject({ ok: false, fout: expect.stringContaining('niet te zien') });
        expect(await rij(id.goed)).toEqual(voor);
    });

    it('een kwartaal vastzetten en ontgrendelen kan alleen de eigenaar', async () => {
        const post = async () => (await zetVast(new NextRequest('http://proef.test/api', { method: 'POST', body: JSON.stringify({ year: jaar, quarter: 4, accepteer_open_punten: true }) }))).status;
        const wis = async (aangifte: string) => (await ontgrendel(new NextRequest('http://proef.test/api', { method: 'DELETE', body: JSON.stringify({ id: aangifte }) }))).status;
        const vast = async () => (await sb.from('btw_aangiftes').select('id').eq('organization_id', org).eq('jaar', jaar).eq('kwartaal', 4)).data!.map((r) => r.id as string);
        expect([await als(MEDEWERKER, post), await vast()]).toEqual([403, []]);
        expect(await post()).toBe(200);
        const [rijId] = await vast();
        expect([await als(MEDEWERKER, () => wis(rijId)), await als(ANDER_BEDRIJF, () => wis(rijId)), await vast()]).toEqual([403, 200, [rijId]]);
        expect(await als(MEDEWERKER, async () => (await aangiftes()).status)).toBe(200);
        expect([await wis(rijId), await vast()]).toEqual([200, []]);
    });

    it('in een vastgezet kwartaal gaat er niets open en niets terug', async () => {
        const b = await een('goed');
        await bevestigBon({ bonId: b.id, versie: b.versie, datum: b.datum, totaal: 218, netto: 200, btw9: 18, btw21: 0, verlegd: null, rgs: 'WKprIng', zakelijkPct: 100 });
        await sb.from('btw_aangiftes').insert({ organization_id: org, jaar, kwartaal: 4, periode_start: `${jaar}-10-01`, periode_eind: `${jaar}-12-31`, rubrieken: {}, saldo: 0, meta: {}, vastgezet_by: deur.wie });
        expect(await trekIn(b.id)).toMatchObject({ ok: false, fout: expect.stringContaining('al vastgezet') });
        expect(await maand(11, 'heropen')).toMatchObject({ status: 409 });
        expect([(await een('goed')).bevestigd, await opSlot('bonnen', 11)]).toEqual([true, 1]);
    });

    it('wat in een vastgezet kwartaal meetelt blijft staan: niet wijzigen, niet verplaatsen, niet wissen', async () => {
        const voor = await rij(id.goed);
        for (const [actie, extra] of [['accept', {}], ['mark_twijfel', {}], ['set_category', { rgs_code: 'WPriv' }]] as const) expect(await patch(id.goed, actie, extra), actie).toEqual({ status: 409, fout: expect.stringContaining('al vastgezet') });
        expect(await bevestigBon({ ...invoer(id.goed, voor!.updated_at, `${jaar}-04-02`) })).toMatchObject({ ok: false, fout: expect.stringContaining('Vierde kwartaal') });
        expect(await deleteBonAction({ bonId: id.goed })).toMatchObject({ ok: false, error: expect.stringContaining('al vastgezet') });
        expect(await rij(id.goed)).toEqual(voor);
        /* Een bon die nog niet meetelt mag nog naar een open maand, en mag weg. */
        const verkeerd = await losseBon(`${jaar}-10-20`), weg = await losseBon(`${jaar}-10-21`);
        expect(await bevestigBon(invoer(verkeerd, (await rij(verkeerd))!.updated_at, `${jaar}-04-02`))).toEqual({ ok: true });
        expect(await deleteBonAction({ bonId: weg })).toEqual({ ok: true });
        expect(await rij(weg)).toBeNull();
    });

    it('een leverancier koppelen raakt de btw niet: dat mag in een vastgezet kwartaal, in het boekhouderscherm en in het Bonnenkistje', async () => {
        const winkel = 'Proefgroothandel', mag = ['leverancier_id', 'updated_at'];
        const stapelBon = await teltMee(`${jaar}-10-18`, { winkel }), kistjeBon = await teltMee(`${jaar}-10-19`, { winkel }), voor = await Promise.all([stapelBon, kistjeBon].map(rij));
        expect(await patch(stapelBon, 'link_leverancier')).toEqual({ status: 200 });
        expect(await setBonLeverancierAction({ bonId: kistjeBon, nieuweNaam: winkel })).toMatchObject({ ok: true });
        const na = await Promise.all([stapelBon, kistjeBon].map(rij));
        expect(na.map((r) => r!.leverancier_id)).toEqual([expect.any(Number), na[0]!.leverancier_id]);
        expect(na.map((r) => zonder(r, ...mag))).toEqual(voor.map((r) => zonder(r, ...mag)));
        /* Zit de bon zelf op slot, dan verandert er niets en zegt het kistje dat ook. */
        await sb.from('bonnen').update({ leverancier_id: null }).eq('id', kistjeBon);
        await sb.from('bonnen').update({ locked_at: new Date().toISOString() }).eq('id', kistjeBon);
        expect(await setBonLeverancierAction({ bonId: kistjeBon, leverancierId: na[0]!.leverancier_id })).toEqual({ ok: false, error: expect.stringContaining('op slot') });
        expect((await rij(kistjeBon))!.leverancier_id).toBeNull();
        await sb.from('bonnen').update({ locked_at: null }).eq('id', kistjeBon);
        await sb.from('bonnen').delete().in('id', [stapelBon, kistjeBon]);
    });

    it('in een afgesloten maand ook niet, als de bon zelf niet op slot zit', async () => {
        const bon = await losseBon(`${jaar}-08-03`);
        expect(await bevestigBon(invoer(bon, (await rij(bon))!.updated_at, `${jaar}-05-09`))).toEqual({ ok: true });
        await sb.from('maand_afsluitingen').insert({ organization_id: org, jaar, maand: 5, afgesloten_by: deur.wie });
        const voor = await rij(bon);
        expect(await patch(bon, 'mark_twijfel')).toEqual({ status: 409, fout: expect.stringContaining('afgesloten') });
        expect(await trekIn(bon)).toMatchObject({ ok: false, fout: expect.stringContaining('afgesloten') });
        expect(await bevestigBon(invoer(bon, voor!.updated_at, `${jaar}-04-09`))).toMatchObject({ ok: false, fout: expect.stringContaining('afgesloten') });
        expect(await deleteBonAction({ bonId: bon })).toMatchObject({ ok: false, error: expect.stringContaining('afgesloten') });
        expect(await rij(bon)).toEqual(voor);
        await sb.from('maand_afsluitingen').delete().eq('organization_id', org).eq('jaar', jaar).eq('maand', 5);
        expect(await deleteBonAction({ bonId: bon })).toEqual({ ok: true });
    });

    it('een kostensoort die nog open staat mag in een vastgezet kwartaal nog ingevuld worden; de btw blijft zoals hij is', async () => {
        const [accept, kies, leeg] = [await teltMee(`${jaar}-10-22`, { ai_classify_status: 'twijfel' }), await teltMee(`${jaar}-10-23`, { ai_classify_status: 'pending' }), await teltMee(`${jaar}-10-24`, { rgs_code: null, ai_classify_status: null })];
        expect((await kwartaal()).blokkade).toContain('3 bonnen hebben nog geen kostensoort');
        const btw = (r: Record<string, unknown> | null) => ['datum', 'totaal_bedrag', 'netto_bedrag', 'btw_laag_bedrag', 'btw_hoog_bedrag', 'zakelijk_pct', 'voorbelasting_bevestigd', 'voorbelasting_bevestigd_at'].map((k) => r![k]);
        const voor = await Promise.all([accept, kies, leeg].map(rij));
        /* Wat de btw wel raakt, en een medewerker: nee. */
        for (const [bon, actie, extra] of [[accept, 'mark_twijfel', {}], [kies, 'set_category', { rgs_code: 'WPriv' }], [leeg, 'set_category', { rgs_code: 'WPriv' }]] as const) expect(await patch(bon, actie, extra), actie).toEqual({ status: 409, fout: expect.stringContaining('al vastgezet') });
        expect(await als(MEDEWERKER, () => patch(accept, 'accept'))).toMatchObject({ status: 403 });
        expect(await bijStoring('btw_aangiftes', () => patch(accept, 'accept'))).toMatchObject({ status: 503 });
        expect(await Promise.all([accept, kies, leeg].map(rij))).toEqual(voor);
        /* Ook als de maand er nog bij dicht is: die kan niet meer open zolang het kwartaal vaststaat. */
        await sb.from('maand_afsluitingen').insert({ organization_id: org, jaar, maand: 10, afgesloten_by: deur.wie });
        expect(await patch(accept, 'accept')).toEqual({ status: 200 });
        await sb.from('maand_afsluitingen').delete().eq('organization_id', org).eq('jaar', jaar).eq('maand', 10);
        for (const bon of [kies, leeg]) expect(await patch(bon, 'set_category', { rgs_code: 'WKprVerp' })).toEqual({ status: 200 });
        const na = await Promise.all([accept, kies, leeg].map(rij));
        expect(na.map(btw)).toEqual(voor.map(btw));
        expect(na.map((r) => [r!.rgs_code, r!.ai_classify_status])).toEqual([['WBedKostOv', 'verified'], ['WKprVerp', 'manual'], ['WKprVerp', 'manual']]);
        expect((await kwartaal()).blokkade).toBeNull();
        /* Ingevuld is ingevuld. */
        for (const bon of [accept, kies]) expect(await patch(bon, 'set_category', { rgs_code: 'WKprIng' })).toMatchObject({ status: 409 });
    });

    it('in een maand die nog open kan blijft ook de open kostensoort staan', async () => {
        const bon = await teltMee(`${jaar}-05-12`, { ai_classify_status: 'twijfel' });
        await sb.from('maand_afsluitingen').insert({ organization_id: org, jaar, maand: 5, afgesloten_by: deur.wie });
        for (const [actie, extra] of [['accept', {}], ['set_category', { rgs_code: 'WKprVerp' }]] as const) expect(await patch(bon, actie, extra)).toEqual({ status: 409, fout: expect.stringContaining('afgesloten') });
        await sb.from('maand_afsluitingen').delete().eq('organization_id', org).eq('jaar', jaar).eq('maand', 5);
        expect(await patch(bon, 'accept')).toEqual({ status: 200 });
        expect((await rij(bon))!.voorbelasting_bevestigd).toBe(true);
    });

    it('opnieuw scannen, het bestand weghalen en verwerken veranderen niets aan een bon die al meetelt in een dichte periode', async () => {
        const weg = (bonId: number) => removeBonFileAction({ bonId });
        for (const [datum, zegt, dicht] of [[`${jaar}-10-26`, 'al vastgezet', null], [`${jaar}-05-13`, 'afgesloten', 5]] as const) {
            const bon = await teltMee(datum), voor = await rij(bon);
            if (dicht) await sb.from('maand_afsluitingen').insert({ organization_id: org, jaar, maand: dicht, afgesloten_by: deur.wie });
            for (const wie of [MEDEWERKER, deur.wie]) await als(wie, async () => {
                expect(await weg(bon)).toEqual({ ok: false, error: expect.stringContaining(zegt) });
                /* Zonder nummer in het antwoord, anders zegt het scherm dat hij bewaard is. */
                for (const o of [{ overwrite_totals: true }, {}, { file_data_url: PDF }]) expect(await scan({ attach_to_bon_id: bon, image_hash: `h-${datum}`, new_leverancier_naam: NIEUW, ...o })).toEqual({ status: 409, j: { ok: false, error: 'vast', message: expect.stringContaining(zegt) } });
                expect(await verwerkt(bon)).toMatchObject({ status: 409, j: { error: expect.stringContaining(zegt) } });
            });
            for (const tabel of ['maand_afsluitingen', 'btw_aangiftes']) {
                expect(await bijStoring(tabel, () => weg(bon)), tabel).toEqual({ ok: false, error: expect.stringContaining('niet te zien') });
                expect(await bijStoring(tabel, () => scan({ attach_to_bon_id: bon, image_hash: `h-${datum}`, overwrite_totals: true })), tabel).toMatchObject({ status: 503 });
                expect(await bijStoring(tabel, () => verwerkt(bon)), tabel).toMatchObject({ status: 503 });
            }
            expect(await rij(bon)).toEqual(voor);
            if (dicht) await sb.from('maand_afsluitingen').delete().eq('organization_id', org).eq('jaar', jaar).eq('maand', dicht);
        }
        expect([deur.opslag, await voorraad(), (await sb.from('leveranciers').select('id').eq('organization_id', org).in('naam', [NIEUW, ZAAK])).data]).toEqual([[], [], []]);
    });

    it('een ontbrekend bewijsstuk mag er in een vastgezet kwartaal nog bij, en dan verandert er verder niets', async () => {
        const mag = ['file_path', 'file_mime', 'image_hash', 'updated_at'];
        const [los, dub, foto] = [await teltMee(`${jaar}-10-27`, { file_path: null, image_hash: null }), await teltMee(`${jaar}-10-28`, { file_path: null }), await teltMee(`${jaar}-10-29`, { file_path: null, image_hash: null, image_url: 'data:image/png;base64,cHJvZWY=' })];
        const voor = await Promise.all([los, dub, foto].map(rij));
        const nieuw = { attach_to_bon_id: los, file_data_url: PDF, new_leverancier_naam: NIEUW };
        /* Met andere bedragen, zonder bestand, of als er al een foto in de rij zit: niet. */
        for (const o of [{ ...nieuw, overwrite_totals: true }, { ...nieuw, file_data_url: undefined }, { ...nieuw, attach_to_bon_id: foto }]) expect(await scan(o)).toMatchObject({ status: 409, j: { error: 'vast' } });
        expect(await bijStoring('btw_aangiftes', () => scan(nieuw))).toMatchObject({ status: 503 });
        expect(deur.opslag).toEqual([]);
        expect(await bijStoring('opslag', () => scan(nieuw))).toMatchObject({ status: 500, j: { error: 'upload_failed' } });
        expect(await Promise.all([los, dub, foto].map(rij))).toEqual(voor);
        expect(await scan(nieuw)).toMatchObject({ status: 200, j: { ok: true, bon_id: los } });
        /* Hetzelfde bestand nog eens gescand, zonder te zeggen bij welke bon het hoort. */
        expect(await scan({ image_hash: `h-${jaar}-10-28`, file_data_url: PDF })).toMatchObject({ status: 200, j: { bon_id: dub } });
        const na = await Promise.all([los, dub].map(rij));
        expect(na.map((r) => zonder(r, ...mag))).toEqual([voor[0], voor[1]].map((r) => zonder(r, ...mag)));
        expect(na.map((r) => [`erbij ${r!.file_path}`, r!.file_mime, r!.image_hash])).toEqual([[deur.opslag[0], 'application/pdf', 'nieuw'], [deur.opslag[1], 'application/pdf', `h-${jaar}-10-28`]]);
        expect((await sb.from('leveranciers').select('id').eq('organization_id', org).eq('naam', NIEUW)).data).toEqual([]);
        deur.opslag = [];
    });

    it('in een open periode mag het wel: andere bedragen vragen een nieuw ja, verwerken laat zijn bedragen staan', async () => {
        const bon = await teltMee(`${jaar}-05-14`);
        expect(await verwerkt(bon)).toMatchObject({ status: 200 });
        expect(await rij(bon)).toMatchObject({ btw_hoog_bedrag: 21, netto_bedrag: 100, voorbelasting_bevestigd: true, processed_at: expect.any(String) });
        expect(await voorraad()).toEqual([2]);
        expect(await scan({ attach_to_bon_id: bon, image_hash: `h-${jaar}-05-14`, overwrite_totals: true })).toMatchObject({ status: 200 });
        expect(await rij(bon)).toMatchObject({ btw_hoog_bedrag: 2.1, netto_bedrag: 10, voorbelasting_bevestigd: false, file_path: `${org}/proef.pdf` });
        expect(await removeBonFileAction({ bonId: bon })).toEqual({ ok: true });
        expect([(await rij(bon))!.file_path, deur.opslag]).toEqual([null, [`weg ${org}/proef.pdf`]]);
        deur.opslag = [];
        /* Wat nog niet nagekeken is krijgt de bedragen van de bon. Op slot, of van een ander bedrijf: niets. */
        const los = await nogNiet(`${jaar}-05-15`), slot = await nogNiet(`${jaar}-05-16`, { locked_at: new Date().toISOString() });
        expect(await verwerkt(slot)).toMatchObject({ status: 409, j: { error: expect.stringContaining('op slot') } });
        expect(await als(ANDER_BEDRIJF, () => verwerkt(los))).toMatchObject({ status: 404 });
        expect(await voorraad()).toEqual([2]);
        expect(await verwerkt(los)).toMatchObject({ status: 200 });
        expect(await rij(los)).toMatchObject({ btw_hoog_bedrag: 3.47, netto_bedrag: 16.53, voorbelasting_bevestigd: false });
    });

    it('een bevestigde bon in een open periode: alleen de eigenaar kan hem wissen, het bestand weghalen of de bedragen vervangen', async () => {
        const datum = `${jaar}-05-19`, bon = await teltMee(datum), voor = await rij(bon), nee = expect.stringContaining('Alleen de eigenaar');
        const opnieuw = { attach_to_bon_id: bon, image_hash: `h-${datum}`, new_leverancier_naam: NIEUW };
        await als(MEDEWERKER, async () => {
            expect(await deleteBonAction({ bonId: bon })).toEqual({ ok: false, error: nee });
            expect(await removeBonFileAction({ bonId: bon })).toEqual({ ok: false, error: nee });
            for (const o of [{ overwrite_totals: true }, {}]) expect(await scan({ ...opnieuw, ...o })).toEqual({ status: 403, j: { ok: false, error: 'vast', message: nee } });
            /* Is niet te zien wie het is, dan zegt hij dat, en gebeurt er ook niets. Bij wissen is de eerste vraag het inloggen zelf. */
            expect(await bijStoring('organization_members', () => deleteBonAction({ bonId: bon }), 2)).toEqual({ ok: false, error: expect.stringContaining('niet te zien') });
            expect(await bijStoring('organization_members', () => scan({ ...opnieuw, overwrite_totals: true }), 2)).toMatchObject({ status: 503 });
        });
        /* De ochtendronde voor factuurmails is niemand, dus ook niet de eigenaar. */
        expect((await bewaarBon({ ...scanBody(opnieuw), overwrite_totals: true }, { supabase: sb, orgId: org })).status).toBe(403);
        expect([await rij(bon), deur.opslag, (await sb.from('leveranciers').select('id').eq('organization_id', org).eq('naam', NIEUW)).data]).toEqual([voor, [], []]);
        /* Wat nog niet bevestigd is mag een medewerker gewoon. */
        const los = await nogNiet(`${jaar}-05-20`);
        await als(MEDEWERKER, async () => {
            expect(await scan({ attach_to_bon_id: los, image_hash: `h-${jaar}-05-20`, overwrite_totals: true })).toMatchObject({ status: 200 });
            expect(await removeBonFileAction({ bonId: los })).toEqual({ ok: true });
            expect(await deleteBonAction({ bonId: los })).toEqual({ ok: true });
        });
        expect(await deleteBonAction({ bonId: bon })).toEqual({ ok: true });
        expect([await rij(los), await rij(bon), deur.opslag]).toEqual([null, null, [`weg ${org}/proef.pdf`, `weg ${org}/proef.pdf`]]);
        deur.opslag = [];
    });

    it('een ontbrekend bestand mag een medewerker wel bij een bevestigde bon zetten, en dan verandert er verder niets', async () => {
        const bon = await teltMee(`${jaar}-05-21`, { file_path: null }), voor = await rij(bon), mag = ['file_path', 'file_mime', 'image_hash', 'updated_at'];
        expect(await als(MEDEWERKER, () => scan({ attach_to_bon_id: bon, file_data_url: PDF, new_leverancier_naam: NIEUW }))).toMatchObject({ status: 200, j: { bon_id: bon } });
        const na = await rij(bon);
        expect([zonder(na, ...mag), `erbij ${na!.file_path}`]).toEqual([zonder(voor, ...mag), deur.opslag[0]]);
        deur.opslag = [];
    });

    it('bevestigt de eigenaar de bon terwijl een medewerker hem wist of het bestand weghaalt, dan blijven bon en bestand staan', async () => {
        const bon = await nogNiet(`${jaar}-05-22`);
        for (const doe of [deleteBonAction, removeBonFileAction]) {
            const eigenaar = deur.sb as SupabaseClient;
            deur.keer = {}; deur.net = { tabel: 'bonnen', keer: 2, doe: () => eigenaar.from('bonnen').update({ voorbelasting_bevestigd: true }).eq('id', bon) };
            expect(await als(MEDEWERKER, () => doe({ bonId: bon }))).toEqual({ ok: false, error: expect.stringContaining('intussen veranderd') });
            expect([await rij(bon), deur.opslag, deur.net]).toMatchObject([{ voorbelasting_bevestigd: true, file_path: `${org}/proef.pdf` }, [], null]);
            expect(await trekIn(bon)).toEqual({ ok: true });
        }
    });

    it('bevestigt hij de bon terwijl die nog bewaard of verwerkt wordt, dan telt nooit iets mee dat hij niet zag', async () => {
        const [bon, twee] = [await nogNiet(`${jaar}-05-17`, { file_path: null }), await nogNiet(`${jaar}-05-18`)];
        deur.tussen = () => zegJa(bon);
        expect(await scan({ attach_to_bon_id: bon, file_data_url: PDF, overwrite_totals: true })).toEqual({ status: 409, j: { ok: false, error: 'intussen_veranderd', message: expect.stringContaining('intussen veranderd') } });
        expect(await rij(bon)).toMatchObject({ btw_hoog_bedrag: 21, voorbelasting_bevestigd: true, file_path: null });
        deur.tussen = () => sb.from('bonnen').update({ locked_at: new Date().toISOString() }).eq('id', bon);
        expect(await scan({ attach_to_bon_id: bon, file_data_url: PDF })).toMatchObject({ status: 409, j: { error: 'intussen_veranderd' } });
        deur.tussen = () => zegJa(twee);
        expect(await verwerkt(twee)).toMatchObject({ status: 200 });
        expect(await rij(twee)).toMatchObject({ btw_hoog_bedrag: 3.47, voorbelasting_bevestigd: false });
    });

    it('zoeken op nummer geeft die ene bon, en alleen van het eigen bedrijf', async () => {
        expect((await searchBonnen(sb, org, { id: id.goed, limit: 1 })).bonnen.map((b) => b.id)).toEqual([id.goed]);
        expect((await searchBonnen(sb, ANDERE_ORG, { id: id.goed, limit: 1 })).bonnen).toEqual([]);
        /* Het grootste nummer dat de link doorlaat, laat de database niet struikelen. */
        expect((await searchBonnen(sb, org, { id: Number.MAX_SAFE_INTEGER, limit: 1 })).bonnen).toEqual([]);
    });
});
