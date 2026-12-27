/**
 * Van factuurmail tot geboekte voorraad: de echte lezer, knoppen en databasefuncties, met verzonnen facturen.
 *
 *   npm --prefix tools/testdb run sql -- "$PWD/tools/testdb/live-aanvulling.sql"
 *   npm --prefix tools/testdb run sql -- "$PWD/tools/testdb/mensen.sql"
 *   TESTDB_ENV=tools/testdb/.api/ba.env npx vitest run src/app/kantoor/levering.db.test.ts
 *
 * Zonder TESTDB_ENV, of met een adres dat niet op deze computer staat, slaat hij zichzelf over.
 * Hij zet het kantoor op de testdatabase even op echt en daarna terug. Geboekte leveringen laten zich
 * niet wissen; daarom werkt hij in het tweede bedrijf uit mensen.sql, met elke keer nieuwe namen.
 */
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { leesHertellingen } from '@/lib/kantoor/dossier/telling';
import { draaiLevering, type Hulp } from '@/lib/kantoor/dossier/levering';

const { deur } = vi.hoisted(() => ({ deur: { server: null as unknown, eigen: null as unknown, wie: '' } }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/supabase-server', () => ({
    createServiceSupabase: () => deur.server,
    createServerSupabase: async () => {
        const sb = deur.eigen as SupabaseClient;
        return { auth: { getUser: async () => ({ data: { user: { id: deur.wie } } }) }, from: (t: string) => sb.from(t), rpc: (f: string, p: object) => sb.rpc(f, p) };
    },
}));

const env = process.env.TESTDB_ENV
    ? Object.fromEntries(readFileSync(process.env.TESTDB_ENV, 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
    : {};
const url: string = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const lokaal = /^http:\/\/(127\.0\.0\.1|localhost):\d+/.test(url);
const besluiten = await import('./besluiten/actions');
const uitpakken = await import('@/app/m/uitpakken/actions');
const { laadLijst } = await import('./besluiten/laad');
/* Uit tools/testdb/mensen.sql. */
const ORG = '00000000-0000-4000-8000-0000000000a4', EIGENAAR = '00000000-0000-4000-8000-0000000000e4', BUITEN = '00000000-0000-4000-8000-0000000000e2';

function alsGebruiker(id: string): SupabaseClient {
    const { jwt_secret } = JSON.parse(readFileSync(join(dirname(process.env.TESTDB_ENV!), 'geheim.json'), 'utf8'));
    const deel = (x: object) => Buffer.from(JSON.stringify(x)).toString('base64url');
    const nu = Math.floor(Date.now() / 1000), romp = `${deel({ alg: 'HS256', typ: 'JWT' })}.${deel({ sub: id, role: 'authenticated', aud: 'authenticated', iat: nu, exp: nu + 600 })}`;
    const Authorization = `Bearer ${romp}.${createHmac('sha256', jwt_secret).update(romp).digest('base64url')}`;
    return createClient(url, env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false }, global: { headers: { Authorization } } });
}

const eur = (c: number) => (c / 100).toFixed(2).replace('.', ',');
/** totaal: wat er achter de regel staat. Leeg laten: aantal keer prijs. */
interface Regel { oms: string; aantal: number; prijs: number; totaal?: number }
/** Een verzonnen factuur: de regels op papier, en wat de lezer daarvan zou teruggeven. */
function factuur(nummer: string, kvk: string, regels: Regel[]) {
    const excl = regels.reduce((s, r) => s + r.aantal * r.prijs, 0), btw = Math.round(excl * 0.21), n = regels.length;
    const papier = [[`Factuur ${nummer}`, `KvK ${kvk}`, ...regels.map((r) => `${r.oms} ${r.aantal} ${eur(r.prijs)} ${eur(r.totaal ?? r.aantal * r.prijs)} 21%`), `Totaal excl ${eur(excl)}`, `21% ${eur(excl)} ${eur(btw)}`, `Totaal incl ${eur(excl + btw)}`]];
    const op = (w: string | number, r: number) => ({ w, p: 1, r });
    const antwoord = { blok: 1, kop: { factuurnummer: op(nummer, 1), kvk: op(kvk, 2), totaalExcl: op(excl, n + 3), totaalIncl: op(excl + btw, n + 5) }, btw: [{ pct: 21, basis: excl, btw, p: 1, r: n + 4 }],
        regels: regels.map((r, i) => ({ p: 1, r: 3 + i, soort: 'artikel', oms: r.oms, aantal: r.aantal, prijs: r.prijs, totaal: r.totaal ?? r.aantal * r.prijs, btw: 21 })) };
    return { papier, antwoord };
}

describe.skipIf(!lokaal)('van factuurmail tot voorraad (testdatabase)', () => {
    const sb = lokaal ? createClient(url, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }) : (null as never);
    const merk = `P${Math.floor(Math.random() * 1e6)}`, kvk = String(10_000_000 + Math.floor(Math.random() * 89_999_999));
    const product: Record<string, string> = {};
    let ai = 0;
    const eis = <T>(r: { data: unknown; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data as T; };
    const stand = async (naam: string) => Number(eis<{ voorraad: number }>(await sb.from('winkel_producten').select('voorraad').eq('id', product[naam]).single()).voorraad);
    const mutaties = async (naam: string) => eis<{ type: string; hoeveelheid: number }[]>(await sb.from('winkel_voorraad_mutaties').select('type, hoeveelheid').eq('winkel_product_id', product[naam]).eq('type', 'ontvangst')).length;
    const zetStand = async (modus: 'echt' | 'schaduw') => eis(await sb.from('kantoor_kettingsoorten').update({ modus }).eq('soort', 'levering').select());

    /** De mail komt binnen, wordt gelezen en staat klaar om te tellen. */
    async function binnen(nummer: string, regels: Regel[], sluit = true) {
        const f = factuur(nummer, kvk, regels), gmail = `${merk}-${nummer}-${Math.random()}`;
        eis(await sb.from('mail_berichten').insert({ organization_id: ORG, user_id: EIGENAAR, gmail_id: gmail, thread_id: gmail, van_naam: 'Proefhandel', van_email: `factuur@${merk.toLowerCase()}.test`, onderwerp: `Factuur ${nummer}`, ontvangen_at: new Date().toISOString(), heeft_bijlage: true, map: 'facturen' }).select());
        const hulp: Hulp = {
            haalBijlagen: async (m) => (m.gmail_id === gmail ? [{ naam: 'factuur.pdf', mime: 'application/pdf', bytes: Buffer.from(`%PDF-1.7 ${gmail}`) }] : []),
            leesPaginas: async () => f.papier, magLezen: async () => null,
            leesAi: async () => { ai++; return { antwoord: JSON.stringify(f.antwoord), kostenCents: 0, afgekapt: false }; },
        };
        const uit = await draaiLevering(sb, hulp);
        expect(uit.fouten).toEqual([]);
        const [keten] = eis<{ id: string; plan: { stap: string; dossier_id: string; natelling: { sluit: boolean }; lezing: { kop: { factuurnummer: string } } } }[]>(await sb.from('kantoor_ketens').select('id, plan').eq('organization_id', ORG).eq('soort', 'levering').eq('bron_type', 'kantoor_post').order('created_at', { ascending: false }).limit(1));
        expect([keten.plan.stap, keten.plan.natelling.sluit, keten.plan.lezing.kop.factuurnummer]).toEqual(['geplaatst', sluit, nummer]);
        return keten;
    }
    async function klaarOmTeTellen(nummer: string, regels: Regel[], sluit = true) {
        const keten = await binnen(nummer, regels, sluit);
        expect(await besluiten.zetKlaar({ ketenId: keten.id })).toEqual({ ok: 'Staat klaar bij Uitpakken.' });
        return teTellen(keten);
    }
    /** De levering op het uitpakscherm, met een product bij elke regel. */
    async function teTellen(keten: Awaited<ReturnType<typeof binnen>>) {
        const invoerId = eis<{ id: string }>(await sb.from('voorraad_invoer').select('id').eq('dossier_id', keten.plan.dossier_id).eq('status', 'concept').single()).id;
        const lijst = async () => eis<{ id: string; volgorde: number; bron_naam: string; winkel_product_id: string | null; gefactureerd_aantal: number | null }[]>(await sb.from('voorraad_invoer_regels').select('id, volgorde, bron_naam, winkel_product_id, gefactureerd_aantal').eq('invoer_id', invoerId).order('volgorde'));
        for (const r of (await lijst()).filter((x) => !x.winkel_product_id)) expect(await uitpakken.koppelProduct({ invoerId, regelId: r.id, productId: product[r.bron_naam.split(' ')[0]], perEenheid: 24 })).toHaveProperty('data');
        return { keten, invoerId, regels: await lijst() };
    }
    const tel = async (invoerId: string, r: { id: string }, goed: number, kapot = 0) => expect(await uitpakken.tikAf({ invoerId, regelId: r.id, dozen: 0, inhoud: 24, los: goed + kapot, kapot })).toHaveProperty('data');
    const vragen = async (dossierId: string) => {
        const taken = eis<{ id: string }[]>(await sb.from('kantoor_opdrachten').select('id').eq('dossier_id', dossierId).eq('taakstatus', 'akkoord_nodig'));
        return eis<{ id: string; versie: number }[]>(await sb.from('kantoor_keuzes').select('id, versie').in('opdracht_id', taken.map((t) => t.id)));
    };

    beforeAll(async () => {
        deur.server = sb; deur.eigen = alsGebruiker(EIGENAAR); deur.wie = EIGENAAR;
        /* Het KvK-nummer mag alleen de eigenaar zelf invullen. */
        eis(await (deur.eigen as SupabaseClient).from('leveranciers').insert({ organization_id: ORG, naam: `Proefhandel ${merk}`, kvk, type: 'inkoop' }).select());
        eis(await sb.from('kantoor_afzenders').insert({ organization_id: ORG, afzender: `factuur@${merk.toLowerCase()}.test`, ketting: 'drank' }).select());
        for (const n of ['Blond', 'Dubbel', 'Tripel']) product[`${merk}${n}`] = eis<{ id: string }>(await sb.from('winkel_producten').insert({ organization_id: ORG, naam: `${merk}${n} blik 33cl`, type: 'bier', eenheid: 'stuk', btw_pct: 21 }).select('id').single()).id;
        await zetStand('echt');
    });
    afterAll(async () => { if (lokaal) await zetStand('schaduw'); });

    it('klopt alles, dan staat de levering na Klaar met tellen precies één keer in de voorraad, ook bij dubbel tikken', async () => {
        const [blond, dubbel] = [`${merk}Blond`, `${merk}Dubbel`];
        const t = await klaarOmTeTellen(`${merk}-1`, [{ oms: `${blond} 24x33cl`, aantal: 2, prijs: 2400 }, { oms: `${dubbel} 24x33cl`, aantal: 1, prijs: 3000 }]);
        expect(t.regels.map((r) => Number(r.gefactureerd_aantal))).toEqual([48, 24]);
        expect(await uitpakken.geteld({ invoerId: t.invoerId })).toEqual({ error: 'Nog niet alles is geteld.' });
        await tel(t.invoerId, t.regels[0], 48); await tel(t.invoerId, t.regels[1], 24);
        expect([await stand(blond), await stand(dubbel)]).toEqual([0, 0]);
        const uit = await Promise.all([1, 2, 3].map(() => uitpakken.geteld({ invoerId: t.invoerId })));
        for (const u of uit) expect(u).toEqual({ data: { verschillen: 0, geboekt: true, zin: 'De levering staat in de voorraad.' } });
        expect(await uitpakken.geteld({ invoerId: t.invoerId })).toEqual({ data: { verschillen: 0, geboekt: true, zin: 'De levering staat in de voorraad.' } });
        expect([await stand(blond), await stand(dubbel), await mutaties(blond), await mutaties(dubbel)]).toEqual([48, 24, 1, 1]);
        expect(eis(await sb.from('kantoor_ketens').select('status').eq('id', t.keten.id).single())).toEqual({ status: 'klaar' });
        /* Daarna kan er aan de telling niets meer veranderen. */
        expect(await uitpakken.tikAf({ invoerId: t.invoerId, regelId: t.regels[0].id, dozen: 0, inhoud: 24, los: 1, kapot: 0 })).toEqual({ error: 'Deze levering is al geboekt.' });
    });

    it('een verschil: eerst jouw ja, dan pas de voorraad, met wat er heel binnen is', async () => {
        const tripel = `${merk}Tripel`;
        const t = await klaarOmTeTellen(`${merk}-2`, [{ oms: `${tripel} 24x33cl`, aantal: 1, prijs: 3600 }]);
        /* De testdatabase heeft geen fotobak: de foto van het kapotte blik staat er al. */
        eis(await sb.from('voorraad_invoer_regels').update({ kapot_foto: `${ORG}/kantoor/proef.jpg` }).eq('id', t.regels[0].id).select());
        await tel(t.invoerId, t.regels[0], 22, 1);
        expect(await uitpakken.geteld({ invoerId: t.invoerId })).toMatchObject({ data: { verschillen: 1, geboekt: false } });
        expect(await stand(tripel)).toBe(0);
        const [v] = await vragen(t.keten.plan.dossier_id);
        const uit = await Promise.all([1, 2].map(() => besluiten.beslis({ id: v.id, versie: v.versie, keuze: 'goedkeuren' })));
        expect(uit.filter((u) => 'ok' in u)).toEqual([{ ok: 'Goedgekeurd. De levering staat in de voorraad.' }]);
        expect([await stand(tripel), await mutaties(tripel)]).toEqual([22, 1]);
        await besluiten.beslis({ id: v.id, versie: v.versie, keuze: 'goedkeuren' }); await uitpakken.geteld({ invoerId: t.invoerId });
        expect([await stand(tripel), await mutaties(tripel)]).toEqual([22, 1]);
    });

    it('anders geteld na het ja: er komt een nieuwe vraag en er wordt niets geboekt', async () => {
        const tripel = `${merk}Tripel`, was = await stand(tripel);
        const t = await klaarOmTeTellen(`${merk}-3`, [{ oms: `${tripel} 24x33cl`, aantal: 2, prijs: 3600 }]);
        await tel(t.invoerId, t.regels[0], 40);
        await uitpakken.geteld({ invoerId: t.invoerId });
        const [eerste] = await vragen(t.keten.plan.dossier_id);
        await tel(t.invoerId, t.regels[0], 41);
        expect(await besluiten.beslis({ id: eerste.id, versie: eerste.versie, keuze: 'goedkeuren' })).toHaveProperty('fout');
        expect(await stand(tripel)).toBe(was);
        await uitpakken.geteld({ invoerId: t.invoerId });
        const [tweede] = await vragen(t.keten.plan.dossier_id);
        expect(await besluiten.allesGoed([{ id: tweede.id, versie: tweede.versie }])).toEqual({ ok: '1 goedgekeurd. De levering staat in de voorraad.' });
        expect(await stand(tripel)).toBe(was + 41);
    });

    it.each([['voordat', false], ['nadat', true]])('valt de verbinding weg %s de database boekte, dan maakt nog eens tikken het af, één keer', async (naam, gebeurd) => {
        const blond = `${merk}Blond`, [was, eerder] = [await stand(blond), await mutaties(blond)];
        const t = await klaarOmTeTellen(`${merk}-4${gebeurd ? 'b' : 'a'}`, [{ oms: `${blond} 24x33cl`, aantal: 1, prijs: 2400 }]);
        await tel(t.invoerId, t.regels[0], 24);
        deur.server = new Proxy(sb, { get: (c, k) => (k === 'rpc' ? async (f: string, p: object) => { if (f !== 'kantoor_ontvangst_boek_v2') return c.rpc(f, p); if (gebeurd) await c.rpc(f, p); return { data: null, error: { code: '', message: 'verbinding weg' } }; } : Reflect.get(c, k)) });
        vi.spyOn(console, 'error').mockImplementation(() => {});
        try { expect(await uitpakken.geteld({ invoerId: t.invoerId })).toHaveProperty('error'); } finally { deur.server = sb; vi.restoreAllMocks(); }
        expect(await stand(blond), naam).toBe(gebeurd ? was + 24 : was);
        expect(await uitpakken.geteld({ invoerId: t.invoerId })).toMatchObject({ data: { verschillen: 0, geboekt: true } });
        expect([await stand(blond), await mutaties(blond)]).toEqual([was + 24, eerder + 1]);
        expect(eis(await sb.from('kantoor_ketens').select('status').eq('id', t.keten.id).single())).toEqual({ status: 'klaar' });
    });

    it('dezelfde factuur in een tweede mail komt er niet nog eens bij', async () => {
        const dubbel = `${merk}Dubbel`, was = await stand(dubbel), regels = [{ oms: `${dubbel} 24x33cl`, aantal: 1, prijs: 3000 }];
        const t = await klaarOmTeTellen(`${merk}-5`, regels);
        await tel(t.invoerId, t.regels[0], 24); await uitpakken.geteld({ invoerId: t.invoerId });
        const nog = await binnen(`${merk}-5`, regels);
        expect(nog.plan.dossier_id).toBe(t.keten.plan.dossier_id);
        expect(await besluiten.zetKlaar({ ketenId: nog.id })).toEqual({ ok: 'Stond al klaar bij Uitpakken.' });
        expect(eis<unknown[]>(await sb.from('voorraad_invoer').select('id').eq('dossier_id', nog.plan.dossier_id))).toHaveLength(1);
        expect(await stand(dubbel)).toBe(was + 24);
    });

    it('een ander bedrijf komt er niet bij', async () => {
        const t = await klaarOmTeTellen(`${merk}-6`, [{ oms: `${merk}Blond 24x33cl`, aantal: 1, prijs: 2400 }]);
        await tel(t.invoerId, t.regels[0], 24);
        const was = await stand(`${merk}Blond`);
        deur.eigen = alsGebruiker(BUITEN); deur.wie = BUITEN;
        try {
            expect(await uitpakken.geteld({ invoerId: t.invoerId })).toHaveProperty('error');
            expect(await uitpakken.tikAf({ invoerId: t.invoerId, regelId: t.regels[0].id, dozen: 0, inhoud: 24, los: 1, kapot: 0 })).toHaveProperty('error');
            expect(await besluiten.leverancierTerug({ dossierId: t.keten.plan.dossier_id })).toHaveProperty('fout');
        } finally { deur.eigen = alsGebruiker(EIGENAAR); deur.wie = EIGENAAR; }
        expect(await stand(`${merk}Blond`)).toBe(was);
        /* Verkeerde leverancier: de telling gaat eraf en kan daarna niet meer geboekt worden. */
        expect(await besluiten.leverancierTerug({ dossierId: t.keten.plan.dossier_id })).toHaveProperty('ok');
        expect(await uitpakken.geteld({ invoerId: t.invoerId })).toHaveProperty('error');
        expect(await stand(`${merk}Blond`)).toBe(was);
    });

    it('staat het kantoor op meekijken, dan verandert er niets aan de voorraad', async () => {
        await zetStand('schaduw');
        const blond = `${merk}Blond`, was = await stand(blond);
        const t = await klaarOmTeTellen(`${merk}-7`, [{ oms: `${blond} 24x33cl`, aantal: 1, prijs: 2400 }]);
        await tel(t.invoerId, t.regels[0], 24);
        expect(await uitpakken.geteld({ invoerId: t.invoerId })).toMatchObject({ data: { verschillen: 0, geboekt: false } });
        /* Gaat hij daarna op echt, dan telt een levering uit de proeftijd nog steeds niet mee. Dat staat er dan bij. */
        await zetStand('echt');
        expect(await uitpakken.geteld({ invoerId: t.invoerId })).toMatchObject({ data: { geboekt: false, zin: expect.stringMatching(/Voer hem zelf in/) } });
        expect((await laadLijst(sb, ORG)).kaarten.find((k) => k.id === t.keten.id)).toMatchObject({ alleenGekeken: true });
        expect(await stand(blond)).toBe(was);
        expect(ai).toBeGreaterThan(5);
    });

    /** Een ontvangst die Mathijs zelf invoerde, buiten het kantoor om. */
    const zelf = async () => {
        const [lev] = eis<{ id: number }[]>(await sb.from('leveranciers').select('id').eq('organization_id', ORG).eq('kvk', kvk));
        const eigen = deur.eigen as SupabaseClient;
        const { id } = eis<{ id: string }>(await eigen.from('voorraad_invoer').insert({ organization_id: ORG, bron: 'handmatig', leverancier_id: lev.id, leverancier_naam: `Proefhandel ${merk}`, datum: new Date().toISOString().slice(0, 10) }).select('id').single());
        eis(await eigen.from('voorraad_invoer_regels').insert({ organization_id: ORG, invoer_id: id, volgorde: 1, bron_naam: 'Eigen regel' }).select());
        return id;
    };
    const boekZelf = async (id: string) => eis(await (deur.eigen as SupabaseClient).from('voorraad_invoer').update({ status: 'geboekt', geboekt_at: new Date().toISOString() }).eq('id', id).select());
    const kaart = async (ketenId: string) => (await laadLijst(sb, ORG)).kaarten.find((k) => k.id === ketenId)!;

    it('teruggestuurd: de teller ziet welke regel en waarom, en een oud ja boekt daarna niets', async () => {
        const [blond, tripel] = [`${merk}Blond`, `${merk}Tripel`], was = [await stand(blond), await stand(tripel)];
        const t = await klaarOmTeTellen(`${merk}-8`, [{ oms: `${blond} 24x33cl`, aantal: 2, prijs: 2400 }, { oms: `${tripel} 24x33cl`, aantal: 1, prijs: 3600 }]);
        await tel(t.invoerId, t.regels[0], 40); await tel(t.invoerId, t.regels[1], 20);
        expect(await uitpakken.geteld({ invoerId: t.invoerId })).toMatchObject({ data: { verschillen: 2 } });
        const vraagVan = async (naam: string) => (await laadLijst(sb, ORG)).besluiten.flatMap((d) => (d.dossierId === t.keten.plan.dossier_id ? d.besluiten : [])).find((b) => b.vraag.startsWith(naam))!;
        const kies = async (naam: string, keuze: string, reden?: string) => { const b = await vraagVan(naam); return besluiten.beslis({ id: b.id, versie: b.versie, keuze, reden }); };
        expect(await kies(blond, 'goedkeuren')).toHaveProperty('ok');
        /* Vergist, en weer terug: 40, 41, 40. */
        await tel(t.invoerId, t.regels[0], 41); await tel(t.invoerId, t.regels[0], 40);
        expect(await kies(tripel, 'terugsturen', 'Kijk ook achterin.')).toHaveProperty('ok');
        expect(await leesHertellingen(sb, ORG, [t.keten.plan.dossier_id])).toMatchObject([{ regel: 2, reden: 'Kijk ook achterin.' }]);
        await tel(t.invoerId, t.regels[1], 24);
        expect(await uitpakken.geteld({ invoerId: t.invoerId })).toMatchObject({ data: { verschillen: 1, geboekt: false } });
        expect([await stand(blond), await stand(tripel)]).toEqual(was);
        expect(await kies(blond, 'goedkeuren')).toEqual({ ok: 'Goedgekeurd. De levering staat in de voorraad.' });
        expect([await stand(blond), await stand(tripel)]).toEqual([was[0] + 40, was[1] + 24]);
        expect(await vragen(t.keten.plan.dossier_id)).toEqual([]);
    });

    it('een aantal dat niet te bewijzen was: de eigenaar vult het in, en daarna boekt hij gewoon', async () => {
        const blond = `${merk}Blond`, was = await stand(blond);
        const t = await klaarOmTeTellen(`${merk}-9`, [{ oms: `${blond} 24x33cl`, aantal: 2, prijs: 2400, totaal: 5000 }], false);
        await tel(t.invoerId, t.regels[0], 48);
        expect(await uitpakken.geteld({ invoerId: t.invoerId })).toMatchObject({ data: { verschillen: 1, geboekt: false } });
        expect(await uitpakken.zetFactuuraantal({ invoerId: t.invoerId, regelId: t.regels[0].id, aantal: 2 })).toHaveProperty('data');
        /* De vraag ging over een onbekend aantal. Nu klopt het, dus die is weg. */
        expect(await vragen(t.keten.plan.dossier_id)).toEqual([]);
        expect(await uitpakken.geteld({ invoerId: t.invoerId })).toEqual({ data: { verschillen: 0, geboekt: true, zin: 'De levering staat in de voorraad.' } });
        expect(await stand(blond)).toBe(was + 48);
        /* Een aantal dat wel gelezen was, verandert hier nooit. */
        const u = await klaarOmTeTellen(`${merk}-9b`, [{ oms: `${blond} 24x33cl`, aantal: 2, prijs: 2400 }]);
        expect(await uitpakken.zetFactuuraantal({ invoerId: u.invoerId, regelId: u.regels[0].id, aantal: 9 })).toHaveProperty('error');
    });

    it('nee, een andere levering: één antwoord is genoeg, ook na het tellen', async () => {
        const dubbel = `${merk}Dubbel`, was = await stand(dubbel), eigen = await zelf();
        const keten = await binnen(`${merk}-10`, [{ oms: `${dubbel} 24x33cl`, aantal: 1, prijs: 3000 }]);
        expect(await besluiten.zetKlaar({ ketenId: keten.id })).toMatchObject({ invoerId: eigen, vraag: expect.stringContaining('Is dat deze levering?') });
        expect(await besluiten.zetKlaar({ ketenId: keten.id, apart: eigen })).toEqual({ ok: 'Staat klaar bij Uitpakken.' });
        /* De eigen ontvangst wordt intussen geboekt. */
        await boekZelf(eigen);
        const t = await teTellen(keten);
        await tel(t.invoerId, t.regels[0], 24);
        expect(await uitpakken.geteld({ invoerId: t.invoerId })).toMatchObject({ data: { geboekt: true } });
        expect(await stand(dubbel)).toBe(was + 24);
    });

    it('zelf ingevoerd terwijl hij al geteld was: de vraag staat op de lijst, en "ja" haalt de telling eraf zonder te boeken', async () => {
        const dubbel = `${merk}Dubbel`, was = await stand(dubbel);
        const keten = await binnen(`${merk}-11`, [{ oms: `${dubbel} 24x33cl`, aantal: 1, prijs: 3000 }]);
        const oud = await kaart(keten.id);
        expect(await besluiten.isAndere({ dossierId: oud.dossierId, van: oud.keuzes.map((x) => x.dossier) })).toHaveProperty('ok');
        expect(await besluiten.zetKlaar({ ketenId: keten.id })).toEqual({ ok: 'Staat klaar bij Uitpakken.' });
        const t = await teTellen(keten);
        await tel(t.invoerId, t.regels[0], 24);
        const ander = await zelf(), eigen = await zelf(); await boekZelf(ander); await boekZelf(eigen);
        expect(await uitpakken.geteld({ invoerId: t.invoerId })).toMatchObject({ data: { geboekt: false, zin: expect.stringMatching(/Beantwoord eerst de vraag bij Besluiten/) } });
        expect((await kaart(keten.id)).keuzes.map((x) => x.dossier).sort()).toEqual([ander, eigen].sort());
        expect(await besluiten.isAndere({ dossierId: oud.dossierId, van: [ander] })).toHaveProperty('ok');
        const k = await kaart(keten.id);
        expect(k).toMatchObject({ vraag: 'dubbel', keuzes: [{ dossier: eigen, zelfdeFactuur: false }] });
        expect(await besluiten.hoortBij({ ketenId: keten.id, dossierId: k.dossierId, levering: eigen })).toEqual({ ok: 'Bewaard. Deze levering telt niet dubbel.' });
        expect(await kaart(keten.id)).toMatchObject({ vraag: null, telling: null, alIngevoerd: eigen });
        expect(await uitpakken.geteld({ invoerId: t.invoerId })).toEqual({ error: 'Deze telling is teruggedraaid.' });
        expect(await stand(dubbel)).toBe(was);
    });
});
