/**
 * Het boekhouderpakket van begin tot eind: de echte routes tegen een echte database, met een nagemaakte mailbus.
 *
 *   TESTDB_ENV=tools/testdb/.api/ba.env npx vitest run src/app/api/boekhouder/pakket/pakket.db.test.ts
 *
 * Zonder TESTDB_ENV, of met een adres dat niet op deze computer staat, slaat hij zichzelf over.
 */
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import JSZip from 'jszip';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { pdfTekst } from '@/test/pdfTekst';

type Mail = { to: string[]; subject: string; html: string; text: string; attachments: { filename: string; content: string }[] };
const { bus, deur } = vi.hoisted(() => ({ bus: [] as unknown[], deur: { sb: null as unknown, baas: null as unknown, wie: '', kapot: null as string | null } }));
vi.mock('resend', () => ({ Resend: class { emails = { send: async (m: unknown) => { bus.push(m); return { data: { id: 'proef' }, error: null }; } }; } }));
vi.mock('@/lib/supabase-server', () => ({
    createServiceSupabase: () => deur.baas,
    createServerSupabase: async () => {
        const sb = deur.sb as SupabaseClient;
        return {
            auth: { getUser: async () => ({ data: { user: { id: deur.wie, email: 'proef@voorbeeld.test' } } }) },
            from: (t: string) => sb.from(t === deur.kapot ? 'bestaat_niet' : t),
        };
    },
}));

const env = process.env.TESTDB_ENV
    ? Object.fromEntries(readFileSync(process.env.TESTDB_ENV, 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
    : {};
const url: string = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const lokaal = /^http:\/\/(127\.0\.0\.1|localhost):\d+/.test(url);
const { POST: download, GET: bekijk } = await import('./route');
const { POST: mail } = await import('./email/route');

/** Een gewone gebruiker, zodat de toegangsregels van de database meedoen zoals in de app. */
function alsGebruiker(id: string): SupabaseClient {
    const { jwt_secret } = JSON.parse(readFileSync(join(dirname(process.env.TESTDB_ENV!), 'geheim.json'), 'utf8'));
    const deel = (x: object) => Buffer.from(JSON.stringify(x)).toString('base64url');
    const nu = Math.floor(Date.now() / 1000), romp = `${deel({ alg: 'HS256', typ: 'JWT' })}.${deel({ sub: id, role: 'authenticated', aud: 'authenticated', iat: nu, exp: nu + 600 })}`;
    const Authorization = `Bearer ${romp}.${createHmac('sha256', jwt_secret).update(romp).digest('base64url')}`;
    return createClient(url, env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false }, global: { headers: { Authorization } } });
}

describe.skipIf(!lokaal)('boekhouderpakket (testdatabase)', () => {
    const sb = lokaal ? createClient(url, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }) : (null as never);
    const jaar = 3000 + Math.floor(Math.random() * 3000);
    const vraag = async (route: (r: NextRequest) => Promise<Response>, lichaam: object) => {
        const r = await route(new NextRequest('http://proef.test/api', { method: 'POST', body: JSON.stringify(lichaam) }));
        return { status: r.status, j: await r.json() as Record<string, string & number> };
    };
    const inhoud = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf('base64,') + 7);
    const verstuur = async (lichaam: object) => {
        bus.length = 0;
        const r = await vraag(mail, { to: 'boekhouder@voorbeeld.test', ...lichaam });
        return { ...r, mail: bus[0] as Mail | undefined, aantal: bus.length };
    };
    /** Uit tools/testdb/mensen.sql. */
    const alsMedewerker = async <T,>(doe: () => Promise<T>): Promise<T> => {
        const { sb: eigen, wie } = deur;
        deur.wie = '00000000-0000-4000-8000-0000000000e3'; deur.sb = alsGebruiker(deur.wie);
        try { return await doe(); } finally { deur.sb = eigen; deur.wie = wie; }
    };
    let org = '';
    const zet = async (tabel: string, rijen: object | object[]) => {
        const { data, error } = await sb.from(tabel).insert(rijen).select('id');
        if (error) throw new Error(`${tabel}: ${error.message}`);
        return data as { id: number }[];
    };
    const kassaDag = async (datum: string, excl: number, btw: number) => {
        const [o] = await zet('pos_orders', { org_id: org, status: 'paid', created_at: `${datum}T12:00:00Z`, paid_at: `${datum}T12:00:00Z` });
        await zet('pos_order_items', { order_id: o.id, org_id: org, name: 'Broodje', btw_rate: 9, line_excl_cents: excl, line_btw_cents: btw });
    };

    beforeAll(async () => {
        process.env.RESEND_API_KEY = 'proef';
        deur.baas = sb;
        const { data, error } = await sb.from('organizations').select('id').eq('slug', 'e2e-hop-en-bites').single();
        if (error) throw error;
        org = data!.id;
        const { data: lid } = await sb.from('organization_members').select('user_id').eq('organization_id', org).eq('role', 'Admin').eq('status', 'active').limit(1).single();
        deur.wie = lid!.user_id;
        deur.sb = alsGebruiker(deur.wie);
        const bon = (datum: string, laag: number) => ({ organization_id: org, winkel: 'Voorbeeldgroothandel', datum, netto_bedrag: 100, btw_laag_bedrag: laag, btw_hoog_bedrag: 0, totaal_bedrag: 100 + laag, rgs_code: 'WKprIng', ai_classify_status: 'manual', image_url: `data:image/png;base64,${Buffer.from('foto').toString('base64')}` });
        await zet('bonnen', [bon(`${jaar}-04-03`, 9), bon(`${jaar}-05-04`, 9)]);
        const factuur = (nummer: string, datum: string, status: string, prijs: number) => ({ organization_id: org, nummer: `P${jaar}-${nummer}`, client_naam: 'Voorbeeldklant', datum, vervaldatum: datum, status, items: [{ qty: 10, prijs, btw: 9, desc: 'Buffet' }] });
        await zet('facturen', [factuur('001', `${jaar}-05-05`, 'betaald', 20), factuur('002', `${jaar}-05-06`, 'concept', 77), factuur('003', `${jaar}-05-07`, 'geannuleerd', 88), factuur('004', `${jaar}-04-08`, 'verzonden', 30)]);
        await kassaDag(`${jaar}-05-09`, 5000, 450);
    });
    afterAll(async () => {
        if (!lokaal) return;
        await sb.from('boekhouder_pakketten').delete().eq('organization_id', org).eq('period_year', jaar);
        for (const t of ['bonnen', 'facturen']) await sb.from(t).delete().eq('organization_id', org).gte('datum', `${jaar}-01-01`).lte('datum', `${jaar}-12-31`);
        await sb.from('pos_orders').delete().eq('org_id', org).gte('created_at', `${jaar}-01-01`).lte('created_at', `${jaar}-12-31`);
    });

    it('zonder kassa komt er geen half pakket en wordt er niets vergrendeld', async () => {
        deur.kapot = 'toonbank_bonnen';
        try {
            const d = await vraag(download, { month: `${jaar}-05` });
            expect(d.status).toBe(500);
            expect(d.j.error).toContain('Toonbank niet te lezen');
            const m = await verstuur({ month: `${jaar}-05` });
            expect(m.status).toBe(500);
            expect(m.aantal).toBe(0);
        } finally { deur.kapot = null; }
        const { data } = await sb.from('bonnen').select('locked_at').eq('organization_id', org).eq('datum', `${jaar}-05-04`).single();
        expect(data!.locked_at).toBeNull();
        expect((await sb.from('boekhouder_pakketten').select('id').eq('organization_id', org).eq('period_year', jaar)).data).toEqual([]);
    });

    it('de download en de mail geven hetzelfde pakket, met de echte bedragen', async () => {
        const d = await vraag(download, { month: `${jaar}-05` });
        expect(d.j.error).toBeUndefined();
        const tekst = (await pdfTekst(inhoud(d.j.pdf_data_url))).join(' ');
        expect(tekst).toContain(`P${jaar}-001 Voorbeeldklant WOpbCat 200,00 18,00 0,00 218,00`);
        expect(tekst).toContain('Totaal verkoop (incl. btw) € 272,50');
        expect(tekst).not.toContain(`P${jaar}-002`);
        expect(tekst).not.toContain(`P${jaar}-003`);

        const m = await verstuur({ month: `${jaar}-05` });
        expect(m.j.error).toBeUndefined();
        expect(m.aantal).toBe(1);
        expect(m.mail!.attachments.map((a) => a.filename)).toEqual([d.j.pdf_filename, d.j.csv_filename]);
        expect((await pdfTekst(m.mail!.attachments[0].content)).join(' ')).toBe(tekst);
        expect(m.mail!.attachments[1].content).toBe(inhoud(d.j.csv_data_url));
        expect(m.mail!.text).toContain('€ 272,50');
        expect(m.j.btw_af_te_dragen).toBe(d.j.btw_af_te_dragen);

        const { data: rij } = await sb.from('boekhouder_pakketten').select('*').eq('organization_id', org).eq('period_year', jaar).eq('period_month', 5).single();
        expect(rij.sent_at).toBeTruthy();
        expect(rij).toMatchObject({ status: 'locked', sent_to_email: 'boekhouder@voorbeeld.test', delivery_method: 'email', facturen_count: 1, bonnen_count: 1, total_sales_eur: 272.5, btw_af_te_dragen_eur: 22.5 });
    });

    it('een kwartaal kiezen mailt het kwartaal, niet de maand', async () => {
        const d = await vraag(download, { quarter: `${jaar}-Q2` });
        expect(d.j.error).toBeUndefined();
        const m = await verstuur({ quarter: `${jaar}-Q2` });
        expect(m.mail!.subject).toContain(`Kwartaal 2 ${jaar}`);
        const tekst = (await pdfTekst(m.mail!.attachments[0].content)).join(' ');
        expect(tekst).toContain(`P${jaar}-001`);
        expect(tekst).toContain(`P${jaar}-004`);
        const { data } = await sb.from('boekhouder_pakketten').select('period_type, sent_to_email').eq('organization_id', org).eq('period_year', jaar).order('period_type');
        expect(data).toEqual([{ period_type: 'kwartaal', sent_to_email: 'boekhouder@voorbeeld.test' }, { period_type: 'maand', sent_to_email: 'boekhouder@voorbeeld.test' }]);
    });

    it('de zip bevat dezelfde PDF en CSV, met de foto van de bon', async () => {
        const d = await vraag(download, { month: `${jaar}-05`, format: 'zip' });
        const zip = await JSZip.loadAsync(inhoud(d.j.zip_data_url), { base64: true });
        const namen = Object.keys(zip.files);
        expect(namen).toEqual(expect.arrayContaining([d.j.pdf_filename, d.j.csv_filename, 'README.txt']));
        expect(namen.some((n) => /^bonnen\/WKprIng\/.*Voorbeeldgroothandel.*\.png$/.test(n))).toBe(true);
        expect(await zip.file('README.txt')!.async('string')).toContain('€ 272,50');
        expect(d.j.bonnen_with_image).toBe(1);
    });

    it('twee bonnen met dezelfde lange naam houden elk hun foto', async () => {
        const naam = 'Voorbeeldgroothandel voor vlees, vis en gevogelte B.V.';
        const foto = (t: string) => ({ organization_id: org, winkel: naam, datum: `${jaar}-09-02`, netto_bedrag: 1000, btw_laag_bedrag: 90, btw_hoog_bedrag: 0, totaal_bedrag: 1090, rgs_code: 'WKprIng', ai_classify_status: 'manual', image_url: t });
        await zet('bonnen', [foto(`data:image/png;base64,${Buffer.from('een').toString('base64')}`), foto(`data:image/png;base64,${Buffer.from('twee').toString('base64')}`), foto('https://voorbeeld.test/bon.png')]);
        const d = await vraag(download, { month: `${jaar}-09`, format: 'zip' });
        const zip = await JSZip.loadAsync(inhoud(d.j.zip_data_url), { base64: true });
        expect(Object.keys(zip.files).filter((n) => n.endsWith('.png'))).toHaveLength(2);
        expect(d.j.bonnen_with_image).toBe(2);
    });

    it('zegt het als er na het vastleggen iets veranderd is', async () => {
        const maand = { month: `${jaar}-10` };
        const bon = (n: number) => ({ organization_id: org, winkel: 'Voorbeeldgroothandel', datum: `${jaar}-10-0${n}`, netto_bedrag: 100, btw_laag_bedrag: 9, btw_hoog_bedrag: 0, totaal_bedrag: 109, rgs_code: 'WKprIng', ai_classify_status: 'manual' });
        await zet('bonnen', bon(1));
        expect((await (await bekijk(new NextRequest(`http://proef.test/api?month=${jaar}-10`))).json()).voorbeeld.btw_open).toBe(1);
        expect((await vraag(download, maand)).j).toMatchObject({ regenerated: false, gewijzigd: false });
        expect((await vraag(download, maand)).j).toMatchObject({ regenerated: true, gewijzigd: false });
        await zet('bonnen', bon(2));
        expect((await vraag(download, maand)).j).toMatchObject({ regenerated: true, gewijzigd: true, bonnen_count: 2 });
        const vast = async () => (await sb.from('boekhouder_pakketten').select('status, bonnen_count, sent_at').eq('organization_id', org).eq('period_year', jaar).eq('period_month', 10).single()).data;
        expect(await vast()).toEqual({ status: 'locked', bonnen_count: 1, sent_at: null });
        /* Wat op slot zit, kan niet meer bevestigd worden; alleen de nieuwe bon nog. */
        expect((await (await bekijk(new NextRequest(`http://proef.test/api?month=${jaar}-10`))).json()).voorbeeld.btw_open).toBe(1);
        /* Haalde de eigenaar de maand van slot, dan hoort een mail niet bij de oude cijfers. */
        await sb.from('boekhouder_pakketten').update({ status: 'concept' }).eq('organization_id', org).eq('period_year', jaar).eq('period_month', 10);
        expect((await verstuur(maand)).j.vastgelegd).toBe(false);
        expect(await vast()).toEqual({ status: 'concept', bonnen_count: 1, sent_at: null });
        /* Zo'n pakket opnieuw vastleggen doet alleen de eigenaar, en alleen als hij het zelf zegt. Anders verandert er niets. */
        const cijfers = { toen: { bonnen_count: 1, total_purchases_eur: 109 }, nu: { bonnen_count: 2, total_purchases_eur: 218 } };
        for (const o of [{}, { format: 'zip' }, { opnieuw_vastleggen: 'true' }, { opnieuw_vastleggen: false }]) expect(await vraag(download, { ...maand, ...o })).toMatchObject({ status: 409, j: { error: expect.stringContaining('was al vastgelegd'), al_vastgelegd: { ...cijfers, mag: true } } });
        const nee = await alsMedewerker(() => vraag(download, { ...maand, opnieuw_vastleggen: true }));
        expect(nee).toMatchObject({ status: 409, j: { error: expect.stringContaining('Alleen de eigenaar'), al_vastgelegd: { ...cijfers, mag: false } } });
        expect(nee.j.pdf_data_url).toBeUndefined();
        const opSlot = async () => (await sb.from('bonnen').select('id').eq('organization_id', org).eq('datum', `${jaar}-10-02`).not('locked_at', 'is', null)).data!.length;
        expect([await vast(), await opSlot()]).toEqual([{ status: 'concept', bonnen_count: 1, sent_at: null }, 0]);
        const opnieuw = { ...maand, opnieuw_vastleggen: true };
        expect((await vraag(download, opnieuw)).j).toMatchObject({ regenerated: false, opnieuw_vastgelegd: true, gewijzigd: true });
        expect([await vast(), await opSlot()]).toEqual([{ status: 'locked', bonnen_count: 2, sent_at: null }, 1]);
        /* Zit het op slot, dan helpt ook dat ja niet: eerst moet de maand van slot. */
        await zet('bonnen', bon(3));
        expect((await vraag(download, opnieuw)).j).toMatchObject({ regenerated: true, opnieuw_vastgelegd: false, gewijzigd: true });
        expect(await vast()).toEqual({ status: 'locked', bonnen_count: 2, sent_at: null });
    });

    it('een pakket dat nooit eerder vastgelegd was maakt een medewerker gewoon, zonder extra vraag', async () => {
        /* Ook als er al een leeg concept klaarstaat: dat heeft geen cijfers van toen. */
        await zet('boekhouder_pakketten', { organization_id: org, period_type: 'maand', period_year: jaar, period_month: 3, status: 'concept', bonnen_count: 0, facturen_count: 0, total_purchases_eur: 0, total_sales_eur: 0 });
        await zet('bonnen', { organization_id: org, winkel: 'Voorbeeldgroothandel', datum: `${jaar}-03-01`, netto_bedrag: 100, btw_laag_bedrag: 9, btw_hoog_bedrag: 0, totaal_bedrag: 109, rgs_code: 'WKprIng', ai_classify_status: 'manual' });
        expect(await alsMedewerker(() => vraag(download, { month: `${jaar}-03` }))).toMatchObject({ status: 200, j: { regenerated: false, opnieuw_vastgelegd: false, gewijzigd: false, bonnen_count: 1 } });
    });

    it('verlegde btw verandert de aangifte maar niet wat hij afdraagt: ook dan zijn de cijfers anders', async () => {
        const maand = { month: `${jaar}-12` };
        const [b] = await zet('bonnen', { organization_id: org, winkel: 'Voorbeeldsoftware', datum: `${jaar}-12-01`, netto_bedrag: 100, btw_laag_bedrag: 0, btw_hoog_bedrag: 0, totaal_bedrag: 100, rgs_code: 'WBedKostOv', ai_classify_status: 'manual' });
        expect((await vraag(download, maand)).j).toMatchObject({ btw_af_te_dragen: 0, gewijzigd: false });
        await sb.from('boekhouder_pakketten').update({ status: 'concept' }).eq('organization_id', org).eq('period_year', jaar).eq('period_month', 12);
        await sb.from('bonnen').update({ locked_at: null, btw_verlegd: 'buiten_eu' }).eq('id', b.id);
        const { error } = await (deur.sb as SupabaseClient).from('bonnen').update({ voorbelasting_bevestigd: true }).eq('id', b.id);
        expect(error).toBeNull();
        expect((await vraag(download, { ...maand, opnieuw_vastleggen: true })).j).toMatchObject({ btw_af_te_dragen: 0, btw_voorbelasting: 21, btw_verschuldigd: 21, gewijzigd: true });
    });

    it('een maand zonder iets geeft een duidelijke melding', async () => {
        expect(await vraag(download, { month: `${jaar}-11` })).toMatchObject({ status: 400, j: { error: `Er is niets te versturen: geen bonnen, facturen of kassaverkoop in november ${jaar}.` } });
        expect(await verstuur({ month: `${jaar}-11` })).toMatchObject({ status: 400, aantal: 0 });
        expect((await vraag(download, {})).status).toBe(400);
    });

    it('een bon zonder kostensoort houdt het pakket tegen', async () => {
        await zet('bonnen', { organization_id: org, winkel: 'Los', datum: `${jaar}-08-01`, netto_bedrag: 10, btw_laag_bedrag: 0.9, btw_hoog_bedrag: 0, totaal_bedrag: 10.9, ai_classify_status: 'pending' });
        for (const r of [await vraag(download, { month: `${jaar}-08` }), await verstuur({ month: `${jaar}-08` })]) {
            expect(r.status).toBe(400);
            expect(r.j.error).toContain('1 bon heeft nog geen kostensoort');
        }
        const { voorbeeld } = await (await bekijk(new NextRequest(`http://proef.test/api?month=${jaar}-08`))).json();
        expect(voorbeeld.blokkade).toContain('1 bon heeft nog geen kostensoort');
        expect(voorbeeld.regels).toContainEqual(['Inkoopbonnen (1)', '€ 10,90']);
    });

    it('laat vooraf dezelfde cijfers zien als in het pakket komen, zonder iets vast te leggen', async () => {
        const pakketten = async () => (await sb.from('boekhouder_pakketten').select('id').eq('organization_id', org).eq('period_year', jaar)).data?.length;
        const kijk = async (q: string) => (await (await bekijk(new NextRequest(`http://proef.test/api?${q}`))).json()).voorbeeld as { regels: [string, string][]; nakijken: string[]; blokkade: string | null };
        const voor = await pakketten();
        const mei = await kijk(`month=${jaar}-05`);
        expect(mei.regels).toContainEqual(['Inkoopbonnen (1)', '€ 109,00']);
        expect(mei.regels).toContainEqual(['Totaal verkoop', '€ 272,50']);
        expect(mei.nakijken).toContain('Btw op 1 bon is nog niet bevestigd en telt niet mee: € 9,00.');
        expect(mei.blokkade).toBeNull();
        expect((await kijk(`quarter=${jaar}-Q2`)).regels).toContainEqual(['Inkoopbonnen (2)', '€ 218,00']);
        expect((await kijk(`month=${jaar}-11`)).blokkade).toContain('Er is niets te versturen');
        expect(await pakketten()).toBe(voor);
    });
});
