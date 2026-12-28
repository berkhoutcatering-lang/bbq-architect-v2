/**
 * Van getelde levering naar het schap, met de echte databasefuncties en verzonnen facturen.
 *
 *   npm --prefix tools/testdb run sql -- "$PWD/tools/testdb/live-aanvulling.sql"
 *   npm --prefix tools/testdb run sql -- "$PWD/tools/testdb/mensen.sql"
 *   TESTDB_ENV=tools/testdb/.api/ba.env npx vitest run src/lib/kantoor/dossier/schapServer.db.test.ts
 *
 * Zonder TESTDB_ENV, of met een adres dat niet op deze computer staat, slaat hij zichzelf over.
 * Hij zet het kantoor op de testdatabase even op echt en daarna terug. Draai hem dus niet tegelijk met een andere proef die
 * dat doet (levering.db.test.ts): zet die het kantoor uit, dan telt wat hier loopt niet meer als echt. Geboekte leveringen laten zich niet wissen;
 * daarom werkt hij in een eigen bedrijf uit mensen.sql, met elke keer nieuwe namen, en zet hij zijn producten achteraf uit.
 */
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { boekLevering } from './boeken';
import type { Factuurregel, Lezing } from './lees';
import { bewaarPost, keurGoed, kiesBesluit, plaatsPost, wijzigBesluit } from './opslag';
import { mistVoorKassa, schapvraag, type Schapvoorstel } from './schap';
import { leesSchap, legSchapVoor, leveringenVan, sluitSchap, wijzigSchap, zetSchap, type Schaplevering } from './schapServer';
import { zetTellingKlaar } from './telling';

const env = process.env.TESTDB_ENV
    ? Object.fromEntries(readFileSync(process.env.TESTDB_ENV, 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
    : {};
const url: string = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const lokaal = /^http:\/\/(127\.0\.0\.1|localhost):\d+/.test(url);
/* Uit tools/testdb/mensen.sql. */
const ORG = '00000000-0000-4000-8000-0000000000a5', EIGENAAR = '00000000-0000-4000-8000-0000000000e5', ANDER = '00000000-0000-4000-8000-0000000000a4', BUITEN = '00000000-0000-4000-8000-0000000000e4';

function alsGebruiker(id: string): SupabaseClient {
    const { jwt_secret } = JSON.parse(readFileSync(join(dirname(process.env.TESTDB_ENV!), 'geheim.json'), 'utf8'));
    const deel = (x: object) => Buffer.from(JSON.stringify(x)).toString('base64url');
    const nu = Math.floor(Date.now() / 1000), romp = `${deel({ alg: 'HS256', typ: 'JWT' })}.${deel({ sub: id, role: 'authenticated', aud: 'authenticated', iat: nu, exp: nu + 600 })}`;
    const Authorization = `Bearer ${romp}.${createHmac('sha256', jwt_secret).update(romp).digest('base64url')}`;
    return createClient(url, env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false }, global: { headers: { Authorization } } });
}

type Rij = Record<string, unknown>;
/** Eén regel van de verzonnen factuur: dozen van 24, en waar hij bij hoort. */
interface Regel { naam: string; product?: string; nieuw?: { naam: string; type?: string; pct?: number }; prijs?: number; btw?: number | null; dozen?: number }
interface Klaar { dossierId: string; invoerId: string; regels: { id: string; volgorde: number }[] }

describe.skipIf(!lokaal)('van levering naar schap (testdatabase)', () => {
    const sb = lokaal ? createClient(url, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }) : (null as never);
    const merk = `S${Math.floor(Math.random() * 1e7)}`;
    let baas: SupabaseClient, leverancierId = 0, volgnr = 0, bierplek = '', voorplek = '', lade = '';
    const eis = <T>(r: { data: unknown; error: { message: string; code?: string } | null }): T => { if (r.error) throw new Error(`${r.error.code ?? ''} ${r.error.message}`); return r.data as T; };

    /** Een product dat al goed verkoopt: € 3,75, 21% btw, 15 cent statiegeld, ingekocht voor € 2,00. */
    async function product(naam: string, o: Rij = {}, artikelen: Rij[] = [{}], plek: string | null = bierplek): Promise<string> {
        const id = eis<{ id: string }>(await sb.from('winkel_producten').insert({
            organization_id: ORG, naam: `${merk} ${naam}`, type: 'bier', eenheid: 'stuk', btw_pct: 21, winkelprijs_incl_cents: 375, inkoop_excl_cents: 200, statiegeld_cents: 15, alcohol: true, alcohol_pct: 6, actief: true, ean: null, ...o,
        }).select('id').single()).id;
        for (const a of artikelen) await artikel(id, naam, a);
        if (plek) eis(await sb.from('winkel_plaatsingen').insert({ organization_id: ORG, product_id: id, locatie_id: plek, rol: 'verkoop' }).select());
        return id;
    }
    async function artikel(productId: string, naam: string, o: Rij = {}) {
        const a = eis<{ id: string }>(await sb.from('winkel_artikelen').insert({ organization_id: ORG, slug: `${merk}-${randomUUID()}`.toLowerCase(), naam: `${merk} ${naam}`, prijs_cents: 375, btw_pct: 21, actief: true, publiek: false, alcohol: true, kanalen: ['toonbank'], ...o }).select('id').single());
        eis(await sb.from('winkel_artikel_slots').insert({ organization_id: ORG, artikel_id: a.id, slot_type: 'bier', naam: 'fles', hoeveelheid: 1, standaard_product_id: productId }).select());
        return a.id;
    }
    const lees = async (id: string) => eis<Rij>(await sb.from('winkel_producten').select('winkelprijs_incl_cents, statiegeld_cents, btw_pct, inkoop_excl_cents, actief, voorraad, ean, foto, pagina_status').eq('id', id).single());
    /** Wat de kassa ziet, op naam. */
    const kassa = async (naam: string) => {
        const c = eis<{ artikelen: Rij[]; producten: Rij[] }>(await sb.rpc('toonbank_catalogus', { p_org: ORG }));
        return c.artikelen.filter((a) => a.naam === `${merk} ${naam}`).map((a) => ({ prijs: a.prijs_cents, btw: a.btw_pct, actief: a.actief, statiegeld: c.producten.find((p) => p.product_id === (a.onderdelen as Rij[])[0].product_id)?.statiegeld_cents }));
    };

    /** Van factuur tot geteld, zoals het kantoor het doet. De ketting hoort in schaduw of echt te beginnen. */
    async function geteld(regels: Regel[], o: { extra?: Partial<Factuurregel>[]; modus?: 'echt' | 'schaduw' } = {}): Promise<Klaar> {
        const nummer = `${merk}-${++volgnr}`, bericht = `${nummer}-${randomUUID()}`;
        const [post] = await bewaarPost(sb, ORG, { berichtId: bericht, kanaal: 'mail', afzender: 'factuur@proef.test', onderwerp: nummer, aankomst: new Date().toISOString(), bijlagen: [{ naam: 'factuur.pdf', mime: 'application/pdf', grootte: 9000, hash: createHmac('sha256', 'proef').update(bericht).digest('hex') }] }, () => bericht);
        const d = await plaatsPost(sb, ORG, post.id, { leverancierId, factuurnummer: nummer, datum: '2026-12-20' });
        const regel = (nr: number, r: Partial<Factuurregel>): Factuurregel => ({ nr, omschrijving: 'x', leverancierscode: null, aantal: 1, eenheid: 'doos', inhoud: 24, prijsCents: 4800, regeltotaalCents: (r.aantal ?? 1) * (r.prijsCents ?? 4800), btwPct: 21, vindplaats: null, ...r });
        const lezing: Lezing = {
            kop: { factuurnummer: nummer, datum: '20-12-2026', valuta: 'EUR', leverancierNaam: 'Schaphandel', btwNummer: null, kvk: null, iban: null, orderref: null, totaalExclCents: null, btwCents: [], totaalInclCents: null },
            regels: [...regels.map((r, i) => regel(i + 1, { omschrijving: r.naam, aantal: r.dozen ?? 1, prijsCents: r.prijs ?? 4800, btwPct: r.btw === undefined ? 21 : r.btw })), ...(o.extra ?? []).map((r, i) => regel(regels.length + i + 1, r))],
            nietGevonden: [], verdacht: [], herkomst: 'pdf_tekst',
        };
        const keten = eis<{ id: string }>(await sb.from('kantoor_ketens').insert({ organization_id: ORG, soort: 'levering', bron_type: 'kantoor_post', bron_id: post.id, titel: nummer, modus: o.modus ?? 'echt', plan: { stap: 'geplaatst', dossier_id: d.dossierId, lezing, natelling: { sluit: true } } }).select('id').single());
        const klaar = await zetTellingKlaar(sb, ORG, keten.id);
        if (!('invoerId' in klaar)) throw new Error(JSON.stringify(klaar));
        const lijst = eis<{ id: string; volgorde: number }[]>(await sb.from('voorraad_invoer_regels').select('id, volgorde').eq('invoer_id', klaar.invoerId).order('volgorde'));
        for (const [i, r] of regels.entries()) {
            if (r.product) eis(await baas.rpc('kantoor_koppeling_zet', { p_org: ORG, p_regel: lijst[i].id, p_product: r.product, p_factor: 24 }));
            if (r.nieuw) eis(await baas.rpc('kantoor_regel_nieuw', { p_org: ORG, p_regel: lijst[i].id, p_naam: `${merk} ${r.nieuw.naam}`, p_type: r.nieuw.type ?? 'bier', p_factor: 24, p_alcohol_pct: r.nieuw.pct ?? null }));
            await tel(lijst[i].id, (r.dozen ?? 1) * 24);
        }
        return { dossierId: d.dossierId, invoerId: klaar.invoerId, regels: lijst };
    }
    const tel = async (id: string, stuks: number) => eis(await baas.from('voorraad_invoer_regels').update({ geteld_dozen: 0, geteld_los: stuks, geteld_kapot: 0, ontvangen_aantal: stuks, afgetikt_at: new Date().toISOString() }).eq('id', id).select().single());
    const leg = (k: Klaar) => legSchapVoor(sb, ORG, k.dossierId, k.invoerId, true);
    const boek = async (k: Klaar) => expect(await boekLevering(sb, ORG, k.invoerId)).toMatchObject({ stand: 'geboekt' });
    const kaart = async (k: Klaar): Promise<Schaplevering> => { const [s] = await leesSchap(sb, ORG, k.invoerId); expect(s).toBeDefined(); return s; };
    const ja = async (s: { besluitId: string | null; versie: number | null }) => expect(await keurGoed(baas, ORG, s.besluitId!, s.versie!)).toEqual({ ok: true });
    const taken = async (k: Klaar) => eis<{ object: string; versie: number; taakstatus: string }[]>(await sb.from('kantoor_opdrachten').select('object, versie, taakstatus').eq('dossier_id', k.dossierId).eq('taak_id', 'SCHAP-01').order('object').order('versie')).map((t) => `${t.object} v${t.versie} ${t.taakstatus}`);
    /** Zelfde database, maar bij deze functie valt de verbinding weg: ervoor, of net nadat het gebeurd is. */
    const storing = (functie: string, gebeurd: boolean) => new Proxy(sb, { get: (c, k) => (k === 'rpc' ? async (f: string, p: object) => { if (f !== functie) return c.rpc(f, p); if (gebeurd) await c.rpc(f, p); return { data: null, error: { code: '', message: 'verbinding weg' } }; } : Reflect.get(c, k)) }) as SupabaseClient;

    beforeAll(async () => {
        baas = alsGebruiker(EIGENAAR);
        const plek = async (code: string, naam: string, soort: string, parent_id: string | null) => eis<{ id: string }>(await sb.from('opslag_locaties').upsert({ organization_id: ORG, code, naam, soort, parent_id }, { onConflict: 'organization_id,code' }).select('id').single()).id;
        const winkel = await plek('WINKEL', 'Winkel', 'ruimte', null);
        bierplek = await plek('BIER', 'Bierwand', 'afdeling', winkel); voorplek = await plek('VOOR', 'Voorin', 'afdeling', winkel); lade = await plek('LADE', 'Lade in de keuken', 'lade', null);
        leverancierId = eis<{ id: number }>(await sb.from('leveranciers').insert({ organization_id: ORG, naam: `Schaphandel ${merk}`, type: 'inkoop' }).select('id').single()).id;
        eis(await sb.from('kantoor_kettingsoorten').update({ modus: 'echt' }).eq('soort', 'levering').select());
    });
    afterAll(async () => {
        eis(await sb.from('kantoor_kettingsoorten').update({ modus: 'schaduw' }).eq('soort', 'levering').select());
        eis(await sb.from('winkel_artikelen').delete().eq('organization_id', ORG).select('id'));
        eis(await sb.from('winkel_plaatsingen').delete().eq('organization_id', ORG).select('id'));
        eis(await sb.from('winkel_producten').update({ actief: false, pagina_status: 'geen' }).eq('organization_id', ORG).select('id'));
    });

    it('zelfde prijs: geen vraag en meteen verkoopbaar; duurder en nieuw: één kaart, één ja, goede prijs en statiegeld op de kassa', async () => {
        const blond = await product('Blond'), dubbel = await product('Dubbel', { winkelprijs_incl_cents: 300, inkoop_excl_cents: 150 }, [{ prijs_cents: 300 }]);
        const k = await geteld([{ naam: 'Blond 24x33cl', product: blond }, { naam: 'Dubbel 24x33cl', product: dubbel }, { naam: 'Tripel 24x33cl', nieuw: { naam: 'Tripel', pct: 8 } }],
            { extra: [{ omschrijving: 'Vracht', aantal: 1, eenheid: null, inhoud: null, prijsCents: 720, regeltotaalCents: 720, bijkomend: true }] });
        expect(await leg(k)).toBe(1);
        expect(await leg(k)).toBe(1);
        expect(await taken(k)).toEqual(['schap#1 v1 akkoord_nodig']);

        const s = await kaart(k);
        expect(s).toMatchObject({ stand: 'vraag', kanJa: true, veranderd: false, gedaan: [], bleef: [], afdelingen: expect.arrayContaining([{ id: bierplek, naam: 'Bierwand' }, { id: voorplek, naam: 'Voorin' }]) });
        expect(s.afdelingen.map((a) => a.id)).not.toContain(lade);
        expect(s.voorstel.regels.map((r) => [r.regel, r.soort, r.inkoop_cents, r.oud?.inkoop_cents ?? null, r.vracht_cents, r.statiegeld_cents, r.mist])).toEqual([[2, 'bekend', 200, 150, 10, 15, []], [3, 'nieuw', 200, null, 10, null, ['statiegeld']]]);
        expect(s.kaart.regels.map((r) => [r.plek, r.mist])).toEqual([['Bierwand', []], ['Bierwand', ['het statiegeld']]]);
        /* Zonder ja en zonder boeking gebeurt er niets. */
        expect(await zetSchap(sb, ORG, k.invoerId)).toEqual({ stand: 'niet_geboekt' });

        const w = await wijzigSchap(sb, ORG, { besluitId: s.besluitId, versie: s.versie, wijzigingen: [{ regel: 3, statiegeld_cents: 15, afdeling_id: voorplek }] });
        expect(w).toMatchObject({ ok: true, versie: 2, veranderd: false, kaart: { regels: [{ gaat_mee: true }, { gaat_mee: true, plek: 'Voorin', statiegeld: '€ 0,15' }] } });
        await boek(k);
        expect(await lees(blond)).toMatchObject({ voorraad: 24, winkelprijs_incl_cents: 375 });
        expect(await kassa('Blond')).toMatchObject([{ prijs: 375, actief: true, statiegeld: 15 }]);
        /* Boeken verandert de inkoop op het product, niet de vraag en niet de versie. */
        expect(await leg(k)).toBe(1);
        expect(await zetSchap(sb, ORG, k.invoerId)).toEqual({ stand: 'klaar', gezet: 0, veranderd: false, vragen: 1 });
        expect(await kassa('Tripel')).toEqual([]);
        expect(await kassa('Dubbel')).toMatchObject([{ prijs: 300 }]);
        const na = await kaart(k);
        expect([na.versie, na.veranderd, na.kanJa]).toEqual([2, false, true]);

        if (!w.ok) throw new Error('niet bewaard');
        await ja(w);
        const uit = await Promise.all([1, 2, 3].map(() => zetSchap(sb, ORG, k.invoerId)));
        for (const u of uit) expect(u).toMatchObject({ stand: 'klaar', vragen: 0, veranderd: false });
        expect(uit.reduce((n, u) => n + ('gezet' in u ? u.gezet : 0), 0)).toBe(2);
        expect(await zetSchap(sb, ORG, k.invoerId)).toMatchObject({ stand: 'klaar', gezet: 0, vragen: 0 });

        const prijs = (nr: number) => s.voorstel.regels.find((r) => r.regel === nr)!.prijs_cents;
        expect(prijs(2)).toBeGreaterThan(300);
        expect(await kassa('Dubbel')).toEqual([{ prijs: prijs(2), btw: 21, actief: true, statiegeld: 15 }]);
        expect(await kassa('Tripel')).toEqual([{ prijs: prijs(3), btw: 21, actief: true, statiegeld: 15 }]);
        const [tripel] = eis<Rij[]>(await sb.from('winkel_producten').select('voorraad, actief, ean, foto, pagina_status, allergenen, tht').eq('organization_id', ORG).eq('naam', `${merk} Tripel`));
        /* Voorraad één keer, en niets verzonnen: geen barcode, foto, allergenen of houdbaarheid, en niets live. */
        expect(tripel).toEqual({ voorraad: 24, actief: true, ean: null, foto: null, pagina_status: 'concept', allergenen: null, tht: null });
        expect(eis<Rij[]>(await sb.from('winkel_producten').select('id').eq('organization_id', ORG).eq('naam', `${merk} Tripel`))).toHaveLength(1);
        expect(await taken(k)).toEqual(['schap#1 v1 verouderd', 'schap#1 v2 uitgevoerd']);
        expect(await leesSchap(sb, ORG, k.invoerId)).toEqual([]);
        expect(await leveringenVan(sb, ORG, [w.besluitId!])).toEqual([k.invoerId]);

        /* Een ander bedrijf ziet er niets van en kan er niets mee, ook niet met de goede nummers. */
        expect(await leesSchap(sb, ANDER, k.invoerId)).toEqual([]);
        expect(await zetSchap(sb, ANDER, k.invoerId)).toEqual({ stand: 'schaduw' });
        expect(await legSchapVoor(sb, ANDER, k.dossierId, k.invoerId, true)).toBe(0);
        expect(await wijzigSchap(sb, ANDER, { besluitId: w.besluitId!, versie: w.versie!, wijzigingen: [] })).toEqual({ ok: false, reden: 'veranderd' });
        expect(await leveringenVan(sb, ANDER, [w.besluitId!])).toEqual([]);
        expect(eis<unknown[]>(await alsGebruiker(BUITEN).from('kantoor_keuzes').select('id').eq('id', w.besluitId!))).toEqual([]);
        expect(await wijzigSchap(sb, ORG, { besluitId: w.besluitId!, versie: w.versie!, wijzigingen: [] })).toEqual({ ok: false, reden: 'al_beslist' });
    });

    it.each([['voordat', false], ['nadat', true]])('valt de verbinding weg %s het schap gezet is, dan maakt nog eens aanroepen het af, één keer', async (naam, gebeurd) => {
        const eigen = `Storing ${naam}`, blijft = `Blijft ${naam}`, k = await geteld([{ naam: `${eigen} 24x33cl`, nieuw: { naam: eigen, pct: 6 } }, { naam: `${blijft} 24x33cl`, nieuw: { naam: blijft, pct: 6 } }]);
        await leg(k); await boek(k);
        const s = await kaart(k), w = await wijzigSchap(sb, ORG, { besluitId: s.besluitId, versie: s.versie, wijzigingen: [{ regel: 1, statiegeld_cents: 0 }] });
        if (!w.ok) throw new Error('niet bewaard');
        await ja(w);
        await expect(zetSchap(storing('kantoor_schap_zet', gebeurd), ORG, k.invoerId)).rejects.toThrow('verbinding weg');
        expect(await kassa(eigen)).toHaveLength(gebeurd ? 1 : 0);
        /* Ook als het misgaat bij het klaarleggen van de tweede ronde. */
        await expect(zetSchap(storing('kantoor_besluit_vraag', false), ORG, k.invoerId)).rejects.toThrow('verbinding weg');
        expect(await zetSchap(sb, ORG, k.invoerId)).toEqual({ stand: 'klaar', gezet: 0, veranderd: false, vragen: 1 });
        expect(await kassa(eigen)).toEqual([{ prijs: s.voorstel.regels[0].prijs_cents, btw: 21, actief: true, statiegeld: 0 }]);
        const twee = await kaart(k);
        expect(twee).toMatchObject({ stand: 'vraag', kanJa: false, gedaan: [{ regel: 1, naam: `${merk} ${eigen}` }], voorstel: { regels: [{ regel: 2, soort: 'nieuw', mist: ['statiegeld'] }] } });
        expect(await taken(k)).toEqual(['schap#1 v1 verouderd', 'schap#1 v2 uitgevoerd', 'schap#2 v1 akkoord_nodig']);
    });

    it('is het product veranderd tussen de vraag en het ja, dan komt de vraag vers terug, met zijn eigen keuze en de oude inkoop', async () => {
        const id = await product('Wissel', { inkoop_excl_cents: 180 });
        const k = await geteld([{ naam: 'Wissel 24x33cl', product: id }]);
        await leg(k); await boek(k);
        const s = await kaart(k), w = await wijzigSchap(sb, ORG, { besluitId: s.besluitId, versie: s.versie, wijzigingen: [{ regel: 1, prijs_cents: 425 }] });
        if (!w.ok) throw new Error('niet bewaard');
        eis(await sb.from('winkel_producten').update({ statiegeld_cents: 25 }).eq('id', id).select());
        expect(await kaart(k)).toMatchObject({ veranderd: true, kanJa: false });
        await ja(w);
        expect(await zetSchap(sb, ORG, k.invoerId)).toEqual({ stand: 'klaar', gezet: 0, veranderd: true, vragen: 1 });
        expect(await kassa('Wissel')).toMatchObject([{ prijs: 375 }]);
        const vers = await kaart(k);
        expect(vers).toMatchObject({ kanJa: true, veranderd: false, voorstel: { regels: [{ prijs_cents: 425, prijs_van: 'zelf', statiegeld_cents: 25, oud: { inkoop_cents: 180 } }] } });
        expect(vers.kaart.waarschuwing).toContain('nadat je ja zei');
        /* Nog eens kijken stelt de vraag niet opnieuw. */
        await zetSchap(sb, ORG, k.invoerId);
        expect((await kaart(k)).versie).toBe(vers.versie);

        /* Hij wijzigt op een oude kaart: niet bewaren. Op de goede kaart, terwijl de prijs net ergens anders veranderde: wel, maar eerst laten zien. */
        expect(await wijzigSchap(sb, ORG, { besluitId: s.besluitId, versie: s.versie, wijzigingen: [{ regel: 1, prijs_cents: 1 }] })).toEqual({ ok: false, reden: 'veranderd' });
        for (const [tabel, vak] of [['winkel_artikelen', 'prijs_cents'], ['winkel_producten', 'winkelprijs_incl_cents']]) eis(await sb.from(tabel).update({ [vak]: 395 }).eq('naam', `${merk} Wissel`).select());
        const n = await wijzigSchap(sb, ORG, { besluitId: vers.besluitId, versie: vers.versie, wijzigingen: [{ regel: 1, prijs_cents: null }] });
        expect(n).toMatchObject({ ok: true, veranderd: true, versie: vers.versie + 1, kaart: { regels: [{ prijs: '€ 3,95' }] } });
        if (!n.ok) throw new Error('niet bewaard');
        await ja(n);
        expect(await zetSchap(sb, ORG, k.invoerId)).toMatchObject({ gezet: 1, vragen: 0 });
        expect(await kassa('Wissel')).toEqual([{ prijs: 395, btw: 21, actief: true, statiegeld: 25 }]);
    });

    it('opnieuw geteld of gekoppeld na een ja: alleen als het voorstel anders wordt telt het ja niet meer', async () => {
        const a = await product('Telling A', { inkoop_excl_cents: 180 }), b = await product('Telling B', { inkoop_excl_cents: 180 });
        const k = await geteld([{ naam: 'Telling A 24x33cl', product: a }, { naam: 'Telling B 24x33cl', product: b }]);
        await leg(k); await ja(await kaart(k));
        await tel(k.regels[1].id, 23);
        expect(await leg(k)).toBe(0);
        expect(await kaart(k)).toMatchObject({ stand: 'goedgekeurd', versie: 1 });
        await tel(k.regels[1].id, 0);
        expect(await leg(k)).toBe(1);
        expect(await kaart(k)).toMatchObject({ stand: 'vraag', versie: 2, voorstel: { regels: [{ regel: 1 }] } });
        /* Niets meer binnen: niets meer te vragen. Toch wel: een nieuwe vraag. */
        await tel(k.regels[0].id, 0);
        expect(await leg(k)).toBe(0);
        expect(await leesSchap(sb, ORG, k.invoerId)).toEqual([]);
        await tel(k.regels[0].id, 24);
        expect(await leg(k)).toBe(1);
        const s = await kaart(k);
        /* Nee is nee, tot er iets anders geteld is. */
        expect(await kiesBesluit(baas, ORG, s.besluitId, s.versie, 'afwijzen', 'later')).toEqual({ ok: true });
        expect(await leg(k)).toBe(0);
        await tel(k.regels[1].id, 24);
        expect(await leg(k)).toBe(1);
        expect((await kaart(k)).voorstel.regels).toHaveLength(2);
    });

    it('wat bleef liggen komt één keer terug, en daarna pas weer als er iets veranderd is', async () => {
        const goed = await product('Rond goed', { inkoop_excl_cents: 180 }), dicht = await product('Rond dicht', { slug: `${merk}-dicht`.toLowerCase(), pagina_status: 'live', actief: false }, [{ actief: false }]);
        const k = await geteld([{ naam: 'Rond goed 24x33cl', product: goed }, { naam: 'Rond dicht 24x33cl', product: dicht }]);
        await leg(k); await boek(k); await ja(await kaart(k));
        expect(await zetSchap(sb, ORG, k.invoerId)).toMatchObject({ gezet: 1, vragen: 1 });
        const twee = await kaart(k);
        expect(twee).toMatchObject({ stand: 'vraag', kanJa: false, voorstel: { regels: [{ regel: 2, mist: ['site'] }] } });
        expect(twee.kaart.regels[0].mist).toEqual(['jouw knop voor de site: daar is het nu niet te koop']);
        /* Tikt er toch iemand op ja, dan gebeurt er niets en komt er geen derde ronde. */
        await ja(twee);
        for (const _ of [1, 2, 3]) expect(await zetSchap(sb, ORG, k.invoerId)).toMatchObject({ gezet: 0, vragen: 0 });
        expect(await taken(k)).toEqual(['schap#1 v1 uitgevoerd', 'schap#2 v1 uitgevoerd']);
        const wacht = await kaart(k);
        expect(wacht).toMatchObject({ stand: 'wacht', kanJa: false, gedaan: [{ regel: 1, product_id: goed, prijs_cents: 375 }], bleef: [{ regel: 2, naam: `${merk} Rond dicht`, waarom: ['jouw knop voor de site: daar is het nu niet te koop'] }] });
        /* Hij zet het zelf op de site te koop: dan is er iets veranderd en kan het mee. */
        eis(await sb.from('winkel_artikelen').update({ actief: true }).eq('naam', `${merk} Rond dicht`).select());
        eis(await sb.from('winkel_producten').update({ actief: true, statiegeld_cents: 10 }).eq('id', dicht).select());
        const w = await wijzigSchap(sb, ORG, { besluitId: wacht.besluitId, versie: wacht.versie, wijzigingen: [{ regel: 2, statiegeld_cents: 15 }] });
        /* Er is niets meer te vragen: het verkoopt al, met de inkoop die er stond. */
        expect(w).toMatchObject({ ok: true, kaart: null });
        expect(await leesSchap(sb, ORG, k.invoerId)).toEqual([]);
    });

    it('wat bleef liggen kan hij sluiten: het is weg en komt niet terug, en wat al klaarstond blijft', async () => {
        const goed = await product('Sluit goed', { inkoop_excl_cents: 180 }), k = await geteld([{ naam: 'Sluit goed 24x33cl', product: goed }, { naam: 'Sluit nieuw 24x33cl', nieuw: { naam: 'Sluit nieuw' } }]);
        await leg(k); await boek(k); const een = await kaart(k); await ja(een);
        await zetSchap(sb, ORG, k.invoerId);
        if ((await kaart(k)).stand === 'vraag') { await ja(await kaart(k)); await zetSchap(sb, ORG, k.invoerId); }
        const wacht = await kaart(k), voor = (await taken(k)).length;
        expect(wacht.stand).toBe('wacht');
        expect(await sluitSchap(sb, ORG, { besluitId: een.besluitId, versie: 99 })).toEqual({ ok: false, reden: 'veranderd' });
        expect(await sluitSchap(sb, ANDER, wacht)).toEqual({ ok: false, reden: 'veranderd' });
        expect(await sluitSchap(sb, ORG, wacht)).toEqual({ ok: true });
        expect(await leesSchap(sb, ORG, k.invoerId)).toEqual([]);
        expect(await zetSchap(sb, ORG, k.invoerId)).toMatchObject({ gezet: 0, vragen: 0 });
        expect(await leesSchap(sb, ORG, k.invoerId)).toEqual([]);
        const na = await taken(k);
        expect([na.length, na.at(-1)]).toEqual([voor + 1, `schap#${voor + 1} v1 verouderd`]);
        expect(await lees(goed)).toMatchObject({ actief: true, inkoop_excl_cents: 200 });
    });

    it('geboekt met een ja, en dan de schakelaar uit en weer aan: het ja gaat niet meer naar de kassa en hij kan de kaart sluiten', async () => {
        const id = await product('Schakel', { inkoop_excl_cents: 180 }), k = await geteld([{ naam: 'Schakel 24x33cl', product: id, prijs: 7200 }]);
        await leg(k);
        const s = await kaart(k); await ja(s);
        expect(await sluitSchap(sb, ORG, s)).toEqual({ ok: false, reden: 'loopt' });
        /* Boeken met een storing bij het schap: het ja blijft liggen. */
        await boekLevering(storing('kantoor_schap_zet', false), ORG, k.invoerId);
        expect(await kaart(k)).toMatchObject({ stand: 'goedgekeurd' });
        const zet = async (modus: string) => eis(await sb.from('kantoor_kettingsoorten').update({ modus }).eq('soort', 'levering').select());
        await zet('schaduw'); await zet('echt');
        expect(await zetSchap(sb, ORG, k.invoerId)).toEqual({ stand: 'schaduw' });
        expect(await lees(id)).toMatchObject({ winkelprijs_incl_cents: 375 });
        expect(await sluitSchap(sb, ORG, await kaart(k))).toEqual({ ok: true });
        expect(await leesSchap(sb, ORG, k.invoerId)).toEqual([]);
    });

    it('op gewicht: een andere inkoop staat op de kaart, en na het ja op de rest komt er geen tweede vraag over', async () => {
        const kaas = await product('Kaas', { type: 'kaas', eenheid: 'gram', prijs_per: 100, btw_pct: 9, winkelprijs_incl_cents: 250, inkoop_excl_cents: 50, statiegeld_cents: 0, alcohol: false, alcohol_pct: null }, []);
        const bier = await product('Bij kaas', { inkoop_excl_cents: 180 });
        const k = await geteld([{ naam: 'Kaas', product: kaas, prijs: 24, btw: 9 }, { naam: 'Bij kaas 24x33cl', product: bier }]);
        expect(await leg(k)).toBe(1);
        const s = await kaart(k);
        expect(s.kaart.waarschuwing).toMatch(/de inkoop ging van € 0,50 naar € 1,00 per 100 gram/);
        expect(s.kaart.regels.map((r) => [r.gaat_mee, r.per])).toEqual([[false, '100 gram'], [true, undefined]]);
        await ja(s); await boek(k); await zetSchap(sb, ORG, k.invoerId);
        expect(await leesSchap(sb, ORG, k.invoerId)).toEqual([]);
        expect(await lees(kaas)).toMatchObject({ winkelprijs_incl_cents: 250, inkoop_excl_cents: 100 });
        /* Alleen de kaas: hij zegt Gezien, en ook na het boeken is het klaar. */
        eis(await sb.from('winkel_producten').update({ inkoop_excl_cents: 50 }).eq('id', kaas).select());
        const l = await geteld([{ naam: 'Kaas', product: kaas, prijs: 24, btw: 9 }]);
        expect(await leg(l)).toBe(1);
        const alleen = await kaart(l);
        expect(alleen.kanJa).toBe(false);
        expect(await kiesBesluit(baas, ORG, alleen.besluitId, alleen.versie, 'afwijzen', 'Gezien.')).toMatchObject({ ok: true });
        await boek(l);
        expect(await leesSchap(sb, ORG, l.invoerId)).toEqual([]);
    });

    it('toch aanpassen: zonder wijziging trekt hij zijn ja in, en dan boekt het schap niet mee', async () => {
        const id = await product('Terugkomen', { inkoop_excl_cents: 180 }), k = await geteld([{ naam: 'Terugkomen 24x33cl', product: id }]);
        await leg(k); const s = await kaart(k); await ja(s);
        expect(await wijzigSchap(sb, ORG, { besluitId: s.besluitId, versie: s.versie, wijzigingen: [] })).toMatchObject({ ok: true, besluitId: expect.any(String) });
        expect((await kaart(k)).stand).toBe('vraag');
        await boek(k);
        expect(await kaart(k)).toMatchObject({ stand: 'vraag', gedaan: [] });
    });

    it('in schaduw gebeurt er niets, ook niet na een ja', async () => {
        const id = await product('Schaduw', { inkoop_excl_cents: 180 }), k = await geteld([{ naam: 'Schaduw 24x33cl', product: id }], { modus: 'schaduw' }), was = await lees(id);
        expect(await legSchapVoor(sb, ORG, k.dossierId, k.invoerId, false)).toBe(1);
        await ja(await kaart(k));
        expect(await zetSchap(sb, ORG, k.invoerId)).toEqual({ stand: 'schaduw' });
        expect(await boekLevering(sb, ORG, k.invoerId)).toEqual({ stand: 'schaduw' });
        expect(await lees(id)).toEqual(was);
        expect(await kaart(k)).toMatchObject({ stand: 'goedgekeurd', gedaan: [] });
        expect(await sluitSchap(sb, ORG, await kaart(k))).toEqual({ ok: true });
        expect(await leesSchap(sb, ORG, k.invoerId)).toEqual([]);
    });

    it('zegt hij dat het dezelfde verpakking is, dan vraagt het kantoor het bij de volgende levering niet weer', async () => {
        const id = await product('Koker fles 33cl'), regel = { naam: 'Koker blik 24x33cl', product: id };
        const k = await geteld([regel]);
        expect(await leg(k)).toBe(1);
        expect((await kaart(k)).kaart.waarschuwing).toContain('andere verpakking');
        eis(await sb.from('voorraad_invoer_regels').update({ concept: { verpakking_akkoord: id } }).eq('id', k.regels[0].id).select());
        expect(await leg(k)).toBe(0);
        expect(await leg(await geteld([regel]))).toBe(0);
        /* Hangt de regel aan een ander product, dan geldt dat akkoord niet. */
        const anders = await product('Ander fles 33cl');
        expect(await leg(await geteld([{ naam: 'Koker blik 24x33cl', product: anders }]))).toBe(1);
    });

    it('verbetert hij vóór het boeken het percentage op de kaart, dan is één ja genoeg', async () => {
        const k = await geteld([{ naam: 'Procent 24x33cl', nieuw: { naam: 'Procent', pct: 6 } }]);
        await leg(k);
        const s = await kaart(k), w = await wijzigSchap(sb, ORG, { besluitId: s.besluitId, versie: s.versie, wijzigingen: [{ regel: 1, statiegeld_cents: 10, alcohol_pct: 6.5 }] });
        if (!w.ok || !w.kaart) throw new Error('niet bewaard');
        expect(w.kaart.regels[0]).toMatchObject({ alcohol: '6,5%', alcohol_was: '6%', achttien_plus: true });
        await ja(w);
        /* Boeken voert het ja meteen uit. */
        expect(await boekLevering(sb, ORG, k.invoerId)).toMatchObject({ stand: 'geboekt', schap: { stand: 'klaar', gezet: 1, veranderd: false, vragen: 0 } });
        expect(eis<Rij[]>(await sb.from('winkel_producten').select('alcohol, alcohol_pct').eq('organization_id', ORG).eq('naam', `${merk} Procent`))).toEqual([{ alcohol: true, alcohol_pct: 6.5 }]);
    });

    it('wordt de regel bij Uitpakken een ander nieuw bier, dan komt er niets van de oude keuzes op de kassa', async () => {
        const k = await geteld([{ naam: 'Omzet 24x33cl', nieuw: { naam: 'Malt', pct: 0 } }]);
        await leg(k);
        const s = await kaart(k), w = await wijzigSchap(sb, ORG, { besluitId: s.besluitId, versie: s.versie, wijzigingen: [{ regel: 1, statiegeld_cents: 0, btw_pct: 9, alcohol_pct: 0.3, prijs_cents: 295 }] });
        if (!w.ok) throw new Error('niet bewaard');
        await ja(w);
        eis(await baas.rpc('kantoor_regel_nieuw', { p_org: ORG, p_regel: k.regels[0].id, p_naam: `${merk} Zware`, p_type: 'bier', p_factor: 24, p_alcohol_pct: 9 }));
        await tel(k.regels[0].id, 24);
        expect(await leg(k)).toBe(1);
        const vers = await kaart(k);
        expect(vers).toMatchObject({ stand: 'vraag', kanJa: false, voorstel: { regels: [{ naam: `${merk} Zware`, btw_pct: 21, alcohol_pct: 9, statiegeld_cents: null }] }, kaart: { regels: [{ achttien_plus: true }] } });
        expect(vers.kaart.waarschuwing).toContain('Kijk na wat je daar eerder zelf invulde');
        /* Zegt hij gewoon weer hoeveel statiegeld erop zit, dan gaat het met 18+ naar de kassa. */
        const n = await wijzigSchap(sb, ORG, { besluitId: vers.besluitId, versie: vers.versie, wijzigingen: [{ regel: 1, statiegeld_cents: 10 }] });
        if (!n.ok) throw new Error('niet bewaard');
        await boek(k); await ja(n);
        expect(await zetSchap(sb, ORG, k.invoerId)).toMatchObject({ gezet: 1, vragen: 0, veranderd: false });
        expect(eis<Rij[]>(await sb.from('winkel_producten').select('btw_pct, alcohol, alcohol_pct').eq('organization_id', ORG).eq('naam', `${merk} Zware`))).toEqual([{ btw_pct: 21, alcohol: true, alcohol_pct: 9 }]);
    });

    it('twee regels met hetzelfde bier: de duurste inkoop staat op de kaart en de database neemt hem aan', async () => {
        const id = await product('Tweemaal', { winkelprijs_incl_cents: 300, inkoop_excl_cents: 150 }, [{ prijs_cents: 300 }]);
        const k = await geteld([{ naam: 'Tweemaal 24x33cl', product: id }, { naam: 'Tweemaal 24x33cl', product: id, prijs: 0 }]);
        expect(await leg(k)).toBe(1);
        const s = await kaart(k);
        expect(s.voorstel.regels).toMatchObject([{ regel: 1, inkoop_cents: 200, prijs_van: 'berekend' }]);
        await boek(k); await ja(s);
        expect(await zetSchap(sb, ORG, k.invoerId)).toEqual({ stand: 'klaar', gezet: 1, veranderd: false, vragen: 0 });
        expect(await kassa('Tweemaal')).toMatchObject([{ prijs: s.voorstel.regels[0].prijs_cents }]);
    });

    it('een nieuw product met een naam die er al is: de kaart waarschuwt, vóór en na het boeken', async () => {
        await product('Zelfde naam');
        const k = await geteld([{ naam: 'Zelfde naam 24x33cl', nieuw: { naam: 'zelfde  Naam', pct: 6 } }]), dubbel = ['Er is al een product met deze naam. Met dit ja komen er twee op de kassa. Klopt dat?'];
        await leg(k);
        const s = await kaart(k);
        expect(s.kaart.regels[0].let_op).toEqual(dubbel);
        await boek(k);
        expect(await kaart(k)).toMatchObject({ versie: s.versie, veranderd: false });
    });

    it('de app zegt vooraf precies wat de database overslaat, en welke andere artikelen meegaan', async () => {
        const slug = (n: string) => `${merk}-${n}`.toLowerCase(), web = { kanalen: ['webshop'], publiek: true };
        const live = (n: string) => ({ slug: slug(n), pagina_status: 'live', inkoop_excl_cents: 180 });
        const duur = { inkoop_excl_cents: 180 };
        const gevallen: [string, string[], Rij?, Rij[]?, (string | null)?, Partial<Regel>?][] = [
            ['goed', [], duur],
            ['twee op de kassa', ['artikel'], duur, [{}, {}]],
            ['een van twee aan', [], duur, [{}, { actief: false }]],
            ['fles en koker allebei aan', [], duur, [{ prijs_cents: 695 }, {}]],
            ['twee aan, geen voor de productprijs', ['artikel'], duur, [{ prijs_cents: 695 }, { prijs_cents: 395 }]],
            ['fles en koker allebei uit', ['artikel'], duur, [{ prijs_cents: 695, actief: false }, { actief: false }]],
            ['alleen op de webshop', [], duur, [web]],
            ['twee op de webshop', ['artikel'], duur, [web, { ...web, prijs_cents: null }]],
            ['webshop met eigen prijs', [], duur, [{ ...web, prijs_cents: 999 }]],
            ['kassa en webshop samen', [], duur, [{}, web, { ...web, prijs_cents: 999 }, { ...web, prijs_cents: null }]],
            ['adres al bezet', ['slug'], { ...duur, slug: slug('bezet') }, [{ ...web, prijs_cents: 999, website_slug: slug('bezet') }]],
            ['live en te koop', [], live('koop')],
            ['live maar product uit', ['site'], { ...live('uit'), actief: false }],
            ['live maar artikel uit', ['site'], live('aus'), [{ actief: false }]],
            ['live zonder artikel', ['site'], live('leeg'), []],
            ['website-artikel zonder prijs', ['site'], duur, [{ ...web, prijs_cents: null, website_slug: slug('zonder') }]],
            ['live zonder percentage', ['alcoholpercentage'], { ...live('pct'), alcohol: false, alcohol_pct: null }],
            ['live zonder alcohol', [], { ...live('nul'), type: 'zuur', alcohol: false, alcohol_pct: null }],
            ['geen prijs', ['prijs'], { ...duur, type: 'zuur', winkelprijs_incl_cents: null }, []],
            ['geen btw', ['btw', 'prijs'], { ...duur, winkelprijs_incl_cents: null, statiegeld_cents: 15 }, [], bierplek, { btw: null }],
            ['geen statiegeld', ['statiegeld'], { ...duur, statiegeld_cents: 0 }, []],
            ['geen plek', ['plek'], { ...duur, type: 'krokant' }, [{}], null],
            ['plek in de keuken', ['plek'], duur, [{}], lade],
            ['doos', [], { ...duur, type: 'doos', alcohol: false, alcohol_pct: null }],
        ];
        const regels: Regel[] = [];
        for (const [naam, , o, artikelen, plek, r] of gevallen) regels.push({ naam: `${naam} 24x33cl`, product: await product(naam, o, artikelen, plek), ...r });
        /* Een pakket met twee vakken is geen artikel van dit product, en houdt dus zijn prijs. */
        const pakket = await artikel(regels[0].product!, 'pakket');
        eis(await sb.from('winkel_artikel_slots').insert({ organization_id: ORG, artikel_id: pakket, slot_type: 'bier', naam: 'nog een', hoeveelheid: 1, standaard_product_id: regels[1].product! }).select());
        const k = await geteld(regels);
        expect(await leg(k)).toBe(1);
        const s = await kaart(k), nr = (naam: string) => gevallen.findIndex((g) => g[0] === naam) + 1;
        /* Er moet wel echt iets te vergelijken zijn: elk geval staat in het voorstel. */
        expect(s.voorstel.regels.map((r) => r.regel)).toEqual(gevallen.map((_, i) => i + 1));
        const app = (v: Schapvoorstel) => Object.fromEntries(v.regels.map((r) => [gevallen[r.regel - 1][0], [...mistVoorKassa(r)].sort()]));
        const verwacht = app(s.voorstel);

        /* De database telt mist uit het voorstel ook mee. Die halen we eruit: dan zegt ze wat ze er zelf van vindt. */
        const kaal = { ...s.voorstel, regels: s.voorstel.regels.map((r) => ({ ...r, mist: [] })) };
        const [taak] = eis<{ opdracht_id: string }[]>(await sb.from('kantoor_keuzes').select('opdracht_id').eq('id', s.besluitId));
        /* Pas na het boeken: vlak daarvoor rekent het kantoor zijn eigen voorstel nog een keer uit. */
        await boek(k);
        const nieuw = await wijzigBesluit(sb, ORG, taak.opdracht_id, { ...schapvraag(kaal), voorstel: kaal as unknown as Rij });
        await ja({ besluitId: nieuw.besluitId, versie: s.versie + 1 });
        const db = eis<{ regels: { regel: number; na: { prijs_cents: number; andere_artikelen: { naam: string; prijs_cents: number | null }[] }; voor: { andere_artikelen: { prijs_cents: number | null }[] } }[]; overgeslagen: { regel: number; mist: string[] }[] }>(await sb.rpc('kantoor_schap_zet', { p_org: ORG, p_opdracht: nieuw.opdrachtId }));
        const sloeg = new Map(db.overgeslagen.map((o) => [o.regel, [...o.mist].sort()]));
        expect(verwacht).toEqual(Object.fromEntries(gevallen.map(([naam], i) => [naam, sloeg.get(i + 1) ?? []])));
        expect(verwacht).toEqual(Object.fromEntries(gevallen.map(([naam, mist]) => [naam, mist])));

        /* Wat de kaart over de andere artikelen zei, is ook wat er gebeurde. */
        const prijzen = (xs: { prijs_cents: number | null }[]) => xs.map((x) => x.prijs_cents ?? -1).sort((x, y) => x - y);
        for (const r of db.regels) {
            const v = s.voorstel.regels.find((x) => x.regel === r.regel)!;
            expect(prijzen(r.na.andere_artikelen), gevallen[r.regel - 1][0]).toEqual(prijzen((v.andere ?? []).map((x) => ({ prijs_cents: x.mee ? r.na.prijs_cents : x.prijs_cents }))));
        }
        expect(await kassa('pakket')).toMatchObject([{ prijs: 375 }]);
        const samen = s.voorstel.regels[nr('kassa en webshop samen') - 1].andere!;
        expect(samen.map((x) => [x.prijs_cents, x.mee]).sort()).toEqual([[375, true], [999, false], [null, false]].sort());
    });
});
