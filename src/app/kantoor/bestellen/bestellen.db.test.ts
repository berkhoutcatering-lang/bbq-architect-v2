/**
 * Van voorstel tot klaargezette bestelling, en verder: de echte acties tegen een echte database, met verzonnen gegevens.
 *
 *   TESTDB_ENV=tools/testdb/.api/ba.env npx vitest run src/app/kantoor/bestellen/bestellen.db.test.ts
 *
 * Zonder TESTDB_ENV, of met een adres dat niet op deze computer staat, slaat hij zichzelf over.
 */
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { leveringTeken } from '@/lib/kantoor/bestellen/blad';
import { MailOnzekerFout } from '@/lib/mail/gmailApi';

/** `gmail` = een nagespeelde Gmail: die telt wat er weg zou gaan en kan mislukken. `stuk` laat een vraag aan een tabel mislukken, zoals bij een storing. `verstuurd` telt elke mail die iemand toch zou proberen. */
const { deur } = vi.hoisted(() => ({ deur: { sb: null as unknown, wie: '', stuk: '', verstuurd: 0, org: '', gmail: { weg: [] as string[], wacht: async () => {} } } }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('resend', () => ({ Resend: class { emails = { send: async () => { deur.verstuurd++; return { data: null, error: { message: 'proef' } }; } }; } }));
vi.mock('@/lib/mail/deur', () => ({ maakDeur: () => ({ logVerzonden: async () => {} }) }));
vi.mock('@/lib/mail/sessie', () => ({
    mailSessie: async () => ({
        ok: true, sb: deur.sb, userId: deur.wie, orgId: deur.org, account: null, svc: { from: () => ({ update: () => ({ eq: async () => ({}) }) }) },
        gmail: { verstuurAdressen: async () => [{ adres: 'ik@proef.test', naam: 'Proef', geverifieerd: true }], verstuur: async (mime: string) => { await deur.gmail.wacht(); deur.gmail.weg.push(mime); } },
    }),
}));
vi.mock('@/lib/supabase-server', () => ({
    createServiceSupabase: () => { throw new Error('deze acties horen nooit met de sleutel van de server te werken'); },
    createServerSupabase: async () => {
        const sb = deur.sb as SupabaseClient;
        return { auth: { getUser: async () => ({ data: { user: deur.wie ? { id: deur.wie } : null } }) }, from: (t: string) => (t === deur.stuk ? { select: () => sb.from(t).select('bestaat_niet') } : sb.from(t)), rpc: (f: string, p: object) => sb.rpc(f, p) };
    },
}));

const env = process.env.TESTDB_ENV
    ? Object.fromEntries(readFileSync(process.env.TESTDB_ENV, 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
    : {};
const url: string = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const lokaal = /^http:\/\/(127\.0\.0\.1|localhost):\d+/.test(url);
const acties = await import('./actions');
const { GET } = await import('@/app/api/kantoor/bestelblad/route');
const { markeerBesteldAction, receiveOrderAction, zetEigenAantallenAction } = await import('@/app/inkoop/actions');
const { ontvangstVanInkooporder, boekOntvangst, verwerpOntvangst } = await import('@/app/voorraad/ontvangst/actions');
const zetEigenAantalAction = (r: { inventory_id: number; aantal: number }) => zetEigenAantallenAction({ regels: [r] });
const { nieuweMail } = await import('@/app/mailbox/acties');
/* Uit tools/testdb/mensen.sql. */
const MEDEWERKER = '00000000-0000-4000-8000-0000000000e3', ANDER_BEDRIJF = '00000000-0000-4000-8000-0000000000e4';

function alsGebruiker(id: string): SupabaseClient {
    const { jwt_secret } = JSON.parse(readFileSync(join(dirname(process.env.TESTDB_ENV!), 'geheim.json'), 'utf8'));
    const deel = (x: object) => Buffer.from(JSON.stringify(x)).toString('base64url');
    const nu = Math.floor(Date.now() / 1000), romp = `${deel({ alg: 'HS256', typ: 'JWT' })}.${deel({ sub: id, role: 'authenticated', aud: 'authenticated', iat: nu, exp: nu + 600 })}`;
    const Authorization = `Bearer ${romp}.${createHmac('sha256', jwt_secret).update(romp).digest('base64url')}`;
    return createClient(url, env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false }, global: { headers: { Authorization } } });
}

type Blad = import('@/lib/kantoor/bestellen/blad').Bestelblad;

describe.skipIf(!lokaal)('bestellen (testdatabase)', () => {
    const sb = lokaal ? createClient(url, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }) : (null as never);
    const merk = `Bestelproef ${randomBytes(4).toString('hex')}`, domein = merk.replace(' ', '-').toLowerCase();
    const OK = { data: { ok: true } };
    let org = '', baas = '', lev = 0;
    const product: Record<string, string> = {};
    const zet = async (tabel: string, rij: object) => {
        const { data, error } = await sb.from(tabel).insert(rij).select('id').single();
        if (error) throw new Error(`${tabel}: ${error.message}`);
        return data.id as never;
    };
    const muteer = async (id: string, type: string, n: number) => { const { error } = await sb.rpc('winkel_muteer_voorraad', { p_org: org, p_product_id: id, p_type: type, p_hoeveelheid: n }); if (error) throw error; };
    const word = (id: string) => { deur.wie = id; deur.sb = id ? alsGebruiker(id) : sb; };
    const blad = async (): Promise<Blad> => { const r = await GET(); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
    const mijn = async () => (await blad()).voorstellen.find((v) => v.id === lev);
    const onderweg = async () => (await blad()).onderweg.filter((o) => o.naam === merk);
    const order = async (id: string) => (await sb.from('concept_inkoop_orders').select('*, inkoop_order_lines(*)').eq('id', id).single()).data!;
    const voorraad = async (naam: string) => Number((await sb.from('winkel_producten').select('voorraad').eq('id', product[naam]).single()).data!.voorraad);
    /** Boeken mag alleen als de ketting op echt staat; daarna gaat hij terug zoals hij stond. */
    const opEcht = async <T,>(doe: () => Promise<T>): Promise<T> => {
        const soort = () => sb.from('kantoor_kettingsoorten'), { data } = await soort().select('modus').eq('soort', 'levering').single();
        const zetStand = async (modus: string) => { const { error } = await soort().update({ modus }).eq('soort', 'levering'); if (error) throw error; };
        if (data!.modus !== 'echt') await zetStand('echt');
        try { return await doe(); } finally { if (data!.modus !== 'echt') await zetStand(data!.modus); }
    };
    /** Een levering zoals het kantoor hem boekt: dossier, plafond, geteld, en dan de echte boekfunctie. 24 stuks erbij. */
    const levering = (): Promise<string> => opEcht(async () => {
        const dossier_id: string = await zet('kantoor_dossiers', { organization_id: org, leverancier_id: lev, status: 'open', modus: 'echt', factuurnummer: randomBytes(5).toString('hex') });
        const { error: plafond } = await sb.rpc('kantoor_plafond_zet', { p_org: org, p_dossier: dossier_id, p_regel: 1, p_bron: 'factuur', p_aantal: 24, p_product: product.stil });
        if (plafond) throw new Error(plafond.message);
        const id: string = await zet('voorraad_invoer', { organization_id: org, bron: 'pdf', leverancier_id: lev, dossier_id });
        await zet('voorraad_invoer_regels', { organization_id: org, invoer_id: id, volgorde: 1, bron_naam: 'Krat', winkel_product_id: product.stil, plek: 'winkel', gefactureerd_aantal: 24, ontvangen_aantal: 24, afgetikt_at: new Date().toISOString() });
        /* Wat hij eerder zelf binnen boekte of afvinkte is een andere levering: dat zei hij bij Besluiten al. */
        const { data: zelf } = await sb.rpc('kantoor_zelf_binnen', { p_org: org, p_leverancier_id: lev, p_dossier: dossier_id });
        await sb.from('kantoor_dossiers').update({ los_van: (zelf as { ontvangst: string }[]).map((z) => z.ontvangst) }).eq('id', dossier_id);
        const { error } = await sb.rpc('kantoor_ontvangst_boek_v2', { p_org: org, p_invoer_id: id });
        if (error) throw new Error(error.message);
        return id;
    });
    const klaar = async () => {
        const uit = await acties.zetBestellingKlaar({ leverancierId: lev, plek: 'winkel' });
        if ('error' in uit) throw new Error(uit.error);
        return uit.data.id;
    };
    /** "Nee, een andere" op elke levering die er al was, tot aan `tot`. Geeft waarover. */
    const nietDeze = async (id: string, tot?: string) => {
        const gezegd: string[] = [], l = async () => (await onderweg()).find((x) => x.id === id)?.levering;
        for (let v = await l(); v && v.id !== tot; v = await l()) { expect(await acties.leveringHoortErbij({ id, leveringId: v.id, ja: false })).toEqual(OK); gezegd.push(v.id); }
        return gezegd;
    };
    /* Een geboekte levering blijft voor altijd staan, ook hier. Wat daaraan hangt gaat uit het zicht in plaats van weg. */
    const ruimOp = async () => {
        deur.stuk = '';
        await sb.from('mail_berichten').delete().eq('organization_id', org).like('gmail_id', 'bestelproef-%');
        const van = (tabel: string) => sb.from(tabel).select('id').eq('organization_id', org).like('naam', 'Bestelproef %');
        for (const l of (await van('leveranciers')).data ?? []) {
            await sb.from('concept_inkoop_orders').delete().eq('leverancier_id', l.id);
            for (const i of (await sb.from('inventory').select('id').eq('leverancier_id', l.id)).data ?? []) await sb.from('stock_movements').delete().eq('inventory_id', i.id);
            await sb.from('inventory').delete().eq('leverancier_id', l.id);
            await sb.from('voorraad_invoer').delete().eq('leverancier_id', l.id).neq('status', 'geboekt');
        }
        for (const p of (await van('winkel_producten')).data ?? []) if ((await sb.from('winkel_producten').delete().eq('id', p.id)).error) await sb.from('winkel_producten').update({ actief: false }).eq('id', p.id);
        for (const l of (await van('leveranciers')).data ?? []) if ((await sb.from('leveranciers').delete().eq('id', l.id)).error) await sb.from('leveranciers').update({ archived_at: new Date().toISOString() }).eq('id', l.id);
    };

    beforeAll(async () => {
        org = (await sb.from('organizations').select('id').eq('slug', 'e2e-hop-en-bites').single()).data!.id;
        baas = (await sb.from('organization_members').select('user_id').eq('organization_id', org).eq('role', 'Admin').eq('status', 'active').limit(1).single()).data!.user_id;
        deur.org = org;
        await ruimOp();
        lev = await zet('leveranciers', { organization_id: org, naam: merk });
        const bier = { organization_id: org, type: 'bier', eenheid: 'stuk', leverancier_id: lev, btw_pct: 21, actief: true };
        product.blond = await zet('winkel_producten', { ...bier, naam: `${merk} blond`, drempel: 10, par_niveau: 30, bestel_hoeveelheid: 24, bestel_eenheid_naam: 'krat', bestel_prijs_cents: 2160 });
        product.fris = await zet('winkel_producten', { ...bier, naam: `${merk} fris`, bestel_hoeveelheid: 12, bestel_eenheid_naam: 'doos' });
        product.stil = await zet('winkel_producten', { ...bier, naam: `${merk} niet geteld`, bestel_hoeveelheid: 12, bestel_prijs_cents: 1200 });
        await muteer(product.blond, 'telling', 9);
        /* Fris: vier weken geleden geteld, sindsdien 40 verkocht. Er liggen er nog 4. */
        await muteer(product.fris, 'telling', 44);
        await muteer(product.fris, 'verkoop_kassa', -40);
        const terug = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
        for (const [type, d] of [['telling', 40], ['verkoop_kassa', 5]] as const) {
            const { error } = await sb.from('winkel_voorraad_mutaties').update({ created_at: terug(d) }).eq('winkel_product_id', product.fris).eq('type', type);
            if (error) throw error;
        }
        word(baas);
    }, 60_000);
    afterAll(ruimOp, 60_000);

    it('het voorstel: per product waar het aantal vandaan komt, en zonder telling geen aantal', async () => {
        const b = await blad(), v = b.voorstellen.find((x) => x.id === lev)!;
        expect(v).toMatchObject({ naam: merk, email: null, ontbreekt: ['e-mailadres', 'besteldag', 'levertijd'] });
        expect(v.lijsten).toHaveLength(1);
        const [blond, fris] = [`${merk} blond`, `${merk} fris`].map((n) => v.lijsten[0].regels.find((r) => r.naam === n)!);
        expect(blond).toMatchObject({ hoeveel: '1 krat (24)', mist: [], waarom: expect.stringContaining('minimum 10 st.') });
        /* 40 in vier weken = 10 per week; twee weken = 20, er liggen er 4, dus 16 nodig. */
        expect(fris).toMatchObject({ hoeveel: '2 dozen (12)', mist: ['prijs'], waarom: expect.stringContaining('10 st. per week verkocht (28 dagen)') });
        expect(v.lijsten[0]).toMatchObject({ totaalCents: 2160, zonderPrijs: 1, klaar: null });
        expect(b.zonderAantal.find((g) => g.id === lev)?.producten).toMatchObject([{ naam: `${merk} niet geteld`, mist: ['voorraad', 'minimum'] }]);
    }, 60_000);

    it('het blad openen zet niets in de database', async () => {
        await blad();
        expect((await sb.from('concept_inkoop_orders').select('id').eq('leverancier_id', lev)).data).toEqual([]);
    }, 60_000);

    it('de hele lijn: klaarzetten is een concept, dan besteld en onderweg, dan toch niet', async () => {
        const id = await klaar();
        let o = await order(id);
        expect(o).toMatchObject({ status: 'concept', sent_at: null, sent_to_email: null, pdf_url: null, vakje: 'winkel-bestelling', subtotal_eur: 21.6, total_eur: null });
        expect(o.inkoop_order_lines).toHaveLength(2);
        expect(o.inkoop_order_lines.find((l: { naam: string }) => l.naam === `${merk} fris`)).toMatchObject({ qty_needed: 16, qty_ordered: 24, qty_received: null, unit_price_eur: null });
        expect(await onderweg()).toEqual([]);
        const b = await blad();
        expect(b.voorstellen.find((v) => v.id === lev)!.lijsten[0].klaar).toEqual({ id, anders: false });
        const k = b.klaar.find((x) => x.id === id)!;
        expect(k.regels).toHaveLength(2);

        /* Nog eens klaarzetten geeft geen tweede bestelling, en wat je eerst zag kan dan niet meer op besteld. */
        expect(await klaar()).toBe(id);
        expect((await order(id)).inkoop_order_lines).toHaveLength(2);
        expect(await acties.bestellingIsBesteld({ id, versie: k.versie })).toEqual({ error: expect.stringContaining('opnieuw klaargezet') });
        expect((await order(id)).status).toBe('concept');

        const nu = (await blad()).klaar.find((x) => x.id === id)!;
        expect(await acties.bestellingIsBesteld({ id, versie: nu.versie })).toEqual(OK);
        o = await order(id);
        expect(o).toMatchObject({ status: 'sent', sent_to_email: null });
        expect(o.inkoop_order_lines).toHaveLength(2);
        /* Onderweg telt mee: er is niets meer nodig, en nog eens bestellen kan niet. */
        expect(await mijn()).toBeUndefined();
        expect(await onderweg()).toMatchObject([{ id, regels: 2, plek: 'winkel', oud: false, deels: false, levering: null }]);
        expect(await acties.bestellingIsBesteld({ id })).toEqual({ error: 'Deze bestelling staat al onderweg.' });
        expect(await acties.zetBestellingKlaar({ leverancierId: lev, plek: 'winkel' })).toEqual({ error: expect.stringContaining('niets meer voor nodig') });

        expect(await acties.tochNietBesteld({ id })).toEqual(OK);
        expect((await order(id)).status).toBe('cancelled');
        expect(await onderweg()).toEqual([]);
        expect((await mijn())!.lijsten[0].regels).toHaveLength(2);
        expect([await voorraad('blond'), await voorraad('fris'), deur.verstuurd]).toEqual([9, 4, 0]);
    }, 120_000);

    it('niet meer klaarzetten: de regels zijn weg, het voorstel blijft', async () => {
        const id = await klaar();
        expect(await acties.haalBestellingWeg({ id })).toEqual(OK);
        expect(await order(id)).toMatchObject({ status: 'concept', items: [], inkoop_order_lines: [] });
        expect((await blad()).klaar.some((k) => k.id === id)).toBe(false);
        expect(await acties.bestellingIsBesteld({ id })).toEqual({ error: expect.stringContaining('niet meer klaar') });
        expect((await mijn())!.lijsten[0].klaar).toBeNull();
    }, 60_000);

    it('zelf op de lijst gezet komt terug als je toch niet bestelt', async () => {
        const zelf = async () => (await sb.from('winkel_producten').select('bestel_handmatig').eq('id', product.stil).single()).data!.bestel_handmatig;
        await sb.from('winkel_producten').update({ bestel_handmatig: 5 }).eq('id', product.stil);
        const id = await klaar();
        expect(await acties.bestellingIsBesteld({ id })).toEqual(OK);
        expect(await zelf()).toBeNull();
        expect(await acties.tochNietBesteld({ id })).toEqual(OK);
        expect(Number(await zelf())).toBe(5);
        await sb.from('winkel_producten').update({ bestel_handmatig: null }).eq('id', product.stil);
    }, 60_000);

    it('de keuken gaat dezelfde weg, los van de winkel, en zonder telling staat dat erbij', async () => {
        const id: number = await zet('inventory', { organization_id: org, naam: `${merk} zout`, categorie: 'droog', unit: 'kg', current_stock: 1, min_stock: 0, par_level: 5, leverancier_id: lev, last_price_eur: 2.505 });
        const lijst = async () => (await mijn())?.lijsten.find((l) => l.plek === 'keuken');
        expect((await lijst())!.regels).toMatchObject([{ naam: `${merk} zout`, hoeveel: '4 kg', mist: expect.arrayContaining(['voorraad', 'besteleenheid']) }]);
        const uit = await acties.zetBestellingKlaar({ leverancierId: lev, plek: 'keuken' });
        const o = await order('data' in uit ? uit.data.id : '');
        expect(o).toMatchObject({ status: 'concept', vakje: null });
        /* De prijs blijft per kilo op de halve cent; afgerond wordt pas de regel. */
        expect(o.inkoop_order_lines).toMatchObject([{ inventory_id: id, qty_ordered: 4, unit_price_eur: 2.505 }]);
        expect(await acties.bestellingIsBesteld({ id: o.id })).toEqual(OK);
        expect(await lijst()).toBeUndefined();
        expect(await onderweg()).toMatchObject([{ id: o.id, plek: 'keuken' }]);
        expect(await acties.tochNietBesteld({ id: o.id })).toEqual(OK);
        expect((await lijst())!.regels).toHaveLength(1);

        const op: string = await zet('concept_inkoop_orders', { organization_id: org, leverancier_id: lev, window_start: '2020-01-02', window_end: '2030-01-01' });
        expect(await markeerBesteldAction({ concept_order_id: op, gezien: [{ id: String(id), aantal: 3 }] })).toMatchObject({ ok: false });
        expect(await markeerBesteldAction({ concept_order_id: op, gezien: [{ id: String(id), aantal: 4 }] })).toEqual({ ok: true });
        expect(await onderweg()).toMatchObject([{ id: op, plek: 'keuken', regels: 1 }]);
        await sb.from('concept_inkoop_orders').delete().eq('id', op);
        await sb.from('inventory').delete().eq('id', id);
        expect(Number((await sb.from('stock_movements').select('id', { count: 'exact', head: true }).eq('inventory_id', id)).count)).toBe(0);
    }, 60_000);

    describe('mailen: één bestelling gaat hooguit één keer weg', () => {
        const adres = `bestellen@${domein}.example`;
        const begin = async () => { const id = await klaar(); return { id, versie: (await blad()).klaar.find((k) => k.id === id)!.versie! }; };
        const mail = (bestelling: { id: string; versie: string; toch?: boolean }, aan = adres) => nieuweMail({ aan, aanNaam: null, onderwerp: 'Bestelling', tekst: '1 krat', vanAdres: 'ik@proef.test', klantId: null, bestelling });
        const weg = (id: string) => sb.from('concept_inkoop_orders').delete().eq('id', id);
        beforeAll(async () => { await sb.from('leveranciers').update({ email: adres }).eq('id', lev); });
        afterAll(async () => { await sb.from('leveranciers').update({ email: null }).eq('id', lev); });
        const los = () => { deur.gmail.weg = []; deur.gmail.wacht = async () => {}; };

        it('twee tabbladen, tegelijk of na elkaar: één mail, en de ander hoort waarom', async () => {
            los();
            const b = await begin();
            deur.gmail.wacht = () => new Promise((r) => setTimeout(r, 400));
            const uit = await Promise.all([mail(b), mail(b)]);
            expect(uit.filter((u) => u.ok)).toEqual([{ ok: true, bestelling: 'onderweg' }]);
            expect(uit.find((u) => !u.ok)).toEqual({ ok: false, fout: expect.stringContaining('geen mail verstuurd') });
            expect(deur.gmail.weg).toHaveLength(1);
            expect(await order(b.id)).toMatchObject({ status: 'sent', sent_to_email: adres });
            expect(await mail(b)).toEqual({ ok: false, fout: 'Deze bestelling staat al onderweg. Er is nu geen mail verstuurd.' });
            expect(deur.gmail.weg).toHaveLength(1);
            await weg(b.id);
        }, 60_000);

        it('intussen opnieuw klaargezet, weggehaald of al besteld: geen mail', async () => {
            los();
            const b = await begin();
            await klaar();
            expect(await mail(b)).toEqual({ ok: false, fout: expect.stringContaining('opnieuw klaargezet') });
            await acties.haalBestellingWeg({ id: b.id });
            expect(await mail(b)).toEqual({ ok: false, fout: expect.stringContaining('niet meer klaar') });
            const c = await begin();
            await acties.bestellingIsBesteld({ id: c.id });
            expect(await mail(c)).toEqual({ ok: false, fout: expect.stringContaining('al onderweg') });
            expect(deur.gmail.weg).toEqual([]);
            await weg(c.id);
        }, 60_000);

        it('terwijl de mail weggaat kan niemand hem opnieuw klaarzetten, weghalen of nog eens bestellen', async () => {
            los();
            const b = await begin(), uit: unknown[] = [];
            deur.gmail.wacht = async () => { uit.push(await acties.zetBestellingKlaar({ leverancierId: lev, plek: 'winkel' }), await acties.haalBestellingWeg({ id: b.id }), await acties.bestellingIsBesteld({ id: b.id })); };
            expect(await mail(b)).toEqual({ ok: true, bestelling: 'onderweg' });
            expect(uit).toHaveLength(3);
            for (const u of uit) expect(u).toEqual({ error: expect.stringContaining('net gemaild') });
            await weg(b.id);
        }, 60_000);

        it('mislukt het versturen, dan staat hij weer klaar en kan het nog eens', async () => {
            los();
            const b = await begin();
            deur.gmail.wacht = async () => { throw new Error('storing'); };
            const mis = await mail(b);
            expect(mis).toMatchObject({ ok: false, versie: expect.any(String) });
            expect(await order(b.id)).toMatchObject({ status: 'concept', send_note: null });
            los();
            expect(await mail({ id: b.id, versie: (mis as { versie: string }).versie })).toEqual({ ok: true, bestelling: 'onderweg' });
            await weg(b.id);
        }, 60_000);

        it('geen duidelijk antwoord van Gmail: de kaart zegt het, en een tweede mail gaat pas weg na "toch"', async () => {
            los();
            const b = await begin();
            deur.gmail.wacht = async () => { deur.gmail.weg.push('aangekomen'); throw new MailOnzekerFout('fetch failed'); };
            const mis = await mail(b) as { versie: string };
            expect(mis).toMatchObject({ ok: false, misschienWeg: true, fout: expect.stringContaining('We weten niet'), versie: expect.any(String) });
            const kaart = (await blad()).klaar.find((k) => k.id === b.id)!;
            expect(kaart).toMatchObject({ mail: 'onzeker', versie: mis.versie });
            deur.gmail.wacht = async () => {};
            const nu = { id: b.id, versie: mis.versie };
            expect(await mail(nu)).toEqual({ ok: false, misschienWeg: true, fout: expect.stringContaining('Misschien is deze bestelling al gemaild') });
            expect(await acties.bestellingMailen(nu)).toMatchObject({ misschienWeg: true });
            expect(deur.gmail.weg).toHaveLength(1);
            expect(await mail({ ...nu, toch: true })).toEqual({ ok: true, bestelling: 'onderweg' });
            expect(deur.gmail.weg).toHaveLength(2);
            await weg(b.id);
        }, 60_000);

        it('een andere bestelling bij dezelfde leverancier wordt net gemaild of is misschien al weg: niet nog een mail', async () => {
            los();
            const b = await begin();
            const ander: string = await zet('concept_inkoop_orders', { organization_id: org, leverancier_id: lev, window_start: '2020-01-01', window_end: '2020-01-15', vakje: 'winkel-bestelling', vakje_label: 'Winkel', send_note: `mailen:${new Date().toISOString()}` });
            expect(await mail({ ...b, toch: true })).toEqual({ ok: false, fout: expect.stringContaining('net een andere bestelling') });
            expect((await order(b.id)).send_note).toBeNull();
            await sb.from('concept_inkoop_orders').update({ send_note: 'mailen:onzeker' }).eq('id', ander);
            expect(await mail(b)).toMatchObject({ ok: false, misschienWeg: true });
            expect(deur.gmail.weg).toEqual([]);
            expect(await mail({ ...b, toch: true })).toEqual({ ok: true, bestelling: 'onderweg' });
            await weg(b.id);
            /* Voor de keuken staat het los van de winkel. */
            await sb.from('concept_inkoop_orders').update({ vakje: null, vakje_label: null, send_note: 'mailen:onzeker' }).eq('id', ander);
            const c = await begin();
            expect(await mail(c)).toEqual({ ok: true, bestelling: 'onderweg' });
            expect(deur.gmail.weg).toHaveLength(2);
            await weg(c.id); await weg(ander);
        }, 60_000);

        it('naar een ander adres is geen bestelling; brak het halverwege af, dan staat dat op de kaart', async () => {
            los();
            const b = await begin();
            expect(await mail(b, 'proef@elders.example')).toEqual({ ok: true, bestelling: 'ander_adres' });
            expect(await order(b.id)).toMatchObject({ status: 'concept', send_note: null });
            await sb.from('concept_inkoop_orders').update({ send_note: `mailen:${new Date(Date.now() - 600_000).toISOString()}` }).eq('id', b.id);
            await klaar();
            expect((await blad()).klaar.find((k) => k.id === b.id)!.mail).toBe('onzeker');
            expect(await acties.bestellingIsBesteld({ id: b.id })).toEqual(OK);
            await weg(b.id);
        }, 60_000);

        it('de mailbox zonder Gmail vraagt het ook eerst aan de server', async () => {
            const b = await begin(), een = await acties.bestellingMailen(b);
            if ('error' in een) throw new Error(een.error);
            expect(await acties.bestellingMailen(b)).toEqual({ error: expect.stringContaining('net gemaild') });
            const terug = await acties.bestellingGemaild({ ...b, versie: een.data.versie, aan: adres, weg: false });
            expect(terug).toMatchObject({ data: { bestelling: null } });
            const twee = await acties.bestellingMailen({ id: b.id, versie: 'data' in terug ? terug.data.versie : '' });
            expect(await acties.bestellingGemaild({ id: b.id, versie: 'data' in twee ? twee.data.versie : '', aan: adres, weg: true })).toMatchObject({ data: { bestelling: 'onderweg' } });
            expect((await order(b.id)).status).toBe('sent');
            await weg(b.id);
        }, 60_000);
    });

    describe('de keuken: niet weten is geen nul', () => {
        const zout = (over: object) => zet('inventory', { organization_id: org, naam: `${merk} peper`, categorie: 'droog', unit: 'kg', current_stock: null, min_stock: 0, par_level: 5, leverancier_id: lev, ...over }) as Promise<number>;
        const lijst = async () => (await mijn())?.lijsten.find((l) => l.plek === 'keuken')?.regels;
        const zonder = async () => (await blad()).zonderAantal.find((g) => g.id === lev)?.producten.filter((p) => p.plek === 'keuken') ?? [];
        const weg = async (id: number) => { await sb.from('concept_inkoop_orders').delete().eq('leverancier_id', lev); await sb.from('stock_movements').delete().eq('inventory_id', id); await sb.from('inventory').delete().eq('id', id); };

        it('een bestelling van weken terug staat nog onderweg, dus er komt geen tweede voorstel', async () => {
            const id = await zout({ current_stock: 1 });
            const uit = await acties.zetBestellingKlaar({ leverancierId: lev, plek: 'keuken' });
            const o = 'data' in uit ? uit.data.id : '';
            await acties.bestellingIsBesteld({ id: o });
            const terug = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
            const { error } = await sb.from('concept_inkoop_orders').update({ sent_at: terug(60), window_start: terug(60).slice(0, 10), window_end: terug(45).slice(0, 10) }).eq('id', o);
            expect(error).toBeNull();
            expect(await onderweg()).toMatchObject([{ id: o, plek: 'keuken', oud: true }]);
            expect(await lijst()).toBeUndefined();
            await weg(id);
        }, 60_000);

        it('nooit geteld (leeg of nul zonder boeking): geen aantal; zelf invullen kan', async () => {
            for (const current_stock of [null, 0]) {
                const id = await zout({ current_stock });
                expect(await lijst()).toBeUndefined();
                expect(await zonder()).toMatchObject([{ naam: `${merk} peper`, mist: ['voorraad'], uitleg: expect.stringContaining('Nog nooit geteld') }]);
                expect(await acties.zetBestellingKlaar({ leverancierId: lev, plek: 'keuken' })).toEqual({ error: expect.stringContaining('nog nooit geteld') });

                expect(await zetEigenAantalAction({ inventory_id: id, aantal: 0 })).toMatchObject({ ok: false });
                word(ANDER_BEDRIJF);
                expect(await zetEigenAantalAction({ inventory_id: id, aantal: 3 })).toMatchObject({ ok: false });
                word(baas);
                expect(await zetEigenAantalAction({ inventory_id: id, aantal: 3 })).toEqual({ ok: true });
                expect(await zonder()).toEqual([]);
                expect(await lijst()).toMatchObject([{ hoeveel: '3 kg', waarom: expect.stringContaining('Zelf ingevuld') }]);
                /* Besteld: het eigen aantal is op, ook als het bij de lijst van een andere week stond. */
                if (current_stock === null) await sb.from('concept_inkoop_orders').update({ window_start: '2020-01-01' }).eq('leverancier_id', lev).eq('status', 'concept');
                const uit = await acties.zetBestellingKlaar({ leverancierId: lev, plek: 'keuken' });
                const o = { id: 'data' in uit ? uit.data.id : '' };
                expect(await acties.bestellingIsBesteld(o)).toEqual(OK);
                expect(await onderweg()).toMatchObject([o]);
                expect(await acties.bestellingIsBinnen(o)).toEqual(OK);
                expect(await lijst()).toBeUndefined();
                expect(await zonder()).toHaveLength(1);
                await weg(id);
            }
        }, 120_000);

        it('nul is pas echt nul als er ooit iets bij kwam; alleen verbruik zegt niets', async () => {
            const id = await zout({ current_stock: 0 });
            const boek = async (type: string, qty: number) => { const { error } = await sb.from('stock_movements').insert({ organization_id: org, inventory_id: id, type, qty }); expect(error).toBeNull(); };
            await boek('usage', -2);
            expect(await zonder()).toHaveLength(1);
            await boek('receive', 2);
            expect(await lijst()).toMatchObject([{ hoeveel: '5 kg' }]);
            expect(await zonder()).toEqual([]);
            await weg(id);
        }, 60_000);

        it('na het klaarzetten genoeg geteld: de kaart zegt dat er niets meer nodig is', async () => {
            const id = await zout({ current_stock: 1 });
            const uit = await acties.zetBestellingKlaar({ leverancierId: lev, plek: 'keuken' }), o = 'data' in uit ? uit.data.id : '';
            const kaart = async () => (await blad()).klaar.find((k) => k.id === o)!;
            expect((await kaart()).stand).toBe('klopt');
            await sb.from('inventory').update({ current_stock: 3 }).eq('id', id);
            expect(await kaart()).toMatchObject({ stand: 'anders', regels: [{ hoeveel: '4 kg', nu: '2 kg' }] });
            await sb.from('inventory').update({ current_stock: 50 }).eq('id', id);
            expect((await kaart()).stand).toBe('niets');
            await weg(id);
        }, 60_000);
    });

    it('begonnen met een levering van het kantoor: een drukke eerste dag is nog geen verkoop per week', async () => {
        const oud = product.stil;
        product.stil = await zet('winkel_producten', { organization_id: org, type: 'bier', eenheid: 'stuk', leverancier_id: lev, btw_pct: 21, actief: true, naam: `${merk} nieuw`, bestel_hoeveelheid: 12 });
        try {
            await levering();
            await muteer(product.stil, 'verkoop_kassa', -22);
            expect(await voorraad('stil')).toBe(2);
            const b = await blad();
            expect(b.voorstellen.flatMap((v) => v.lijsten).flatMap((l) => l.regels).some((r) => r.naam === `${merk} nieuw`)).toBe(false);
            expect(b.zonderAantal.find((g) => g.id === lev)!.producten.find((p) => p.naam === `${merk} nieuw`)).toMatchObject({ mist: ['minimum', 'verkoop'], uitleg: expect.stringContaining('pas sinds vandaag') });
        } finally {
            await sb.from('winkel_producten').update({ actief: false }).eq('id', product.stil);
            product.stil = oud;
        }
    }, 60_000);

    it('een levering die het kantoor boekte: ja haalt alleen de bestelling weg, de voorraad verandert niet', async () => {
        const net = await levering();
        const id = await klaar();
        await acties.bestellingIsBesteld({ id });
        /* Net ervoor binnengekomen: misschien tikte hij pas later op besteld. Hij zegt van niet. */
        expect(await nietDeze(id)).toContain(net);
        const een = await levering(), twee = await levering();
        expect(await voorraad('stil')).toBe(72);
        expect((await onderweg())[0].levering?.id).toBe(een);
        expect(await acties.leveringHoortErbij({ id, leveringId: randomUUID(), ja: true })).toEqual({ error: expect.stringContaining('past niet meer') });
        expect(await acties.leveringHoortErbij({ id, leveringId: een, ja: false })).toEqual(OK);
        expect((await onderweg())[0].levering?.id).toBe(twee);
        const stand = async () => [await voorraad('blond'), await voorraad('fris'), await voorraad('stil')], voor = await stand();
        expect(await acties.leveringHoortErbij({ id, leveringId: twee, ja: true })).toEqual(OK);
        const o = await order(id);
        expect(o.status).toBe('received');
        expect(o.send_note).toContain(leveringTeken(twee, true));
        expect(o.inkoop_order_lines.every((l: { qty_received: unknown }) => l.qty_received === null)).toBe(true);
        expect(await stand()).toEqual(voor);
        expect((await sb.from('winkel_voorraad_mutaties').select('id').eq('inkoop_order_id', id)).data).toEqual([]);
        /* Een volgende bestelling, van voor die levering: eerst wat nog nergens bij hoort. */
        const tweede = await klaar();
        await acties.bestellingIsBesteld({ id: tweede });
        const { data: geboekt } = await sb.from('voorraad_invoer').select('geboekt_at').eq('id', een).single();
        await sb.from('concept_inkoop_orders').update({ sent_at: new Date(new Date(geboekt!.geboekt_at).getTime() - 1).toISOString() }).eq('id', tweede);
        expect((await onderweg()).find((x) => x.id === tweede)!.levering?.id).toBeTruthy();
        expect(await nietDeze(tweede, een)).toContain(net);
        expect((await onderweg()).find((x) => x.id === tweede)!.levering?.id).toBe(een);
        expect(await acties.bestellingIsBinnen({ id: tweede })).toEqual(OK);
        expect((await order(tweede)).status).toBe('received');
    }, 120_000);

    it('twee bestellingen in één levering: de tweede krijgt ook de vraag, en boekt tot het antwoord niets', async () => {
        const winkel = await klaar();
        await acties.bestellingIsBesteld({ id: winkel });
        /* De keuken bestelde bij dezelfde leverancier. */
        const keuken: string = await zet('concept_inkoop_orders', { organization_id: org, leverancier_id: lev, status: 'sent', sent_at: new Date().toISOString(), window_start: '2027-01-01', window_end: '2030-01-01', items: [] });
        const regel: string = await zet('inkoop_order_lines', { organization_id: org, concept_order_id: keuken, winkel_product_id: product.stil, naam: `${merk} stil`, qty_needed: 24, qty_ordered: 24, unit: 'stuk' });
        const doos = await levering(), voor = await voorraad('stil');
        const van = async (id: string) => (await onderweg()).find((x) => x.id === id);
        const boek = () => receiveOrderAction({ concept_order_id: keuken, lines: [{ line_id: regel, qty_received: 24 }] });
        await nietDeze(winkel, doos); await nietDeze(keuken, doos);
        expect((await van(winkel))!.levering).toMatchObject({ id: doos });
        expect(await acties.leveringHoortErbij({ id: winkel, leveringId: doos, ja: true })).toEqual(OK);
        expect((await van(keuken))!.levering).toMatchObject({ id: doos, samen: expect.stringMatching(/^de winkelbestelling van /) });
        expect(await boek()).toEqual({ ok: false, error: expect.stringMatching(/Zeg eerst op Inkoop, .*of deze in dezelfde levering zat/) });
        expect(await voorraad('stil')).toBe(voor);
        /* Nee: onthouden, en dan mag hij gewoon geboekt worden. Hier nog niet: hij bedenkt zich. */
        expect(await acties.leveringHoortErbij({ id: keuken, leveringId: doos, ja: false })).toEqual(OK);
        expect((await van(keuken))!.levering).toBeNull();
        await sb.from('concept_inkoop_orders').update({ send_note: null }).eq('id', keuken);
        expect(await acties.leveringHoortErbij({ id: keuken, leveringId: doos, ja: true })).toEqual(OK);
        const o = await order(keuken);
        expect([o.status, o.inkoop_order_lines[0].qty_received, await voorraad('stil')]).toEqual(['received', null, voor]);
        expect(await boek()).toMatchObject({ ok: false });
        expect(await voorraad('stil')).toBe(voor);
    }, 120_000);

    it('is er al iets van binnen, of staat er een ontvangst open, dan kan "toch niet" niet meer', async () => {
        const id = await klaar();
        await acties.bestellingIsBesteld({ id });
        const invoer = await zet('voorraad_invoer', { organization_id: org, bron: 'inkooporder', leverancier_id: lev, inkoop_order_id: id });
        expect(await acties.tochNietBesteld({ id })).toEqual({ error: expect.stringContaining('ontvangst') });
        await sb.from('voorraad_invoer').delete().eq('id', invoer);
        await sb.from('inkoop_order_lines').update({ qty_received: 1 }).eq('concept_order_id', id).eq('naam', `${merk} blond`);
        expect(await acties.tochNietBesteld({ id })).toEqual({ error: expect.stringContaining('al iets van binnen') });
        expect((await onderweg())[0].deels).toBe(true);
        await sb.from('concept_inkoop_orders').delete().eq('id', id);
    }, 60_000);

    it('"Ik heb dit besteld" op de bestellijst: alleen wat je zag, en wat nog klaarstond is dan van de lijst', async () => {
        const oud = await klaar();
        await sb.from('concept_inkoop_orders').update({ window_start: '2020-01-01' }).eq('id', oud);
        const nieuw: string = await zet('concept_inkoop_orders', { organization_id: org, leverancier_id: lev, window_start: new Date().toISOString().slice(0, 10), window_end: '2030-01-01', vakje: 'winkel-bestelling', vakje_label: 'Winkel' });
        const gezien = [{ id: product.blond, aantal: 24 }, { id: product.fris, aantal: 24 }];
        expect(await markeerBesteldAction({ concept_order_id: nieuw, gezien: [gezien[0], { ...gezien[1], aantal: 12 }] })).toMatchObject({ ok: false, error: expect.stringContaining('intussen veranderd') });
        expect(await markeerBesteldAction({ concept_order_id: nieuw, gezien: [gezien[0]] })).toMatchObject({ ok: false });
        expect((await order(nieuw)).status).toBe('concept');
        expect(await markeerBesteldAction({ concept_order_id: nieuw, gezien })).toEqual({ ok: true });
        expect(await order(nieuw)).toMatchObject({ status: 'sent', inkoop_order_lines: [{}, {}] });
        expect((await blad()).klaar.some((k) => k.id === oud)).toBe(false);
        await sb.from('concept_inkoop_orders').delete().in('id', [oud, nieuw]);
    }, 120_000);

    it('gegevens: een adres uit je eigen mail is een voorstel; opslaan pas na een tik, leeg blijft leeg', async () => {
        const mail = (over: object) => ({ organization_id: org, user_id: baas, gmail_id: `bestelproef-${randomUUID()}`, thread_id: 't', van_naam: merk, van_email: `bestellen@${domein}.example`, aan: 'ik@proef.test', onderwerp: 'Levering', ontvangen_at: '2026-12-01T09:00:00Z', map: 'overig', ...over });
        for (const m of [mail({}), mail({ van_email: `facturen@${domein}.example` }), mail({ user_id: MEDEWERKER, van_email: `geheim@${domein}.example` })]) await zet('mail_berichten', m);
        expect(await acties.zoekBestelgegevens({ leverancierId: lev })).toEqual({ data: { adressen: [{ email: `bestellen@${domein}.example`, vindplaats: 'Mail van dinsdag 1 december, "Levering"' }] } });
        const rij = async () => (await sb.from('leveranciers').select('email, tel, order_cutoff, lead_time_days').eq('id', lev).single()).data;
        const leeg = await rij();
        expect([leeg!.email || null, leeg!.tel || null, leeg!.order_cutoff, leeg!.lead_time_days]).toEqual([null, null, null, null]);

        const g = { leverancierId: lev, email: ` Bestellen@${domein}.example `, telefoon: '', dagen: [2], tijd: '15:00', levertijd: 2 };
        expect(await acties.zetLeverancierBestelgegevens({ ...g, email: 'geen adres' })).toEqual({ error: 'Dit e-mailadres klopt niet' });
        expect(await acties.zetLeverancierBestelgegevens({ ...g, dagen: [] })).toEqual({ error: 'Kies ook op welke dag je bestelt' });
        expect(await acties.zetLeverancierBestelgegevens(g)).toEqual(OK);
        expect(await rij()).toEqual({ email: `bestellen@${domein}.example`, tel: null, order_cutoff: 'di 15:00', lead_time_days: 2 });
        expect((await blad()).leveranciers.find((l) => l.id === lev)).toMatchObject({ vast: true, ontbreekt: [], tijd: { dagen: [2], tijd: '15:00' } });
        /* Een eigen tekst die wij niet kunnen lezen, blijft staan. */
        await sb.from('leveranciers').update({ order_cutoff: 'in overleg met de chauffeur' }).eq('id', lev);
        expect(await acties.zetLeverancierBestelgegevens({ ...g, dagen: [], tijd: null })).toEqual(OK);
        expect((await rij())!.order_cutoff).toBe('in overleg met de chauffeur');
    }, 60_000);

    it('kan er iets niet gelezen worden, dan geen half blad en niets klaargezet', async () => {
        for (const tabel of ['winkel_producten', 'inkoop_order_lines', 'winkel_voorraad_mutaties', 'leveranciers']) {
            deur.stuk = tabel;
            const uit = await acties.zetBestellingKlaar({ leverancierId: lev, plek: 'winkel' });
            const r = await GET();
            deur.stuk = '';
            expect([tabel, 'error' in uit, r.status]).toEqual([tabel, true, 500]);
        }
        expect((await sb.from('concept_inkoop_orders').select('id').eq('leverancier_id', lev).eq('status', 'concept').neq('items', '[]')).data).toEqual([]);
    }, 120_000);

    it('een ander bedrijf en iemand die niet is ingelogd kunnen niets', async () => {
        const id = await klaar(), voor = await order(id);
        const pogingen = () => [
            acties.zetBestellingKlaar({ leverancierId: lev, plek: 'winkel' }), acties.haalBestellingWeg({ id }), acties.bestellingIsBesteld({ id }), acties.tochNietBesteld({ id }), acties.bestellingIsBinnen({ id }),
            acties.bestellingMailen({ id, versie: voor.updated_at }), acties.bestellingGemaild({ id, versie: voor.updated_at, aan: 'x@proef.test', weg: true }).then((u) => ('data' in u && u.data.bestelling === 'niet_vastgelegd' ? { error: 'niets gebeurd' } : u)),
            acties.leveringHoortErbij({ id, leveringId: randomUUID(), ja: true }), acties.zoekBestelgegevens({ leverancierId: lev }),
            acties.zetLeverancierBestelgegevens({ leverancierId: lev, email: 'x@proef.test', telefoon: null, dagen: [], tijd: null, levertijd: null }),
        ];
        word(ANDER_BEDRIJF);
        for (const u of await Promise.all(pogingen())) expect(u).toHaveProperty('error');
        expect(await markeerBesteldAction({ concept_order_id: id, gezien: [] })).toMatchObject({ ok: false });
        expect((await blad()).leveranciers.some((l) => l.id === lev)).toBe(false);
        word('');
        for (const u of await Promise.all(pogingen())) expect(u).toEqual({ error: 'Je bent niet ingelogd.' });
        expect((await GET()).status).toBe(401);
        /* Een medewerker van hetzelfde bedrijf mag het wel. */
        word(MEDEWERKER);
        expect((await blad()).klaar.some((k) => k.id === id)).toBe(true);
        word(baas);
        expect(await order(id)).toEqual(voor);
        expect(deur.verstuurd).toBe(0);
    }, 120_000);

    /* Als laatste: hij zet echt voorraad bij, en daarna is er niets meer te bestellen. */
    it('Ontvangst boeken: eerst zeggen of de geboekte levering deze bestelling was, anders komt alles dubbel binnen', async () => {
        const id = await klaar();
        await acties.bestellingIsBesteld({ id });
        await nietDeze(id);
        const klaargezet = await ontvangstVanInkooporder({ orderId: id });
        if ('error' in klaargezet) throw new Error(klaargezet.error);
        const gebracht = await levering(), voor = await voorraad('blond');
        const regel = (await order(id)).inkoop_order_lines.find((l: { winkel_product_id: string }) => l.winkel_product_id === product.blond);
        const boek = () => receiveOrderAction({ concept_order_id: id, lines: [{ line_id: regel.id, qty_received: Number(regel.qty_ordered) }] });
        expect(await boek()).toEqual({ ok: false, error: expect.stringContaining('Zeg eerst op de Bestellijst van de winkel') });
        /* Het scherm Ontvangst is de andere weg naar de voorraad: ook daar niet, ook niet als hij al klaarstond. */
        expect(await boekOntvangst({ id: klaargezet.data.id })).toEqual({ error: expect.stringContaining('Zeg eerst op de Bestellijst van de winkel') });
        /* Zei hij ja, dan is de bestelling binnen en mag wat nog klaarstond er niet alsnog bij. */
        await sb.from('concept_inkoop_orders').update({ status: 'received' }).eq('id', id);
        expect(await boekOntvangst({ id: klaargezet.data.id })).toEqual({ error: expect.stringContaining('al binnen') });
        await sb.from('concept_inkoop_orders').update({ status: 'sent' }).eq('id', id);
        expect(await verwerpOntvangst({ id: klaargezet.data.id })).toEqual(OK);
        expect(await ontvangstVanInkooporder({ orderId: id })).toEqual({ error: expect.stringContaining('Zeg eerst op de Bestellijst van de winkel') });
        expect(await voorraad('blond')).toBe(voor);
        expect((await order(id)).inkoop_order_lines.every((l: { qty_received: unknown }) => l.qty_received === null)).toBe(true);
        expect(await acties.leveringHoortErbij({ id, leveringId: gebracht, ja: false })).toEqual(OK);
        expect(await boek()).toEqual({ ok: true });
        expect(await voorraad('blond')).toBe(voor + Number(regel.qty_ordered));
        await sb.from('concept_inkoop_orders').delete().eq('id', id);
    }, 120_000);
});
