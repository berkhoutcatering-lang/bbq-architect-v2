/**
 * Prijskaartje, sitetekst, foto en de conceptpagina na een echte kantoor_schap_zet, met een verzonnen levering.
 *
 *   TESTDB_ENV=tools/testdb/.api/ba.env npx vitest run src/lib/kantoor/dossier/schapStukken.db.test.ts
 *
 * Zonder TESTDB_ENV, of met een adres dat niet op deze computer staat, slaat hij zichzelf over.
 * De testdatabase heeft geen bestandsopslag; die is hier nagemaakt. De database, de regels en de catalogus zijn echt.
 * Eigen bedrijf en eigen eigenaar. Een geboekte levering laat zich niet wissen; de concepten en paspoorten wel.
 */
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { haalCatalogus, maakVoorbeeldToken } from '@/lib/winkel/catalogus';
import { leesSchapstukken, maakSchapstukken, type Stukregel } from './schapStukken';

const env = process.env.TESTDB_ENV
    ? Object.fromEntries(readFileSync(process.env.TESTDB_ENV, 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
    : {};
const url: string = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const lokaal = /^http:\/\/(127\.0\.0\.1|localhost):\d+/.test(url);
const bij = (naam: string) => JSON.parse(readFileSync(join(dirname(process.env.TESTDB_ENV!), naam), 'utf8'));

/** Mensen staan in auth.users en daar komt de gewone verbinding niet bij. */
async function sql(tekst: string, waarden: unknown[]): Promise<void> {
    const pg = createRequire(join(process.cwd(), 'tools/testdb/package.json'))('pg') as { Client: new (o: object) => { connect(): Promise<void>; query(t: string, w: unknown[]): Promise<unknown>; end(): Promise<void> } };
    const c = new pg.Client({ host: '127.0.0.1', port: bij('api.json').db_poort, user: 'postgres', password: 'postgres', database: 'postgres' });
    await c.connect();
    try { await c.query(tekst, waarden); } finally { await c.end(); }
}
function alsGebruiker(id: string): SupabaseClient {
    const deel = (x: object) => Buffer.from(JSON.stringify(x)).toString('base64url'), nu = Math.floor(Date.now() / 1000);
    const romp = `${deel({ alg: 'HS256', typ: 'JWT' })}.${deel({ sub: id, role: 'authenticated', aud: 'authenticated', iat: nu, exp: nu + 600 })}`;
    const Authorization = `Bearer ${romp}.${createHmac('sha256', bij('geheim.json').jwt_secret).update(romp).digest('base64url')}`;
    return createClient(url, env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false }, global: { headers: { Authorization } } });
}

describe.skipIf(!lokaal)('stukken voor het schap (testdatabase)', () => {
    const merk = randomBytes(3).toString('hex'), slug = `proefschap-${merk}`, baasId = randomUUID();
    const bestanden = new Map<string, Buffer>();
    let sb: SupabaseClient, baas: SupabaseClient, org = '', dossier = '', invoer = '', taak = '', bekend = '', nieuw = '', wasSchaduw = false;
    let stuk: ((pad: string) => boolean) | null = null;

    const eis = <T>(r: { data: unknown; error: { message: string; code?: string } | null }): T => { if (r.error) throw new Error(`${r.error.code ?? ''} ${r.error.message}`); return r.data as T; };
    const roep = async <T>(met: SupabaseClient, f: string, p: object) => eis<T>(await met.rpc(f, { p_org: org, ...p }));
    const zet = async <T = { id: string }>(tabel: string, rij: object) => eis<T>(await sb.from(tabel).insert({ organization_id: org, ...rij }).select('*').single());
    const product = async (id: string) => eis<Record<string, unknown>>(await sb.from('winkel_producten').select('*').eq('id', id).single());
    const concepten = async () => eis<Record<string, unknown>[]>(await sb.from('kantoor_concepten').select('*').eq('organization_id', org).eq('levering_sleutel', `dossier:${dossier}`).order('soort').order('product_sleutel'));
    const kort = (r: Stukregel[], id: string | null) => Object.fromEntries(r.filter((x) => x.product_id === id).map((x) => [x.stuk, x.stand]));
    const klaar = (waarde: unknown) => ({ status: 'klaar', waarde, door: 'jij' });

    beforeAll(async () => {
        const kaal = createClient(url, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
        const storage = { from: (bak: string) => ({
            download: async (pad: string) => { const b = bestanden.get(`${bak}/${pad}`); return b ? { data: new Blob([new Uint8Array(b)]), error: null } : { data: null, error: { message: 'weg' } }; },
            upload: async (pad: string, data: Buffer) => { if (stuk?.(pad)) return { data: null, error: { message: 'opslag doet het niet' } }; bestanden.set(`${bak}/${pad}`, data); return { data: {}, error: null }; },
        }) };
        sb = new Proxy(kaal, { get: (c, k) => { if (k === 'storage') return storage; const w = Reflect.get(c, k); return typeof w === 'function' ? w.bind(c) : w; } });
        baas = alsGebruiker(baasId);
        org = eis<{ id: string }>(await sb.from('organizations').insert({ name: 'Proefschap', slug }).select('id').single()).id;
        await sql('INSERT INTO auth.users (id, aud, role, email) VALUES ($1, $2, $2, $3)', [baasId, 'authenticated', `${slug}@proef.test`]);
        await zet('organization_members', { user_id: baasId, role: 'Admin', status: 'active' });
        const stand = eis<{ modus: string }>(await sb.from('kantoor_kettingsoorten').select('modus').eq('soort', 'levering').single());
        wasSchaduw = stand.modus !== 'echt';
        if (wasSchaduw) eis(await sb.from('kantoor_kettingsoorten').update({ modus: 'echt' }).eq('soort', 'levering').select());

        /* De winkel zoals hij al was: één bier met een conceptpagina, op de kassa voor € 3,80. */
        const winkel = await zet('opslag_locaties', { code: 'WINKEL', naam: 'Winkel', soort: 'ruimte' }), afdeling = await zet('opslag_locaties', { code: 'BIER', naam: 'Speciaalbier', soort: 'afdeling', parent_id: winkel.id });
        bekend = (await zet('winkel_producten', { naam: `Proefbrouwerij · Dubbel ${merk}`, type: 'bier', eenheid: 'stuk', winkelprijs_incl_cents: 380, inkoop_excl_cents: 190, btw_pct: 21, actief: true, alcohol: true, alcohol_pct: 7, statiegeld_cents: 10, slug: `proef-dubbel-${merk}`, pagina_status: 'concept',
            kenmerken: { brouwerij: 'Proefbrouwerij', stijl: 'Dubbel', verpakking: { soort: 'fles', cl: 33 }, proefkaart: null } })).id;
        const artikel = await zet('winkel_artikelen', { slug: `proef-dubbel-${merk}`, naam: 'Dubbel', eenheid: 'per stuk', prijs_cents: 380, btw_pct: 21, alcohol: true, actief: true, publiek: false, kanalen: ['toonbank'], verkoop_per: 'stuk' });
        await zet('winkel_artikel_slots', { artikel_id: artikel.id, volgorde: 1, slot_type: 'bier', naam: 'Dubbel', hoeveelheid: 1, eenheid: 'stuk', per: 'stuk', standaard_product_id: bekend });

        /* De factuur, het tellen en het boeken: dezelfde databasefuncties als de app. */
        const lev = await zet<{ id: number }>('leveranciers', { naam: `Proefhandel ${merk}` }), hash = `${randomBytes(32).toString('hex')}`;
        const post = (await roep<{ id: string }>(sb, 'kantoor_post_ontvang', { p_bericht_id: `gmail:${merk}`, p_kanaal: 'mail', p_afzender: 'test@voorbeeld.test', p_aankomst: '2027-01-10', p_naam: 'f.pdf', p_soort: 'pdf', p_hash: hash, p_leesbaar: true, p_vindplaats: `gmail:${merk}` })).id;
        dossier = (await roep<{ dossier_id: string }>(sb, 'kantoor_post_plaats_op', { p_post: post, p_leverancier_id: lev.id, p_factuurnummer: `F-${merk}`, p_leverancier_gelezen: 'test', p_dossiersoort: 'inkoopfactuur', p_taken: [], p_datum: '2027-01-05' })).dossier_id;
        const keten = await zet('kantoor_ketens', { soort: 'levering', bron_type: 'kantoor_post', bron_id: post, titel: 'Proef', status: 'schaduw', plan: { dossier_id: dossier }, modus: 'echt' });
        const regel = (nr: number, naam: string) => ({ nr, naam, code: `${merk}-${nr}`, btw_pct: 21, aantal: 2, eenheid: 'Doos', inhoud: 12, prijs_cents: 2400 });
        await roep(sb, 'kantoor_telling_klaarzetten', { p_dossier: dossier, p_ketting: keten.id, p_leverancier_naam: 'Proefhandel', p_datum: '2027-01-05', p_totaal_cents: 11616, p_regels: [regel(1, 'Dubbel 33cl'), regel(2, 'Blond 33cl')] });
        invoer = eis<{ id: string }>(await sb.from('voorraad_invoer').select('id').eq('dossier_id', dossier).eq('status', 'concept').single()).id;
        const regels = eis<{ id: string; volgorde: number }[]>(await sb.from('voorraad_invoer_regels').select('id, volgorde').eq('invoer_id', invoer).order('volgorde'));
        await roep(baas, 'kantoor_koppeling_zet', { p_regel: regels[0].id, p_product: bekend, p_factor: 12 });
        await roep(baas, 'kantoor_regel_nieuw', { p_regel: regels[1].id, p_naam: `Proefbrouwerij · Blond ${merk}`, p_type: 'bier', p_factor: 12, p_alcohol_pct: 6.5 });
        for (const r of regels) eis(await baas.from('voorraad_invoer_regels').update({ geteld_dozen: 0, geteld_los: 24, geteld_kapot: 0, ontvangen_aantal: 24, afgetikt_at: new Date().toISOString() }).eq('id', r.id).select('id').single());

        /* Eén voorstel: het bekende bier duurder, het nieuwe bier erbij. */
        const wil = { inkoop_cents: 200, btw_pct: 21, statiegeld_cents: 10, afdeling_id: afdeling.id, foto_id: null, mist: [], open: ['barcode'] };
        const voorstel = { invoer_id: invoer, regels: [
            { ...wil, regel: 1, soort: 'bekend', naam: `Proefbrouwerij · Dubbel ${merk}`, type: 'bier', product_id: bekend, prijs_cents: 420, alcohol_pct: 7, oud: { inkoop_cents: 190, prijs_cents: 380, actief: true } },
            { ...wil, regel: 2, soort: 'nieuw', naam: `Proefbrouwerij · Blond ${merk}`, type: 'bier', product_id: null, prijs_cents: 400, alcohol_pct: 6.5, oud: null },
        ] };
        await roep(sb, 'kantoor_taken_maak', { p_dossier: dossier, p_taken: [{ taak_id: 'SCHAP-01', team: 'T04', object: 'schap#1', voorgangers: [] }] });
        taak = eis<{ id: string }>(await sb.from('kantoor_opdrachten').select('id').eq('dossier_id', dossier).eq('object', 'schap#1').single()).id;
        await roep(sb, 'kantoor_taak_zet', { p_opdracht: taak, p_van: 'gereed', p_naar: 'bezig', p_wie: 'rol' });
        await roep(sb, 'kantoor_taak_zet', { p_opdracht: taak, p_van: 'bezig', p_naar: 'controle_nodig', p_wie: 'rol', p_uitkomst: { x: 1 } });
        await roep(sb, 'kantoor_besluit_vraag', { p_opdracht: taak, p_actie: 'schap', p_bestemming: 'kantoor_schap', p_vraag: 'Naar het schap?', p_voorstel: voorstel, p_waarschuwing: null, p_urgentie: 'vandaag', p_uiterlijk: null });
        await roep(sb, 'kantoor_ontvangst_boek_v2', { p_invoer_id: invoer });
        nieuw = eis<{ winkel_product_id: string }>(await sb.from('voorraad_invoer_regels').select('winkel_product_id').eq('invoer_id', invoer).eq('volgorde', 2).single()).winkel_product_id;
    }, 60_000);

    afterAll(async () => {
        vi.unstubAllEnvs(); vi.restoreAllMocks();
        if (!org) return;
        await sb.from('kantoor_concepten').delete().eq('organization_id', org);
        await sb.from('product_paspoort').delete().eq('organization_id', org);
        /* Eerst de schakelaar terug: die delen alle proeven. */
        if (wasSchaduw) await sb.from('kantoor_kettingsoorten').update({ modus: 'schaduw' }).eq('soort', 'levering');
        await sql('DELETE FROM profiles WHERE user_id = $1', [baasId]);
        await sql('DELETE FROM auth.users WHERE id = $1', [baasId]);
    });

    it('vóór het ja ligt er niets, na het ja staat er wat er mist', async () => {
        expect(await maakSchapstukken(sb, org, dossier)).toEqual([]);
        const k = eis<{ id: string; versie: number }>(await sb.from('kantoor_keuzes').select('id, versie').eq('opdracht_id', taak).single());
        expect(await roep(baas, 'kantoor_besluit_tik', { p_besluit: k.id, p_versie: k.versie })).toMatchObject({ ok: true });
        expect(await maakSchapstukken(sb, org, dossier)).toEqual([]);
        const uit = await roep<{ al_gedaan: boolean; regels: { product_id: string }[]; overgeslagen: unknown[] }>(sb, 'kantoor_schap_zet', { p_opdracht: taak });
        expect([uit.al_gedaan, uit.regels.map((r) => r.product_id), uit.overgeslagen]).toEqual([false, [bekend, nieuw], []]);
        const stukken = await maakSchapstukken(sb, org, dossier, uit.regels);
        for (const id of [bekend, nieuw]) expect(kort(stukken, id)).toEqual({ kaartje: 'mist', site: 'mist', foto: 'mist' });
        expect(stukken.find((r) => r.product_id === nieuw && r.stuk === 'kaartje')!.zin).toBe('Nog geen prijskaartje. Dit ontbreekt: het land, de bierstijl en de smaakstippen.');
        expect(await concepten()).toEqual([]);
    });

    it('is het paspoort klaar en de foto goedgekeurd, dan komen de stukken er één keer, ook met een storing en met twee tegelijk', async () => {
        const vakjes = { land: klaar('NL'), stijl: klaar('Blond'), smaakprofiel: klaar({ bitter: 2, fruitig: 3, zuur: 0, geroosterd: 0, zoet: 3, kruidig: 1 }), smaaktekst: klaar('Zacht en vol, met een kruidig randje.'), combinatie: klaar({ tekst: 'Lekker bij de proefworst' }), inhoud_cl: klaar(33) };
        for (const product_id of [bekend, nieuw]) await zet('product_paspoort', { product_id, vakjes });
        const pad = `${org}/shoot/2027-01-10/f/na.jpg`;
        bestanden.set(`kantoor-concepten/${pad}`, await sharp({ create: { width: 1000, height: 1250, channels: 3, background: '#553311' } }).jpeg().toBuffer());
        for (const [id, status] of [[nieuw, 'goedgekeurd'], [bekend, 'concept']]) await zet('kantoor_concepten', { levering_sleutel: `shoot:${org}:2027-01-10`, soort: 'foto', product_sleutel: `${id}:f`, titel: 'Foto', status, bestand_pad: pad, inhoud: { product: { id, naam: 'x' }, maat: { b: 1000, h: 1250 }, keuze: 'na' } });
        const was = [await product(bekend), await product(nieuw)];

        vi.spyOn(console, 'error').mockImplementation(() => {});
        stuk = (p) => p.includes(`kaartje-${nieuw}`);
        const half = await maakSchapstukken(sb, org, dossier);
        stuk = null;
        expect(kort(half, nieuw)).toEqual({ kaartje: 'nog_niet', site: 'klaar', foto: 'klaar' });
        expect(kort(half, bekend)).toEqual({ kaartje: 'klaar', site: 'mist', foto: 'mist' });

        await Promise.all([1, 2, 3].map(() => maakSchapstukken(sb, org, dossier)));
        const uit = await maakSchapstukken(sb, org, dossier), rijen = await concepten();
        expect(kort(uit, nieuw)).toEqual({ kaartje: 'klaar', site: 'klaar', foto: 'klaar' });
        expect(kort(uit, null)).toEqual({ printvel: 'klaar' });
        expect(rijen.map((c) => [c.soort, c.product_sleutel, c.status]).sort()).toEqual([['kaartje', bekend, 'concept'], ['kaartje', nieuw, 'concept'], ['kaartje', null, 'concept'], ['site', nieuw, 'concept']].sort());
        expect(rijen.filter((c) => c.soort === 'kaartje' && c.product_sleutel).map((c) => (c.inhoud as { prijs: number }).prijs).sort()).toEqual([4, 4.2]);
        for (const r of uit.filter((x) => x.bestand_pad)) expect(bestanden.has(`kantoor-concepten/${r.bestand_pad}`)).toBe(true);

        /* Bij de producten kwam alleen de goedgekeurde foto. Voorraad, prijs, barcode, allergenen en de stand op de site bleven gelijk. */
        const nu = [await product(bekend), await product(nieuw)];
        expect(nu[0]).toEqual(was[0]);
        expect({ ...nu[1], foto: null, updated_at: 0 }).toEqual({ ...was[1], foto: null, updated_at: 0 });
        expect(nu[1]).toMatchObject({ ean: null, allergenen: null, pagina_status: 'concept', foto: { breedte: 960, hoogte: 1200 } });

        /* Nog eens: geen letter anders. */
        expect(await maakSchapstukken(sb, org, dossier)).toEqual(uit);
        expect(await concepten()).toEqual(rijen);
        expect(await leesSchapstukken(sb, org, dossier)).toEqual(uit);
    });

    it('wat Mathijs wijzigde of goedkeurde blijft staan', async () => {
        const [kaart] = (await concepten()).filter((c) => c.product_sleutel === nieuw && c.soort === 'kaartje'), [tekst] = (await concepten()).filter((c) => c.soort === 'site');
        eis(await sb.from('kantoor_concepten').update({ status: 'goedgekeurd' }).eq('id', kaart.id).select());
        eis(await sb.from('kantoor_concepten').update({ inhoud: { ...(tekst.inhoud as object), omschrijving: 'Mijn eigen tekst.' } }).eq('id', tekst.id).select());
        eis(await sb.from('product_paspoort').update({ vakjes: { land: klaar('BE'), stijl: klaar('Tripel'), smaakprofiel: klaar({ bitter: 5, fruitig: 0, zuur: 0, geroosterd: 0, zoet: 0, kruidig: 0 }), smaaktekst: klaar('Heel iets anders.'), combinatie: klaar({ tekst: 'Lekker bij kaas' }), inhoud_cl: klaar(33) } }).eq('product_id', nieuw).select());
        const was = await concepten();
        const uit = await maakSchapstukken(sb, org, dossier);
        expect(await concepten()).toEqual(was);
        expect(uit.find((r) => r.product_id === nieuw && r.stuk === 'kaartje')!.zin).toBe('Het prijskaartje is door jou goedgekeurd.');
    });

    it('de catalogus van de site: de conceptpagina alleen met een voorbeeldtoken, en pas als brouwerij en stijl zijn ingevuld', async () => {
        vi.stubEnv('CATALOGUS_VOORBEELD_GEHEIM', 'proefgeheim');
        const haal = async (token: string | null) => { const r = await haalCatalogus(slug, token, sb); if (r.status !== 200) throw new Error('geen catalogus'); return r.body; };
        expect((await haal(null)).producten).toEqual([]);
        expect((await haal(maakVoorbeeldToken(org, bekend)))).toMatchObject({ voorbeeld: `proef-dubbel-${merk}`, producten: [{ slug: `proef-dubbel-${merk}`, prijsCenten: 420, concept: true, soort: 'bier' }] });
        /* Het nieuwe bier heeft nog geen brouwerij, stijl en verpakking bij het product: liever geen pagina dan een halve. De kaart zegt dat. */
        const regel = async () => (await leesSchapstukken(sb, org, dossier)).find((r) => r.product_id === nieuw && r.stuk === 'site')!;
        expect((await haal(maakVoorbeeldToken(org, nieuw))).producten).toEqual([]);
        expect(await regel()).toMatchObject({ voorbeeld: false, zin: expect.stringContaining('vul bij Webshop eerst brouwerij, stijl en verpakking in') });
        eis(await baas.from('winkel_producten').update({ kenmerken: { brouwerij: 'Proefbrouwerij', stijl: 'Blond', verpakking: { soort: 'fles', cl: 33 }, proefkaart: null } }).eq('id', nieuw).select('id').single());
        expect((await regel()).voorbeeld).toBe(true);
        const { producten } = await haal(maakVoorbeeldToken(org, nieuw));
        expect(producten).toMatchObject([{ slug: `proefbrouwerij-blond-${merk}`, prijsCenten: 400, concept: true, alcoholPct: 6.5, allergenen: null, foto: { breedte: 960 } }]);
        /* Zonder token, met een verlopen token of met dat van een ander bedrijf is er niets te zien. */
        const anderBedrijf = randomUUID();
        for (const t of [null, 'onzin', maakVoorbeeldToken(org, nieuw, Date.now() - 25 * 3_600_000), maakVoorbeeldToken(anderBedrijf, nieuw)]) expect((await haal(t)).producten).toEqual([]);
        expect(eis<{ publiek: boolean; kanalen: string[] }[]>(await sb.from('winkel_artikelen').select('publiek, kanalen').eq('organization_id', org))).toEqual([{ publiek: false, kanalen: ['toonbank'] }, { publiek: false, kanalen: ['toonbank'] }]);
    });
});
