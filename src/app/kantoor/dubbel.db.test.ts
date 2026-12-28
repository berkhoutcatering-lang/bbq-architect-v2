/**
 * Dezelfde doos langs twee wegen: zelf binnen geboekt en geteld bij het kantoor. De echte knoppen tegen een echte database, met verzonnen gegevens.
 *
 *   TESTDB_ENV=tools/testdb/.api/ba.env npx vitest run src/app/kantoor/dubbel.db.test.ts
 *
 * Zonder TESTDB_ENV, of met een adres dat niet op deze computer staat, slaat hij zichzelf over.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { leveringBij } from '@/lib/kantoor/bestellen/blad';
import { laadLeveringen } from '@/lib/kantoor/bestellen/klaarzetten';
import { draaiLevering } from '@/lib/kantoor/dossier/levering';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';
import { alsGebruiker, alsServer, eis, factuur, factuurmail, lokaal, ruimMail } from './levering.test-helper';

const { deur } = vi.hoisted(() => ({ deur: { server: null as unknown, eigen: null as unknown, wie: '' } }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('next/server', () => ({ after: () => {} }));
vi.mock('@/lib/supabase-server', () => ({
    createServiceSupabase: () => deur.server,
    createServerSupabase: async () => { const sb = deur.eigen as SupabaseClient; return { auth: { getUser: async () => ({ data: { user: { id: deur.wie } } }) }, from: (t: string) => sb.from(t), rpc: (f: string, p: object) => sb.rpc(f, p) }; },
}));
const besluiten = await import('./besluiten/actions');
const uitpakken = await import('@/app/m/uitpakken/actions');
const { receiveOrderAction } = await import('@/app/inkoop/actions');
const { boekOntvangst, ontvangstVanInkooporder } = await import('@/app/voorraad/ontvangst/actions');
const { ontvangWinkelProduct, telWinkelProduct } = await import('@/app/voorraad/winkel/actions');
const { bestellingIsBinnen, leveringHoortErbij } = await import('./bestellen/actions');
const { laadLijst } = await import('./besluiten/laad');

/* Uit tools/testdb/mensen.sql. */
const ORG = '00000000-0000-4000-8000-0000000000a4', EIGENAAR = '00000000-0000-4000-8000-0000000000e4', BUITEN = '00000000-0000-4000-8000-0000000000e2';
const iso = (dagen: number) => new Date(Date.now() + dagen * 86_400_000).toISOString(), papierdag = (dagen: number) => amsterdamDag(new Date(iso(dagen))).split('-').reverse().join('-');
const JA = 'Bewaard. Deze levering telt niet dubbel.', KLAAR = { ok: 'Staat klaar bij Uitpakken.' };

describe.skipIf(!lokaal)('dezelfde doos langs twee wegen (testdatabase)', () => {
    const sb = lokaal ? alsServer() : (null as never), eigen = () => deur.eigen as SupabaseClient;
    const merk = `D${Math.floor(Math.random() * 1e7)}`, van = `factuur@${merk.toLowerCase()}.test`;
    let nr = 0, hoeveelste = 0;

    /** Elk geval krijgt een eigen leverancier en een eigen product. */
    async function toneel() {
        const naam = `${merk}s${++hoeveelste}`, kvk = String(10_000_000 + Math.floor(Math.random() * 89_999_999));
        const leverancier = async (nummer: string | null) => eis<{ id: number }>(await eigen().from('leveranciers').insert({ organization_id: ORG, naam: `Handel ${naam}${nummer ? '' : ' kaart 2'}`, kvk: nummer, type: 'inkoop' }).select('id').single()).id;
        const lev = await leverancier(kvk);
        const product = eis<{ id: string }>(await sb.from('winkel_producten').insert({ organization_id: ORG, naam: `${naam} blik 33cl`, type: 'bier', eenheid: 'stuk', btw_pct: 21 }).select('id').single()).id;
        return {
            lev, naam, product, tweedeKaart: () => leverancier(null),
            stand: async () => Number(eis<{ voorraad: number | null }>(await sb.from('winkel_producten').select('voorraad').eq('id', product).single()).voorraad ?? 0),
            /** Een factuur per mail, gelezen en geplaatst. dagen: hoeveel dagen na vandaag de factuurdatum ligt. */
            factuur: async (stuks = 24, dagen = 0) => {
                const nummer = `${merk}-${++nr}`, f = factuur(nummer, kvk, [{ oms: `${naam} 24x33cl`, aantal: stuks / 24, prijs: 2400 }]);
                f.papier[0].push(`Factuurdatum ${papierdag(dagen)}`);
                Object.assign(f.antwoord.kop, { datum: { w: papierdag(dagen), p: 1, r: f.papier[0].length } });
                expect((await draaiLevering(sb, await factuurmail(sb, { org: ORG, eigenaar: EIGENAAR, van, nummer }, f))).fouten).toEqual([]);
                const [k] = eis<{ id: string; plan: { stap: string; dossier_id: string } }[]>(await sb.from('kantoor_ketens').select('id, plan').eq('organization_id', ORG).eq('soort', 'levering').eq('bron_type', 'kantoor_post').order('created_at', { ascending: false }).limit(1));
                expect(k.plan.stap).toBe('geplaatst');
                return { id: k.id, dossier: k.plan.dossier_id };
            },
            /** Een bestelling die onderweg is. sent en gemaakt in dagen vanaf nu. */
            bestelling: async (stuks = 24, o: { sent?: number; gemaakt?: number; lev?: number | null; winkel?: boolean } = {}) => {
                const sent = o.sent ?? 0;
                const id = eis<{ id: string }>(await sb.from('concept_inkoop_orders').insert({ organization_id: ORG, leverancier_id: o.lev === undefined ? lev : o.lev, status: 'sent', sent_at: iso(sent), created_at: iso(o.gemaakt ?? sent), window_start: '2027-01-01', window_end: '2030-01-01', vakje: o.winkel === false ? `proef-${merk}-${++nr}` : 'winkel-bestelling', items: [] }).select('id').single()).id;
                const regel = eis<{ id: string }>(await sb.from('inkoop_order_lines').insert({ organization_id: ORG, concept_order_id: id, winkel_product_id: product, naam, qty_needed: stuks, qty_ordered: stuks, unit: 'stuk' }).select('id').single()).id;
                return { id, regel, /** Het totaal dat er nu van binnen is. */ ontvang: (n = stuks, anders?: boolean) => receiveOrderAction({ concept_order_id: id, ...(anders ? { anders } : {}), lines: [{ line_id: regel, qty_received: n }] }) };
            },
            /** Klaargezet, gekoppeld en geteld bij Uitpakken. Nog niet geboekt. */
            geteld: async (k: { id: string; dossier: string }, stuks = 24, apart?: string) => {
                expect(await besluiten.zetKlaar({ ketenId: k.id, ...(apart ? { apart } : {}) })).toEqual(KLAAR);
                const invoerId = eis<{ id: string }>(await sb.from('voorraad_invoer').select('id').eq('dossier_id', k.dossier).eq('status', 'concept').single()).id;
                const r = eis<{ id: string; winkel_product_id: string | null }>(await sb.from('voorraad_invoer_regels').select('id, winkel_product_id').eq('invoer_id', invoerId).single());
                if (!r.winkel_product_id) expect(await uitpakken.koppelProduct({ invoerId, regelId: r.id, productId: product, perEenheid: 24 })).toHaveProperty('data');
                expect(await uitpakken.tikAf({ invoerId, regelId: r.id, dozen: 0, inhoud: 24, los: stuks, kapot: 0 })).toHaveProperty('data');
                return { invoerId, boek: () => uitpakken.geteld({ invoerId }) };
            },
            /** Wat Inkoop bij deze bestelling vraagt. */
            vraag: async (id: string) => {
                const o = eis<{ leverancier_id: number | null; sent_at: string; created_at: string; send_note: string | null }>(await sb.from('concept_inkoop_orders').select('leverancier_id, sent_at, created_at, send_note').eq('id', id).single()), l = await laadLeveringen(sb, ORG);
                return leveringBij({ leverancier_id: o.leverancier_id, sent_at: o.sent_at, gemaakt: o.created_at, notitie: o.send_note, producten: [product] }, l.leveringen, l.gekoppeld);
            },
        };
    }
    const kaart = async (k: { id: string }) => (await laadLijst(sb, ORG)).kaarten.find((x) => x.id === k.id)!;
    /** Er hoort een vraag te komen. Geeft waarover. */
    const gevraagd = async (k: { id: string }, tekst: RegExp) => {
        const u = await besluiten.zetKlaar({ ketenId: k.id });
        if (!('invoerId' in u)) throw new Error(`geen vraag: ${JSON.stringify(u)}`);
        expect(u.vraag).toMatch(tekst);
        return u.invoerId;
    };
    const ja = async (k: { id: string }, invoerId: string) => expect(await besluiten.wasAlIngevoerd({ ketenId: k.id, invoerId })).toEqual({ ok: JA });
    const GEBOEKT = { data: { geboekt: true } }, TEGEN = { data: { geboekt: false, zin: expect.stringMatching(/Beantwoord eerst de vraag bij Besluiten/) } };

    beforeAll(async () => {
        deur.server = sb; deur.eigen = alsGebruiker(EIGENAAR); deur.wie = EIGENAAR;
        eis(await sb.from('kantoor_afzenders').insert({ organization_id: ORG, afzender: van, ketting: 'drank' }).select());
        eis(await sb.from('kantoor_kettingsoorten').update({ modus: 'echt' }).eq('soort', 'levering').select());
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterAll(async () => { if (lokaal) { eis(await sb.from('kantoor_kettingsoorten').update({ modus: 'schaduw' }).eq('soort', 'levering').select()); await ruimMail(sb, van); } });

    it.each([['ruim voor het boeken, na de besteldag', -25, -20], ['weken na het boeken', 0, 30]])('de factuur is van %s: toch de vraag', async (_, sent, datum) => {
        const t = await toneel(), o = await t.bestelling(24, { sent });
        expect(await o.ontvang()).toEqual({ ok: true });
        const k = await t.factuur(24, datum);
        await ja(k, await gevraagd(k, new RegExp(`boekte je zelf al 24 x ${t.naam}.* \\(winkelbestelling van .*\\) binnen\\. Is dat deze levering\\?`)));
        expect(await kaart(k)).toMatchObject({ vraag: null, telling: null, alBesteld: true });
        expect(await t.stand()).toBe(24);
    });

    it.each([['van voor de besteldag', -10, -26], ['van maanden later', 0, 61]])('een factuur %s is een andere levering: geen vraag', async (_, sent, datum) => {
        const t = await toneel(), o = await t.bestelling(24, { sent });
        expect(await o.ontvang()).toEqual({ ok: true });
        expect(await besluiten.zetKlaar({ ketenId: (await t.factuur(24, datum)).id })).toEqual(KLAAR);
    });

    it('een bestelling in delen: het deel van hemzelf blijft een vraag, ook als het kantoor de rest boekte', async () => {
        const t = await toneel(), o = await t.bestelling(48);
        expect(await o.ontvang(24)).toEqual({ ok: true });
        /* De tweede doos komt met de factuur, via het kantoor. */
        const rest = await t.factuur(24), eerste = await gevraagd(rest, /24 x/);
        expect(await (await t.geteld(rest, 24, eerste)).boek()).toMatchObject(GEBOEKT);
        expect(await t.stand()).toBe(48);
        expect(await leveringHoortErbij({ id: o.id, leveringId: (await t.vraag(o.id))!.id, ja: true })).toEqual({ data: { ok: true } });
        /* Nu de factuur van het deel dat hij zelf boekte. */
        const k = await t.factuur(24);
        expect(await gevraagd(k, /24 x/)).toBe(eerste);
        await ja(k, eerste);
        expect(await t.stand()).toBe(48);
    });

    it('twee delen, allebei zelf geboekt: elk deel is een eigen vraag, en een nee geldt maar voor dat deel', async () => {
        const t = await toneel(), o = await t.bestelling(48);
        expect(await o.ontvang(24)).toEqual({ ok: true });
        /* Alsof het gisteren was: het logboek is niet te veranderen, dus het tweede deel gaat via het scherm Ontvangst. */
        const a = await t.factuur(24), eerste = await gevraagd(a, /24 x/), klaar = await ontvangstVanInkooporder({ orderId: o.id });
        if ('error' in klaar) throw new Error(klaar.error);
        expect(await boekOntvangst({ id: klaar.data.id })).toHaveProperty('data');
        expect(await t.stand()).toBe(48);
        await ja(a, eerste);
        /* Over een eigen ontvangst staat de vraag meteen op de lijst. */
        const b = await t.factuur(24), kb = await kaart(b);
        expect(await besluiten.hoortBij({ ketenId: b.id, dossierId: kb.dossierId, levering: klaar.data.id })).toEqual({ ok: JA });
        /* Een derde doos is echt een andere: twee keer nee, en dan pas boeken. */
        const c = await t.factuur(24), kc = await kaart(c);
        expect(kc.keuzes.map((x) => x.dossier).sort()).toEqual([klaar.data.id, eerste].sort());
        expect(await besluiten.isAndere({ dossierId: kc.dossierId, van: [klaar.data.id] })).toEqual({ ok: 'Bewaard. Er is nog een vraag.' });
        expect((await kaart(c)).keuzes.map((x) => x.dossier)).toEqual([eerste]);
        expect(await besluiten.isAndere({ dossierId: kc.dossierId, van: [eerste] })).toEqual({ ok: 'Bewaard als een aparte levering.' });
        expect(await (await t.geteld(c)).boek()).toMatchObject(GEBOEKT);
        expect(await t.stand()).toBe(72);
    });

    it('"Al binnen en verwerkt" wordt onthouden: de factuur vraagt ernaar', async () => {
        const t = await toneel(), o = await t.bestelling(24, { sent: -20 });
        expect(await bestellingIsBinnen({ id: o.id })).toEqual({ data: { ok: true } });
        const k = await t.factuur(24, -15), id = await gevraagd(k, /zei je dat 24 x .* al binnen en verwerkt was\. Is dat deze levering\?/);
        await ja(k, id);
        expect(await kaart(k)).toMatchObject({ telling: null, alBesteld: true });
        /* Nee kan ook, en dan telt hij gewoon mee. */
        const n = await t.factuur(24, -10);
        expect(await (await t.geteld(n, 24, id)).boek()).toMatchObject(GEBOEKT);
        expect(await t.stand()).toBe(24);
    });

    it('pas na de levering op besteld getikt: Inkoop vraagt het ook dan', async () => {
        const t = await toneel();
        expect(await (await t.geteld(await t.factuur())).boek()).toMatchObject(GEBOEKT);
        const o = await t.bestelling();
        expect(await o.ontvang()).toEqual({ ok: false, error: expect.stringContaining('Zeg eerst op de Bestellijst van de winkel') });
        expect(await leveringHoortErbij({ id: o.id, leveringId: (await t.vraag(o.id))!.id, ja: true })).toEqual({ data: { ok: true } });
        expect(await t.stand()).toBe(24);
    });

    it('tegelijk zelf boeken en "Klaar met tellen": er komt één doos bij, en de ander krijgt een vraag', async () => {
        for (let i = 0; i < 6; i++) {
            const t = await toneel(), telling = await t.geteld(await t.factuur()), o = await t.bestelling();
            const klaar = i % 2 ? await ontvangstVanInkooporder({ orderId: o.id }) : null;
            const zelf = () => (klaar && 'data' in klaar ? boekOntvangst({ id: klaar.data.id }) : o.ontvang());
            await Promise.all(i % 3 ? [zelf(), telling.boek()] : [telling.boek(), zelf()]);
            expect(await t.stand()).toBe(24);
            /* En daarna nog eens allebei: nog steeds één. */
            await zelf(); expect(await t.stand()).toBe(24);
            await telling.boek(); expect(await t.stand()).toBe(24);
        }
    });

    it('boekte het kantoor net na het nakijken, dan weigert de database het zelf', async () => {
        const t = await toneel(), telling = await t.geteld(await t.factuur()), o = await t.bestelling();
        const klaar = await ontvangstVanInkooporder({ orderId: o.id });
        if ('error' in klaar) throw new Error(klaar.error);
        expect(await telling.boek()).toMatchObject(GEBOEKT);
        const inkoop = (wie: SupabaseClient, gezien: string[]) => wie.rpc('kantoor_bestelling_ontvang', { p_org: ORG, p_bestelling: o.id, p_regels: [{ line_id: o.regel, qty_received: 24 }], p_gezien: gezien });
        const ontvangst = (wie: SupabaseClient, gezien: string[]) => wie.rpc('kantoor_ontvangst_zelf', { p_org: ORG, p_invoer_id: klaar.data.id, p_gezien: gezien });
        for (const doe of [inkoop, ontvangst]) {
            expect((await doe(eigen(), [])).error).toMatchObject({ code: 'WV056', message: expect.stringContaining('net een levering') });
            expect((await doe(alsGebruiker(BUITEN), [telling.invoerId])).error).toMatchObject({ code: '42501' });
        }
        expect(await t.stand()).toBe(24);
        expect((await inkoop(eigen(), [telling.invoerId])).error).toBeNull();
        expect(await t.stand()).toBe(48);
        /* De bestelling is nu binnen; wat er nog klaarstond mag er niet bij. */
        expect((await ontvangst(eigen(), [telling.invoerId])).error).toMatchObject({ code: 'WV056', message: expect.stringContaining('al binnen') });
        expect((await inkoop(eigen(), [telling.invoerId])).error).toMatchObject({ code: 'WV056' });
        expect(await t.stand()).toBe(48);
    });

    it('twee eigen bestellingen op één dag: aan de vraag is te zien welke het is', async () => {
        const t = await toneel(), telling = await t.geteld(await t.factuur()), a = await t.bestelling(24), b = await t.bestelling(48, { winkel: false });
        expect([await a.ontvang(), await b.ontvang()]).toEqual([{ ok: true }, { ok: true }]);
        const k = await t.factuur(24);
        expect(await telling.boek()).toMatchObject(TEGEN);
        const { data } = await sb.rpc('kantoor_zelf_binnen', { p_org: ORG, p_leverancier_id: t.lev, p_dossier: k.dossier });
        expect((data as { producten: string; plek: string }[]).map((x) => [x.producten.split(' ')[0], x.plek]).sort()).toEqual([['24', 'winkel'], ['48', 'keuken']]);
    });

    it('hangt de bestelling aan een andere leverancierskaart, dan vraagt het naar dezelfde producten', async () => {
        /* Eerst zelf geboekt, dan geteld. */
        const t = await toneel(), telling = await t.geteld(await t.factuur()), o = await t.bestelling(24, { lev: await t.tweedeKaart() });
        expect(await o.ontvang()).toEqual({ ok: true });
        expect(await telling.boek()).toMatchObject(TEGEN);
        const k = eis<{ id: string }[]>(await sb.from('kantoor_ketens').select('id').eq('plan->>dossier_id', eis<{ dossier_id: string }>(await sb.from('voorraad_invoer').select('dossier_id').eq('id', telling.invoerId).single()).dossier_id))[0];
        const v = await kaart(k);
        expect(v.keuzes).toHaveLength(1);
        expect(v.keuzes[0].vraag).toMatch(/boekte je zelf al 24 x .* \(winkelbestelling van \d\d-\d\d-\d{4}\) binnen: is dit dezelfde levering\?$/);
        expect(await besluiten.hoortBij({ ketenId: k.id, dossierId: v.dossierId, levering: v.keuzes[0].dossier })).toEqual({ ok: JA });
        expect(await t.stand()).toBe(24);
        /* Andersom: eerst geteld, dan zelf boeken. Ook zonder leverancier op de bestelling. */
        for (const kaart2 of [true, false]) {
            const u = await toneel();
            expect(await (await u.geteld(await u.factuur())).boek()).toMatchObject(GEBOEKT);
            const p = await u.bestelling(24, { lev: kaart2 ? await u.tweedeKaart() : null });
            expect(await u.vraag(p.id)).toMatchObject({ anders: true });
            expect(await p.ontvang()).toEqual({ ok: false, error: expect.stringContaining('met dezelfde producten') });
            expect(await u.stand()).toBe(24);
        }
    });

    it('ook via het scherm Ontvangst, met een andere of geen leverancierskaart, voor en na het tellen en tegelijk', async () => {
        for (let i = 0; i < 6; i++) {
            const t = await toneel(), telling = await t.geteld(await t.factuur()), o = await t.bestelling(24, { lev: i ? await t.tweedeKaart() : null });
            const klaar = await ontvangstVanInkooporder({ orderId: o.id });
            if ('error' in klaar) throw new Error(klaar.error);
            const zelf = () => boekOntvangst({ id: klaar.data.id });
            if (i < 2) {
                expect(await zelf()).toHaveProperty('data');
                expect(await telling.boek()).toMatchObject(TEGEN);
                const dossier = eis<{ dossier_id: string }>(await sb.from('voorraad_invoer').select('dossier_id').eq('id', telling.invoerId).single()).dossier_id;
                const k = eis<{ id: string }[]>(await sb.from('kantoor_ketens').select('id').eq('plan->>dossier_id', dossier))[0], v = await kaart(k);
                expect(v.keuzes.map((x) => [x.dossier, x.vraag.includes(`een levering met 24 x ${t.naam}`)])).toEqual([[klaar.data.id, true]]);
                expect(await besluiten.hoortBij({ ketenId: k.id, dossierId: v.dossierId, levering: klaar.data.id })).toEqual({ ok: JA });
            } else await Promise.all(i % 3 ? [zelf(), telling.boek()] : [telling.boek(), zelf()]);
            expect(await t.stand()).toBe(24);
        }
    });

    it('een losse ontvangst zonder bestelling: de vraag noemt het product van deze levering, en andersom vraagt het scherm eerst', async () => {
        const t = await toneel(), ander = await toneel(), los = (p: string, n: number, anders?: boolean) => ontvangWinkelProduct({ productId: p, hoeveelheid: n, sleutel: `proef-${merk}-${++nr}`, ...(anders ? { anders } : {}) });
        for (const x of [t, ander]) eis(await sb.rpc('winkel_muteer_voorraad', { p_org: ORG, p_product_id: x.product, p_type: 'telling', p_hoeveelheid: 0, p_idempotency_key: `start-${x.naam}` }));
        const telling = await t.geteld(await t.factuur());
        expect(await los(ander.product, 6)).toHaveProperty('data');
        expect(await los(t.product, 20)).toHaveProperty('data');
        expect(await los(t.product, 4)).toHaveProperty('data');
        expect(await telling.boek()).toMatchObject(TEGEN);
        const dossier = eis<{ dossier_id: string }>(await sb.from('voorraad_invoer').select('dossier_id').eq('id', telling.invoerId).single()).dossier_id;
        const vragen = eis<{ vraag: string }[]>(await sb.rpc('kantoor_boekvragen', { p_org: ORG, p_dossier: dossier }));
        expect(vragen).toHaveLength(1);
        expect(vragen[0].vraag).toMatch(new RegExp(`boekte je zelf al 24 x ${t.naam} blik 33cl binnen: is dit`));
        expect(vragen[0].vraag).not.toContain('bestelling van');
        /* Andersom: het kantoor boekte eerst. */
        const u = await toneel();
        expect(await (await u.geteld(await u.factuur())).boek()).toMatchObject(GEBOEKT);
        expect(await los(u.product, 24)).toEqual({ dubbel: true, error: expect.stringContaining(`24 st. van ${u.naam}`) });
        const kop = eis<{ id: string }>(await eigen().from('voorraad_invoer').insert({ organization_id: ORG, bron: 'handmatig', leverancier_id: u.lev }).select('id').single()).id;
        eis(await eigen().from('voorraad_invoer_regels').insert({ organization_id: ORG, invoer_id: kop, volgorde: 1, bron_naam: u.naam, plek: 'winkel', winkel_product_id: u.product, aantal: 24 }).select());
        expect(await boekOntvangst({ id: kop })).toMatchObject({ dubbel: true });
        expect(await u.stand()).toBe(24);
        expect(await boekOntvangst({ id: kop, anders: true })).toHaveProperty('data');
        expect(await los(u.product, 24, true)).toHaveProperty('data');
        expect(await u.stand()).toBe(72);
    });

    it('een ontvangst die klaarstond met het oude aantal boekt niet te veel, ook niet tegelijk', async () => {
        const t = await toneel(), o = await t.bestelling(48), klaar = await ontvangstVanInkooporder({ orderId: o.id });
        if ('error' in klaar) throw new Error(klaar.error);
        expect(await o.ontvang(24)).toEqual({ ok: true });
        expect(await boekOntvangst({ id: klaar.data.id })).toEqual({ error: expect.stringMatching(/al een deel binnen geboekt\. Er staat nog 24 open/) });
        expect(await t.stand()).toBe(24);
        eis(await sb.from('voorraad_invoer_regels').update({ aantal: 24 }).eq('invoer_id', klaar.data.id).select());
        expect(await boekOntvangst({ id: klaar.data.id })).toHaveProperty('data');
        expect([await t.stand(), eis(await sb.from('concept_inkoop_orders').select('status, inkoop_order_lines(qty_received)').eq('id', o.id).single())]).toEqual([48, { status: 'received', inkoop_order_lines: [{ qty_received: 48 }] }]);
        for (let i = 0; i < 4; i++) {
            const u = await toneel(), p = await u.bestelling(48), k = await ontvangstVanInkooporder({ orderId: p.id });
            if ('error' in k) throw new Error(k.error);
            await Promise.all([boekOntvangst({ id: k.data.id }), p.ontvang(), boekOntvangst({ id: k.data.id })]);
            expect(await u.stand()).toBe(48);
        }
        /* Meer gekregen dan besteld mag gewoon. */
        const m = await toneel(), q = await m.bestelling(24), k = await ontvangstVanInkooporder({ orderId: q.id });
        if ('error' in k) throw new Error(k.error);
        eis(await sb.from('voorraad_invoer_regels').update({ aantal: 30 }).eq('invoer_id', k.data.id).select());
        expect(await boekOntvangst({ id: k.data.id })).toHaveProperty('data');
        expect(await m.stand()).toBe(30);
    });

    it('gaat er bij een regel iets mis, dan is er niets half geboekt', async () => {
        const t = await toneel(), o = await t.bestelling(48);
        expect(await o.ontvang(24)).toEqual({ ok: true });
        expect(await o.ontvang(12)).toEqual({ ok: false, error: expect.stringContaining('Minder ontvangen dan eerder geboekt') });
        expect([await t.stand(), eis(await sb.from('inkoop_order_lines').select('qty_received').eq('id', o.regel).single())]).toEqual([24, { qty_received: 24 }]);
    });

    const los = (p: string, n: number, anders?: boolean) => ontvangWinkelProduct({ productId: p, hoeveelheid: n, sleutel: `proef-${merk}-${++nr}`, ...(anders ? { anders } : {}) });
    const start = async (...x: { product: string; naam: string }[]) => { for (const t of x) eis(await sb.rpc('winkel_muteer_voorraad', { p_org: ORG, p_product_id: t.product, p_type: 'telling', p_hoeveelheid: 0, p_idempotency_key: `start-${t.naam}` })); };
    const eigenOntvangst = async (kop: object, regels: { product: string; naam: string }[]) => {
        const id = eis<{ id: string }>(await eigen().from('voorraad_invoer').insert({ organization_id: ORG, bron: 'handmatig', leverancier_naam: 'proef', ...kop }).select('id').single()).id;
        eis(await eigen().from('voorraad_invoer_regels').insert(regels.map((r, i) => ({ organization_id: ORG, invoer_id: id, volgorde: i + 1, bron_naam: r.naam, plek: 'winkel', winkel_product_id: r.product, aantal: 24 }))).select());
        return id;
    };
    const nummerVan = async (dossier: string) => eis<{ factuurnummer: string }>(await sb.from('kantoor_dossiers').select('factuurnummer').eq('id', dossier).single()).factuurnummer;

    it.each([['hetzelfde nummer op een andere leverancierskaart', 'zelfde', true], ['het nummer van de pakbon', 'PB-9001', false], ['het nummer van de pakbon op een andere kaart', 'PB-9002', true]])('zelf ingevoerd met %s: het product verraadt het', async (_, nummer, andereKaart) => {
        for (const eerst of [true, false]) {
            const t = await toneel(), k = await t.factuur(), lev = andereKaart ? await t.tweedeKaart() : t.lev;
            const kop = { leverancier_id: lev, factuurnummer: nummer === 'zelfde' ? await nummerVan(k.dossier) : `${nummer}-${t.naam}` };
            const zelf = async () => { const id = await eigenOntvangst(kop, [t]); expect(await boekOntvangst({ id })).toHaveProperty('data'); return id; };
            const vooraf = eerst ? await zelf() : null, telling = await t.geteld(k), id = vooraf ?? await zelf();
            expect(await telling.boek()).toMatchObject(TEGEN);
            const v = await kaart(k);
            expect(v.keuzes.map((x) => x.dossier)).toEqual([id]);
            expect(await besluiten.hoortBij({ ketenId: k.id, dossierId: k.dossier, levering: id })).toEqual({ ok: JA });
            expect(await t.stand()).toBe(24);
        }
    });

    it.each([-365, -20, 20])('de factuurdatum ligt %i dagen van vandaag: zolang de telling openstaat, telt de dag van tellen', async (dagen) => {
        const wegen: ((t: Awaited<ReturnType<typeof toneel>>) => Promise<unknown>)[] = [
            (t) => los(t.product, 24),
            async (t) => (await t.bestelling()).ontvang(),
            async (t) => boekOntvangst({ id: await eigenOntvangst({ leverancier_naam: null }, [t]) }),
        ];
        for (const zelf of wegen) {
            const t = await toneel(), k = await t.factuur(24, dagen), telling = await t.geteld(k);
            await start(t);
            expect(await zelf(t)).not.toHaveProperty('error');
            expect(await telling.boek()).toMatchObject(TEGEN);
            const v = await kaart(k);
            expect(v.keuzes).toHaveLength(1);
            expect(await besluiten.hoortBij({ ketenId: k.id, dossierId: k.dossier, levering: v.keuzes[0].dossier })).toEqual({ ok: JA });
            expect(await t.stand()).toBe(24);
        }
    });

    it('een vraag die vanzelf vervalt, loopt niet vast', async () => {
        const t = await toneel(), goed = await toneel(), k = await t.factuur(), telling = await t.geteld(k), kaart2 = await t.tweedeKaart();
        expect([await (await t.bestelling(24, { lev: kaart2 })).ontvang(), await (await t.bestelling(48, { lev: kaart2, winkel: false })).ontvang()]).toEqual([{ ok: true }, { ok: true }]);
        expect(await telling.boek()).toMatchObject(TEGEN);
        expect(await besluiten.isAndere({ dossierId: k.dossier, van: [(await kaart(k)).keuzes[0].dossier] })).toEqual({ ok: 'Bewaard. Er is nog een vraag.' });
        /* De regel hing aan het verkeerde product: de tweede vraag gaat nergens meer over. */
        const regelId = eis<{ id: string }>(await sb.from('voorraad_invoer_regels').select('id').eq('invoer_id', telling.invoerId).single()).id;
        expect(await uitpakken.koppelProduct({ invoerId: telling.invoerId, regelId, productId: goed.product, perEenheid: 24 })).toHaveProperty('data');
        expect(await kaart(k)).toMatchObject({ vraag: 'dubbel', keuzes: [] });
        expect(await besluiten.isAndere({ dossierId: k.dossier, van: [] })).toHaveProperty('ok');
        expect(await kaart(k)).toMatchObject({ vraag: null });
        expect(await uitpakken.tikAf({ invoerId: telling.invoerId, regelId, dozen: 0, inhoud: 24, los: 24, kapot: 0 })).toHaveProperty('data');
        expect(await telling.boek()).toMatchObject(GEBOEKT);
        expect(await goed.stand()).toBe(24);
    });

    it('staat er meer op de ontvangst dan besteld was, dan vraagt het scherm ook daarnaar', async () => {
        const t = await toneel(), u = await toneel();
        expect(await (await t.geteld(await t.factuur())).boek()).toMatchObject(GEBOEKT);
        const klaar = await ontvangstVanInkooporder({ orderId: (await u.bestelling()).id });
        if ('error' in klaar) throw new Error(klaar.error);
        eis(await eigen().from('voorraad_invoer_regels').insert({ organization_id: ORG, invoer_id: klaar.data.id, volgorde: 9, bron_naam: t.naam, plek: 'winkel', winkel_product_id: t.product, aantal: 24 }).select());
        expect(await boekOntvangst({ id: klaar.data.id })).toEqual({ dubbel: true, error: expect.stringContaining(`24 st. van ${t.naam}`) });
        expect([await t.stand(), await u.stand()]).toEqual([24, 0]);
        /* Zei hij bij deze bestelling al dat het een andere levering is, dan niet nog eens. */
        const v = await toneel();
        expect(await (await v.geteld(await v.factuur())).boek()).toMatchObject(GEBOEKT);
        const o = await v.bestelling();
        expect(await leveringHoortErbij({ id: o.id, leveringId: (await v.vraag(o.id))!.id, ja: false })).toEqual({ data: { ok: true } });
        const k = await ontvangstVanInkooporder({ orderId: o.id });
        if ('error' in k) throw new Error(k.error);
        expect(await boekOntvangst({ id: k.data.id })).toHaveProperty('data');
        expect(await v.stand()).toBe(48);
    });

    it('een oude bestelling op een andere kaart, en het kantoor boekte net: ook dan de vraag', async () => {
        const t = await toneel();
        expect(await (await t.geteld(await t.factuur())).boek()).toMatchObject(GEBOEKT);
        const o = await t.bestelling(24, { sent: -50, lev: await t.tweedeKaart() });
        expect(await o.ontvang()).toEqual({ ok: false, error: expect.stringContaining('met dezelfde producten') });
        expect(await t.stand()).toBe(24);
    });

    it('een nee over los boeken blijft staan als er die dag iets anders bij komt', async () => {
        const t = await toneel(), ander = await toneel(), k = await t.factuur(), telling = await t.geteld(k);
        await start(t, ander);
        expect(await los(t.product, 6)).toHaveProperty('data');
        expect(await telling.boek()).toMatchObject(TEGEN);
        expect(await besluiten.isAndere({ dossierId: k.dossier, van: [(await kaart(k)).keuzes[0].dossier] })).toHaveProperty('ok');
        expect(await los(ander.product, 3)).toHaveProperty('data');
        expect(await telling.boek()).toMatchObject(GEBOEKT);
        expect(await t.stand()).toBe(30);
    });

    it('oude ontvangsten zonder nummer vragen niet eeuwig door', async () => {
        const t = await toneel();
        expect(await boekOntvangst({ id: await eigenOntvangst({ leverancier_id: t.lev }, [t]) })).toHaveProperty('data');
        expect((await kaart(await t.factuur(24, 3))).keuzes.map((x) => x.vraag)).toEqual([expect.stringContaining(`een levering met 24 x ${t.naam}`)]);
        expect(await kaart(await t.factuur(24, 100))).toMatchObject({ vraag: null });
    });

    it('dezelfde factuur op twee leverancierskaarten: het product verraadt het, en hij hoort wat hij moet doen', async () => {
        const t = await toneel(), a = await t.factuur(), telling = await t.geteld(a);
        expect(await telling.boek()).toMatchObject(GEBOEKT);
        const b = await t.factuur();
        eis(await sb.from('kantoor_dossiers').update({ leverancier_id: await t.tweedeKaart(), factuurnummer: await nummerVan(a.dossier) }).eq('id', b.dossier).select());
        expect(await (await t.geteld(b)).boek()).toMatchObject(TEGEN);
        const v = await kaart(b);
        expect(v.keuzes.map((x) => x.dossier)).toEqual([a.dossier]);
        expect(await besluiten.hoortBij({ ketenId: b.id, dossierId: b.dossier, levering: a.dossier })).toEqual({ fout: expect.stringContaining('Verkeerde leverancier') });
        expect(v.magTerug).toBe(true);
        expect(await t.stand()).toBe(24);
    });

    it('twee vragen tegelijk: na een nee op de ene werkt de ja op de andere nog', async () => {
        const t = await toneel(), a = await t.factuur();
        expect(await (await t.geteld(a)).boek()).toMatchObject(GEBOEKT);
        const b = await t.factuur(), nummer = await nummerVan(a.dossier);
        /* Bijna hetzelfde nummer: dat had de lezer ook zo kunnen lezen. */
        eis(await sb.from('kantoor_dossiers').update({ factuurnummer: `${nummer.slice(0, 3)}.${nummer.slice(3)}`, vraag: null, status: 'open' }).eq('id', b.dossier).select());
        const telling = await t.geteld(b);
        expect(await los(t.product, 3, true)).toHaveProperty('data');
        expect(await telling.boek()).toMatchObject(TEGEN);
        const v = await kaart(b), losVraag = v.keuzes.find((x) => x.dossier !== a.dossier)!;
        expect(v.keuzes).toHaveLength(2);
        expect(await besluiten.isAndere({ dossierId: b.dossier, van: [losVraag.dossier] })).toEqual({ ok: 'Bewaard. Er is nog een vraag.' });
        expect((await kaart(b)).keuzes).toEqual([expect.objectContaining({ dossier: a.dossier, zelfdeFactuur: false })]);
        expect(await besluiten.hoortBij({ ketenId: b.id, dossierId: b.dossier, levering: a.dossier })).toHaveProperty('ok');
        expect(await kaart(b)).toMatchObject({ vraag: null, telling: null });
        expect(await t.stand()).toBe(27);
    });

    it('een levering met twee facturen, zelf ingevoerd onder een nummer: ook de tweede factuur vraagt', async () => {
        const [een, twee] = [await toneel(), await toneel()], a = await een.factuur();
        const id = await eigenOntvangst({ leverancier_id: een.lev, factuurnummer: await nummerVan(a.dossier) }, [een, twee]);
        expect(await boekOntvangst({ id })).toHaveProperty('data');
        await ja(a, await gevraagd(a, /zelf al een ontvangst/));
        const b = await twee.factuur(), telling = await twee.geteld(b);
        expect(await telling.boek()).toMatchObject(TEGEN);
        expect((await kaart(b)).keuzes.map((x) => x.dossier)).toEqual([id]);
        expect(await besluiten.hoortBij({ ketenId: b.id, dossierId: b.dossier, levering: id })).toEqual({ ok: JA });
        expect([await een.stand(), await twee.stand()]).toEqual([24, 24]);
    });

    it('een verbeterde factuur met een nieuw nummer voor dezelfde doos vraagt ook; een keer nee en hij boekt', async () => {
        const t = await toneel(), a = await t.factuur(), id = await eigenOntvangst({ leverancier_id: t.lev, factuurnummer: await nummerVan(a.dossier) }, [t]);
        expect(await boekOntvangst({ id })).toHaveProperty('data');
        await ja(a, await gevraagd(a, /zelf al een ontvangst/));
        const b = await t.factuur(), telling = await t.geteld(b);
        expect(await telling.boek()).toMatchObject(TEGEN);
        expect(await t.stand()).toBe(24);
        expect(await besluiten.isAndere({ dossierId: b.dossier, van: [id] })).toHaveProperty('ok');
        expect(await telling.boek()).toMatchObject(GEBOEKT);
        expect(await t.stand()).toBe(48);
    });

    it('zelf bij de keuken geboekt met het nummer van de pakbon: niet te vergelijken, dus een vraag', async () => {
        const t = await toneel(), k = await t.factuur(), telling = await t.geteld(k);
        const id = await eigenOntvangst({ leverancier_id: t.lev, factuurnummer: `PB-${t.naam}` }, [t]);
        const keuken = eis<{ id: number }>(await sb.from('inventory').insert({ organization_id: ORG, naam: `${t.naam} keuken`, unit: 'stuk' }).select('id').single()).id;
        eis(await sb.from('voorraad_invoer_regels').update({ plek: 'makerij', winkel_product_id: null, inventory_id: keuken }).eq('invoer_id', id).select());
        expect(await boekOntvangst({ id })).toHaveProperty('data');
        expect(await telling.boek()).toMatchObject(TEGEN);
        expect((await kaart(k)).keuzes.map((x) => x.dossier)).toEqual([id]);
        expect(await t.stand()).toBe(0);
    });

    it('de volgende bestelling van hetzelfde bier: een keer zeggen dat het een andere doos is', async () => {
        const t = await toneel(), eerste = await t.bestelling(24, { sent: -3 });
        expect(await (await t.geteld(await t.factuur())).boek()).toMatchObject(GEBOEKT);
        expect(await leveringHoortErbij({ id: eerste.id, leveringId: (await t.vraag(eerste.id))!.id, ja: true })).toEqual({ data: { ok: true } });
        const klaar = await ontvangstVanInkooporder({ orderId: (await t.bestelling()).id });
        if ('error' in klaar) throw new Error(klaar.error);
        expect(await boekOntvangst({ id: klaar.data.id })).toMatchObject({ dubbel: true });
        expect(await t.stand()).toBe(24);
        expect(await boekOntvangst({ id: klaar.data.id, anders: true })).toHaveProperty('data');
        expect(await t.stand()).toBe(48);
    });

    it('keuken en winkel op twee kaarten van dezelfde handel, in een levering: allebei de knoppen vragen het', async () => {
        const t = await toneel(), winkel = await t.bestelling(24, { sent: -2 }), keuken = await t.bestelling(24, { sent: -2, lev: await t.tweedeKaart(), winkel: false });
        expect(await (await t.geteld(await t.factuur(48), 48)).boek()).toMatchObject(GEBOEKT);
        expect(await leveringHoortErbij({ id: winkel.id, leveringId: (await t.vraag(winkel.id))!.id, ja: true })).toEqual({ data: { ok: true } });
        const v = await t.vraag(keuken.id);
        expect(v).toMatchObject({ anders: true, samen: expect.stringContaining('winkelbestelling') });
        expect(await keuken.ontvang()).toMatchObject({ ok: false });
        const klaar = await ontvangstVanInkooporder({ orderId: keuken.id });
        if ('data' in klaar) expect(await boekOntvangst({ id: klaar.data.id })).toHaveProperty('error');
        expect(await t.stand()).toBe(48);
        expect(await leveringHoortErbij({ id: keuken.id, leveringId: v!.id, ja: true })).toEqual({ data: { ok: true } });
        expect(await t.stand()).toBe(48);
    });

    it('Inkoop heeft hetzelfde vangnet als Ontvangst: pas na de levering op besteld gezet, los of naast een andere bestelling', async () => {
        const laat = await toneel();
        expect(await (await laat.geteld(await laat.factuur())).boek()).toMatchObject(GEBOEKT);
        const o = await laat.bestelling(24, { sent: 10 });
        expect(await o.ontvang()).toMatchObject({ ok: false, dubbel: true, error: expect.stringContaining(`24 st. van ${laat.naam}`) });
        expect(await laat.stand()).toBe(24);
        /* Ja, dezelfde doos: van de lijst, de voorraad blijft. */
        expect(await bestellingIsBinnen({ id: o.id })).toEqual({ data: { ok: true } });
        expect(await laat.stand()).toBe(24);
        for (const kaart2 of [false, true]) {
            const t = await toneel(), een = await t.bestelling(24, { sent: -3 });
            expect(await (await t.geteld(await t.factuur(48), 48)).boek()).toMatchObject(GEBOEKT);
            const twee = await t.bestelling(24, { sent: 0.01, gemaakt: -3, winkel: false, ...(kaart2 ? { lev: await t.tweedeKaart() } : {}) });
            expect(await leveringHoortErbij({ id: een.id, leveringId: (await t.vraag(een.id))!.id, ja: true })).toEqual({ data: { ok: true } });
            expect(await twee.ontvang()).toMatchObject({ ok: false, dubbel: true });
            expect(await t.stand()).toBe(48);
            /* Nee, een andere doos: een tik en hij boekt. */
            expect(await twee.ontvang(24, true)).toEqual({ ok: true });
            expect(await t.stand()).toBe(72);
        }
    });

    it('meer leveringen in die tijd: de vraag noemt ze allemaal, en een deel boeken kan met 0', async () => {
        const [t, u] = [await toneel(), await toneel()];
        for (const x of [t, t, u]) expect(await (await x.geteld(await x.factuur())).boek()).toMatchObject(GEBOEKT);
        const o = await t.bestelling(24, { sent: 10 });
        const extra = eis<{ id: string }>(await sb.from('inkoop_order_lines').insert({ organization_id: ORG, concept_order_id: o.id, winkel_product_id: u.product, naam: u.naam, qty_needed: 24, qty_ordered: 24, unit: 'stuk' }).select('id').single()).id;
        const boek = (n: number, m: number, anders = false) => receiveOrderAction({ concept_order_id: o.id, anders, lines: [{ line_id: o.regel, qty_received: n }, { line_id: extra, qty_received: m }] });
        const uit = await boek(24, 24);
        expect(uit).toMatchObject({ ok: false, dubbel: true });
        const zin = 'error' in uit ? uit.error : '';
        expect(zin.match(new RegExp(`24 st\\. van ${t.naam}`, 'g'))).toHaveLength(2);
        expect(zin).toContain(`24 st. van ${u.naam}`);
        /* Alleen t kwam echt binnen; u was al geteld en gaat op 0. De vraag gaat dan alleen nog over t. */
        const deel = await boek(24, 0);
        expect('error' in deel ? deel.error : '').not.toContain(u.naam);
        expect(await boek(24, 0, true)).toEqual({ ok: true });
        expect([await t.stand(), await u.stand()]).toEqual([72, 24]);
    });

    it('een bestelling die pas dagen na de levering op besteld is gezet, vraagt het ook', async () => {
        const t = await toneel();
        expect(await (await t.geteld(await t.factuur())).boek()).toMatchObject(GEBOEKT);
        const klaar = await ontvangstVanInkooporder({ orderId: (await t.bestelling(24, { sent: 10 })).id });
        if ('error' in klaar) throw new Error(klaar.error);
        expect(await boekOntvangst({ id: klaar.data.id })).toMatchObject({ dubbel: true });
        expect(await t.stand()).toBe(24);
    });

    it('het schap tellen terwijl een getelde levering nog wacht: eerst een waarschuwing', async () => {
        const t = await toneel(), k = await t.factuur(), tel = (anders?: boolean) => telWinkelProduct({ productId: t.product, geteld: 5, sleutel: `proef-${merk}-${++nr}`, ...(anders ? { anders } : {}) });
        const telling = await t.geteld(k), wacht = { dubbel: true, error: expect.stringContaining(`24 st. van ${t.naam}`) };
        expect(await tel()).toEqual(wacht);
        /* Ook als hij nog niet is afgetikt. */
        eis(await sb.from('voorraad_invoer_regels').update({ afgetikt_at: null }).eq('invoer_id', telling.invoerId).select());
        expect(await tel()).toEqual(wacht);
        expect(await uitpakken.tikAf({ invoerId: telling.invoerId, regelId: eis<{ id: string }>(await sb.from('voorraad_invoer_regels').select('id').eq('invoer_id', telling.invoerId).single()).id, dozen: 0, inhoud: 24, los: 24, kapot: 0 })).toHaveProperty('data');
        expect(await tel(true)).toHaveProperty('data');
        expect(await telling.boek()).toMatchObject(GEBOEKT);
        expect(await t.stand()).toBe(29);
        expect(await tel()).toHaveProperty('data');
    });
});
