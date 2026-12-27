/** Wie mag er tellen, en wat ziet iemand die alleen telt? Alle gegevens verzonnen. */
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nepSupabase } from '@/lib/kantoor/nepSupabase.test-helper';

const ORG = '00000000-0000-4000-8000-0000000000a1', ANDER = '00000000-0000-4000-8000-0000000000b1';
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const REGEL = id(8);
type Wie = 'teller' | 'baas' | 'mede' | 'niemand';
interface Vraag { wie: 'eigen' | 'server'; tabel: string; select: string; eq: Record<string, unknown>; niet: unknown[]; schrijft: string | null }

let wie: Wie, recht: boolean, migratie: boolean, telfout: { code: string; message: string } | null, koppelfout: typeof telfout, server: ReturnType<typeof nepSupabase>;
let vragen: Vraag[], rpcs: { naam: string; args: Record<string, unknown> }[], fotos: { wie: string; pad: string }[], links: string[];

/** De nep-database, met een lijst van wat er door wie gevraagd is. */
const met = (naam: Vraag['wie'], sb: { from: (t: string) => object }) => (tabel: string) => {
    const v: Vraag = { wie: naam, tabel, select: '', eq: {}, niet: [], schrijft: null };
    vragen.push(v);
    const q: object = new Proxy(sb.from(tabel), { get(o, k: string) {
        const f = (o as Record<string, (...a: unknown[]) => unknown>)[k];
        if (k === 'then') return f;
        return (...a: unknown[]) => {
            if (k === 'select') v.select = String(a[0]);
            if (k === 'eq') v.eq[String(a[0])] = a[1];
            if (k === 'not') v.niet.push(a[0]);
            if (['insert', 'update', 'upsert', 'delete'].includes(k)) v.schrijft = k;
            f?.(...a);
            return q;
        };
    } });
    return q;
};
const opslag = (naam: string) => ({ from: () => ({
    upload: async (pad: string) => { fotos.push({ wie: naam, pad }); return { error: null }; },
    createSignedUrls: async (p: string[]) => { links.push(...p); return { data: p.map((path) => ({ path, signedUrl: `https://foto.test/${path}` })) }; },
}) });
const rpc = async (naam: string, args: Record<string, unknown> = {}) => {
    rpcs.push({ naam, args });
    if (naam === 'kantoor_tel_org') return migratie ? { data: wie === 'teller' ? ORG : null, error: null } : { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
    if (naam === 'kantoor_mag_tellen') return { data: wie === 'teller' || wie === 'baas' || recht, error: null };
    if (naam === 'kantoor_tel_zet') return { data: null, error: telfout };
    if (naam === 'kantoor_levering_boek') return { data: { al_geboekt: true }, error: null };
    if (naam === 'kantoor_ontvangst_controleer') return { data: { ok: true }, error: null };
    if (naam === 'kantoor_nieuw_onthoud') return { data: 0, error: null };
    if (naam === 'kantoor_regel_aantal_zet') return { data: null, error: telfout };
    if (naam === 'kantoor_koppeling_zet' && !koppelfout) { server.db.voorraad_invoer_regels[0].winkel_product_id = args.p_product; return { data: 1, error: null }; }
    if (naam === 'kantoor_regel_nieuw' && !koppelfout) return { data: 48, error: null };
    if (naam === 'kantoor_koppeling_zet' || naam === 'kantoor_regel_nieuw') return { data: null, error: koppelfout };
    throw new Error(`onverwacht: ${naam}`);
};
vi.mock('@/lib/supabase-server', () => ({
    createServerSupabase: async () => {
        /* Zoals RLS: een lid ziet alles van zijn bedrijf, wie geen lid is niets. */
        const lid = wie === 'baas' || wie === 'mede';
        const eigen = lid ? server : nepSupabase({});
        const leden = nepSupabase({ organization_members: lid ? [{ organization_id: ORG, user_id: 'u', status: 'active', role: wie === 'baas' ? 'Admin' : 'Medewerker' }] : [] });
        const from = met('eigen', { from: (t) => ((t === 'organization_members' ? leden : eigen).client as unknown as { from: (t: string) => object }).from(t) });
        return { auth: { getUser: async () => ({ data: { user: { id: 'u' } } }) }, from, rpc, storage: opslag('eigen') };
    },
    createServiceSupabase: () => ({ rpc, from: met('server', server.client as unknown as { from: (t: string) => object }), storage: opslag('server') }),
}));
let verschillen = 0, schapvraag = 0;
vi.mock('@/lib/kantoor/dossier/telling', async (echt) => ({ ...(await echt<typeof import('@/lib/kantoor/dossier/telling')>()), werkVragenBij: async () => {}, legVerschillenVoor: async () => verschillen, besteProducten: () => [] }));
/* Boeken en het schap hebben hun eigen tests; hier gaat het om wie wat te lezen krijgt. */
vi.mock('@/lib/kantoor/dossier/schapServer', () => ({ legSchapVoor: async () => schapvraag, zetSchap: async () => ({ stand: 'klaar', gezet: 2, veranderd: false, vragen: 1 }) }));
let straks: (() => Promise<unknown>)[] = [];
vi.mock('next/server', () => ({ after: (doe: () => Promise<unknown>) => { straks.push(doe); } }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }), usePathname: () => '/m/uitpakken', notFound: () => { throw new Error('niet gevonden'); } }));

import { geteld, klaar, koppel, koppelProduct, nieuwProduct, scan, tikAf, tikTerug, zetFactuuraantal, zoekProduct } from './actions';
import Lijst from './page';
import Levering from './[id]/page';
import { cijfers } from './[id]/Uitpakscherm';
import { telSessie } from './toegang';

const FOTO = `${ORG}/kantoor/11111111-2222-4333-8444-555555555555.jpg`;
const kop = (n: number, o: Record<string, unknown>) => ({ id: id(n), organization_id: ORG, status: 'concept', ketting_id: 'k', dossier_id: 'd', leverancier_naam: `Levering ${n}`, datum: '2027-01-04', totaal_cents: 987654, created_at: `2027-01-0${n}`, voorraad_invoer_regels: [{ overslaan: false, afgetikt_at: null }], ...o });
beforeEach(() => {
    verschillen = 0; schapvraag = 0; wie = 'teller'; recht = false; migratie = true; telfout = null; koppelfout = null; straks = []; vragen = []; rpcs = []; fotos = []; links = [];
    const koppen = [kop(1, {}), kop(2, { status: 'verworpen', ketting_id: null }), kop(3, { organization_id: ANDER }), kop(4, { dossier_id: null }), kop(5, { status: 'geboekt' })];
    const regel = (n: number) => ({ id: n === 1 ? REGEL : `r${n}`, organization_id: koppen[n - 1].organization_id, invoer_id: id(n), volgorde: 1, bron_naam: 'Testblond 24x33CL', bron_aantal: 2, bron_eenheid: 'Tray', omrekening: 24, bron_prijs_cents: 456789, gefactureerd_aantal: 48,
        overslaan: false, concept: { prijs_cents: 456789 }, kapot_foto: `${ORG}/bonnen/pakbon.jpg`, ean: null, winkel_product_id: null, voorraad_invoer: koppen[n - 1], winkel_producten: null });
    server = nepSupabase({ voorraad_invoer: koppen, voorraad_invoer_regels: koppen.map((_, i) => regel(i + 1)), winkel_producten: [], kantoor_ketens: [{ id: 'k', organization_id: ORG, soort: 'levering', modus: 'schaduw' }], kantoor_kettingsoorten: [] });
});

const VERBODEN = /cents|prijs|bedrag|totaal|\*/i;
/** Alles wat de server voor een teller vroeg: altijd bij zijn eigen bedrijf, en nooit een prijs. */
const eisVeilig = () => {
    const door = vragen.filter((v) => v.wie === 'server' && v.tabel !== 'kantoor_kettingsoorten');
    expect(door.length).toBeGreaterThan(0);
    for (const v of door) { expect(v.eq.organization_id, `${v.tabel} zonder organisatie`).toBe(ORG); expect(v.select).not.toMatch(VERBODEN); expect(v.schrijft).toBeNull(); }
    expect(vragen.filter((v) => v.wie === 'eigen').map((v) => v.tabel).filter((t) => t !== 'organization_members')).toEqual([]);
};
const html = async (p: Promise<ReactElement>) => renderToStaticMarkup(await p);
const lijst = () => Lijst() as Promise<ReactElement>;
const levering = (n: number) => Levering({ params: Promise.resolve({ id: id(n) }) }) as Promise<ReactElement>;
const tel = { invoerId: id(1), regelId: REGEL, dozen: 2, inhoud: 24, los: 0, kapot: 0 };

describe('telSessie', () => {
    it('een teller: de server leest, hij is geen eigenaar', async () => {
        expect(await telSessie()).toMatchObject({ orgId: ORG, eigenaar: false, magTellen: true, alleenTellen: true });
    });
    it('de eigenaar leest zelf en kost geen extra vraag', async () => {
        wie = 'baas';
        const s = await telSessie();
        expect(s).toMatchObject({ orgId: ORG, eigenaar: true, magTellen: true, alleenTellen: false });
        expect(s!.lees).toBe(s!.supabase);
        expect(rpcs).toEqual([]);
    });
    it.each([[true], [false]])('een medewerker mag tellen: %s, zoals de database zegt', async (mag) => {
        wie = 'mede'; recht = mag;
        expect(await telSessie()).toMatchObject({ eigenaar: false, magTellen: mag, alleenTellen: false });
        expect(rpcs.map((r) => r.naam)).toEqual(['kantoor_mag_tellen']);
    });
    it('geen lid en geen teller: niets', async () => { wie = 'niemand'; expect(await telSessie()).toBeNull(); });
    it('zonder de migratie: een teller komt er niet in, een lid merkt niets', async () => {
        migratie = false;
        expect(await telSessie()).toBeNull();
        wie = 'baas';
        expect(await telSessie()).toMatchObject({ eigenaar: true, magTellen: true });
    });
});

describe('De lijst', () => {
    it('een teller ziet de levering, zonder bedrag', async () => {
        const h = await html(lijst());
        expect(h).toContain('Levering 1'); expect(h).toContain('0 van 1 afgetikt'); expect(h).toContain('Uitloggen');
        expect(h).not.toMatch(/€|9\.?876/); expect(h).not.toContain('Levering 3');
        expect(vragen.find((v) => v.tabel === 'voorraad_invoer')!.niet).toContain('dossier_id');
        eisVeilig();
    });
    it('de eigenaar ziet het totaal nog wel', async () => {
        wie = 'baas';
        const h = await html(lijst());
        expect(h).toContain('9.876,54'); expect(h).not.toContain('Uitloggen');
        expect(vragen.find((v) => v.tabel === 'voorraad_invoer')!.wie).toBe('eigen');
    });
    it('een medewerker krijgt het totaal niet', async () => {
        wie = 'mede';
        expect(await html(lijst())).not.toMatch(/€|9\.?876/);
        expect(vragen.find((v) => v.tabel === 'voorraad_invoer')!.select).not.toMatch(VERBODEN);
    });
    it.each([['niemand', true], ['teller', false]] as [Wie, boolean][])('%s (migratie %s): een nette zin, geen lijst', async (w, m) => {
        wie = w; migratie = m;
        const h = await html(lijst());
        expect(h).toContain('Je kunt hier nu niet tellen.'); expect(h).not.toContain('Levering 1');
    });
});

describe('Eén levering', () => {
    it('een teller: wel tellen, geen prijs in wat er naar de telefoon gaat', async () => {
        const e = await levering(1);
        const naarTelefoon = JSON.stringify(e.props);
        expect(e.props).toMatchObject({ magTellen: true, eigenaar: false, kantoor: true });
        expect(naarTelefoon).not.toMatch(/cents|prijs|bedrag|totaal|456789|987654/i);
        const h = renderToStaticMarkup(e);
        expect(h).toContain('Geteld: alle 48 heel binnen'); expect(h).toContain('Bewaar deze telling');
        expect(h).not.toMatch(/€|Welk product is dit|nog scannen/);
        /* Alleen een foto van het tellen krijgt een link, niet zomaar een foto van het bedrijf. */
        expect(links).toEqual([]);
        eisVeilig();
    });
    it('een foto van het tellen krijgt wel een link', async () => {
        server.db.voorraad_invoer_regels[0].kapot_foto = FOTO;
        await levering(1);
        expect(links).toEqual([FOTO]);
    });
    it('een aantal dat de eigenaar zelf invulde, kan hij verbeteren; een gelezen aantal niet, en een teller nooit', async () => {
        const r = server.db.voorraad_invoer_regels[0], voor = r.concept;
        wie = 'baas';
        Object.assign(r, { bron_aantal: 1, concept: { ...(voor as object), aantal_door: 'baas' } });
        expect(((await levering(1)).props as { regels: { zelfIngevuld?: boolean }[] }).regels[0].zelfIngevuld).toBe(true);
        expect(renderToStaticMarkup(await levering(1))).toContain('Verbeter het hier');
        r.concept = voor;
        expect(renderToStaticMarkup(await levering(1))).not.toContain('Verbeter het hier');
        wie = 'teller'; Object.assign(r, { concept: { ...(voor as object), aantal_door: 'baas' } });
        expect(renderToStaticMarkup(await levering(1))).not.toContain('Verbeter het hier');
    });
    it('een half aantal mag, met een komma', () => {
        expect([cijfers('2,5', true), cijfers('2.5', true), cijfers('1,2,5 kg', true), cijfers('2,5')]).toEqual(['2,5', '2,5', '12,5', '25']);
    });
    it('de eigenaar koppelt ook', async () => {
        wie = 'baas';
        const h = await html(levering(1));
        expect(h).toContain('Welk product is dit?'); expect(h).toContain('nog scannen');
    });
    it('stond het aantal niet leesbaar op de factuur, dan vult de eigenaar het in, met de factuur erbij', async () => {
        const vraag = 'staan er op de factuur?';
        wie = 'baas';
        expect(await html(levering(1))).not.toContain(vraag);
        Object.assign(server.db.voorraad_invoer_regels[0], { bron_aantal: null, gefactureerd_aantal: null });
        const h = await html(levering(1));
        expect(h).toContain(vraag); expect(h).toContain('href="/api/kantoor/factuur/k"');
        wie = 'teller';
        const t = await html(levering(1));
        expect(t).not.toContain(vraag); expect(t).not.toContain('/api/kantoor/factuur');
    });
    it('teruggestuurd: in de lijst en bij de regel staat wat er opnieuw moet, tot hij geteld is', async () => {
        server.db.kantoor_opdrachten = [{ id: 't', organization_id: ORG, dossier_id: 'd', taak_id: 'VERSCHIL-01', taakstatus: 'teruggestuurd', object: 'regel:1#1' }];
        server.db.kantoor_keuzes = [{ opdracht_id: 't', organization_id: ORG, reden: 'Kijk ook achterin.', gekozen_at: '2027-01-05T10:00:00Z' }];
        const zet = (afgetikt_at: string) => {
            Object.assign(server.db.voorraad_invoer_regels[0], { afgetikt_at, ontvangen_aantal: 40 });
            server.db.voorraad_invoer[0].voorraad_invoer_regels = [{ volgorde: 1, overslaan: false, afgetikt_at }];
        };
        zet('2027-01-05T09:00:00Z');
        expect(await html(lijst())).toContain('1 regel opnieuw tellen');
        const h = await html(levering(1));
        expect(h).toContain('Opnieuw tellen: Kijk ook achterin.'); expect(h).toContain('Tel opnieuw');
        eisVeilig();
        zet('2027-01-05T11:00:00Z');
        expect(await html(lijst())).not.toContain('opnieuw tellen');
        expect(await html(levering(1))).not.toContain('Opnieuw tellen');
    });
    it.each([['teller'], ['baas'], ['mede']] as [Wie][])('een teruggedraaide telling opent %s niet meer', async (w) => {
        wie = w;
        const h = await html(levering(2));
        expect(h).toContain('Deze telling is teruggedraaid.'); expect(h).toContain('href="/m/uitpakken"'); expect(h).not.toContain('Testblond');
    });
    it.each([[3], [4]])('een teller vindt levering %s niet: een ander bedrijf, of niet van het kantoor', async (n) => { await expect(levering(n)).rejects.toThrow('niet gevonden'); });
    it('een medewerker opent een gewone levering zoals altijd', async () => { wie = 'mede'; expect((await levering(4)).props).toMatchObject({ kantoor: false }); });
});

describe('Tellen', () => {
    it('een teller schrijft via de database, en alleen telvelden', async () => {
        expect(await tikAf(tel)).toEqual({ data: { regelId: REGEL } });
        const r = rpcs.find((x) => x.naam === 'kantoor_tel_zet')!;
        expect(r.args).toEqual({ p_invoer: id(1), p_regel: REGEL, p_velden: { geteld_dozen: 2, geteld_inhoud: 24, geteld_los: 0, geteld_kapot: 0, kapot_foto: null, ontvangen_aantal: 48, afwijking: null, afwijking_notitie: null } });
        eisVeilig();
    });
    it('terugzetten gaat dezelfde weg', async () => {
        expect(await tikTerug({ invoerId: id(1), regelId: REGEL })).toEqual({ data: { regelId: REGEL } });
        expect(rpcs.at(-1)!.args.p_velden).toMatchObject({ ontvangen_aantal: null, geteld_dozen: null });
        eisVeilig();
    });
    it('kapot: de foto komt in de map van het tellen', async () => {
        expect(await tikAf({ ...tel, kapot: 1, foto: 'data:image/jpeg;base64,/9j/4AAQ' })).toEqual({ data: { regelId: REGEL } });
        expect(fotos).toEqual([{ wie: 'server', pad: expect.stringMatching(new RegExp(`^${ORG}/kantoor/[0-9a-f-]{36}\\.jpg$`)) }]);
        expect((rpcs.at(-1)!.args.p_velden as Record<string, unknown>).kapot_foto).toBe(fotos[0].pad);
    });
    it.each([['WV037', 'Deze telling is teruggedraaid.'], ['WV008', 'Deze levering is al geboekt.'], ['42501', 'Je mag deze levering niet tellen. Vraag het aan de eigenaar.']])('zegt de database %s, dan staat het er gewoon', async (code, tekst) => {
        telfout = { code, message: 'intern' };
        expect(await tikAf(tel)).toEqual({ error: tekst });
    });
    it('teruggedraaid, geboekt, een ander bedrijf of niet van het kantoor: niets geschreven', async () => {
        const uit = [2, 5, 3, 4].map((n) => ({ invoerId: id(n), regelId: `00000000-0000-4000-8000-00000000009${n}` }));
        server.db.voorraad_invoer_regels.forEach((r, i) => { if (i) r.id = `00000000-0000-4000-8000-00000000009${i + 1}`; });
        const zeg = ['Deze telling is teruggedraaid.', 'Deze levering is al geboekt.', 'Deze regel is niet gevonden.', 'Deze levering is niet gevonden.'];
        for (const [i, r] of uit.entries()) { expect(await tikAf({ ...tel, ...r })).toEqual({ error: zeg[i] }); expect(await tikTerug(r)).toEqual({ error: zeg[i] }); }
        expect(rpcs.filter((r) => r.naam === 'kantoor_tel_zet')).toEqual([]);
    });
    it('een medewerker met het recht schrijft zelf, zoals het was', async () => {
        wie = 'mede'; recht = true;
        expect(await tikAf(tel)).toEqual({ data: { regelId: REGEL } });
        expect(server.db.voorraad_invoer_regels[0]).toMatchObject({ ontvangen_aantal: 48, afgetikt_door: 'u' });
        expect(vragen.find((v) => v.schrijft)).toMatchObject({ wie: 'eigen', eq: { id: REGEL, invoer_id: id(1), organization_id: ORG } });
    });
    it('een medewerker zonder het recht telt niet, en er komt ook geen foto', async () => {
        wie = 'mede';
        expect(await tikAf({ ...tel, kapot: 1, foto: 'data:image/jpeg;base64,/9j/4AAQ' })).toEqual({ error: 'Je mag deze levering niet tellen. Vraag het aan de eigenaar.' });
        expect(fotos).toEqual([]);
    });
    it('klaar met tellen kan een teller ook', async () => {
        Object.assign(server.db.voorraad_invoer_regels[0], { afgetikt_at: 'nu', ontvangen_aantal: 48 });
        expect(await geteld({ invoerId: id(1) })).toEqual({ data: { verschillen: 0, geboekt: false, zin: '' } });
    });
    describe('wat er na Klaar met tellen staat', () => {
        const af = (o: object = {}) => Object.assign(server.db.voorraad_invoer_regels[0], { afgetikt_at: 'nu', ontvangen_aantal: 48, ...o });
        const zin = async () => ((await geteld({ invoerId: id(1) })) as { data: { zin: string } }).data.zin;
        const opEcht = () => { server.db.kantoor_kettingsoorten = [{ soort: 'levering', modus: 'echt', echt_periode: 'T2' }]; };
        it('klaargezet toen het kantoor meekeek, en nu op echt: de eigenaar hoort dat hij hem zelf moet invoeren', async () => {
            af(); opEcht(); wie = 'baas';
            expect(await zin()).toMatch(/boekt hem niet\. Voer hem zelf in bij Ontvangst/);
            verschillen = 1;
            expect(await zin()).toMatch(/boekt hem niet/);
            wie = 'teller';
            expect(await zin()).toBe('Je telling is bewaard. De eigenaar maakt het af.');
        });
        it('kijkt het kantoor mee en ligt er een schapvraag, dan leest alleen de eigenaar waar die staat', async () => {
            af(); schapvraag = 1; wie = 'baas';
            expect(await zin()).toBe('Alles klopt met de factuur. Het voorstel voor het schap staat bij Besluiten.');
            wie = 'teller'; expect(await zin()).toBe('');
            wie = 'baas'; verschillen = 1; expect(await zin()).toBe('');
        });
        it('staat alles op meekijken, dan staat dat er niet bij', async () => { af(); wie = 'baas'; expect(await zin()).toBe(''); });
        it('geboekt: over het schap leest alleen de eigenaar iets, en het tekenen van kaartjes wacht tot na het antwoord', async () => {
            const k = server.db.voorraad_invoer[4]; Object.assign(k, { kantoor_echt_periode: 'T2' });
            server.db.kantoor_ketens[0].modus = 'echt'; opEcht();
            const zeg = async () => ((await geteld({ invoerId: id(5) })) as { data: unknown }).data;
            expect(await zeg()).toEqual({ verschillen: 0, geboekt: true, zin: 'De levering staat in de voorraad.' });
            wie = 'baas';
            expect(await zeg()).toEqual({ verschillen: 0, geboekt: true, zin: 'De levering staat in de voorraad. Er staan 2 producten klaar op de kassa. Kijk bij Besluiten wat er naar het schap mag.' });
            expect(straks).toHaveLength(2);
        });
        it('is er al beslist over een verschil, dan klopt niet alles', async () => { af({ ontvangen_aantal: 40 }); expect(await zin()).toBe('Over het verschil is al beslist.'); });
    });
    it('het aantal op de factuur vult alleen de eigenaar in, met zijn eigen login', async () => {
        const v = { invoerId: id(1), regelId: REGEL, aantal: 2 };
        expect(await zetFactuuraantal(v)).toEqual({ error: 'Alleen de eigenaar vult dit in.' });
        expect(rpcs.some((r) => r.naam === 'kantoor_regel_aantal_zet')).toBe(false);
        wie = 'baas';
        expect(await zetFactuuraantal(v)).toEqual({ data: { regelId: REGEL } });
        expect(rpcs.at(-1)).toEqual({ naam: 'kantoor_regel_aantal_zet', args: { p_org: ORG, p_regel: REGEL, p_aantal: 2 } });
        expect(await zetFactuuraantal({ ...v, aantal: 0 })).toEqual({ error: 'Vul in hoeveel er op de factuur staan.' });
        telfout = { code: 'WV008', message: 'intern' };
        expect(await zetFactuuraantal(v)).toEqual({ error: 'Deze levering is al geboekt.' });
    });
    it('geen recht meer: alles dicht', async () => {
        wie = 'niemand';
        for (const f of [tikAf(tel), tikTerug(tel), geteld(tel), scan({ invoerId: id(1), code: '8712345678906' })]) expect(await f).toEqual({ error: 'Log opnieuw in.' });
    });
});

describe('Barcodes en producten', () => {
    const code = '8712345678906';
    it('een onbekende barcode: de teller krijgt geen lijst om uit te kiezen', async () => {
        const r = await scan({ invoerId: id(1), code });
        expect(r).toEqual({ data: { soort: 'onbekend', melding: expect.stringContaining('De eigenaar koppelt hem later') } });
        eisVeilig();
    });
    it('een bekende barcode opent gewoon de regel', async () => {
        server.db.voorraad_invoer_regels[0].ean = code;
        expect(await scan({ invoerId: id(1), code })).toMatchObject({ data: { soort: 'gevonden', regelId: REGEL } });
    });
    it('de eigenaar krijgt de lijst wel', async () => { wie = 'baas'; expect(await scan({ invoerId: id(1), code })).toMatchObject({ data: { soort: 'koppel' } }); });
    it.each([['teller'], ['mede']] as [Wie][])('%s koppelt geen barcode op een levering van het kantoor', async (w) => {
        wie = w; recht = true;
        expect(await koppel({ invoerId: id(1), regelId: REGEL, code })).toEqual({ error: 'Alleen de eigenaar koppelt een barcode.' });
        expect(vragen.filter((v) => v.schrijft)).toEqual([]);
    });
    it('producten zoeken, koppelen en boeken is niet voor een teller', async () => {
        expect(await zoekProduct({ tekst: 'blond' })).toEqual({ error: 'Alleen de eigenaar koppelt een product.' });
        expect(await koppelProduct({ invoerId: id(1), regelId: REGEL, productId: id(7), perEenheid: 24 })).toEqual({ error: 'Alleen de eigenaar koppelt een product.' });
        expect(await klaar({ invoerId: id(1) })).toEqual({ error: 'Alleen de eigenaar boekt een levering.' });
    });

    describe('welk product is dit, en is het nieuw?', () => {
        const FLES = id(7), k = { invoerId: id(1), regelId: REGEL, productId: FLES, perEenheid: 24 };
        const n = { invoerId: id(1), regelId: REGEL, naam: ' Testmango ', type: 'bier', perEenheid: 24, alcoholPct: 6.5 };
        const regel = () => server.db.voorraad_invoer_regels[0] as { bron_naam: string; concept: Record<string, unknown> };
        const gedaan = () => rpcs.filter((r) => /koppeling_zet|regel_nieuw/.test(r.naam));
        beforeEach(() => { wie = 'baas'; server.db.winkel_producten = [{ id: FLES, organization_id: ORG, naam: 'Testblond fles 33cl' }]; regel().bron_naam = 'Testblond blik 24x33cl'; });

        it.each([['teller'], ['mede']] as [Wie][])('%s mag het geen van beide, en krijgt er niets van te zien', async (w) => {
            wie = w; recht = true;
            expect(await koppelProduct({ ...k, zelfdeVerpakking: true })).toEqual({ error: 'Alleen de eigenaar koppelt een product.' });
            expect(await nieuwProduct(n)).toEqual({ error: 'Alleen de eigenaar zegt dat iets nieuw is.' });
            expect([gedaan(), vragen.filter((v) => v.schrijft)]).toEqual([[], []]);
            expect((await levering(1)).props).toMatchObject({ kiezen: null });
        });
        it('een andere verpakking: de server stopt en zegt waarom, ook als het scherm niets vroeg', async () => {
            expect(await koppelProduct(k)).toEqual({ error: expect.stringContaining('blik in plaats van fles'), botst: 'blik in plaats van fles' });
            expect(gedaan()).toEqual([]);
        });
        it('zegt hij dat het toch dezelfde is, dan wordt dat bij de regel bewaard, voor dit product', async () => {
            expect(await koppelProduct({ ...k, zelfdeVerpakking: true })).toEqual({ data: { regels: 1 } });
            expect(gedaan()).toEqual([{ naam: 'kantoor_koppeling_zet', args: { p_org: ORG, p_regel: REGEL, p_product: FLES, p_factor: 24 } }]);
            expect(regel().concept).toEqual({ prijs_cents: 456789, verpakking_akkoord: FLES });
            expect(vragen.find((v) => v.schrijft)).toMatchObject({ wie: 'server', eq: { id: REGEL, organization_id: ORG, winkel_product_id: FLES } });
            /* Een ander aantal per doos: niet nog eens vragen. */
            expect(await koppelProduct({ ...k, perEenheid: 12 })).toEqual({ data: { regels: 1 } });
        });
        it('wordt dat niet bewaard, dan hoort hij dat', async () => {
            const echt = server.db.voorraad_invoer_regels[0]; koppelfout = null;
            Object.defineProperty(echt, 'winkel_product_id', { get: () => 'een ander', set: () => {}, configurable: true });
            expect(await koppelProduct({ ...k, zelfdeVerpakking: true })).toEqual({ error: expect.stringContaining('is niet bewaard') });
            expect(regel().concept).not.toHaveProperty('verpakking_akkoord');
        });
        it('dezelfde verpakking koppelt gewoon, zonder ja', async () => {
            regel().bron_naam = 'Testblond 24x33CL';
            expect(await koppelProduct(k)).toEqual({ data: { regels: 1 } });
            expect(regel().concept).toEqual({ prijs_cents: 456789 });
        });
        it('een regel of product van een ander bedrijf: niets gedaan', async () => {
            server.db.winkel_producten[0].organization_id = ANDER;
            expect(await koppelProduct({ ...k, zelfdeVerpakking: true })).toEqual({ error: expect.stringContaining('niet bewaard') });
            expect(gedaan()).toEqual([]);
        });
        it('een nieuw product: met zijn eigen inlog, en een onbekend percentage blijft leeg', async () => {
            expect(await nieuwProduct(n)).toEqual({ data: { stuks: 48 } });
            expect(await nieuwProduct({ ...n, alcoholPct: undefined })).toEqual({ data: { stuks: 48 } });
            expect(gedaan().map((r) => r.args)).toEqual([6.5, null].map((p_alcohol_pct) => ({ p_org: ORG, p_regel: REGEL, p_naam: 'Testmango', p_type: 'bier', p_factor: 24, p_alcohol_pct })));
        });
        it.each([[{ naam: ' ' }, 'Vul een naam in.'], [{ type: 'raket' }, 'Kies wat voor product het is.'], [{ perEenheid: 0 }, 'Vul in hoeveel stuks er in één zitten.'], [{ perEenheid: 1.5 }, 'Vul een heel aantal stuks in.'], [{ alcoholPct: 100 }, 'Dit alcoholpercentage kan niet.'], [{ alcoholPct: '6' }, 'Dit alcoholpercentage kan niet.'], [{ regelId: 'x' }, 'Dit is niet bewaard. Ververs de pagina en probeer het nog eens.']])('%j kan niet, en dat staat er gewoon', async (fout, zin) => {
            expect(await nieuwProduct({ ...n, ...fout })).toEqual({ error: zin });
            expect(gedaan()).toEqual([]);
        });
        it.each([['42501', 'Alleen de eigenaar'], ['P0002', 'staat niet meer open'], ['WV028', 'al geboekt'], ['WV053', 'staat vaker op deze levering'], ['57014', 'niet bewaard']])('zegt de database %s, dan in gewone taal', async (code, deel) => {
            koppelfout = { code, message: 'intern' };
            const u = await nieuwProduct(n);
            expect(u).toEqual({ error: expect.stringContaining(deel) }); expect(JSON.stringify(u)).not.toContain('intern');
        });
        it('zei hij het bij een eerdere levering met dezelfde naam, dan vraagt hij het niet nog eens; bij een andere naam wel', async () => {
            const [, , , , eerder] = server.db.voorraad_invoer_regels;
            Object.assign(eerder, { bron_naam: regel().bron_naam, winkel_product_id: FLES, concept: { verpakking_akkoord: FLES } });
            expect(await koppelProduct(k)).toEqual({ data: { regels: 1 } });
            Object.assign(regel(), { winkel_producten: { naam: 'Testblond fles 33cl', ean: null, foto_url: null } });
            const botst = async () => ((await levering(1)).props as { kiezen: { regels: Record<string, { botst: string | null }> } }).kiezen.regels[REGEL].botst;
            expect(await botst()).toBeNull();
            eerder.bron_naam = 'Testblond blik 6x33cl';
            expect(await botst()).toBe('blik in plaats van fles'); expect(await koppelProduct(k)).toHaveProperty('botst');
            /* Hangt die eerdere regel intussen aan iets anders, dan telt zijn ja niet meer. */
            Object.assign(eerder, { bron_naam: regel().bron_naam, concept: { verpakking_akkoord: 'een ander' } });
            expect(await botst()).toBe('blik in plaats van fles');
        });
        it('staat er al een product met die naam, dan vraagt hij het eerst; pas daarna is het nieuw', async () => {
            const dubbel = { ...n, naam: 'testblond FLES 33 cl' };
            expect(await nieuwProduct(dubbel)).toEqual({ error: expect.stringContaining('al een product met deze naam'), bestaat: 'Testblond fles 33cl' });
            expect(gedaan()).toEqual([]);
            expect(await nieuwProduct({ ...dubbel, tochNieuw: true })).toEqual({ data: { stuks: 48 } });
        });
        it('staat dezelfde naam al als nieuw op een andere regel die nog niet geboekt is, dan vraagt hij het eerst', async () => {
            const [, ander] = server.db.voorraad_invoer_regels;
            const invoer = server.db.voorraad_invoer.find((i) => i.id === ander.invoer_id)!;
            Object.assign(invoer, { organization_id: ORG, status: 'concept' });
            Object.assign(ander, { organization_id: ORG, overslaan: false, winkel_product_id: null, concept: { nieuw: true, naam: 'TESTMANGO' } });
            expect(await nieuwProduct(n)).toEqual({ error: expect.stringContaining('nog niet geboekt'), elders: 'TESTMANGO' });
            expect(gedaan()).toEqual([]);
            expect(await nieuwProduct({ ...n, tochNieuw: true })).toEqual({ data: { stuks: 48 } });
            /* Al geboekt: dan is het een gewoon product en geldt de andere vraag. Zijn eigen regel telt nooit mee. */
            invoer.status = 'geboekt'; expect(await nieuwProduct(n)).toEqual({ data: { stuks: 48 } });
            invoer.status = 'concept'; ander.concept = {}; regel().concept = { nieuw: true, naam: 'Testmango' };
            expect(await nieuwProduct(n)).toEqual({ data: { stuks: 48 } });
        });
        it('de eigenaar krijgt de soorten, wat er al ingevuld is en of de verpakking anders is', async () => {
            regel().concept = { naam: 'Testblond', type: 'bier', alcohol_pct: 6.5 }; Object.assign(regel(), { winkel_product_id: FLES, winkel_producten: { naam: 'Testblond fles 33cl', ean: null, foto_url: null } });
            const kiezen = async () => ((await levering(1)).props as { kiezen: { soorten: { type: string; naam: string }[]; regels: Record<string, unknown> } }).kiezen;
            expect((await kiezen()).regels).toEqual({ [REGEL]: { naam: 'Testblond', type: 'bier', alcoholPct: 6.5, botst: 'blik in plaats van fles' } });
            for (const x of (await kiezen()).soorten) expect(await nieuwProduct({ ...n, type: x.type })).toEqual({ data: { stuks: 48 } });
            regel().concept = { verpakking_akkoord: FLES };
            expect((await kiezen()).regels).toEqual({ [REGEL]: { naam: 'Testblond blik 24x33cl', type: null, alcoholPct: null, botst: null } });
        });
    });
});
