/**
 * De tien best verkochte gerechten met hun voorstel, tegen een echte database en met verzonnen recepten, in een eigen, tijdelijk bedrijf.
 *
 *   TESTDB_ENV=tools/testdb/.api/ba.env npx vitest run src/lib/keukenplanner/topTien.db.test.ts
 *
 * Zonder TESTDB_ENV, of met een adres dat niet op deze computer staat, slaat hij zichzelf over.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { amsterdamDag, plusDagen } from '@/lib/today/vandaagBlokken';

const env = process.env.TESTDB_ENV
    ? Object.fromEntries(readFileSync(process.env.TESTDB_ENV, 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
    : {};
const url: string = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const lokaal = /^http:\/\/(127\.0\.0\.1|localhost):\d+/.test(url);
const sb = lokaal ? createClient(url, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }) : (null as never);
let org = '';
vi.mock('@/app/verkoop/toonbank/_lib/lid', () => ({ toonbankLid: async () => ({ supabase: sb, user: { id: null }, orgId: org, isAdmin: true }) }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));

const hex = () => randomBytes(4).toString('hex');
async function zet<T = { id: string }>(tabel: string, rij: Record<string, unknown>): Promise<T> {
    const { data, error } = await sb.from(tabel).insert({ organization_id: org, ...rij }).select('*').single();
    if (error) throw new Error(`${tabel}: ${error.message}`);
    return data as T;
}

describe.skipIf(!lokaal)('stappen bij de best verkochte gerechten (testdatabase)', () => {
    const nu = new Date(), vandaag = amsterdamDag(nu), eerder = plusDagen(vandaag, -20);
    let laden: typeof import('./topTienLaden'), acties: typeof import('@/app/gerechten/stappen/actions'), week: typeof import('./gerechtStappen');
    const id: Record<string, string> = {};
    const stand = (gerecht: string | null = null) => laden.laadStappenStand(sb, org, nu, gerecht);

    beforeAll(async () => {
        const { data, error } = await sb.from('organizations').insert({ name: 'Proefstappen', slug: `proefstappen-${hex()}` }).select('id').single();
        if (error) throw error;
        org = data!.id;
        /* Twaalf verzonnen gerechten; de laatste twee vallen buiten de tien. */
        for (let n = 1; n <= 12; n++) id[n] = (await zet('gerechten', { naam: `Proefgerecht ${n}`, porties: 10, bereidingswijze: n === 4 ? null : `Snijd het vlees. Laat het ${n} uur marineren in de koeling. Rook op 110 graden. Bevat noten en is 3 dagen houdbaar.` })).id;
        const art = async (naam: string, gerecht_id: string | null) => (await zet('winkel_artikelen', { naam, slug: `a-${hex()}`, gerecht_id })).id;
        const moment = await zet('winkel_momenten', { groep: `top-${hex()}`, datum: eerder, van: null, actief: true });
        const order = async (status: string, regels: [string, string, number][], klaar_op = eerder) => {
            const o = await zet<{ id: number }>('winkel_orders', {
                nummer: `V-${hex()}`, sleutel: randomBytes(12).toString('hex'), terug_url: '', token: randomBytes(16).toString('hex'), status, leverwijze: 'afhalen', moment_id: moment.id, contact_naam: 'Proef', contact_email: 'proef@example.com',
                subtotaal_cents: 4500, leverkosten_cents: 0, totaal_cents: 4500, btw_cents: { 9: 372 }, betaalwijze: 'bij_afhalen', nu_te_betalen_cents: 0, rest_cents: 4500, reservering_tot: nu.toISOString(), bron: 'telefoon',
            });
            for (const [artikel_id, naam, aantal] of regels) await zet('winkel_order_regels', { order_id: o.id, artikel_id, slug: 'x', naam, aantal, eenheid: 'stuk', stuk_cents: 450, bedrag_cents: 450 * aantal, btw_pct: 9, btw_cents: { 9: 372 }, moment_id: moment.id, klaar_op, afhaalmoment_tekst: 'Afhalen' });
        };
        const regels: [string, string, number][] = [];
        for (let n = 1; n <= 12; n++) regels.push([await art(`Artikel ${n}`, id[n]), `Artikel ${n}`, 100 - n]);
        const los = await art('Los artikel', null);
        await order('betaald', [...regels, [los, 'Los artikel', 7]]);
        await order('geannuleerd', [[regels[11][0], 'Artikel 12', 5_000]]);
        /* Nog niet verkocht: deze wordt pas over een paar dagen opgehaald. */
        await order('betaald', [[regels[11][0], 'Artikel 12', 5_000]], plusDagen(vandaag, 3));
        await zet('events', { name: 'Proeffeest', date: eerder, guests: 40, status: 'completed', menu: ['Proefgerecht 1', 'Onbekend gerecht'] });
        await zet('events', { name: 'Nog te komen', date: plusDagen(vandaag, 5), guests: 900, status: 'confirmed', menu: ['Proefgerecht 12'] });
        await zet('recipe_steps', { gerecht_id: id[3], step_order: 1, tekst: 'Zelf ingevuld', duur_actief_min: 12 });
        [laden, acties, week] = await Promise.all([import('./topTienLaden'), import('@/app/gerechten/stappen/actions'), import('./gerechtStappen')]);
    }, 60_000);
    afterAll(async () => {
        if (!org) return;
        for (const t of ['winkel_orders', 'events', 'recipe_steps', 'winkel_artikelen', 'winkel_momenten', 'gerecht_components', 'components', 'gerechten']) await sb.from(t).delete().eq('organization_id', org);
        const { error } = await sb.from('organizations').delete().eq('id', org);
        if (error) console.warn('proefbedrijf bleef staan:', error.message);
    });

    it('tien gerechten op volgorde, winkel en opdrachten apart, en wat los is wordt genoemd', async () => {
        const s = await stand();
        expect(s.mist).toEqual([]);
        expect(s.gerechten.map((g) => g.naam)).toEqual(Array.from({ length: 10 }, (_, i) => `Proefgerecht ${i + 1}`));
        expect(s.gerechten[0].verkoop).toEqual({ winkel: 99, opdrachten: { keer: 1, personen: 40, onbekend: 0 } });
        expect(s.nietGekoppeld).toEqual({ artikelen: [{ naam: 'Los artikel', aantal: 7 }], menunamen: [{ naam: 'Onbekend gerecht', keer: 1 }], zonderMenu: 0 });
        expect(s.gerechten.map((g) => g.status)).toEqual(['voorstel', 'voorstel', 'heeft', 'geen', ...Array(6).fill('voorstel')]);
    });
    it('elk voorstel: alleen een tijd die er staat, en er is nog niets bewaard', async () => {
        for (const g of (await stand()).gerechten.filter((x) => x.status === 'voorstel')) {
            const uren = Number(g.naam.split(' ')[1]);
            expect(g.stappen.filter((x) => x.actiefMin !== null || x.passiefMin !== null).map((x) => [x.actiefMin, x.passiefMin])).toEqual([[null, uren * 60]]);
        }
        const { count } = await sb.from('recipe_steps').select('id', { count: 'exact', head: true }).eq('organization_id', org);
        expect(count).toBe(1);
    });
    it('bewaart pas na de tik, precies wat hij zag, en laat het gerecht zelf met rust', async () => {
        const gerecht = async () => (await sb.from('gerechten').select('*').eq('id', id[1]).single()).data;
        const voor = await gerecht(), v = (await stand()).gerechten[0], gezien = v.stappen.map((x) => x.tekst);
        const stappen = v.stappen.map((x) => ({ nr: x.nr, tekst: x.tekst, actiefMin: x.nr === 1 ? 25 : x.actiefMin, passiefMin: x.passiefMin, tempC: x.tempC }));
        expect(await acties.bewaarStappen({ gerechtId: id[1], gezien: ['iets anders'], stappen })).toHaveProperty('error');
        expect(await acties.bewaarStappen({ gerechtId: id[1], gezien, stappen: stappen.map((x) => ({ ...x, actiefMin: 0 })) })).toEqual({ error: 'Vul minuten in, of laat het leeg' });
        expect(await acties.bewaarStappen({ gerechtId: id[3], gezien, stappen })).toEqual({ error: 'Bij dit gerecht staan al stappen. Er is niets veranderd.' });
        const uit = await acties.bewaarStappen({ gerechtId: id[1], gezien, stappen });
        expect(uit).toEqual({ data: { stappen: v.stappen.length, zonderTijd: v.stappen.length - 2, let: null } });
        expect(await acties.bewaarStappen({ gerechtId: id[1], gezien, stappen })).toEqual({ error: 'Bij dit gerecht staan al stappen. Er is niets veranderd.' });

        const { data } = await sb.from('recipe_steps').select('*').eq('organization_id', org).eq('gerecht_id', id[1]).order('step_order');
        expect(data!.map((r) => r.tekst)).toEqual(gezien);
        expect(data!.map((r) => [r.duur_actief_min, r.duur_passief_min, r.duur_bron]).slice(0, 2)).toEqual([[25, null, 'handmatig'], [null, 60, 'geschat']]);
        expect(data!.every((r) => r.houdbaarheid_na_dagen === null && r.bron === 'tekst')).toBe(true);
        expect(data!.slice(1).every((r, i) => r.hangt_af_van_stap_id === null || r.hangt_af_van_stap_id === data![i].id)).toBe(true);
        expect(await gerecht()).toEqual(voor);
        expect((await week.laadGerechtStappen(sb, org, [id[1]])).get(id[1])!.map((x) => x.minuten).slice(0, 2)).toEqual([25, 60]);
        expect((await stand()).gerechten[0]).toMatchObject({ status: 'heeft', aantal: gezien.length, stappen: [] });
    });
    it('staan de stappen al bij de bouwstenen uit dit gerecht, dan komt de tekst er niet nog eens bij; een gekoppelde bouwsteen telt niet', async () => {
        const v = (await stand()).gerechten.find((g) => g.id === id[5])!;
        const eigen = await zet<{ id: number }>('components', { name: 'Proefdeel', type: 'prepared', base_quantity: 1, base_unit: 'kg', base_cost_cents: 0, uit_gerecht_id: id[5] }), gekoppeld = await zet<{ id: number }>('components', { name: 'Proefsaus', type: 'prepared', base_quantity: 1, base_unit: 'kg', base_cost_cents: 0 });
        await zet('gerecht_components', { gerecht_id: id[6], component_id: gekoppeld.id, quantity_used: 0.05, unit: 'l' });
        for (const component_id of [eigen.id, gekoppeld.id]) await zet('recipe_steps', { component_id, step_order: 1, tekst: 'Mengen' });
        const na = (await stand()).gerechten;
        expect(na.find((g) => g.id === id[5])).toMatchObject({ status: 'heeft', aantal: 1, stappen: [] });
        expect(na.find((g) => g.id === id[6])).toMatchObject({ status: 'voorstel', aantal: 0 });
        const { gerechtId, gezien, stappen } = { gerechtId: id[5], gezien: v.stappen.map((x) => x.tekst), stappen: v.stappen.map(({ nr, tekst, actiefMin, passiefMin, tempC }) => ({ nr, tekst, actiefMin, passiefMin, tempC })) };
        expect(await acties.bewaarStappen({ gerechtId, gezien, stappen })).toEqual({ error: 'Bij dit gerecht staan al stappen. Er is niets veranderd.' });
    });
    it('twee keer tegelijk bewaren geeft één keer de stappen, nooit nul en nooit dubbel', async () => {
        const v = (await stand()).gerechten.find((g) => g.id === id[7])!, stappen = v.stappen.map(({ nr, tekst, actiefMin, passiefMin, tempC }) => ({ nr, tekst, actiefMin, passiefMin, tempC }));
        await Promise.all(Array.from({ length: 5 }, () => acties.bewaarStappen({ gerechtId: id[7], gezien: v.stappen.map((x) => x.tekst), stappen })));
        const { data } = await sb.from('recipe_steps').select('tekst').eq('organization_id', org).eq('gerecht_id', id[7]).order('step_order');
        expect(data!.map((r) => r.tekst)).toEqual(v.stappen.map((x) => x.tekst));
    });
    it('een ander bedrijf kan er niet bij', async () => {
        const eigen = org, v = (await stand()).gerechten.find((g) => g.id === id[2])!;
        const { data } = await sb.from('organizations').select('id').eq('slug', 'e2e-hop-en-bites').single();
        try {
            org = data!.id;
            expect(await acties.bewaarStappen({ gerechtId: id[2], gezien: v.stappen.map((x) => x.tekst), stappen: v.stappen.map(({ nr, tekst, actiefMin, passiefMin, tempC }) => ({ nr, tekst, actiefMin, passiefMin, tempC })) })).toEqual({ error: 'Dit gerecht bestaat niet meer.' });
            expect((await stand(id[2])).gerechten.some((g) => g.id === id[2])).toBe(false);
        } finally { org = eigen; }
    });
});
