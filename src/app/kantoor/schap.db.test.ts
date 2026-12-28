/**
 * De hele lijn: van een verzonnen factuurmail tot klaarstaan op de kassa en de site, met één ja. Door de echte lezer, knoppen,
 * databasefuncties, kassacatalogus en sitecatalogus heen. Alleen de mail, het antwoord van de lezer en de bestandsopslag zijn nagemaakt.
 *
 *   TESTDB_ENV=tools/testdb/.api/ba.env npx vitest run src/app/kantoor/schap.db.test.ts
 *
 * Zonder TESTDB_ENV, of met een adres dat niet op deze computer staat, slaat hij zichzelf over. Hij deelt de schakelaar met
 * levering.db, schapServer.db en schapStukken.db: draai ze na elkaar. Eigen bedrijf en eigen mensen, en na afloop is alles weg.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { maakLeveringenAf } from '@/lib/kantoor/dossier/boeken';
import { draaiLevering } from '@/lib/kantoor/dossier/levering';
import { kiesFoto } from '@/lib/kantoor/fotostraat/opslag';
import { haalCatalogus, maakVoorbeeldToken } from '@/lib/winkel/catalogus';
import { controlecijfer } from '@/lib/winkel/ean';
import { alsGebruiker, alsServer, eis, factuur, factuurmail, lokaal, naastEnv, type Regel } from './levering.test-helper';

const { deur } = vi.hoisted(() => ({ deur: { server: null as unknown, eigen: null as unknown, wie: '', opslag: null as unknown, na: [] as Promise<unknown>[] } }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
/* Wat na het antwoord gebeurt, begint hier meteen; naLoop() wacht erop. */
vi.mock('next/server', () => ({ after: (doe: () => Promise<unknown>) => { deur.na.push(doe()); } }));
vi.mock('@/lib/supabase-server', () => ({
    createServiceSupabase: () => deur.server,
    createServerSupabase: async () => {
        const sb = deur.eigen as SupabaseClient;
        return { auth: { getUser: async () => ({ data: { user: { id: deur.wie } } }) }, from: (t: string) => sb.from(t), rpc: (f: string, p: object) => sb.rpc(f, p), storage: deur.opslag };
    },
}));
const besluiten = await import('./besluiten/actions');
const uitpakken = await import('@/app/m/uitpakken/actions');
const { laadLijst } = await import('./besluiten/laad');

type Rij = Record<string, unknown>;
type Sql = (tekst: string, waarden?: unknown[]) => Promise<Rij[]>;
/** Als beheerder van de testdatabase: mensen aanmaken, en opruimen. Met de gewone verbinding laat een geboekte levering zich niet wissen. */
async function alsBeheerder<T>(doe: (sql: Sql) => Promise<T>): Promise<T> {
    const pg = createRequire(join(process.cwd(), 'tools/testdb/package.json'))('pg') as { Client: new (o: object) => { connect(): Promise<void>; query(t: string, w?: unknown[]): Promise<{ rows: Rij[] }>; end(): Promise<void> } };
    const c = new pg.Client({ host: '127.0.0.1', port: naastEnv('api.json').db_poort, user: 'postgres', password: 'postgres', database: 'postgres' });
    await c.connect();
    try { return await doe(async (t, w) => (await c.query(t, w)).rows); } finally { await c.end(); }
}

/** De leiding naar de database. Elke schrijfstap en elke databasefunctie telt; op één ervan kan een storing. weg: vanaf daar doet niets het meer, ook lezen niet. */
const leiding = { stap: 0, wat: [] as string[], storing: null as { op: number; hoe: 'voor' | 'na' | 'weg' } | null };
const haal: typeof fetch = async (adres, init) => {
    const s = leiding.storing;
    if (['GET', 'HEAD'].includes(init?.method ?? 'GET')) {
        /* Een antwoord met een fout, want een weggevallen verbinding probeert de databasebibliotheek bij lezen zelf seconden lang opnieuw. */
        return s?.hoe === 'weg' && leiding.stap >= s.op ? new Response('{"message":"verbinding weg"}', { status: 500 }) : fetch(adres, init);
    }
    const nr = ++leiding.stap;
    leiding.wat.push(`${init?.method} ${new URL(String(adres)).pathname.replace('/rest/v1/', '')}`);
    if (!s || (s.hoe === 'weg' ? nr < s.op : nr !== s.op)) return fetch(adres, init);
    if (s.hoe === 'na') await fetch(adres, init);
    throw new TypeError('verbinding weg');
};

/** STOND: zoveel stond er al van elk bier dat de winkel kent. */
const STATIEGELD = 15, STOND = 5;
const FOTO = `data:image/jpeg;base64,${Buffer.from('proeffoto').toString('base64')}`;

describe.skipIf(!lokaal)('van factuurmail tot kassa en site (testdatabase)', () => {
    const merk = `Q${randomBytes(3).toString('hex')}`, slug = `proeflijn-${merk.toLowerCase()}`, kvk = String(10_000_000 + Math.floor(Math.random() * 89_999_999));
    const [baas, medewerker, teller, buurman] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()], mensen = [baas, medewerker, teller, buurman];
    const bestanden = new Map<string, Buffer>();
    let sb: SupabaseClient, org = '', buurorg = '', wand = '', leverancier = 0, volgnr = 0, ean = Math.floor(Math.random() * 1e9);

    const zetStand = async (modus: 'echt' | 'schaduw') => eis(await sb.from('kantoor_kettingsoorten').update({ modus }).eq('soort', 'levering').select());
    const zet = async <T = { id: string }>(tabel: string, rij: object) => eis<T>(await sb.from(tabel).insert({ organization_id: org, ...rij }).select('*').single());
    const als = (wie: string) => { deur.wie = wie; deur.eigen = alsGebruiker(wie, haal); };
    const naLoop = async () => { while (deur.na.length) await deur.na.shift(); };
    /** Een verzonnen barcode die klopt, elke keer een andere. */
    const code = () => { const c = `29${String(++ean).padStart(10, '0')}`; return `${c}${controlecijfer(c)}`; };
    /** Het logboek van de voorraad. Een nieuw product begint op nul. */
    const mutaties = async (id: string) => eis<Rij[]>(await sb.from('winkel_voorraad_mutaties').select('type, hoeveelheid').eq('organization_id', org).eq('winkel_product_id', id).order('created_at').order('type', { ascending: false })).map((m) => [m.type, Number(m.hoeveelheid)]);
    const product = async (id: string) => eis<Rij>(await sb.from('winkel_producten').select('*').eq('id', id).single());

    /** Een bier zoals het al in de winkel staat: op de kassa, met prijs, statiegeld en een plek. */
    async function bier(naam: string, prijs: number, inkoop: number): Promise<string> {
        const adres = `${naam}-${slug}`.toLowerCase();
        const { id } = await zet('winkel_producten', { naam: `${naam} blik 33cl`, type: 'bier', eenheid: 'stuk', winkelprijs_incl_cents: prijs, inkoop_excl_cents: inkoop, btw_pct: 21, actief: true, alcohol: true, alcohol_pct: 6, statiegeld_cents: STATIEGELD, slug: adres, pagina_status: 'concept',
            kenmerken: { brouwerij: 'Proefbrouwerij', stijl: 'Blond', verpakking: { soort: 'blik', cl: 33 }, proefkaart: null } });
        const artikel = await zet('winkel_artikelen', { slug: adres, naam: `${naam} blik 33cl`, eenheid: 'per stuk', prijs_cents: prijs, btw_pct: 21, alcohol: true, actief: true, publiek: false, kanalen: ['toonbank'], verkoop_per: 'stuk' });
        await zet('winkel_artikel_slots', { artikel_id: artikel.id, volgorde: 1, slot_type: 'bier', naam, hoeveelheid: 1, eenheid: 'stuk', per: 'stuk', standaard_product_id: id });
        await zet('winkel_plaatsingen', { product_id: id, locatie_id: wand, rol: 'verkoop' });
        eis(await sb.rpc('winkel_muteer_voorraad', { p_org: org, p_product_id: id, p_type: 'telling', p_hoeveelheid: STOND }));
        return id;
    }

    /** Wat de kassa ophaalt over één naam. Elk artikel dat zo heet, met zijn barcodes. */
    async function kassa(naam: string) {
        const c = eis<{ artikelen: Rij[]; producten: Rij[]; codes: Rij[] }>(await sb.rpc('toonbank_catalogus', { p_org: org }));
        return c.artikelen.filter((a) => String(a.naam).startsWith(naam)).map((a) => ({
            prijs: a.prijs_cents as number, btw: a.btw_pct, statiegeld: c.producten.find((p) => p.product_id === (a.onderdelen as Rij[])[0].product_id)?.statiegeld_cents,
            actief: a.actief, alcohol: a.alcohol, foto: Boolean(a.foto ?? a.foto_url_ruw), codes: c.codes.filter((x) => x.artikel_id === a.artikel_id).map((x) => x.code),
        }));
    }
    const site = async (token: string | null) => { const r = await haalCatalogus(slug, token, sb); if (r.status !== 200) throw new Error('geen catalogus'); return r.body.producten; };

    interface Levering { ketenId: string; dossierId: string; invoerId: string; regels: { id: string; bron_naam: string; winkel_product_id: string | null }[] }
    /** Mail, lezen, eventueel de leverancier kiezen, en klaarzetten om te tellen. */
    async function binnen(regels: Regel[], o: { kies?: number } = {}): Promise<Levering> {
        als(baas);
        const nummer = `${merk}-${++volgnr}`, van = `${o.kies ? 'nieuw' : 'factuur'}@${merk.toLowerCase()}.test`;
        const hulp = await factuurmail(sb, { org, eigenaar: baas, van, nummer }, factuur(nummer, o.kies ? '12345678' : kvk, regels));
        expect((await draaiLevering(sb, hulp)).fouten).toEqual([]);
        const keten = (eis<{ id: string; plan: { stap: string; dossier_id: string; natelling: object } }[]>(await sb.from('kantoor_ketens').select('id, plan').eq('organization_id', org).eq('soort', 'levering').eq('bron_type', 'kantoor_post').order('created_at', { ascending: false }).limit(1)))[0];
        expect(keten.plan).toMatchObject({ stap: 'geplaatst', natelling: { sluit: true } });
        const dossierId = keten.plan.dossier_id;
        if (o.kies) {
            expect(await besluiten.zetKlaar({ ketenId: keten.id })).toEqual({ fout: 'Beantwoord eerst de vraag bij deze factuur.' });
            expect(await besluiten.kiesLeverancier({ dossierId, leverancierId: o.kies })).toEqual({ ok: 'Leverancier bewaard.' });
        }
        expect(await besluiten.zetKlaar({ ketenId: keten.id })).toEqual({ ok: 'Staat klaar bij Uitpakken.' });
        const invoerId = eis<{ id: string }>(await sb.from('voorraad_invoer').select('id').eq('dossier_id', dossierId).eq('status', 'concept').single()).id;
        return { ketenId: keten.id, dossierId, invoerId, regels: eis(await sb.from('voorraad_invoer_regels').select('id, bron_naam, winkel_product_id').eq('invoer_id', invoerId).order('volgorde')) };
    }
    const koppel = async (l: Levering, i: number, productId: string) => expect(await uitpakken.koppelProduct({ invoerId: l.invoerId, regelId: l.regels[i].id, productId, perEenheid: 24 })).toHaveProperty('data');
    const nieuw = async (l: Levering, i: number, naam: string, alcoholPct?: number) => expect(await uitpakken.nieuwProduct({ invoerId: l.invoerId, regelId: l.regels[i].id, naam, type: 'bier', perEenheid: 24, alcoholPct })).toEqual({ data: { stuks: 24 } });
    const tel = async (l: Levering, i: number, goed: number, kapot = 0) => expect(await uitpakken.tikAf({ invoerId: l.invoerId, regelId: l.regels[i].id, dozen: 0, inhoud: 24, los: goed + kapot, kapot, ...(kapot ? { foto: FOTO } : {}) })).toHaveProperty('data');
    const klaarMetTellen = async (l: Levering) => { const u = await uitpakken.geteld({ invoerId: l.invoerId }); await naLoop(); return u; };
    const kaart = async (l: Levering) => (await laadLijst(sb, org)).schap!.find((x) => x.invoerId === l.invoerId);
    const verschil = async (l: Levering) => (await laadLijst(sb, org)).besluiten.find((d) => d.dossierId === l.dossierId);
    const ineens = async (l: Levering) => (await verschil(l))!.ineens.map((x) => ({ id: x.besluitId, versie: x.versie }));

    /** Alles over het bier is ingevuld en door de eigenaar goedgekeurd. Dat gebeurt buiten de levering om. */
    const vak = (waarde: unknown) => ({ status: 'klaar', waarde, door: 'jij' });
    const paspoort = (product_id: string) => zet('product_paspoort', { product_id, vakjes: { land: vak('NL'), brouwerij: vak('Proefbrouwerij'), stijl: vak('Tripel'), smaakprofiel: vak({ bitter: 2, fruitig: 3, zuur: 0, geroosterd: 0, zoet: 3, kruidig: 1 }), smaaktekst: vak('Zacht en vol.'), combinatie: vak({ tekst: 'Lekker bij de proefworst' }), inhoud_cl: vak(33) } });
    /** Een foto uit de fotostraat waar de eigenaar nog niets over zei. */
    async function fotoconcept(productId: string): Promise<string> {
        const map = `${org}/shoot/2027-01-10/${productId}`, na = `${map}/na.jpg`;
        bestanden.set(`kantoor-concepten/${na}`, await sharp({ create: { width: 1000, height: 1250, channels: 3, background: '#553311' } }).jpeg().toBuffer());
        return (await zet('kantoor_concepten', { levering_sleutel: `shoot:${org}:2027-01-10`, soort: 'foto', product_sleutel: `${productId}:f`, titel: 'Foto', status: 'concept', bestand_pad: na,
            inhoud: { product: { id: productId, naam: 'Proef' }, maat: { b: 1000, h: 1250 }, keuze: null, paden: { origineel: `${map}/voor.jpg`, na, voorKlein: `${map}/voor-klein.jpg`, naKlein: `${map}/na-klein.jpg` } } })).id;
    }

    /** De winkel zoals hij erbij staat: alles waar een levering aan kan komen. */
    const winkel = async () => Object.fromEntries(await Promise.all(['winkel_producten', 'winkel_artikelen', 'winkel_artikel_slots', 'winkel_plaatsingen', 'winkel_voorraad_mutaties', 'kantoor_concepten']
        .map(async (t) => [t, eis<Rij[]>(await sb.from(t).select('*').eq('organization_id', org).order('id'))])));

    beforeAll(async () => {
        const opslag = { from: (bak: string) => ({
            download: async (pad: string) => { const b = bestanden.get(`${bak}/${pad}`); return b ? { data: new Blob([new Uint8Array(b)]), error: null } : { data: null, error: { message: 'weg' } }; },
            upload: async (pad: string, data: Buffer) => { bestanden.set(`${bak}/${pad}`, data); return { data: {}, error: null }; },
            createSignedUrls: async (paden: string[]) => ({ data: paden.map((path) => ({ path, signedUrl: `https://opslag.test/${path}` })), error: null }),
        }) };
        const kaal = alsServer(haal);
        sb = new Proxy(kaal, { get: (c, k) => { if (k === 'storage') return opslag; const w = Reflect.get(c, k); return typeof w === 'function' ? w.bind(c) : w; } });
        deur.server = sb; deur.opslag = opslag;
        org = eis<{ id: string }>(await sb.from('organizations').insert({ name: 'Proeflijn', slug }).select('id').single()).id;
        buurorg = eis<{ id: string }>(await sb.from('organizations').insert({ name: 'Proefbuur', slug: `${slug}-buur` }).select('id').single()).id;
        await alsBeheerder(async (sql) => { for (const [i, id] of mensen.entries()) await sql('INSERT INTO auth.users (id, aud, role, email) VALUES ($1, $2, $2, $3)', [id, 'authenticated', `${slug}-${i}@proef.test`]); });
        await zet('organization_members', { user_id: baas, role: 'Admin', status: 'active' });
        await zet('organization_members', { user_id: medewerker, role: 'Medewerker', status: 'active' });
        await zet('organization_members', { organization_id: buurorg, user_id: buurman, role: 'Admin', status: 'active' });
        /* De teller is geen lid: hij nam een uitnodiging aan om alleen te tellen. */
        eis(await sb.rpc('kantoor_teller_erbij', { p_org: org, p_user: teller, p_door: baas, p_sinds: new Date().toISOString() }));
        const ruimte = await zet('opslag_locaties', { code: 'WINKEL', naam: 'Winkel', soort: 'ruimte' });
        wand = (await zet('opslag_locaties', { code: 'BIER', naam: 'Speciaalbier', soort: 'afdeling', parent_id: ruimte.id })).id;
        als(baas);
        /* Bij deze staat het KvK-nummer al, dus die herkent het kantoor zelf. Dat nummer mag alleen de eigenaar invullen. */
        eis(await (deur.eigen as SupabaseClient).from('leveranciers').insert({ organization_id: org, naam: `Vaste handel ${merk}`, kvk, type: 'inkoop' }).select());
        leverancier = (await zet<{ id: number }>('leveranciers', { naam: `Onbekende handel ${merk}`, type: 'inkoop' })).id;
        for (const wie of ['factuur', 'nieuw']) await zet('kantoor_afzenders', { afzender: `${wie}@${merk.toLowerCase()}.test`, ketting: 'drank' });
        await zetStand('echt');
    }, 60_000);

    afterAll(async () => {
        leiding.storing = null;
        vi.unstubAllEnvs(); vi.restoreAllMocks();
        if (!sb) return;
        /* Eerst de schakelaar terug: die delen alle proeven. */
        await zetStand('schaduw');
        const eigen = [org, buurorg].filter(Boolean);
        /* Alleen de rijen van de twee bedrijven en vier mensen van deze proef. */
        const over = await alsBeheerder(async (sql) => {
            const tabellen = (await sql("SELECT c.oid::regclass::text AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r'")).map((r) => String(r.t));
            const metOrg = new Set((await sql("SELECT attrelid::regclass::text AS t FROM pg_attribute WHERE attname = 'organization_id' AND NOT attisdropped")).map((r) => String(r.t)));
            await sql('BEGIN');
            await sql('SET LOCAL session_replication_role = replica');
            for (const t of tabellen.filter((x) => metOrg.has(x))) await sql(`DELETE FROM ${t} WHERE organization_id::text = ANY ($1::text[])`, [eigen]);
            await sql('DELETE FROM organizations WHERE id = ANY ($1::uuid[])', [eigen]);
            await sql('DELETE FROM profiles WHERE user_id = ANY ($1::uuid[])', [mensen]);
            await sql('DELETE FROM auth.users WHERE id = ANY ($1::uuid[])', [mensen]);
            await sql('COMMIT');
            const uit: string[] = [];
            for (const t of [...tabellen, 'auth.users']) if (Number((await sql(`SELECT count(*) AS n FROM ${t} x WHERE x::text LIKE ANY ($1::text[])`, [[...eigen, ...mensen, merk, merk.toLowerCase()].map((x) => `%${x}%`)]))[0].n)) uit.push(t);
            return uit;
        });
        expect(over).toEqual([]);
    }, 60_000);

    /* ---------- Eén levering, één ja ---------- */

    const [A, B, C, D] = ['Blond', 'Dubbel', 'Tripel', 'Quadrupel'].map((n) => `${merk}${n}`);
    const id: Record<string, string> = {}, codes: Record<string, string> = {};
    let l: Levering, prijzen: number[] = [];

    it('van factuur tot geteld: de leverancier is door de eigenaar gekozen, de teller telt en kan verder niets', async () => {
        /* Bekend en even duur; bekend en duurder ingekocht; nieuw; bekend met te weinig in de doos. */
        id[A] = await bier(A, 300, 100); id[B] = await bier(B, 300, 150); id[D] = await bier(D, 350, 125);
        l = await binnen([{ oms: `${A} 24x33cl`, aantal: 1, prijs: 2400 }, { oms: `${B} 24x33cl`, aantal: 1, prijs: 4800 }, { oms: `${C} 24x33cl`, aantal: 1, prijs: 3600 }, { oms: `${D} 24x33cl`, aantal: 2, prijs: 3000 },
            { oms: `${C} statiegeld blik`, aantal: 24, prijs: STATIEGELD, statiegeld: true }], { kies: leverancier });
        expect(l.regels.map((r) => r.bron_naam)).toEqual([A, B, C, D].map((n) => `${n} 24x33cl`));
        for (const [i, n] of [[0, A], [1, B], [3, D]] as const) await koppel(l, i, id[n]);
        await nieuw(l, 2, `${C} blik 33cl`, 8);

        als(teller);
        for (const i of [0, 1, 2]) await tel(l, i, 24);
        expect(await uitpakken.geteld({ invoerId: l.invoerId })).toEqual({ error: 'Nog niet alles is geteld.' });
        await tel(l, 3, 46);
        codes[C] = code();
        expect(await uitpakken.scan({ invoerId: l.invoerId, code: codes[C] })).toMatchObject({ data: { soort: 'onbekend' } });
        expect(await uitpakken.koppel({ invoerId: l.invoerId, regelId: l.regels[2].id, code: codes[C] })).toEqual({ error: 'Alleen de eigenaar koppelt een barcode.' });
        expect(await uitpakken.koppelProduct({ invoerId: l.invoerId, regelId: l.regels[0].id, productId: id[B], perEenheid: 24 })).toEqual({ error: 'Alleen de eigenaar koppelt een product.' });
        expect(await uitpakken.nieuwProduct({ invoerId: l.invoerId, regelId: l.regels[0].id, naam: 'x', type: 'bier', perEenheid: 24 })).toEqual({ error: 'Alleen de eigenaar zegt dat iets nieuw is.' });
        expect(await klaarMetTellen(l)).toEqual({ data: { verschillen: 1, geboekt: false, zin: '' } });

        /* De eigenaar scant de nieuwe, en telt de laatste na: er was er ook nog één kapot. */
        als(baas);
        expect(await uitpakken.scan({ invoerId: l.invoerId, code: codes[C] })).toMatchObject({ data: { soort: 'koppel' } });
        expect(await uitpakken.koppel({ invoerId: l.invoerId, regelId: l.regels[2].id, code: codes[C] })).toHaveProperty('data');
        await tel(l, 3, 46, 1);
        expect(await klaarMetTellen(l)).toEqual({ data: { verschillen: 1, geboekt: false, zin: '' } });
        /* Alleen een factuur en een telling: er is nog niets veranderd. */
        for (const n of [A, B, D]) expect(Number((await product(id[n])).voorraad)).toBe(STOND);
        expect([await kassa(B), await kassa(C)]).toMatchObject([[{ prijs: 300 }], []]);
    });

    it('de kaart vraagt alleen over wat duurder of nieuw is, en zegt wat er nog leeg is', async () => {
        const k = (await kaart(l))!;
        expect(k).toMatchObject({ stand: 'vraag', kanJa: true, geboekt: false, boektZelf: true, kaart: { waarschuwing: null } });
        expect(k.kaart.regels).toMatchObject([
            { naam: `${B} blik 33cl`, soort: 'bekend', gaat_mee: true, btw: '21%', statiegeld: '€ 0,15', mist: [], open: ['de barcode', 'een foto'] },
            { naam: `${C} blik 33cl`, soort: 'nieuw', gaat_mee: true, btw: '21%', statiegeld: '€ 0,15', alcohol: '8%', plek: 'Speciaalbier', mist: [], open: ['een foto'] },
        ]);
        prijzen = k.voorstel.regels.map((r) => r.prijs_cents!);
        /* De duurdere is omhoog, en samen blijft er 40% marge over de levering, op het afronden na. */
        expect(prijzen[0]).toBeGreaterThan(300);
        const zonderBtw = prijzen.map((p) => p / 1.21), marge = 1 - (200 + 150) / (zonderBtw[0] + zonderBtw[1]);
        expect(marge).toBeGreaterThan(0.38); expect(marge).toBeLessThan(0.45);
        const v = (await verschil(l))!;
        expect([v.besluiten.length, v.ineens.length]).toEqual([1, 2]);
        expect(v.besluiten[0].vraag).toContain('48 op de factuur, 46 heel binnen');
    });

    it('teller, medewerker en een ander bedrijf krijgen geen ja', async () => {
        const was = await winkel(), tik = await ineens(l), k = (await kaart(l))!, schap = { besluitId: k.besluitId, versie: k.versie };
        for (const wie of [teller, medewerker, buurman]) {
            als(wie);
            for (const u of [await besluiten.allesGoed(tik), await besluiten.beslis({ ...tik[0], keuze: 'goedkeuren' }), await besluiten.jaSchap(schap), await besluiten.kijkOpnieuw(schap), await besluiten.neeSchap({ ...schap, reden: 'nee' })]) expect(u).toHaveProperty('fout');
            if (wie !== buurman) expect(await besluiten.schapstukken({ dossierId: l.dossierId })).toHaveProperty('fout');
            if (wie !== teller) expect(await uitpakken.geteld({ invoerId: l.invoerId })).toHaveProperty('error');
        }
        /* De buurman mag in zijn eigen bedrijf alles, en ziet daar niets van deze levering. */
        const daar = await laadLijst(sb, buurorg);
        expect([daar.kaarten, daar.besluiten, daar.schap, daar.opSchap, daar.leveranciers]).toEqual([[], [], [], [], []]);
        expect(await besluiten.schapstukken({ dossierId: l.dossierId })).toEqual({ data: [] });
        for (const t of ['voorraad_invoer', 'winkel_producten', 'kantoor_keuzes', 'kantoor_opdrachten', 'kantoor_concepten']) expect((await (deur.eigen as SupabaseClient).from(t).select('id').eq('organization_id', org)).data ?? []).toEqual([]);
        als(baas);
        expect(await winkel()).toEqual(was);
        expect(await ineens(l)).toEqual(tik);
    });

    it('één tik "Alles zoals voorgesteld", drie keer tegelijk: alles staat één keer goed', async () => {
        const tik = await ineens(l);
        const uit = await Promise.all([1, 2, 3].map(() => besluiten.allesGoed(tik)));
        expect(uit).toContainEqual({ ok: expect.stringMatching(/^2 goedgekeurd\. De levering staat in de voorraad\./) });
        expect(await besluiten.allesGoed(tik)).toHaveProperty('fout');
        await naLoop();

        id[C] = eis<{ id: string }>(await sb.from('winkel_producten').select('id').eq('organization_id', org).like('naam', `${C}%`).single()).id;
        const rij = { btw: 21, statiegeld: STATIEGELD, actief: true, alcohol: true, foto: false, codes: [] as string[] };
        expect(await kassa(A)).toEqual([{ ...rij, prijs: 300 }]);
        expect(await kassa(B)).toEqual([{ ...rij, prijs: prijzen[0] }]);
        expect(await kassa(C)).toEqual([{ ...rij, prijs: prijzen[1], codes: [codes[C]] }]);
        expect(await kassa(D)).toEqual([{ ...rij, prijs: 350 }]);
        /* De voorraad is wat er heel binnen is, in één keer geboekt. */
        for (const [n, stuks] of [[A, 24], [B, 24], [C, 24], [D, 46]] as const) {
            const stond = n === C ? 0 : STOND;
            expect(Number((await product(id[n])).voorraad), n).toBe(stond + stuks);
            expect(await mutaties(id[n]), n).toEqual([['telling', stond], ['ontvangst', stuks]]);
        }
        /* Barcode alleen van de scan, geen foto, en wat niemand weet blijft leeg. */
        expect(await product(id[C])).toMatchObject({ ean: codes[C], foto: null, foto_url: null, allergenen: null, pagina_status: 'concept', inkoop_excl_cents: 150, alcohol_pct: 8 });
        for (const n of [A, B, D]) expect(await product(id[n]), n).toMatchObject({ ean: null, foto: null, allergenen: null, pagina_status: 'concept' });
        const na = await laadLijst(sb, org);
        expect([na.besluiten, na.schap, na.opSchap!.map((x) => x.dossierId)]).toEqual([[], [], [l.dossierId]]);
        expect(eis(await sb.from('kantoor_ketens').select('status').eq('id', l.ketenId).single())).toEqual({ status: 'klaar' });
        expect(eis<Rij[]>(await sb.from('winkel_artikelen').select('publiek').eq('organization_id', org)).every((a) => a.publiek === false)).toBe(true);
        /* Kaartje en sitetekst kunnen nog niet: er mist iets, en dat staat erbij. */
        const { data } = await besluiten.schapstukken({ dossierId: l.dossierId }) as { data: { product_id: string; stuk: string; stand: string; zin: string }[] };
        expect(data.filter((s) => s.product_id === id[C]).map((s) => [s.stuk, s.stand])).toEqual([['kaartje', 'mist'], ['site', 'mist'], ['foto', 'mist']]);
        expect(eis(await sb.from('kantoor_concepten').select('id').eq('organization_id', org))).toEqual([]);
    });

    it('de dagelijkse ronde legt later kaartje, sitetekst en de goedgekeurde foto klaar, als concept en zonder dubbel', async () => {
        for (const n of [B, C]) await paspoort(id[n]);
        const foto = await fotoconcept(id[C]);
        const voor = await winkel();
        await maakLeveringenAf(sb);
        /* De foto is nog niet goedgekeurd, dus die komt er niet. */
        expect([(await product(id[C])).foto, (await kassa(C))[0].foto]).toEqual([null, false]);
        await kiesFoto(sb, org, foto, 'na');
        /* Rondes die halverwege wegvallen, steeds een stap verder, en daarna twee tegelijk. */
        const stil = vi.spyOn(console, 'error').mockImplementation(() => {});
        for (let op = 1; op <= 8; op++) for (const hoe of ['voor', 'na'] as const) {
            leiding.stap = 0; leiding.storing = { op, hoe };
            try { await maakLeveringenAf(sb).catch(() => {}); } finally { leiding.storing = null; }
        }
        stil.mockRestore();
        await Promise.all([1, 2].map(() => maakLeveringenAf(sb)));
        await maakLeveringenAf(sb);

        const eigen = eis<{ soort: string; product_sleutel: string | null; status: string; inhoud: Rij }[]>(await sb.from('kantoor_concepten').select('soort, product_sleutel, status, inhoud').eq('organization_id', org).eq('levering_sleutel', `dossier:${l.dossierId}`));
        expect(eigen.map((c) => [c.soort, c.product_sleutel, c.status].join()).sort()).toEqual([`kaartje,${id[B]},concept`, `kaartje,${id[C]},concept`, 'kaartje,,concept', `site,${id[C]},concept`].sort());
        for (const [i, n] of [B, C].entries()) expect(eigen.find((c) => c.product_sleutel === id[n] && c.soort === 'kaartje')!.inhoud.prijs, n).toBe(prijzen[i] / 100);
        expect([(await kassa(B))[0].foto, (await kassa(C))[0].foto]).toEqual([false, true]);
        const { data } = await besluiten.schapstukken({ dossierId: l.dossierId }) as { data: { product_id: string; stuk: string; stand: string; link: string | null }[] };
        expect(data.filter((s) => s.product_id === id[C]).map((s) => [s.stuk, s.stand])).toEqual([['kaartje', 'klaar'], ['site', 'klaar'], ['foto', 'klaar']]);
        expect(data.find((s) => s.product_id === id[C] && s.stuk === 'kaartje')!.link).toMatch(/^https:\/\/opslag\.test\//);
        /* Buiten die foto om is er in de winkel niets veranderd: geen voorraad, geen prijs, geen nieuwe rij. */
        const nu = await winkel(), kaal = (w: typeof nu) => ({ ...w, kantoor_concepten: null, winkel_producten: w.winkel_producten.map((p) => ({ ...p, foto: null, updated_at: null })) });
        expect(kaal(nu)).toEqual(kaal(voor));
    });

    it('de site: een conceptpagina, alleen te zien met een voorbeeldlink', async () => {
        vi.stubEnv('CATALOGUS_VOORBEELD_GEHEIM', 'proefgeheim');
        const zie = (n: string, o = org) => site(maakVoorbeeldToken(o, id[n]));
        expect(await site(null)).toEqual([]);
        expect(await zie(B)).toMatchObject([{ prijsCenten: prijzen[0], concept: true, foto: null }]);
        /* Van het nieuwe bier vult de eigenaar brouwerij, stijl en verpakking bij Webshop in. */
        expect(await zie(C)).toEqual([]);
        eis(await (deur.eigen as SupabaseClient).from('winkel_producten').update({ kenmerken: { brouwerij: 'Proefbrouwerij', stijl: 'Tripel', verpakking: { soort: 'blik', cl: 33 }, proefkaart: null } }).eq('id', id[C]).select('id').single());
        expect(await zie(C)).toMatchObject([{ prijsCenten: prijzen[1], concept: true, alcoholPct: 8, allergenen: null, foto: { breedte: 960 } }]);
        for (const t of [null, 'onzin', maakVoorbeeldToken(buurorg, id[C]), maakVoorbeeldToken(org, id[C], Date.now() - 25 * 3_600_000)]) expect(await site(t)).toEqual([]);
        vi.unstubAllEnvs();
    });

    /* ---------- Andere volgordes ---------- */

    it('alleen een bekend bier voor dezelfde prijs: na de telling verkoopbaar, zonder één vraag', async () => {
        const n = `${merk}Vast`; id[n] = await bier(n, 300, 100);
        const t = await binnen([{ oms: `${n} 24x33cl`, aantal: 1, prijs: 2400 }]);
        await koppel(t, 0, id[n]);
        als(teller); await tel(t, 0, 24);
        expect(await klaarMetTellen(t)).toEqual({ data: { verschillen: 0, geboekt: true, zin: 'De levering staat in de voorraad.' } });
        als(baas);
        expect([await verschil(t), await kaart(t)]).toEqual([undefined, undefined]);
        expect(await kassa(n)).toMatchObject([{ prijs: 300, btw: 21, statiegeld: STATIEGELD, actief: true }]);
        expect(Number((await product(id[n])).voorraad)).toBe(STOND + 24);
    });

    it('nieuw bier waar iets van mist: dat blijft leeg en zichtbaar tot de eigenaar het invult; de volgende keer kent het kantoor hem', async () => {
        const [n, m] = [`${merk}Stout`, `${merk}Weizen`]; id[m] = await bier(m, 300, 150);
        const t = await binnen([{ oms: `${n} 24x33cl`, aantal: 1, prijs: 3600 }, { oms: `${m} 24x33cl`, aantal: 1, prijs: 4800 }]);
        await nieuw(t, 0, `${n} blik 33cl`); await koppel(t, 1, id[m]);
        await tel(t, 0, 24); await tel(t, 1, 24);
        expect(await klaarMetTellen(t)).toEqual({ data: { verschillen: 0, geboekt: true, zin: 'De levering staat in de voorraad. Kijk bij Besluiten wat er naar het schap mag.' } });
        const mist = { naam: `${n} blik 33cl`, gaat_mee: false, statiegeld: 'onbekend', alcohol: 'onbekend', mist: ['het statiegeld'], open: ['de barcode', 'een foto', 'het alcoholpercentage'] };
        let k = (await kaart(t))!;
        expect(k).toMatchObject({ geboekt: true, kanJa: true, kaart: { regels: [mist, { gaat_mee: true, mist: [] }] } });
        /* Ja: de bekende gaat mee, de nieuwe niet. Er wordt niets ingevuld wat we niet weten. */
        expect(await besluiten.jaSchap({ besluitId: k.besluitId, versie: k.versie })).toEqual({ ok: 'Bewaard. De levering staat in de voorraad. Er staat 1 product klaar op de kassa. Kijk bij Besluiten wat er naar het schap mag.' });
        expect(await kassa(n)).toEqual([]);
        k = (await kaart(t))!;
        expect(k).toMatchObject({ stand: 'vraag', kanJa: false, kaart: { regels: [mist] }, gedaan: [{ naam: `${m} blik 33cl` }] });
        expect(await besluiten.jaSchap({ besluitId: k.besluitId, versie: k.versie })).toEqual({ kijk: 'Er kan nog niets naar het schap. Vul eerst in wat er ontbreekt.' });
        /* Hij vult het in en zegt ja, drie keer tegelijk. */
        const ja = { besluitId: k.besluitId, versie: k.versie, wijzigingen: [{ regel: k.voorstel.regels[0].regel, statiegeld_cents: STATIEGELD, alcohol_pct: 9 }] };
        const uit = await Promise.all([1, 2, 3].map(() => besluiten.jaSchap(ja)));
        expect(uit.filter((u) => 'ok' in u).length).toBeGreaterThan(0);
        const prijs = k.voorstel.regels[0].prijs_cents;
        expect(await kassa(n)).toMatchObject([{ prijs, btw: 21, statiegeld: STATIEGELD, alcohol: true, codes: [] }]);
        const eerste = eis<Rij[]>(await sb.from('winkel_producten').select('id, voorraad, ean, foto, alcohol_pct').eq('organization_id', org).like('naam', `${n}%`));
        expect(eerste).toMatchObject([{ ean: null, foto: null, alcohol_pct: 9 }]);
        expect(Number(eerste[0].voorraad)).toBe(24);

        const weer = await binnen([{ oms: `${n} 24x33cl`, aantal: 1, prijs: 3600 }]);
        expect(weer.regels[0].winkel_product_id).toBe(eerste[0].id);
        await tel(weer, 0, 24);
        expect(await klaarMetTellen(weer)).toEqual({ data: { verschillen: 0, geboekt: true, zin: 'De levering staat in de voorraad.' } });
        expect(await kaart(weer)).toBeUndefined();
        expect(Number((await product(eerste[0].id as string)).voorraad)).toBe(48);
        expect(await kassa(n)).toHaveLength(1);
    });

    /** Een duurder bekend bier waar alles van ingevuld is, met een goedgekeurde foto, en een nieuw bier. te_weinig: er mist er een van de bekende, dus er komt ook een vraag over het aantal. */
    async function duo(o: { te_weinig?: boolean } = {}) {
        const nr = volgnr + 1, k = `${merk}K${nr}x`, n = `${merk}N${nr}x`, kid = await bier(k, 300, 150);
        const t = await binnen([{ oms: `${k} 24x33cl`, aantal: 1, prijs: 4800 }, { oms: `${n} 24x33cl`, aantal: 1, prijs: 3600 }, { oms: `${n} statiegeld blik`, aantal: 24, prijs: STATIEGELD, statiegeld: true }]);
        await paspoort(kid); await kiesFoto(sb, org, await fotoconcept(kid), 'na');
        await koppel(t, 0, kid); await nieuw(t, 1, `${n} blik 33cl`, 8);
        await tel(t, 0, o.te_weinig ? 23 : 24); await tel(t, 1, 24);
        return { t, k, n };
    }
    /** Alles wat er van zo'n levering terechtkwam. Twee leveringen die goed gingen zijn hierin precies gelijk. */
    async function eindstand({ t, k, n }: Awaited<ReturnType<typeof duo>>) {
        const producten = eis<{ id: string; naam: string; voorraad: unknown; winkelprijs_incl_cents: number; inkoop_excl_cents: number; actief: boolean; ean: string | null; foto: unknown }[]>(await sb.from('winkel_producten').select('id, naam, voorraad, winkelprijs_incl_cents, inkoop_excl_cents, actief, ean, foto').eq('organization_id', org).or(`naam.like.${k}*,naam.like.${n}*`).order('created_at'));
        const taken = eis<{ taak_id: string; taakstatus: string }[]>(await sb.from('kantoor_opdrachten').select('taak_id, taakstatus').eq('dossier_id', t.dossierId).in('taak_id', ['SCHAP-01', 'VERSCHIL-01']));
        return {
            levering: eis<{ status: string }>(await sb.from('voorraad_invoer').select('status').eq('id', t.invoerId).single()).status, keten: eis<{ status: string }>(await sb.from('kantoor_ketens').select('status').eq('id', t.ketenId).single()).status,
            producten: producten.map((p) => [p.naam.startsWith(k) ? 'bekend' : 'nieuw', Number(p.voorraad), p.winkelprijs_incl_cents, p.inkoop_excl_cents, p.actief, p.ean, Boolean(p.foto)]),
            /* Kaartje, sitetekst en printvel, met de prijs die erop staat. */
            concepten: eis<{ soort: string; product_sleutel: string | null; status: string; prijs: unknown }[]>(await sb.from('kantoor_concepten').select('soort, product_sleutel, status, prijs:inhoud->prijs').eq('levering_sleutel', `dossier:${t.dossierId}`))
                .map((c) => [c.soort, producten.findIndex((p) => p.id === c.product_sleutel), c.status, c.prijs].join()).sort(),
            mutaties: await Promise.all(producten.map((p) => mutaties(p.id))),
            kassa: [await kassa(k), await kassa(n)],
            taken: taken.map((x) => `${x.taak_id} ${x.taakstatus}`).filter((x) => !x.endsWith('verouderd')).sort(), kaart: (await kaart(t)) ?? null, verschil: (await verschil(t)) ?? null,
        };
    }

    it('ja vóór het boeken: het wacht op de voorraad en staat daarna vanzelf op de kassa', async () => {
        const d = await duo({ te_weinig: true }), { t, k, n } = d;
        expect(await klaarMetTellen(t)).toMatchObject({ data: { verschillen: 1, geboekt: false } });
        const s = (await kaart(t))!;
        expect(await besluiten.jaSchap({ besluitId: s.besluitId, versie: s.versie })).toEqual({ ok: expect.stringMatching(/^Bewaard\. Het gaat naar de kassa zodra de levering geboekt is\. Een verschil met de factuur heeft nog geen akkoord\./) });
        expect([await kassa(k), await kassa(n)]).toMatchObject([[{ prijs: 300 }], []]);
        /* Ook de dagelijkse ronde boekt niets zonder zijn antwoord op het verschil. */
        await maakLeveringenAf(sb);
        expect((await eindstand(d)).levering).toBe('concept');
        const v = (await verschil(t))!.besluiten[0];
        expect(await besluiten.beslis({ id: v.id, versie: v.versie, keuze: 'goedkeuren' })).toEqual({ ok: 'Goedgekeurd. De levering staat in de voorraad. Er staan 2 producten klaar op de kassa.' });
        expect(await eindstand(d)).toMatchObject({ levering: 'geboekt', keten: 'klaar', producten: [['bekend', STOND + 23, expect.any(Number), 200, true, null, true], ['nieuw', 24, expect.any(Number), 150, true, null, false]], mutaties: [[['telling', STOND], ['ontvangst', 23]], [['telling', 0], ['ontvangst', 24]]], kaart: null, verschil: null });
    });

    it('ja op het schap, ja op het verschil, nog eens Klaar met tellen en de dagelijkse ronde tegelijk: alles staat er één keer', async () => {
        const uit: unknown[] = [], stil = vi.spyOn(console, 'error').mockImplementation(() => {});
        for (let keer = 0; keer < 5; keer++) {
            const d = await duo({ te_weinig: true }), { t } = d;
            await klaarMetTellen(t);
            const s = (await kaart(t))!, v = (await verschil(t))!.besluiten[0], ja = { besluitId: s.besluitId, versie: s.versie }, goed = { id: v.id, versie: v.versie, keuze: 'goedkeuren' };
            await Promise.all([besluiten.jaSchap(ja), besluiten.beslis(goed), uitpakken.geteld({ invoerId: t.invoerId }), maakLeveringenAf(sb), besluiten.beslis(goed), besluiten.jaSchap(ja)]);
            await naLoop(); await maakHetAf(d); await maakLeveringenAf(sb);
            uit.push(await eindstand(d));
        }
        stil.mockRestore();
        expect(uit[0]).toMatchObject({ levering: 'geboekt', keten: 'klaar', producten: [['bekend', STOND + 23, expect.any(Number), 200, true, null, true], ['nieuw', 24, expect.any(Number), 150, true, null, false]], mutaties: [[['telling', STOND], ['ontvangst', 23]], [['telling', 0], ['ontvangst', 24]]], kaart: null, verschil: null });
        for (const u of uit) expect(u).toEqual(uit[0]);
    }, 60_000);

    it('nee is nee: wel in de voorraad, niet op de kassa, en geen nieuwe vraag', async () => {
        const d = await duo(), { t, k, n } = d;
        await klaarMetTellen(t);
        const s = (await kaart(t))!;
        expect(await besluiten.neeSchap({ besluitId: s.besluitId, versie: s.versie, reden: 'Eerst proeven.' })).toEqual({ ok: 'Dit gaat niet naar het schap.' });
        await maakLeveringenAf(sb); await klaarMetTellen(t);
        expect(await kaart(t)).toBeUndefined();
        expect([await kassa(k), await kassa(n)]).toMatchObject([[{ prijs: 300 }], []]);
    });

    /* ---------- Storingen ---------- */

    /** Zolang er nog iets aan hem gevraagd wordt, tikt de eigenaar opnieuw, op wat er dan op zijn scherm staat. Geeft terug hoe vaak. */
    async function maakHetAf(d: Awaited<ReturnType<typeof duo>>): Promise<number> {
        for (let tikken = 0; ; tikken++) {
            const v = await verschil(d.t), s = await kaart(d.t);
            const { status } = eis<{ status: string }>(await sb.from('voorraad_invoer').select('status').eq('id', d.t.invoerId).single());
            if (!v && !s && status === 'geboekt') return tikken;
            if (tikken > 5) throw new Error(`komt niet af: ${JSON.stringify({ status, v, s: s?.stand })}`);
            if (v) await besluiten.allesGoed(v.ineens.map((x) => ({ id: x.besluitId, versie: x.versie })));
            else if (status === 'concept') await klaarMetTellen(d.t);
            else await besluiten.jaSchap({ besluitId: s!.besluitId, versie: s!.versie });
        }
    }

    const wegen: [string, boolean, (d: Awaited<ReturnType<typeof duo>>) => Promise<() => Promise<unknown>>][] = [
        ['Klaar met tellen', false, async (d) => () => klaarMetTellen(d.t)],
        ['Alles zoals voorgesteld', true, async (d) => { await klaarMetTellen(d.t); const tik = await ineens(d.t); return () => besluiten.allesGoed(tik); }],
        ['Ja, zet klaar, na het boeken', false, async (d) => { await klaarMetTellen(d.t); const s = (await kaart(d.t))!; return () => besluiten.jaSchap({ besluitId: s.besluitId, versie: s.versie }); }],
    ];
    it.each(wegen)('valt bij "%s" de verbinding weg, vóór of na welke stap ook, dan komt alles één keer goed', async (_, te_weinig, maakTik) => {
        const zonder = await duo({ te_weinig }), tik = await maakTik(zonder);
        leiding.stap = 0; leiding.wat = [];
        await tik(); await naLoop();
        const stappen = [...leiding.wat];
        await maakHetAf(zonder);
        const goed = await eindstand(zonder);
        expect(goed).toMatchObject({ levering: 'geboekt', keten: 'klaar', kaart: null, verschil: null });
        expect([goed.producten.length, goed.concepten.length]).toEqual([2, 3]);

        const mis: string[] = [];
        const stil = vi.spyOn(console, 'error').mockImplementation(() => {});
        for (let op = 1; op <= stappen.length; op++) for (const hoe of ['voor', 'na', 'weg'] as const) {
            const waar = `${hoe} stap ${op} (${stappen[op - 1]})`, d = await duo({ te_weinig }), doe = await maakTik(d);
            leiding.stap = 0; leiding.storing = { op, hoe };
            try { await doe().catch((e) => { mis.push(`${waar}: gooit ${String(e)}`); }); await naLoop(); } finally { leiding.storing = null; }
            /* Eerst de dagelijkse ronde. Is het geboekt en was er al een ja, dan hoeft hij niets meer te doen. */
            await maakLeveringenAf(sb).catch((e) => { mis.push(`${waar}: de ronde gooit ${String(e)}`); });
            const half = await eindstand(d);
            if (half.levering === 'geboekt' && half.taken.some((x) => x === 'SCHAP-01 goedgekeurd')) mis.push(`${waar}: het ja bleef liggen`);
            if (half.taken.some((x) => x.endsWith('uitvoering_onzeker'))) mis.push(`${waar}: blijft onzeker`);
            const tikken = await maakHetAf(d).catch((e) => { mis.push(`${waar}: ${String(e)}`); return 0; });
            if (tikken > 2) mis.push(`${waar}: ${tikken} keer opnieuw tikken`);
            await maakLeveringenAf(sb);
            const nu = await eindstand(d);
            if (JSON.stringify(nu) !== JSON.stringify(goed)) mis.push(`${waar}: ${JSON.stringify(nu)}`);
            /* Nagekeken. Zet hem ver terug in de tijd, anders loopt elke volgende ronde ook deze weer na en duurt de proef twee keer zo lang. */
            await alsBeheerder(async (sql) => { await sql('SET session_replication_role = replica'); await sql("UPDATE kantoor_opdrachten SET updated_at = '2020-01-01' WHERE dossier_id = $1", [d.t.dossierId]); });
        }
        stil.mockRestore();
        expect(mis).toEqual([]);
    }, 600_000);

    /* Eerst het bord, dan pas de ketting dicht: valt een van de twee weg, dan staat de ketting nog open of het bord er al. */
    it('valt de verbinding weg bij het opdrachtenbord, dan maakt de dagelijkse ronde ook dat af', async () => {
        const bord = async (d: Awaited<ReturnType<typeof duo>>) => {
            const { ketting_id } = eis<{ ketting_id: string }>(await sb.from('voorraad_invoer').select('ketting_id').eq('id', d.t.invoerId).single());
            return eis<Rij[]>(await sb.from('kantoor_opdrachten').select('wie, status').eq('keten_id', ketting_id).eq('kamer', 'ontvangst').order('wie')).map((o) => `${o.wie} ${o.status}`);
        };
        const goed = await duo({}), voor = await duo({}), na = await duo({}), dicht = await duo({});
        leiding.stap = 0; leiding.wat = [];
        await klaarMetTellen(goed.t);
        const zet = leiding.wat.lastIndexOf('POST kantoor_opdrachten') + 1, sluit = leiding.wat.lastIndexOf('PATCH kantoor_ketens') + 1;
        expect([zet > 0, sluit > zet]).toEqual([true, true]);
        const stil = vi.spyOn(console, 'error').mockImplementation(() => {});
        for (const [d, op, hoe] of [[voor, zet, 'weg'], [na, zet, 'na'], [dicht, sluit, 'voor']] as const) {
            leiding.stap = 0; leiding.storing = { op, hoe };
            try { await klaarMetTellen(d.t); await naLoop(); } finally { leiding.storing = null; }
            await maakLeveringenAf(sb);
        }
        stil.mockRestore();
        expect(await bord(goed)).toHaveLength(5);
        for (const d of [voor, na, dicht]) expect(await bord(d)).toEqual(await bord(goed));
    });

    /* ---------- Meekijken ---------- */

    it('kijkt het kantoor alleen mee, dan verandert er niets, ook niet na een ja en ook niet als het later op echt gaat', async () => {
        await zetStand('schaduw');
        try {
            const nr = volgnr + 1, k = `${merk}K${nr}x`, n = `${merk}N${nr}x`, kid = await bier(k, 300, 150), was = await winkel();
            const t = await binnen([{ oms: `${k} 24x33cl`, aantal: 1, prijs: 4800 }, { oms: `${n} 24x33cl`, aantal: 1, prijs: 3600 }, { oms: `${n} statiegeld blik`, aantal: 24, prijs: STATIEGELD, statiegeld: true }]);
            await koppel(t, 0, kid); await nieuw(t, 1, `${n} blik 33cl`, 8);
            await tel(t, 0, 23); await tel(t, 1, 24);
            expect(await klaarMetTellen(t)).toEqual({ data: { verschillen: 1, geboekt: false, zin: '' } });
            const v = (await verschil(t))!.besluiten[0], s = (await kaart(t))!;
            expect(s).toMatchObject({ boektZelf: false, stand: 'vraag' });
            expect(await besluiten.jaSchap({ besluitId: s.besluitId, versie: s.versie })).toEqual({ ok: 'Bewaard. Het kantoor kijkt nu alleen mee: er gaat niets naar de kassa.' });
            expect(await besluiten.beslis({ id: v.id, versie: v.versie, keuze: 'goedkeuren' })).toHaveProperty('ok');
            expect(await klaarMetTellen(t)).toMatchObject({ data: { geboekt: false } });
            await maakLeveringenAf(sb);
            expect(await winkel()).toEqual(was);
            await zetStand('echt');
            expect(await klaarMetTellen(t)).toMatchObject({ data: { geboekt: false, zin: expect.stringMatching(/Voer hem zelf in/) } });
            await maakLeveringenAf(sb);
            expect(await winkel()).toEqual(was);
        } finally { await zetStand('echt'); }
    });
});
