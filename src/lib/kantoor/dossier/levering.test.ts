import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { nepSupabase } from '../nepSupabase.test-helper';
import { draaiLevering, leesOpnieuw, magDraaien, MailWeg, MAX_PER_RONDE, MAX_TEKENS, type Hulp } from './levering';

/* Verzonnen factuur. */
const PAPIER = [['Factuur VF-9', 'KvK 12345678', 'Testbier 24x33cl 2 50,00 100,00 21%', 'Totaal excl 100,00', '21% 100,00 21,00', 'Totaal incl 121,00']];
const BLOK = { blok: 1, kop: { factuurnummer: { w: 'VF-9', p: 1, r: 1 }, kvk: { w: '12345678', p: 1, r: 2 }, totaalExcl: { w: 10000, p: 1, r: 4 }, totaalIncl: { w: 12100, p: 1, r: 6 } },
    btw: [{ pct: 21, basis: 10000, btw: 2100, p: 1, r: 5 }], regels: [{ p: 1, r: 3, soort: 'artikel', oms: 'Testbier 24x33cl', aantal: 2, prijs: 5000, totaal: 10000, btw: 21 }] };
const PDF = (t = 'a') => ({ naam: 'factuur.pdf', mime: 'application/pdf', bytes: Buffer.from(`%PDF-1.7 ${t}`) });
const NU = new Date('2026-12-23T05:10:00Z');
const mail = (n: number, extra = {}) => ({ id: `m${n}`, organization_id: 'org', user_id: 'u', gmail_id: `g${n}`, van_naam: 'Elings', van_email: 'factuur@elings.nl', onderwerp: 'Factuur',
    ontvangen_at: `2026-12-22T0${n}:00:00Z`, map: 'facturen', heeft_bijlage: true, van_mij: false, ...extra });
const LEV = { id: 7, organization_id: 'org', naam: 'Test', kvk: '12345678', btw_nummer: null, iban: null, archived_at: null };

function opzet(o: { mails?: ReturnType<typeof mail>[]; tabellen?: Record<string, Record<string, unknown>[]>; hulp?: Partial<Hulp>; plaatsFout?: boolean } = {}) {
    const { client, db } = nepSupabase({ mail_berichten: o.mails ?? [mail(1)], leveranciers: [LEV], settings: [{ organization_id: 'org', kvk: '99999999' }],
        kantoor_kettingsoorten: [{ soort: 'levering', modus: 'schaduw' }], kantoor_post: [], kantoor_ketens: [], ...o.tabellen });
    const geteld = { ai: 0, bijlagen: 0, rpc: [] as { f: string; a: Record<string, unknown> }[] };
    const staat = { plaatsFout: o.plaatsFout ?? false };
    const sb = client as unknown as SupabaseClient & { rpc: unknown };
    sb.rpc = (async (f: string, a: Record<string, unknown>) => {
        geteld.rpc.push({ f, a });
        if (f === 'kantoor_post_ontvang') {
            const er = db.kantoor_post.find((p) => p.bericht_id === a.p_bericht_id && p.hash === a.p_hash);
            if (er) return { data: { id: er.id, nieuw: false, leesbaar: er.status === 'ok' }, error: null };
            const id = `post${db.kantoor_post.length + 1}`;
            db.kantoor_post.push({ id, organization_id: a.p_org, bericht_id: a.p_bericht_id, hash: a.p_hash, naam: a.p_naam, soort: a.p_soort, status: a.p_leesbaar ? 'ok' : 'onleesbaar' });
            return { data: { id, nieuw: true, leesbaar: a.p_leesbaar }, error: null };
        }
        if (f === 'kantoor_post_plaats_op') return staat.plaatsFout ? { data: null, error: { message: 'weg', code: 'XX000' } }
            : { data: { dossier_id: `d-${a.p_post}`, nieuw: true, status: a.p_leverancier_id ? 'open' : 'wacht_op_leverancier', taken: 0 }, error: null };
        throw new Error(`onverwacht: ${f}`);
    }) as never;
    const hulp: Hulp = {
        haalBijlagen: async () => { geteld.bijlagen++; return [PDF()]; },
        leesPaginas: async () => PAPIER,
        magLezen: async () => null,
        leesAi: async () => { geteld.ai++; return { antwoord: JSON.stringify(BLOK), kostenCents: 2, afgekapt: false }; },
        ...o.hulp,
    };
    const plan = (i = 0) => stukken(db)[i]?.plan as Record<string, never> & { stap: string; natelling: { sluit: boolean; waar?: string[] }; lezing: { kop: { factuurnummer: string } }; reden?: string; koppeling: { soort: string }; dossier_id: string; kosten_cents: number };
    return { sb, db, geteld, hulp, plan, staat, draai: () => draaiLevering(sb, hulp, { nu: NU }) };
}
const stukken = (db: Record<string, Record<string, unknown>[]>) => db.kantoor_ketens.filter((k) => k.bron_type === 'kantoor_post');
const plaatsing = (g: { rpc: { f: string; a: Record<string, unknown> }[] }) => g.rpc.filter((r) => r.f === 'kantoor_post_plaats_op').map((r) => r.a);

describe('Mag de ronde draaien', () => {
    it('alleen op de echte site en alleen als hij is aangezet', () => {
        expect(magDraaien({ VERCEL_ENV: 'production', KANTOOR_LEVERING_LEZEN: 'aan' })).toBe(true);
        for (const env of [{}, { VERCEL_ENV: 'production' }, { VERCEL_ENV: 'preview', KANTOOR_LEVERING_LEZEN: 'aan' }, { KANTOOR_LEVERING_LEZEN: 'aan' }, { VERCEL_ENV: 'production', KANTOOR_LEVERING_LEZEN: 'uit' }]) expect(magDraaien(env)).toBe(false);
    });
});

describe('Van mail tot gelezen dossier, in schaduw', () => {
    it('leest, rekent na, koppelt op KvK en zet in een dossier', async () => {
        const t = opzet();
        expect(await t.draai()).toMatchObject({ mails: 1, gelezen: 1, sluit: 1, mislukt: 0, kosten_cents: 2 });
        expect(stukken(t.db)).toHaveLength(1);
        expect(t.db.kantoor_ketens[0]).toMatchObject({ soort: 'levering', bron_type: 'kantoor_post', bron_id: 'post1', status: 'schaduw', modus: 'schaduw' });
        expect(t.plan()).toMatchObject({ stap: 'geplaatst', dossier_id: 'd-post1', koppeling: { soort: 'gekoppeld', id: '7' }, natelling: { sluit: true }, kosten_cents: 2 });
        expect(plaatsing(t.geteld)).toEqual([expect.objectContaining({ p_leverancier_id: 7, p_factuurnummer: 'VF-9', p_dossiersoort: 'inkoopfactuur' })]);
        expect(t.geteld.rpc.map((r) => r.f)).toEqual(['kantoor_post_ontvang', 'kantoor_post_plaats_op']);
    });
    it('de volgende dag gebeurt er niets meer: geen Gmail, geen AI, geen dossier', async () => {
        const t = opzet();
        await t.draai();
        const na = JSON.stringify(t.db);
        expect(await t.draai()).toMatchObject({ gelezen: 0, mislukt: 0, kosten_cents: 0 });
        expect([t.geteld.ai, t.geteld.bijlagen, plaatsing(t.geteld).length, JSON.stringify(t.db) === na]).toEqual([1, 1, 1, true]);
    });
    it('alleen facturen van een drankleverancier met bijlage, van de laatste 45 dagen', async () => {
        const t = opzet({ mails: [mail(1, { van_naam: 'Energie BV', van_email: 'factuur@energie.test' }), mail(2, { map: 'overig', onderwerp: 'Je bestelling is onderweg' }), mail(6, { map: 'vragen', onderwerp: 'Herinnering factuur 12' }), mail(7, { map: 'overig', van_naam: 'Energie BV', van_email: 'factuur@energie.test' }), mail(3, { heeft_bijlage: false }), mail(4, { van_mij: true }), mail(5, { ontvangen_at: '2026-11-05T08:00:00Z' })] });
        expect(await t.draai()).toMatchObject({ mails: 0 });
        expect([t.geteld.bijlagen, t.geteld.ai]).toEqual([0, 0]);
    });
    it('een verkoopfactuur die bij de vragen belandde gaat gewoon mee', async () => {
        const t = opzet({ mails: [mail(1, { map: 'vragen', onderwerp: 'Elings - Verkoopfactuur VF-9' })] });
        expect(await t.draai()).toMatchObject({ mails: 1, gelezen: 1, sluit: 1 });
    });
    it('onbekende leverancier, ander rekeningnummer of ons eigen nummer: het dossier wacht', async () => {
        for (const [lev, soort] of [[{ ...LEV, kvk: null }, 'geen'], [{ ...LEV, archived_at: 'x' }, 'geen'], [{ ...LEV, organization_id: 'ander' }, 'geen']] as const) {
            const t = opzet({ tabellen: { leveranciers: [lev] } });
            await t.draai();
            expect(t.plan().koppeling.soort).toBe(soort);
            expect(plaatsing(t.geteld)[0]).toMatchObject({ p_leverancier_id: null, p_leverancier_gelezen: 'Elings' });
        }
        const eigen = opzet({ tabellen: { settings: [{ organization_id: 'org', kvk: '12345678' }] } });
        await eigen.draai();
        expect([eigen.plan().koppeling.soort, plaatsing(eigen.geteld)[0].p_leverancier_id]).toEqual(['eigen_bedrijf', null]);
        const papier = [[...PAPIER[0], 'IBAN NL00TEST0000000001']];
        const iban = opzet({ tabellen: { leveranciers: [{ ...LEV, iban: 'NL00TEST0000000002' }] }, hulp: { leesPaginas: async () => papier,
            leesAi: async () => ({ antwoord: JSON.stringify({ ...BLOK, kop: { ...BLOK.kop, iban: { w: 'NL00TEST0000000001', p: 1, r: 7 } } }), kostenCents: 1, afgekapt: false }) } });
        await iban.draai();
        expect([iban.plan().koppeling.soort, plaatsing(iban.geteld)[0].p_leverancier_id]).toEqual(['iban_afwijkend', null]);
    });
    it('een nieuwe drankleverancier die op het papier staat, wordt meteen toegevoegd en gekoppeld', async () => {
        const t = opzet({ tabellen: { leveranciers: [] }, hulp: { leesPaginas: async () => [[...PAPIER[0], 'Elings Drankenhandel']] } });
        await t.draai();
        expect(t.db.leveranciers).toMatchObject([{ naam: 'Elings', organization_id: 'org', type: 'inkoop' }]);
        expect(t.plan()).toMatchObject({ stap: 'geplaatst', koppeling: { soort: 'gekoppeld', via: 'papier' }, toegevoegd: t.db.leveranciers[0].id });
    });
    it('de nagemaakte testfactuur gaat niet mee: niet lezen, niet betalen, niet melden', async () => {
        const t = opzet({ mails: [mail(1, { onderwerp: 'TEST kantoor — factuur Elings (niet echt)' })] });
        expect(await t.draai()).toMatchObject({ mails: 0, gelezen: 0, mislukt: 0 });
        expect([t.geteld.ai, t.geteld.bijlagen]).toEqual([0, 0]);
    });
    it('een creditfactuur wordt een creditnota', async () => {
        const t = opzet({ hulp: { leesPaginas: async () => [['CREDITNOTA', ...PAPIER[0].slice(1)]] } });
        await t.draai();
        expect(plaatsing(t.geteld)[0]).toMatchObject({ p_dossiersoort: 'creditnota', p_taken: [] });
        expect(t.plan().natelling.sluit).toBe(false);
    });
    it('sluit de factuur niet, dan staat erbij waarom', async () => {
        const t = opzet({ hulp: { leesPaginas: async () => [PAPIER[0].map((r) => r.replace('Totaal excl 100,00', 'Totaal excl 101,00'))] } });
        expect(await t.draai()).toMatchObject({ gelezen: 1, sluit: 0 });
        expect(t.plan().natelling.waar?.length).toBeGreaterThan(0);
    });
    it('een afgekapt antwoord sluit nooit', async () => {
        const t = opzet({ hulp: { leesAi: async () => ({ antwoord: JSON.stringify(BLOK), kostenCents: 3, afgekapt: true }) } });
        expect(await t.draai()).toMatchObject({ gelezen: 1, sluit: 0 });
        expect(t.plan().natelling).toMatchObject({ sluit: false, waar: ['het antwoord van de AI is afgekapt'] });
    });
});

describe('Betaald lezen: hooguit één keer', () => {
    it('gaat het plaatsen mis, dan wordt de volgende keer alleen het plaatsen herhaald', async () => {
        const t = opzet({ plaatsFout: true });
        expect(await t.draai()).toMatchObject({ gelezen: 1, mislukt: 1 });
        expect(t.plan().stap).toBe('gelezen');
        t.staat.plaatsFout = false;
        expect(await t.draai()).toMatchObject({ gelezen: 0, mislukt: 0 });
        expect([t.geteld.ai, t.plan().stap, t.plan().dossier_id]).toEqual([1, 'geplaatst', 'd-post1']);
    });
    it('een mislukte AI-aanroep wordt gemeld en niet vanzelf herhaald', async () => {
        for (const leesAi of [async () => ({ fout: 'niet bereikbaar' }), async () => { throw new Error('niet bereikbaar'); }]) {
            const t = opzet({ hulp: { leesAi } });
            expect(await t.draai()).toMatchObject({ gelezen: 0, mislukt: 1 });
            expect(t.db.kantoor_ketens[0].status).toBe('fout');
            expect(t.plan()).toMatchObject({ stap: 'fout', reden: 'niet bereikbaar', kosten_cents: null });
            expect(await t.draai()).toMatchObject({ mislukt: 0 });
            expect(t.plan().stap).toBe('fout');
            expect(plaatsing(t.geteld)).toEqual([]);
        }
    });
    it('een onleesbaar antwoord is een fout, geen lege factuur', async () => {
        const t = opzet({ hulp: { leesAi: async () => ({ antwoord: 'sorry', kostenCents: 2, afgekapt: false }) } });
        expect(await t.draai()).toMatchObject({ gelezen: 0, mislukt: 1, kosten_cents: 2 });
        expect(t.plan()).toMatchObject({ stap: 'fout', kosten_cents: 2 });
        expect(plaatsing(t.geteld)).toEqual([]);
    });
    it('viel de vorige ronde midden in het lezen weg, dan wordt dat gemeld en niet opnieuw betaald', async () => {
        const keten = (created_at: string) => ({ kantoor_post: [{ id: 'post1', organization_id: 'org', bericht_id: 'gmail:g1', hash: 'h', soort: 'pdf', status: 'ok', naam: 'f.pdf' }],
            kantoor_ketens: [{ id: 'k', organization_id: 'org', soort: 'levering', bron_type: 'kantoor_post', bron_id: 'post1', status: 'schaduw', plan: { stap: 'lezen' }, created_at }] });
        const oud = opzet({ tabellen: keten('2026-12-22T05:10:00Z') });
        expect(await oud.draai()).toMatchObject({ mislukt: 1 });
        expect([oud.db.kantoor_ketens[0].status, oud.plan().stap, oud.geteld.ai]).toEqual(['fout', 'fout', 0]);
        const bezig = opzet({ tabellen: keten('2026-12-23T05:09:00Z') });
        expect(await bezig.draai()).toMatchObject({ mislukt: 0 });
        expect([bezig.plan().stap, bezig.geteld.ai]).toEqual(['lezen', 0]);
    });
    it('twee rondes tegelijk lezen samen één keer', async () => {
        const t = opzet();
        await Promise.all([t.draai(), t.draai()]);
        expect([t.geteld.ai, stukken(t.db).length]).toEqual([1, 1]);
    });
    it('dezelfde pdf in een tweede mail wordt niet nog eens gelezen', async () => {
        const t = opzet({ mails: [mail(1), mail(2)] });
        expect(await t.draai()).toMatchObject({ gelezen: 2, kosten_cents: 2 });
        expect([t.geteld.ai, plaatsing(t.geteld).length, t.plan(1).kosten_cents, t.plan(1).lezing.kop.factuurnummer]).toEqual([1, 2, 0, 'VF-9']);
    });
    it('is het geld op, dan gebeurt er niets en komt hij morgen weer aan de beurt', async () => {
        let reden: string | null = 'dagstop';
        const t = opzet({ hulp: { magLezen: async () => reden } });
        expect(await t.draai()).toMatchObject({ gelezen: 0, wacht: 1, reden_wacht: 'dagstop', mislukt: 0 });
        expect([t.geteld.ai, t.db.kantoor_ketens.length, t.plan().stap]).toEqual([0, 1, 'wacht']);
        reden = null;
        expect(await t.draai()).toMatchObject({ gelezen: 1, wacht: 0 });
    });
    it('twee facturen in één mail en het geld raakt op na de eerste: de tweede komt morgen', async () => {
        let mag = 1;
        const t = opzet({ hulp: { haalBijlagen: async () => [PDF('een'), PDF('twee')], magLezen: async () => (mag-- > 0 ? null : 'dagstop') } });
        expect(await t.draai()).toMatchObject({ gelezen: 1, wacht: 1 });
        mag = 1;
        expect(await t.draai()).toMatchObject({ gelezen: 1, wacht: 0 });
        expect([t.geteld.ai, stukken(t.db).length]).toEqual([2, 2]);
    });
    it('een kopie overnemen mag ook als het geld op is', async () => {
        let mag = 1;
        const t = opzet({ mails: [mail(1), mail(2)], hulp: { magLezen: async () => (mag-- > 0 ? null : 'dagstop') } });
        expect(await t.draai()).toMatchObject({ gelezen: 2, wacht: 0 });
    });
    it('hooguit een paar per ronde, oudste eerst; en stopt als de tijd op is', async () => {
        let n = 0;
        const mails = Array.from({ length: MAX_PER_RONDE + 2 }, (_, i) => mail(i + 1)).reverse();
        const t = opzet({ mails, hulp: { haalBijlagen: async (m) => { n++; return [PDF(m.gmail_id)]; } } });
        expect(await t.draai()).toMatchObject({ gelezen: MAX_PER_RONDE, wacht: 2 });
        expect(t.db.kantoor_post[0].bericht_id).toBe('gmail:g1');
        expect(await t.draai()).toMatchObject({ gelezen: 2, wacht: 0 });
        const laat = opzet();
        expect(await draaiLevering(laat.sb, laat.hulp, { nu: NU, tijdOp: () => true })).toMatchObject({ gelezen: 0, wacht: 1 });
        expect(n).toBeGreaterThan(0);
    });
});

describe('Uit de keuring van 22 december', () => {
    const STUK = { ...BLOK, regels: [{ ...BLOK.regels[0], code: 12345 }] };
    it('ging het lezen mis, dan betaalt een kopie in een andere mail niet opnieuw', async () => {
        const t = opzet({ mails: [mail(1), mail(2)] });
        t.hulp.leesAi = async () => { t.geteld.ai++; return { antwoord: 'sorry', kostenCents: 2, afgekapt: false }; };
        expect(await t.draai()).toMatchObject({ mislukt: 1, niet_gelezen: 1 });
        expect([t.geteld.ai, t.plan(1).stap]).toEqual([1, 'niet_gelezen']);
    });
    describe('opnieuw lezen na een storing, omdat Mathijs het vraagt', () => {
        const stuk = async (mails = [mail(1)]) => {
            const t = opzet({ mails }); const goed = t.hulp.leesAi;
            t.hulp.leesAi = async () => { t.geteld.ai++; return { fout: 'niet bereikbaar' }; };
            await t.draai(); expect(t.plan().stap).toBe('fout');
            t.hulp.leesAi = goed;
            return { ...t, id: t.db.kantoor_ketens.find((k) => k.bron_type === 'kantoor_post')!.id as string };
        };
        it('leest hem de volgende ronde één keer, met een kopie uit een andere mail erbij', async () => {
            const t = await stuk([mail(1), mail(2)]);
            expect(await leesOpnieuw(t.sb, 'org', t.id)).toEqual({ ok: true });
            expect([t.geteld.ai, t.plan(0).stap, t.plan(1).stap]).toEqual([1, 'wacht', 'wacht']);
            expect(await t.draai()).toMatchObject({ gelezen: 2, mislukt: 0, kosten_cents: 2 });
            expect([t.geteld.ai, t.plan(0).stap, t.plan(1).stap]).toEqual([2, 'geplaatst', 'geplaatst']);
            await t.draai(); expect(t.geteld.ai).toBe(2);
        });
        it('twee keer tikken betaalt niet twee keer', async () => {
            const t = await stuk();
            await leesOpnieuw(t.sb, 'org', t.id);
            expect(await leesOpnieuw(t.sb, 'org', t.id)).toEqual({ reden: expect.stringContaining('staat al klaar') });
            await t.draai(); await t.draai();
            expect(t.geteld.ai).toBe(2);
        });
        it('gaat het weer mis, dan stopt het weer en kan hij het opnieuw vragen', async () => {
            const t = await stuk();
            t.hulp.leesAi = async () => { t.geteld.ai++; return { fout: 'niet bereikbaar' }; };
            await leesOpnieuw(t.sb, 'org', t.id); await t.draai(); await t.draai();
            expect([t.geteld.ai, t.plan().stap]).toEqual([2, 'fout']);
            expect(await leesOpnieuw(t.sb, 'org', t.id)).toEqual({ ok: true });
        });
        it('niet als de mail weg is, de factuur gewoon gelezen is, of hij van een ander is', async () => {
            const t = await stuk();
            expect(await leesOpnieuw(t.sb, 'ander', t.id)).toHaveProperty('reden');
            t.db.mail_berichten = [];
            expect(await leesOpnieuw(t.sb, 'org', t.id)).toEqual({ reden: expect.stringContaining('zelf in') });
            const g = opzet(); await g.draai();
            expect(await leesOpnieuw(g.sb, 'org', stukken(g.db)[0].id as string)).toHaveProperty('reden');
            expect(g.plan().stap).toBe('geplaatst');
        });
    });
    it('twee rondes met elk een mail met dezelfde pdf betalen samen één keer; de kopie volgt later gratis', async () => {
        const a = opzet({ mails: [mail(1), mail(2)] });
        const traag = a.hulp.leesAi;
        a.hulp.leesAi = async (...x) => { await new Promise((r) => setTimeout(r, 30)); return traag(...x); };
        await Promise.all([a.draai(), new Promise((r) => setTimeout(r, 5)).then(a.draai)]);
        await a.draai();
        expect([a.geteld.ai, a.plan(0).stap, a.plan(1).stap]).toEqual([1, 'geplaatst', 'geplaatst']);
    });
    it('hooguit vijf betaalde aanroepen per ronde, ook als ze mislukken; een kopie telt niet mee', async () => {
        const mails = Array.from({ length: 9 }, (_, i) => mail(i + 1));
        const t = opzet({ mails, hulp: { haalBijlagen: async (m) => [PDF(m.gmail_id)] } });
        t.hulp.leesAi = async () => { t.geteld.ai++; return { antwoord: 'sorry', kostenCents: 2, afgekapt: false }; };
        expect(await t.draai()).toMatchObject({ mislukt: MAX_PER_RONDE, wacht: 4 });
        expect(t.geteld.ai).toBe(MAX_PER_RONDE);
        const k = opzet({ mails, hulp: { haalBijlagen: async (m) => [PDF(Number(m.gmail_id.slice(1)) <= 5 ? 'zelfde' : m.gmail_id)] } });
        expect(await k.draai()).toMatchObject({ gelezen: 9, wacht: 0 });
    });
    it('bij een storing stopt de ronde; wat niets kostte komt morgen weer, vijf keer hooguit', async () => {
        const t = opzet({ mails: [mail(1), mail(2)], hulp: { haalBijlagen: async (m) => [PDF(m.gmail_id)] } });
        const goed = t.hulp.leesAi;
        const stuk: Hulp['leesAi'] = async () => { t.geteld.ai++; return { fout: 'fout 529', gratis: true }; };
        t.hulp.leesAi = stuk;
        expect(await t.draai()).toMatchObject({ mislukt: 1, wacht: 1 });
        expect([t.geteld.ai, t.plan(0).stap, t.plan(1).stap]).toEqual([1, 'wacht', 'wacht']);
        t.hulp.leesAi = goed;
        expect(await t.draai()).toMatchObject({ gelezen: 2, mislukt: 0 });
        const vast = opzet();
        vast.hulp.leesAi = async () => { vast.geteld.ai++; return { fout: 'fout 500', gratis: true }; };
        for (let i = 0; i < 7; i++) await vast.draai();
        expect([vast.geteld.ai, vast.plan().stap]).toEqual([5, 'fout']);
    });
    it('na een vrijgave neemt van twee rondes er één het lezen over', async () => {
        const t = opzet();
        const goed = t.hulp.leesAi;
        t.hulp.leesAi = async () => ({ fout: 'fout 529', gratis: true });
        await t.draai();
        t.hulp.leesAi = goed;
        await Promise.all([t.draai(), t.draai()]);
        expect([t.geteld.ai, t.plan().stap]).toEqual([1, 'geplaatst']);
    });
    it('een code als getal wordt gewoon gelezen; een antwoord in een vreemde vorm is een fout mét de kosten', async () => {
        const met = (blok: unknown) => ({ leesPaginas: async () => [PAPIER[0].map((r) => r.replace('Testbier', '12345 Testbier'))], leesAi: async () => ({ antwoord: JSON.stringify(blok), kostenCents: 2, afgekapt: false }) });
        const t = opzet({ hulp: met(STUK) });
        expect(await t.draai()).toMatchObject({ gelezen: 1, mislukt: 0 });
        const vreemd = opzet({ hulp: met({ ...BLOK, regels: [{ ...BLOK.regels[0], code: { a: 1 } }] }) });
        expect(await vreemd.draai()).toMatchObject({ mislukt: 1, kosten_cents: 2 });
        expect(vreemd.plan()).toMatchObject({ stap: 'fout', kosten_cents: 2 });
    });
    it('viel een ronde weg tijdens het lezen, dan zijn de kosten onbekend en niet nul', async () => {
        let plan: unknown;
        const t = opzet();
        t.hulp.leesAi = async () => { plan = { ...t.plan() }; return { fout: 'x' }; };
        await t.draai();
        expect(plan).toMatchObject({ stap: 'lezen', kosten_cents: null });
    });
    it('viel een ronde weg vlak na de claim, dan blijft het stuk niet stil hangen', async () => {
        const t = opzet({ hulp: { magLezen: async () => 'dagstop' } });
        await t.draai();
        const hash = t.db.kantoor_post[0].hash;
        const proef = opzet();
        await proef.draai();
        const claim = proef.db.kantoor_ketens.find((k) => k.bron_type === 'kantoor_hash')!;
        expect([hash, String(claim.bron_id)]).toEqual([proef.db.kantoor_post[0].hash, expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/)]);
        t.db.kantoor_ketens.push({ ...claim, id: 'c', plan: { stap: 'bezet', keten: stukken(t.db)[0].id }, updated_at: '2026-12-22T05:00:00Z' });
        t.hulp.magLezen = async () => null;
        expect(await t.draai()).toMatchObject({ mislukt: 1 });
        expect([t.plan().stap, t.geteld.ai]).toEqual(['fout', 0]);
    });
    it('een factuur die wacht valt nooit weg, hoe oud de mail ook is', async () => {
        const t = opzet({ hulp: { magLezen: async () => 'dagstop' } });
        await t.draai();
        t.hulp.magLezen = async () => null;
        expect(await draaiLevering(t.sb, t.hulp, { nu: new Date('2027-03-01T05:00:00Z') })).toMatchObject({ mails: 1, gelezen: 1 });
    });
    it('een kleine e-factuur zonder soort wordt bewaard; weggelaten bijlagen worden geteld', async () => {
        const xml = { naam: 'Factuur.XML', mime: 'application/octet-stream', bytes: Buffer.from('<x/>') };
        const logo = { naam: 'logo.png', mime: 'image/png', bytes: Buffer.alloc(900, 1) };
        const t = opzet({ hulp: { haalBijlagen: async () => [xml, logo] } });
        expect(await t.draai()).toMatchObject({ niet_gelezen: 1, overgeslagen: 1, zonder_stuk: 0 });
        const leeg = opzet({ hulp: { haalBijlagen: async () => [logo] } });
        expect(await leeg.draai()).toMatchObject({ overgeslagen: 1, zonder_stuk: 1 });
    });
    it('een tweede ronde wist nooit wat de eerste intussen las', async () => {
        const t = opzet({ hulp: { magLezen: async () => 'dagstop' } });
        await t.draai();
        let eerste = true;
        t.hulp.magLezen = async () => { if (!eerste) return null; eerste = false; await t.draai(); return 'dagstop'; };
        await t.draai();
        expect([t.geteld.ai, t.plan().stap, t.plan().lezing.kop.factuurnummer]).toEqual([1, 'geplaatst', 'VF-9']);
    });
    it('is de mail weg, dan één keer melden en afsluiten', async () => {
        const uitGmail = opzet({ hulp: { magLezen: async () => 'dagstop' } });
        await uitGmail.draai();
        uitGmail.hulp.haalBijlagen = async () => { throw new MailWeg(); };
        const uitDb = opzet({ hulp: { magLezen: async () => 'dagstop' } });
        await uitDb.draai();
        uitDb.db.mail_berichten.length = 0;
        for (const t of [uitGmail, uitDb]) {
            expect(await t.draai()).toMatchObject({ mislukt: 1 });
            expect(t.plan().stap).toBe('fout');
            expect(await t.draai()).toMatchObject({ mislukt: 0 });
        }
    });
    it('dezelfde mail bij een andere organisatie telt niet mee', async () => {
        const t = opzet({ hulp: { magLezen: async () => 'dagstop' } });
        await t.draai();
        t.db.mail_berichten.push(mail(1, { id: 'vreemd', organization_id: 'ander', van_naam: 'Energie BV', van_email: 'a@energie.test', map: 'overig' }));
        expect(await t.draai()).toMatchObject({ mails: 1 });
    });
    it('een bestand dat steeds misgaat sluit achteraan en houdt de rest niet op', async () => {
        const t = opzet({ mails: [mail(1), mail(2)], hulp: { haalBijlagen: async (m) => [PDF(m.gmail_id)], leesPaginas: async (b) => [[...PAPIER[0], String(b)]] } });
        const goed = t.hulp.leesAi;
        t.hulp.leesAi = async (o, doc) => (doc.includes('g1') ? { fout: 'fout 500', gratis: true } : goed(o, doc));
        await t.draai();
        expect(await t.draai()).toMatchObject({ gelezen: 1, mislukt: 1 });
        expect(t.plan(1).stap).toBe('geplaatst');
    });
    it('een nulteken in de pdf gaat niet mee', async () => {
        let gezien = '';
        const t = opzet({ hulp: { leesPaginas: async () => [[...PAPIER[0], 'raar\0teken']] } });
        const goed = t.hulp.leesAi;
        t.hulp.leesAi = async (o, doc) => { gezien = doc; return goed(o, doc); };
        await t.draai();
        expect(gezien).toContain('raarteken');
    });
    it('Word en Excel heten geen e-factuur', async () => {
        const t = opzet({ hulp: { haalBijlagen: async () => [{ naam: 'lijst.xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', bytes: Buffer.alloc(30_000) }] } });
        await t.draai();
        expect(t.plan().reden).toContain('ander bestand');
    });
    it('is de tijd op, dan gaat ook Gmail niet meer open', async () => {
        const t = opzet();
        expect(await draaiLevering(t.sb, t.hulp, { nu: NU, tijdOp: () => true })).toMatchObject({ wacht: 1 });
        expect(t.geteld.bijlagen).toBe(0);
    });
});

describe('Wat niet gelezen kan worden, wordt bewaard en gemeld', () => {
    it('scan, foto, e-factuur, kapot bestand en te lange pdf kosten niets', async () => {
        const foto = { naam: 'bon.jpg', mime: 'image/jpeg', bytes: Buffer.alloc(30_000, 1) };
        const t = opzet({ hulp: { haalBijlagen: async () => [foto, { naam: 'f.xml', mime: 'text/xml', bytes: Buffer.from('<x/>') }, { naam: 'kapot.pdf', mime: 'application/pdf', bytes: Buffer.from('hallo') }, PDF()], leesPaginas: async () => null } });
        expect(await t.draai()).toMatchObject({ gelezen: 0, niet_gelezen: 4, mislukt: 0 });
        expect(t.geteld.ai).toBe(0);
        expect(t.db.kantoor_ketens.map((k) => (k.plan as { stap: string }).stap)).toEqual(Array(4).fill('niet_gelezen'));
        expect(t.db.kantoor_post.map((p) => p.status)).toEqual(['ok', 'ok', 'onleesbaar', 'ok']);
        expect(new Set(t.db.kantoor_ketens.map((k) => (k.plan as { reden: string }).reden)).size).toBe(4);
        const lang = opzet({ hulp: { leesPaginas: async () => [[`1,00 ${'x'.repeat(MAX_TEKENS)}`]] } });
        expect(await lang.draai()).toMatchObject({ niet_gelezen: 1 });
        const voorwaarden = opzet({ hulp: { leesPaginas: async () => [['Algemene voorwaarden', 'Artikel 1. Betalen binnen 14 dagen.']] } });
        expect(await voorwaarden.draai()).toMatchObject({ niet_gelezen: 1 });
        expect([lang.geteld.ai, voorwaarden.geteld.ai]).toEqual([0, 0]);
    });
    it('een bijlage die niet op te halen is: niets half bewaren, morgen opnieuw', async () => {
        for (const haalBijlagen of [async () => [PDF(), { naam: 'b.pdf', mime: 'application/pdf', bytes: null }], async () => { throw new Error('Gmail weg'); }]) {
            const t = opzet({ mails: [mail(1), mail(2)], hulp: { haalBijlagen } });
            expect(await t.draai()).toMatchObject({ mislukt: 2, gelezen: 0 });
            expect([t.db.kantoor_post.length, t.geteld.ai]).toEqual([0, 0]);
        }
    });
    it('een te grote poster naast de factuur: de factuur wordt gelezen en de poster één keer gemeld', async () => {
        const poster = { naam: 'poster.pdf', mime: 'application/pdf', bytes: null, teGroot: true };
        const t = opzet({ hulp: { haalBijlagen: async () => [PDF(), poster] } });
        expect(await t.draai()).toMatchObject({ gelezen: 1, sluit: 1, mislukt: 1 });
        expect(await t.draai()).toMatchObject({ gelezen: 0, mislukt: 0 });
        /* Alleen een te groot bestand, of met een logo ernaast: dat kan de factuur zelf zijn. */
        for (const rest of [[], [{ naam: 'logo.png', mime: 'image/png', bytes: Buffer.alloc(900, 1) }]]) {
            const alleen = opzet({ hulp: { haalBijlagen: async () => [poster, ...rest] } });
            expect(await alleen.draai()).toMatchObject({ gelezen: 0, mislukt: 1 });
            expect(alleen.db.kantoor_post).toEqual([]);
        }
    });
    it('de uitslag voor het logboek bevat niets uit de factuur of de mail', async () => {
        const t = opzet({ plaatsFout: true });
        const tekst = JSON.stringify(await t.draai());
        for (const geheim of ['VF-9', '12345678', 'Elings', 'factuur.pdf']) expect(tekst).not.toContain(geheim);
    });
});

describe('Al gelezen facturen opnieuw narekenen, zonder AI', () => {
    /** Zoals een lezing van vóór de verbetering: de btw is niet gevonden. */
    const oud = async (extra: Record<string, unknown> = {}) => {
        const t = opzet();
        await t.draai();
        const k = stukken(t.db)[0]; const p = structuredClone(k.plan) as Record<string, never> & { lezing: { kop: Record<string, unknown>; btwOnbewezen: boolean } };
        p.lezing.kop.btwCents = []; p.lezing.btwOnbewezen = true;
        k.plan = { ...p, reken_versie: undefined, natelling: { sluit: false, verschilCents: 0, waar: ['btw op de factuur niet bewezen'] }, ...extra };
        return t;
    };
    it('één keer, en alleen een kloppende uitkomst vervangt de oude', async () => {
        const t = await oud();
        expect(await t.draai()).toMatchObject({ nagerekend: 1, gelezen: 0, kosten_cents: 0 });
        expect(t.plan()).toMatchObject({ stap: 'geplaatst', dossier_id: 'd-post1', natelling: { sluit: true }, lezing: { btwOnbewezen: false, kop: { btwCents: [{ pct: 21, cents: 2100 }] } } });
        expect(t.geteld.ai).toBe(1);

        const mis = await oud();
        mis.hulp.leesPaginas = async () => [PAPIER[0].map((r) => r.replace('21,00', '20,00'))];
        expect(await mis.draai()).toMatchObject({ nagerekend: 0, mislukt: 0 });
        expect(mis.plan().natelling).toMatchObject({ sluit: false, waar: ['btw op de factuur niet bewezen'] });
        const gehad = mis.geteld.bijlagen;
        await mis.draai();
        expect(mis.geteld.bijlagen).toBe(gehad);
    });
    it('niet bij een afgekapt antwoord of een factuur die er al stond', async () => {
        for (const extra of [{ dubbel: { door: 'M', op: 'nu' } }, { natelling: { sluit: false, verschilCents: 0, waar: ['het antwoord van de AI is afgekapt'] } }]) {
            const t = await oud(extra);
            expect(await t.draai()).toMatchObject({ nagerekend: 0 });
            expect([t.geteld.ai, t.geteld.bijlagen]).toEqual([1, 1]);
        }
    });
    const leeg = async (extra: Record<string, unknown> = {}) => {
        const t = await oud(extra);
        (stukken(t.db)[0].plan as unknown as { lezing: { regels: unknown[] } }).lezing.regels = [];
        return t;
    };
    it('kwam er geen enkele regel uit, dan leest de AI nog één keer, en nooit een derde keer', async () => {
        const t = await leeg();
        expect(await t.draai()).toMatchObject({ herlezen: 1, gelezen: 0, kosten_cents: 2 });
        expect(t.plan()).toMatchObject({ dossier_id: 'd-post1', natelling: { sluit: true }, kosten_cents: 4, lezing: { regels: [{ omschrijving: 'Testbier 24x33cl' }] } });
        await t.draai();
        expect(t.geteld.ai).toBe(2);

        /* Een ander factuurnummer of weer niets: de oude lezing blijft, en het blijft bij die ene keer. */
        for (const antwoord of [JSON.stringify({ ...BLOK, kop: {} }), JSON.stringify({ ...BLOK, regels: [] }), 'onzin']) {
            const m = await leeg(); let keer = 0;
            m.hulp.leesAi = async () => { keer++; return { antwoord, kostenCents: 1, afgekapt: false }; };
            await m.draai(); await m.draai();
            expect([keer, m.plan().natelling.sluit, (m.plan().lezing as unknown as { regels: unknown[] }).regels.length, m.plan().lezing.kop.factuurnummer]).toEqual([1, false, 0, 'VF-9']);
        }
    });
    it('opnieuw lezen: niet zonder geld, na een gratis storing morgen weer, na een onbekende fout niet meer', async () => {
        const op = await leeg();
        op.hulp.magLezen = async () => 'het geld is op';
        expect(await op.draai()).toMatchObject({ herlezen: 0, mislukt: 0 });
        op.hulp.magLezen = async () => null;
        expect(await op.draai()).toMatchObject({ herlezen: 1 });
        for (const [gratis, keren] of [[true, 2], [false, 1]] as const) {
            const t = await leeg(); let keer = 0;
            t.hulp.leesAi = async () => { keer++; return { fout: 'storing', gratis }; };
            expect(await t.draai()).toMatchObject({ herlezen: 0, mislukt: 1 });
            await t.draai();
            expect([keer, t.plan().stap]).toEqual([keren, 'geplaatst']);
        }
    });
    it('vult Mathijs iets in terwijl de AI leest, dan blijft zijn antwoord staan', async () => {
        const t = await leeg(); const lees = t.hulp.leesAi;
        t.hulp.leesAi = async (...a) => { const k = stukken(t.db)[0]; k.plan = { ...(k.plan as object), verbeterd: [{ veld: 'totaal' }] }; return lees(...a); };
        await t.draai();
        expect(t.plan()).toMatchObject({ verbeterd: [{ veld: 'totaal' }], natelling: { sluit: false }, lezing: { regels: [] }, kosten_cents: 4 });
        await t.draai();
        expect(t.geteld.ai).toBe(2);
    });
    it('twee rondes tegelijk lezen samen één keer opnieuw', async () => {
        const t = await leeg();
        await Promise.all([t.draai(), t.draai()]);
        expect(t.geteld.ai).toBe(2);
    });
});

describe('E-factuur: gratis gelezen', () => {
    const XML = `<Invoice><ID>VF-9</ID><AccountingSupplierParty><Party><PartyName><Name>Test</Name></PartyName><PartyLegalEntity><CompanyID>12345678</CompanyID></PartyLegalEntity></Party></AccountingSupplierParty>
<TaxTotal><TaxSubtotal><TaxableAmount>100.00</TaxableAmount><TaxAmount>21.00</TaxAmount><Percent>21</Percent></TaxSubtotal></TaxTotal><LegalMonetaryTotal><TaxExclusiveAmount>100.00</TaxExclusiveAmount><TaxInclusiveAmount>121.00</TaxInclusiveAmount></LegalMonetaryTotal>
<InvoiceLine><InvoicedQuantity>2</InvoicedQuantity><LineExtensionAmount>100.00</LineExtensionAmount><TaxTotal><TaxSubtotal><Percent>21</Percent></TaxSubtotal></TaxTotal><Item><Name>Testbier</Name></Item><Price><PriceAmount>50.00</PriceAmount></Price></InvoiceLine></Invoice>`;
    const xml = (t = XML) => ({ naam: 'f.xml', mime: 'text/xml', bytes: Buffer.from(t) });
    const stappen = (db: Parameters<typeof stukken>[0]) => stukken(db).map((k) => (k.plan as { stap: string }).stap).sort();
    it('sluit de e-factuur, dan wordt de pdf van dezelfde factuur niet betaald gelezen', async () => {
        const t = opzet({ hulp: { haalBijlagen: async () => [PDF(), xml()] } });
        expect(await t.draai()).toMatchObject({ gelezen: 1, sluit: 1, kosten_cents: 0, mislukt: 0 });
        expect([t.geteld.ai, stappen(t.db)]).toEqual([0, ['bij_efactuur', 'geplaatst']]);
        const na = JSON.stringify(t.db);
        await t.draai();
        expect(JSON.stringify(t.db) === na).toBe(true);
    });
    it('is de pdf een andere factuur, of klopt de e-factuur niet, dan wordt de pdf wel gelezen', async () => {
        for (const [x, papier] of [[XML, [PAPIER[0].map((r) => r.replace('VF-9', 'VF-10'))]], [XML.replace('<InvoicedQuantity>2<', '<InvoicedQuantity>3<'), PAPIER]] as const) {
            const t = opzet({ hulp: { haalBijlagen: async () => [PDF(), xml(x)], leesPaginas: async () => papier as string[][] } });
            await t.draai();
            expect(t.geteld.ai).toBe(1);
        }
    });
    it('een e-factuur van voor deze lezer komt één keer terug in de rij', async () => {
        const t = opzet({ hulp: { haalBijlagen: async () => [xml()] }, tabellen: { } });
        await t.draai();
        const k = stukken(t.db)[0]; k.plan = { stap: 'niet_gelezen', reden: 'e-factuur: lezen we nog niet', afzender: 'Elings' };
        expect(await t.draai()).toMatchObject({ gelezen: 1, sluit: 1, kosten_cents: 0 });
        k.plan = { stap: 'niet_gelezen', reden: 'de e-factuur is kapot' };
        expect(await t.draai()).toMatchObject({ gelezen: 0 });
    });
    it('wat Mathijs zelf invulde wordt niet meer overgerekend', async () => {
        const t = opzet({ hulp: { leesPaginas: async () => [PAPIER[0].map((r) => r.replace('Totaal excl 100,00', 'Totaal excl 101,00'))] } });
        await t.draai();
        const k = stukken(t.db)[0]; k.plan = { ...(k.plan as object), reken_versie: 0, verbeterd: [{}] };
        const na = JSON.stringify(k.plan); await t.draai();
        expect(JSON.stringify(stukken(t.db)[0].plan)).toBe(na);
    });
});
