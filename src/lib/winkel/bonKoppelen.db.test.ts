/**
 * Een oude afhaalbestelling afsluiten met de bestaande kassabon, tegen een echte
 * database met verzonnen bestellingen. Alleen de lokale testdatabase (TESTDB_ENV).
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { alsGebruiker, alsServer, eis, lokaal, naastEnv } from '@/app/kantoor/levering.test-helper';
import { koppelKassabon, maakKassabonLos, zoekKassabonnen } from '@/app/verkoop/toonbank/afsluiten/actions';
import { laadAfTeSluiten } from '@/app/verkoop/toonbank/afsluiten/laden';
import { laadToonbank, laadWebshop } from '@/lib/btwAangifteBronnen';
import { ontvangBonnen } from '@/lib/toonbank/bonnen';
import { CONTRACT_HUIDIG, Melding } from '@/lib/toonbank/contract';
import { maakToonbankSupabaseStore } from '@/lib/toonbank/supabaseStore';

const sessie = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('@/lib/supabase-server', () => ({ createServerSupabase: async () => sessie.db }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));

type Pg = { connect(): Promise<void>; query(sql: string, args?: unknown[]): Promise<unknown>; end(): Promise<void> };
async function beheer(doe: (pg: Pg) => Promise<void>) {
    const { db_poort, url } = naastEnv('api.json');
    const adres = readFileSync(process.env.TESTDB_ENV!, 'utf8').match(/^NEXT_PUBLIC_SUPABASE_URL="?(.*?)"?$/m)?.[1];
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(url) || adres !== url) throw Error('Alleen lokale testdatabase');
    const { Client } = createRequire(join(process.cwd(), 'tools/testdb/package.json'))('pg') as { Client: new (o: object) => Pg };
    const pg = new Client({ host: '127.0.0.1', port: db_poort, user: 'postgres', password: 'postgres', database: 'postgres' });
    await pg.connect();
    try { await pg.query('select 1 from testdb.migraties limit 1'); await doe(pg); } finally { await pg.end(); }
}

type Uit = { uitkomst: string; [k: string]: unknown };
const dagen = (n: number) => new Date(Date.now() + n * 86_400_000);
const iso = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });

describe.skipIf(!lokaal)('Kassabon koppelen (testdatabase)', () => {
    const org = randomUUID(), baas = randomUUID(), hulp = randomUUID(), buiten = randomUUID(), mensen = [baas, hulp, buiten], buur = randomUUID();
    let sb: SupabaseClient, tablet: { apparaat_id: string; code: string }, verkoper: string, product: string, artikel: string, nr = 0;

    beforeAll(async () => {
        await beheer(async (pg) => {
            for (const id of mensen) await pg.query("insert into auth.users(id,aud,role,email) values ($1,'authenticated','authenticated',$2)", [id, id + '@koppel.test']);
        });
        sb = alsServer();
        eis(await sb.from('organizations').insert([org, buur].map((id) => ({ id, name: 'Proefwinkel', slug: 'koppel-' + id }))));
        eis(await sb.from('organization_members').insert([[org, baas, 'Admin'], [org, hulp, 'Medewerker'], [buur, buiten, 'Admin']]
            .map(([organization_id, user_id, role]) => ({ organization_id, user_id, role, status: 'active' }))));
        verkoper = eis<{ id: string }>(await sb.from('personeel').insert({ organization_id: org, naam: 'Proef Sanne', toonbank_rol: 'medewerker' }).select('id').single()).id;
        tablet = eis(await sb.rpc('toonbank_apparaat_nieuw', { p_org: org, p_naam: 'Winkelkassa', p_locatie: 'winkel', p_koppelcode_hash: 'a'.repeat(32) + ':' + 'b'.repeat(128) }));
        product = eis<{ id: string }>(await sb.from('winkel_producten').insert({
            organization_id: org, naam: 'Rode wijn', type: 'wijn', eenheid: 'stuk', btw_pct: 21, actief: true,
        }).select('id').single()).id;
        artikel = eis<{ id: string }>(await sb.from('winkel_artikelen').insert({
            organization_id: org, slug: 'pakket-' + randomUUID(), naam: 'Pakket', prijs_cents: 11750, btw_pct: 9,
        }).select('id').single()).id;
    });
    beforeEach(async () => { eis(await sb.rpc('winkel_muteer_voorraad', { p_org: org, p_product_id: product, p_type: 'telling', p_hoeveelheid: 5 })); });
    afterAll(async () => {
        await beheer(async (pg) => {
            await pg.query('begin');
            await pg.query('set local session_replication_role = replica');
            for (const t of ['winkel_bon_koppelingen', 'winkel_order_regel_componenten', 'winkel_order_regels', 'winkel_orders', 'winkel_artikelen', 'btw_kassa_uitsluitingen',
                'toonbank_bon_regels', 'toonbank_bonnen', 'toonbank_journaal', 'toonbank_apparaten', 'winkel_voorraad_mutaties', 'winkel_voorraad_versie', 'winkel_catalogus_versie',
                'winkel_producten', 'personeel', 'kitchen_stations', 'organization_members']) await pg.query('delete from public.' + t + ' where organization_id = any($1::uuid[])', [[org, buur]]);
            await pg.query('delete from public.organizations where id=any($1)', [[org, buur]]);
            await pg.query('delete from public.profiles where user_id=any($1)', [mensen]);
            await pg.query('delete from auth.users where id=any($1)', [mensen]);
            await pg.query('commit');
        });
    });

    async function maakOrder(cents = 11750, extra: object = {}, regel: object = {}, dag = iso(dagen(-9))) {
        const order = eis<{ id: number }>(await sb.from('winkel_orders').insert({
            organization_id: org, nummer: 'T-' + randomBytes(4).toString('hex'), sleutel: randomBytes(12).toString('hex'), token: randomBytes(16).toString('hex'), terug_url: '',
            status: 'betaald', leverwijze: 'afhalen', contact_naam: 'Proefklant', contact_email: '', subtotaal_cents: cents, leverkosten_cents: 0, totaal_cents: cents,
            btw_cents: { 9: 970 }, betaalwijze: 'bij_afhalen', betaalmethode: 'bij_afhalen', nu_te_betalen_cents: 0, rest_cents: cents, reservering_tot: new Date().toISOString(), bron: 'telefoon', ...extra,
        }).select('id').single()).id;
        const r = eis<{ id: number }>(await sb.from('winkel_order_regels').insert({
            organization_id: org, order_id: order, artikel_id: artikel, slug: 'op-maat', naam: 'Pakket', aantal: 1, eenheid: 'stuk', stuk_cents: cents, bedrag_cents: cents,
            btw_pct: 9, btw_cents: { 9: 970 }, alcohol: true, afhaalmoment_tekst: 'Afhalen', klaar_op: dag, ...regel,
        }).select('id').single()).id;
        eis(await sb.from('winkel_order_regels').update({ klaar_op: dag }).eq('id', r));
        eis(await sb.from('winkel_order_regel_componenten').insert({ organization_id: org, order_regel_id: r, product_id: product, slot_type: 'wijn', naam: 'Wijn', hoeveelheid: 2 }));
        return order;
    }
    /** Zoals het in de winkel ging: los bedrag aangeslagen, zonder de bestelling erbij. */
    async function maakBon(bedragen = [11750], moment = dagen(-9), terugVan?: string) {
        const id = randomUUID(), min = terugVan ? -1 : 1, totaal = min * bedragen.reduce((a, b) => a + b, 0);
        nr++;
        const { uitkomst } = await ontvangBonnen(maakToonbankSupabaseStore(sb), { orgId: org, apparaatId: tablet.apparaat_id, contract: CONTRACT_HUIDIG, verouderd: false }, { meldingen: [Melding.parse({
            gebeurtenis_id: id, volgnummer: nr, moment: moment.toISOString(), medewerker_id: verkoper, soort: terugVan ? 'tegenbon' : 'bon', bon_id: id, status: 'afgerond', kanaal: 'winkel',
            bonnummer: tablet.code + '-' + String(nr).padStart(6, '0'), bon_volgnummer: nr, catalogus_versie: 1, leeftijd: null, ...(terugVan && { verwijst_naar_bon_id: terugVan, reden: 'Teruggebracht' }),
            regels: [...bedragen.map((c, i) => ({ regelnr: i + 1, soort: 'verkoop', artikel_id: null, naam: 'Vlees', aantal: min, stuk_cents: c, bedrag_cents: min * c, korting_cents: 0, alcohol: false,
                prijs_bron: 'open_prijs', open_prijs_groep: 'vlees', btw: [{ pct: 9, incl_cents: min * c }], onderdelen: [], ...(terugVan && { verwijst_naar_regelnr: i + 1, goederen_terug: false }) })),
            { regelnr: bedragen.length + 1, soort: 'betaling', bedrag_cents: totaal, betaalmethode: 'pin', betaal_bevestiging: 'handmatig' }], totaal_cents: totaal, afronding_cents: 0,
        })] });
        expect(uitkomst).toMatchObject({ body: { resultaten: [{ journaal: 'nieuw' }] } });
        expect(eis(await sb.from('toonbank_bonnen').select('id').eq('id', id))).toHaveLength(1);
        return id;
    }
    const koppel = (db: SupabaseClient, order: number, bon: string) => db.rpc('winkel_bon_koppelen', { p_org: org, p_order_id: order, p_bon_id: bon });
    const los = (db: SupabaseClient, order: number) => db.rpc('winkel_bon_ontkoppelen', { p_org: org, p_order_id: order });
    const kandidaten = async (order: number, zoek: string | null = null) =>
        eis<{ bon_id: string; zelfde: boolean }[]>(await alsGebruiker(baas).rpc('winkel_bon_kandidaten', { p_org: org, p_order_id: order, p_zoek: zoek }));
    /** Omzet en btw precies zoals de aangifte en de jaaromzet ze lezen. */
    async function omzet() {
        const [w, t] = await Promise.all([laadWebshop, laadToonbank].map((f) => f(sb, org, iso(dagen(-60)), iso(dagen(1)))));
        expect([w!.fout, t!.fout]).toEqual([null, null]);
        const alle = [...w!.regels, ...t!.regels];
        return { omzet: Math.round(alle.reduce((s, r) => s + r.omzet * 100, 0)), btw: Math.round(alle.reduce((s, r) => s + r.btw * 100, 0)) };
    }
    const stand = async (order: number) => ({
        order: eis<Record<string, unknown>>(await sb.from('winkel_orders').select('rest_cents, betaalmethode, rest_betaald_at, rest_betaalmethode, rest_bon_id, totaal_cents').eq('id', order).single()),
        regels: eis(await sb.from('winkel_order_regels').select('opgehaald_at, opgehaald_door, opgehaald_bron, klaargezet_at, leeftijd_vastgesteld_at').eq('order_id', order)),
        mutaties: eis(await sb.from('winkel_voorraad_mutaties').select('id').eq('order_id', order)),
        voorraad: eis<{ voorraad: number }>(await sb.from('winkel_producten').select('voorraad').eq('id', product).single()).voorraad,
    });

    it('koppelen laat omzet, btw en voorraad gelijk; de knop Pin telt dezelfde verkoop dubbel', async () => {
        const order = await maakOrder(), bon = await maakBon(), voor = await omzet();
        expect(eis<Uit>(await koppel(alsGebruiker(baas), order, bon))).toMatchObject({ uitkomst: 'gekoppeld', bedrag_cents: 11750, na_te_tellen: ['Rode wijn'] });
        expect(await omzet()).toEqual(voor);
        const na = await stand(order);
        expect(na).toMatchObject({ order: { rest_cents: 0, betaalmethode: 'buiten_kassa', rest_betaald_at: null, totaal_cents: 11750 }, mutaties: [], voorraad: 5,
            regels: [{ opgehaald_door: baas, opgehaald_bron: 'ba', leeftijd_vastgesteld_at: null }] });
        expect(iso(new Date((na.regels as { opgehaald_at: string }[])[0].opgehaald_at))).toBe(iso(dagen(-9)));

        const tweede = await maakOrder();
        eis(await alsGebruiker(baas).rpc('winkel_order_ophalen', { p_org: org, p_order_id: tweede, p_rest_methode: 'pin', p_leeftijd: 'vastgesteld' }));
        const dubbel = await omzet();
        expect(dubbel.omzet + dubbel.btw).toBe(voor.omzet + voor.btw + 11750);
    });

    it('dubbel tikken en een weggevallen antwoord geven één koppeling', async () => {
        const order = await maakOrder(), bon = await maakBon();
        const wankel = alsGebruiker(baas, async (adres, opties) => { const r = await fetch(adres, opties); await r.text(); throw new TypeError('Antwoord kwijt'); });
        expect((await koppel(wankel, order, bon)).error).toBeTruthy();
        const eerste = await stand(order), lid = alsGebruiker(baas);
        for (const r of await Promise.all([koppel(lid, order, bon), koppel(lid, order, bon)])) expect(eis<Uit>(r)).toMatchObject({ uitkomst: 'al_gekoppeld', zelfde_bon: true });
        expect(await stand(order)).toEqual(eerste);
        expect(eis(await sb.from('winkel_bon_koppelingen').select('id').eq('order_id', order))).toHaveLength(1);
    });

    it('twee gelijke bestellingen tegelijk op één bon: er past er maar één op', async () => {
        const a = await maakOrder(), b = await maakOrder(), bon = await maakBon(), lid = alsGebruiker(baas);
        const uit = (await Promise.all([koppel(lid, a, bon), koppel(lid, b, bon)])).map((r) => eis<Uit>(r).uitkomst);
        expect(uit.sort()).toEqual(['bon_te_klein', 'gekoppeld']);
        const samen = await maakBon([11750, 11750]);
        const nogOpen = (await stand(a)).order.rest_cents ? a : b;
        expect(eis<Uit>(await koppel(lid, nogOpen, samen)).uitkomst).toBe('gekoppeld');
        expect(eis<Uit>(await koppel(lid, await maakOrder(), samen)).uitkomst).toBe('gekoppeld');
        expect(eis<Uit>(await koppel(lid, await maakOrder(), samen)).uitkomst).toBe('bon_te_klein');
    });

    it('biedt alleen bonnen aan die passen, hetzelfde bedrag eerst, en kiest niets zelf', async () => {
        const cents = 8310, order = await maakOrder(cents);
        const groot = await maakBon([20000]), gelijk = await maakBon([cents, 500], dagen(-8)), klein = await maakBon([500]), oud = await maakBon([cents], dagen(-40));
        const terug = await maakBon([cents]); await maakBon([cents], dagen(-8), terug);
        const lijst = await kandidaten(order), ids = lijst.map((k) => k.bon_id);
        expect(lijst[0]).toMatchObject({ bon_id: gelijk, zelfde: true });
        expect(ids).toContain(groot);
        for (const weg of [klein, oud, terug]) expect(ids).not.toContain(weg);
        const nummer = eis<{ bonnummer: string }>(await sb.from('toonbank_bonnen').select('bonnummer').eq('id', oud).single()).bonnummer;
        expect((await kandidaten(order, nummer)).map((k) => k.bon_id)).toEqual([oud]);
        expect((await stand(order)).order.rest_cents).toBe(cents);
        expect(eis<Uit>(await koppel(alsGebruiker(baas), order, terug)).uitkomst).toBe('bon_te_klein');
    });

    it('weigert wat niet kan en verandert dan niets', async () => {
        const lid = alsGebruiker(baas), bon = await maakBon([60000]);
        const gevallen: [string, number][] = [
            ['prijs_volgt', await maakOrder(4000, {}, { prijs_volgt: true })],
            ['deels_betaald', await maakOrder(4000, { betaalwijze: 'reservering', nu_te_betalen_cents: 250, rest_cents: 3750, betaald_cents: 250, betaald_at: dagen(-12).toISOString() })],
            ['nog_niet_geweest', await maakOrder(4000, {}, {}, iso(dagen(3)))],
            ['kan_niet', await maakOrder(4000, { status: 'geannuleerd' })],
            ['niets_open', await maakOrder(4000, { rest_cents: 0, betaalmethode: 'buiten_kassa' })],
        ];
        for (const [uitkomst, order] of gevallen) {
            const voor = await stand(order);
            expect(eis<Uit>(await koppel(lid, order, bon)), uitkomst).toMatchObject({ uitkomst });
            expect(await stand(order)).toEqual(voor);
        }
        const order = await maakOrder(4000);
        expect(eis<Uit>(await koppel(lid, order, randomUUID())).uitkomst).toBe('bon_onbekend');
        const test = await maakBon([4000], dagen(-20));
        eis(await sb.from('btw_kassa_uitsluitingen').insert({ organization_id: org, datum: iso(dagen(-20)) }));
        expect(eis<Uit>(await koppel(lid, order, test)).uitkomst).toBe('dag_telt_niet');
    });

    it('alleen de eigen beheerder, ook rechtstreeks op de tabel', async () => {
        const order = await maakOrder(), bon = await maakBon(), voor = await stand(order);
        for (const id of [hulp, buiten]) {
            const db = alsGebruiker(id);
            expect((await koppel(db, order, bon)).error?.code).toBe('42501');
            expect((await los(db, order)).error?.code).toBe('42501');
            expect((await db.rpc('winkel_bon_kandidaten', { p_org: org, p_order_id: order })).error?.code).toBe('42501');
        }
        expect(eis<Uit>(await alsGebruiker(buiten).rpc('winkel_bon_koppelen', { p_org: buur, p_order_id: order, p_bon_id: bon })).uitkomst).toBe('onbekend');
        expect((await alsGebruiker(baas).from('winkel_bon_koppelingen').insert({ organization_id: org, order_id: order, bon_id: bon, bedrag_cents: 1 })).error?.code).toBe('42501');
        expect(await stand(order)).toEqual(voor);
        eis(await koppel(alsGebruiker(baas), order, bon));
        expect(eis(await alsGebruiker(buiten).from('winkel_bon_koppelingen').select('id'))).toEqual([]);
    });

    it('losmaken zet de bestelling precies terug en maakt de bon weer vrij', async () => {
        const order = await maakOrder(), bon = await maakBon(), lid = alsGebruiker(baas), voor = await stand(order), geld = await omzet();
        eis(await koppel(lid, order, bon));
        expect(eis<Uit>(await los(lid, order)).uitkomst).toBe('ontkoppeld');
        expect(await stand(order)).toEqual(voor);
        expect(await omzet()).toEqual(geld);
        expect(eis<Uit>(await los(lid, order)).uitkomst).toBe('niet_gekoppeld');
        expect(eis<Uit>(await koppel(lid, order, bon)).uitkomst).toBe('gekoppeld');
        eis(await sb.from('winkel_orders').update({ rest_cents: 100 }).eq('id', order));
        expect(eis<Uit>(await los(lid, order)).uitkomst).toBe('gewijzigd');
    });

    it('het scherm: oud en open staat in de lijst, na koppelen is het weg, na losmaken weer terug', async () => {
        const login = (id: string) => { const db = alsGebruiker(id); Object.assign(db.auth, { getUser: async () => ({ data: { user: { id } } }) }); sessie.db = db; return db; };
        const order = await maakOrder(6120, {}, {}, iso(dagen(-30))), toekomst = await maakOrder(6120, {}, {}, iso(dagen(3))), bon = await maakBon([6120], dagen(-30));
        const lees = async () => { const r = await laadAfTeSluiten(login(baas), org, iso(new Date())); return { open: r.open!.find((o) => o.id === order), gekoppeld: r.gekoppeld!.find((o) => o.id === order), ids: r.open!.map((o) => o.id) }; };
        const voor = await lees();
        expect(voor).toMatchObject({ open: { stand: 'koppelen', openCents: 6120, dag: iso(dagen(-30)) }, gekoppeld: undefined });
        expect(voor.ids).not.toContain(toekomst);
        expect(await zoekKassabonnen({ order, zoek: '' })).toMatchObject({ data: [{ bon_id: bon, zelfde: true }] });

        login(hulp);
        for (const r of [await zoekKassabonnen({ order }), await koppelKassabon({ order, bon }), await maakKassabonLos({ order })]) expect(r).toEqual({ error: expect.stringContaining('beheerder') });
        login(baas);
        expect(await koppelKassabon({ order, bon })).toMatchObject({ data: expect.stringContaining('Tel nog na: Rode wijn') });
        expect(await lees()).toMatchObject({ open: undefined, gekoppeld: { cents: 6120, bon: { dag: iso(dagen(-30)), natellen: ['Rode wijn'] } } });
        expect(await maakKassabonLos({ order })).toHaveProperty('data');
        expect(await lees()).toMatchObject({ open: { stand: 'koppelen' }, gekoppeld: undefined });
    });
});
