/** Van gelezen factuur naar telling en verschil. Alles verzonnen. */
import { beforeEach, describe, expect, it } from 'vitest';
import { nepSupabase } from '@/lib/kantoor/nepSupabase.test-helper';
import { leesDatum, type Factuurregel, type Lezing } from './lees';
import { besteProducten, legVerschillenVoor, telregels, verschilVraag, werkVragenBij, zetTellingKlaar, type Getelderegel } from './telling';

const r = (nr: number, o: Partial<Factuurregel>): Factuurregel => ({ nr, omschrijving: 'Testblond', leverancierscode: null, aantal: 1, eenheid: 'Tray', inhoud: 24, prijsCents: 100, regeltotaalCents: 100, btwPct: 21, vindplaats: null, ...o });
const lezing = (regels: Factuurregel[], o: Partial<Lezing> = {}): Lezing => ({
    herkomst: 'ai', verdacht: [], nietGevonden: [], regels, ...o,
    kop: { factuurnummer: 'VF-1', datum: '18-12-26', valuta: 'EUR', leverancierNaam: null, btwNummer: null, kvk: null, iban: null, orderref: null, totaalExclCents: 100, totaalInclCents: 121, btwCents: [] },
});

describe('telregels', () => {
    it('statiegeld en kosten die de software ziet vallen weg, wat alleen de AI geen product noemt blijft staan', () => {
        const l = lezing([r(1, {}), r(2, { bijkomend: true, soort: 'emballage' }), r(3, { bijkomend: false, soort: 'emballage', omschrijving: 'Vol fust 20L' })]);
        expect(telregels(l).map((x) => x.nr)).toEqual([1, 3]);
    });
    it('onbekend blijft leeg: aantal, inhoud en naam worden niet verzonnen', () => {
        const [a, b, c] = telregels(lezing([r(1, { aantal: null, inhoud: null }), r(2, { eenheid: 'stuks', inhoud: null }), r(3, { omschrijving: ' ' })]));
        expect(a).toMatchObject({ aantal: null, inhoud: null });
        expect(b.inhoud).toBe(1);
        expect(c.naam).toContain('VF-1');
    });
    it('retour of niet geleverd komt niet op de tellijst', () => {
        expect(telregels(lezing([r(1, {}), r(2, { aantal: -2 }), r(3, { aantal: 0 })])).map((x) => x.nr)).toEqual([1]);
    });
});

it('leesDatum leest wat zeker is en laat de rest leeg', () => {
    expect(['18-12-26', '1/2/2026', '2026-12-18', '31-02-2026', '12-18-2026', 'vrijdag', null].map(leesDatum)).toEqual(['2026-12-18', '2026-02-01', '2026-12-18', null, null, null, null]);
});

it('besteProducten: getypte woorden gaan voor, en niets lijkt erop geeft niets', () => {
    const p = ['Testtripel', 'Kade Testblond', 'Testblond'].map((naam) => ({ naam }));
    expect(besteProducten('testblond', p).map((x) => x.naam)).toEqual(['Testblond', 'Kade Testblond']);
    expect(besteProducten('limonade', p)).toEqual([]);
});

/* De database in het klein: taken en besluiten met dezelfde regels voor versie en status. */
let nep: ReturnType<typeof nepSupabase>;
let roepen: string[];
let stuk: string | null = null;
const maakSb = () => ({
    from: (t: string) => (nep.client as unknown as { from: (t: string) => unknown }).from(t),
    rpc: async (f: string, v: Record<string, never>) => {
        roepen.push(f);
        const taken = (nep.db.kantoor_opdrachten ??= []); const keuzes = (nep.db.kantoor_keuzes ??= []);
        const t = taken.find((x) => x.id === v.p_opdracht);
        if (stuk && f === 'kantoor_besluit_vraag' && t!.object === stuk) return { data: null, error: { message: 'stuk' } };
        if (f === 'kantoor_taken_maak') for (const n of v.p_taken as { taak_id: string; object?: string }[]) {
            if (!taken.some((x) => x.object === n.object && x.taak_id === n.taak_id)) taken.push({ id: `t${taken.length}`, organization_id: v.p_org, dossier_id: v.p_dossier, taak_id: n.taak_id, object: n.object, versie: 1, taakstatus: 'gereed' });
        }
        if (f === 'kantoor_taak_zet') { if (t!.taakstatus !== v.p_van) return { data: null, error: { code: 'WV044', message: 'intussen' } }; if (t!.taakstatus === 'teruggestuurd' && v.p_naar !== 'verouderd') return { data: null, error: { code: 'WV045', message: 'drie pogingen gedaan' } }; t!.taakstatus = v.p_naar; return { data: v.p_naar, error: null }; }
        if (f === 'kantoor_besluit_vraag') { t!.taakstatus = 'akkoord_nodig'; keuzes.push({ id: `k${keuzes.length}`, organization_id: v.p_org, opdracht_id: t!.id, voorstel: v.p_voorstel }); }
        if (f === 'kantoor_besluit_wijzig') { t!.taakstatus = 'verouderd'; const n = { ...t!, id: `t${taken.length}`, versie: Number(t!.versie) + 1, taakstatus: 'akkoord_nodig' }; taken.push(n); keuzes.push({ id: `k${keuzes.length}`, organization_id: v.p_org, opdracht_id: n.id, voorstel: v.p_voorstel }); return { data: { opdracht_id: n.id, besluit_id: 'k' }, error: null }; }
        if (f === 'kantoor_telling_klaarzetten') return { data: { ok: true, invoer_id: 'inv', nieuw: true }, error: null };
        return { data: null, error: null };
    },
}) as never;
const taken = () => (nep.db.kantoor_opdrachten ?? []).map((t) => `${t.object} v${t.versie} ${t.taakstatus}`);

describe('zetTellingKlaar', () => {
    const plan = { dossier_id: 'd', lezing: lezing([r(1, {})]), natelling: { sluit: true } };
    const start = (p: object, status = 'open') => {
        roepen = [];
        nep = nepSupabase({ kantoor_ketens: [{ id: 'k', organization_id: 'org', soort: 'levering', bron_type: 'kantoor_post', plan: { ...plan, ...p } }], kantoor_dossiers: [{ id: 'd', organization_id: 'org', status, leverancier_id: 1 }], leveranciers: [{ id: 1, organization_id: 'org', naam: 'Test' }] });
    };
    it('zet een kloppende factuur klaar', async () => { start({}); expect(await zetTellingKlaar(maakSb(), 'org', 'k')).toEqual({ invoerId: 'inv', nieuw: true }); });
    it('telt de factuur niet op, dan gaat de levering toch door: alleen een bewezen aantal gaat mee', async () => {
        start({ natelling: { sluit: false }, lezing: lezing([r(1, { aantal: 2, prijsCents: 50 }), r(2, { aantal: 3, prijsCents: 50, regeltotaalCents: 140 }), r(3, { aantal: 4, prijsCents: null })]) });
        const sb = maakSb(); const rpc = (sb as unknown as { rpc: (f: string, v: unknown) => unknown }).rpc; let mee: { nr: number; aantal: number | null }[] = [];
        Object.assign(sb, { rpc: (f: string, v: { p_regels?: typeof mee }) => { if (v.p_regels) mee = v.p_regels; return rpc(f, v); } });
        expect(await zetTellingKlaar(sb, 'org', 'k')).toEqual({ invoerId: 'inv', nieuw: true });
        expect(mee.map((x) => [x.nr, x.aantal])).toEqual([[1, 2], [2, null], [3, null]]);
    });
    it.each([['telt niet op en niets te tellen', { natelling: { sluit: false }, lezing: lezing([]) }, 'open'], ['creditnota', { lezing: lezing([r(1, {})], { credit: true }) }, 'open'], ['dubbel', { dubbel: { door: 'x' } }, 'open'], ['open vraag', {}, 'voorlopig'], ['niet gelezen', { lezing: undefined }, 'open']])('%s: niet klaarzetten', async (_, p, status) => {
        start(p, status);
        expect(await zetTellingKlaar(maakSb(), 'org', 'k')).toHaveProperty('reden');
        expect(roepen).toEqual([]);
    });
    it('van een andere organisatie: niet klaarzetten', async () => { start({}); expect(await zetTellingKlaar(maakSb(), 'ander', 'k')).toHaveProperty('reden'); });
});

describe('verschillen', () => {
    const regel = (o: Partial<Getelderegel> = {}): Getelderegel => ({ regel: 1, naam: 'Testblond', gefactureerd: 12, ontvangen: 10, kapot: 0, ...o });
    const leg = (...x: Getelderegel[]) => legVerschillenVoor(maakSb(), 'org', 'd', 'inv', x);
    beforeEach(() => { nep = nepSupabase({}); roepen = []; stuk = null; });
    it('zegt in gewone taal wat er anders is', () => {
        expect(verschilVraag(regel({ ontvangen: 12 }), 'i')).toBeNull();
        expect(verschilVraag(regel({ kapot: 1 }), 'i')?.vraag).toBe('Testblond: 12 op de factuur, 10 heel binnen. 1 kapot. Klopt deze telling?');
        expect(verschilVraag(regel({ ontvangen: 13 }), 'i')?.waarschuwing).toContain('meer binnen');
    });
    it('één besluit per verschil, en nog eens klaar geeft niets dubbel', async () => {
        expect(await leg(regel(), regel({ regel: 2, ontvangen: 12 }), regel({ regel: 11 }))).toBe(2);
        expect(await leg(regel(), regel({ regel: 11 }))).toBe(2);
        expect(taken()).toEqual(['regel:1#1 v1 akkoord_nodig', 'regel:11#1 v1 akkoord_nodig']);
    });
    it('opnieuw geteld met een ander aantal: het oude voorstel vervalt', async () => {
        await leg(regel()); await leg(regel({ ontvangen: 9 }));
        expect(taken()).toEqual(['regel:1#1 v1 verouderd', 'regel:1#1 v2 akkoord_nodig']);
        expect(nep.db.kantoor_keuzes.at(-1)!.voorstel).toMatchObject({ geteld: 9, regel: 1, invoer_id: 'inv' });
    });
    it('klopt het nu wel, dan vervalt de vraag; en gaat het weer mis, dan komt er een nieuwe', async () => {
        await leg(regel());
        expect(await leg(regel({ ontvangen: 12 }))).toBe(0);
        expect(taken()).toEqual(['regel:1#1 v1 verouderd']);
        await leg(regel());
        expect(taken()).toEqual(['regel:1#1 v1 verouderd', 'regel:1#2 v1 akkoord_nodig']);
    });
    it('afgewezen blijft afgewezen, tot er anders geteld is', async () => {
        await leg(regel()); nep.db.kantoor_opdrachten[0].taakstatus = 'afgewezen';
        expect(await leg(regel())).toBe(0); expect(taken()).toEqual(['regel:1#1 v1 afgewezen']);
        await leg(regel({ ontvangen: 8 })); expect(taken()).toEqual(['regel:1#1 v1 afgewezen', 'regel:1#2 v1 akkoord_nodig']);
    });
    it('teruggestuurd: na het hertellen ligt de vraag er weer', async () => {
        await leg(regel()); nep.db.kantoor_opdrachten[0].taakstatus = 'teruggestuurd';
        for (let i = 0; i < 4; i++) { expect(await leg(regel())).toBe(1); nep.db.kantoor_opdrachten.at(-1)!.taakstatus = 'teruggestuurd'; }
        expect(await leg(regel())).toBe(1);
        expect(taken().filter((t) => t.endsWith('akkoord_nodig'))).toEqual(['regel:1#6 v1 akkoord_nodig']);
        expect(taken().filter((t) => !t.endsWith('akkoord_nodig')).every((t) => t.endsWith('verouderd'))).toBe(true);
    });
    it('gaat het bij één regel mis, dan komen de andere wel op de lijst', async () => {
        stuk = 'regel:1#1';
        await expect(leg(regel(), regel({ regel: 2 }))).rejects.toThrow('stuk');
        expect(taken()).toEqual(['regel:1#1 v1 controle_nodig', 'regel:2#1 v1 akkoord_nodig']);
        stuk = null;
        expect(await leg(regel(), regel({ regel: 2 }))).toBe(2);
    });
    it('onbekend hoeveel er op de factuur staat: een eigen vraag, geen nul', () => {
        const v = verschilVraag(regel({ gefactureerd: null }), 'i');
        expect(v?.vraag).toBe('Testblond: 10 heel binnen. Klopt deze telling?');
        expect(v?.waarschuwing).toContain('niet bekend');
        expect(v?.voorstel.gefactureerd).toBeNull();
    });
    describe('werkVragenBij', () => {
        const telling = (o: object) => { nep.db.voorraad_invoer_regels = [{ organization_id: 'org', invoer_id: 'inv', volgorde: 1, bron_naam: 'Testblond', gefactureerd_aantal: 12, ontvangen_aantal: 10, geteld_kapot: 0, ...o }]; };
        it.each([
            ['niets veranderd', {}, ['regel:1#1 v1 akkoord_nodig']],
            ['niet meer geteld', { ontvangen_aantal: null }, ['regel:1#1 v1 verouderd']],
            ['klopt nu wel', { ontvangen_aantal: 12 }, ['regel:1#1 v1 verouderd']],
            ['andere koppeling', { gefactureerd_aantal: 24 }, ['regel:1#1 v1 verouderd', 'regel:1#1 v2 akkoord_nodig']],
        ])('%s', async (_, o, verwacht) => { await leg(regel()); telling(o); await werkVragenBij(maakSb(), 'org'); expect(taken()).toEqual(verwacht); });
        it('ook een akkoord met een oud aantal vervalt', async () => {
            await leg(regel()); nep.db.kantoor_opdrachten[0].taakstatus = 'goedgekeurd'; telling({ ontvangen_aantal: 9 });
            await werkVragenBij(maakSb(), 'org'); expect(taken()).toEqual(['regel:1#1 v1 verouderd', 'regel:1#1 v2 akkoord_nodig']);
        });
    });
    it('half weggevallen: de volgende keer gaat hij verder waar hij was', async () => {
        await leg(regel()); nep.db.kantoor_opdrachten[0].taakstatus = 'controle_nodig';
        await leg(regel()); expect(taken()).toEqual(['regel:1#1 v1 akkoord_nodig']);
    });
});
