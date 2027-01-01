/** Het onderhoud leest álle regels, onthoudt welke taken er al waren en sluit storingen die over zijn. */
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { bolletje } from './bolletjes';
import { NOODREM_EUR, controleerNoodrem, NoodremFout } from './kosten';
import { nepDatabase } from './nepDatabase.test-helper';
import { draaiOnderhoud, herstelUit, leesKoppelingen, leesKosten, leesLogboek, leesMeldingen, maakBolletjes, onderhoudSamenvatting } from './server';
import { alleTaken } from './taken';

const nu = new Date('2026-12-30T10:00:00Z');
const dagen = (n: number, uur = '04:30:03') => `${new Date(nu.getTime() - n * 86_400_000).toISOString().slice(0, 10)}T${uur}Z`;
let teller = 0;
const run = (taak: string, gestart_at: string, gelukt = true, meer: object = {}) => ({ id: String(teller++).padStart(6, '0'), taak, gestart_at, gelukt, melding: null, http_status: 200, uitslag: null, ...meer });
/** De bel gaat elke vijf minuten: in vier dagen meer dan duizend regels. */
const bel = Array.from({ length: 3000 }, (_, i) => run('souschef-bel', new Date(nu.getTime() - i * 300_000 - 60_000).toISOString()));
const eersteRegel = run('financien-summary', '2026-11-01T06:00:00Z');
const bol = async (runs: object[], taak: string, op = nu) => { const l = await leesLogboek(nepDatabase({ cron_runs: runs as Record<string, unknown>[] }).svc, op); return maakBolletjes(l, op).find((b) => b.taak === taak)!; };

afterEach(() => vi.unstubAllEnvs());

describe('het logboek boven de duizend regels', () => {
    it('een taak die vijf dagen geleden voor het laatst liep, is "gemist" en niet "nooit gelopen"', async () => {
        const b = await bol([eersteRegel, ...bel, run('mail-ophalen', dagen(5))], 'mail-ophalen');
        expect(b).toMatchObject({ kleur: 'rood', laatsteRun: dagen(5), reden: expect.stringContaining('gemist') });
    });
    it('een maandtaak die op de eerste liep, is op de dertigste nog gewoon groen', async () => {
        expect(await bol([eersteRegel, ...bel, run('ritten-vergeten', '2026-12-01T05:00:04Z')], 'ritten-vergeten')).toMatchObject({ kleur: 'groen', laatsteRun: '2026-12-01T05:00:04Z' });
    });
    it('mislukt hij al weken, dan staat de laatste gelukte keer er toch bij', async () => {
        const b = await bol([eersteRegel, ...Array.from({ length: 20 }, (_, i) => run('mail-ophalen', dagen(i), false)), run('mail-ophalen', dagen(25))], 'mail-ophalen');
        expect(b).toMatchObject({ kleur: 'rood', laatsteGelukt: dagen(25) });
    });
    it('de AI-kosten en de noodrem tellen ook wat na de duizendste aanroep komt', async () => {
        const ai = Array.from({ length: 2500 }, (_, i) => ({ id: String(i).padStart(5, '0'), ketting: 'proef', created_at: '2026-12-30T08:00:00Z', cost_eur_cents: 1, metadata: { kosten_eur: 0.005 }, organization_id: 'o' }));
        expect((await leesKosten(nepDatabase({ ai_usage: ai }).svc, nu)).vandaagEur).toBeCloseTo(12.5);
        expect(12.5).toBeGreaterThan(NOODREM_EUR);
        await expect(controleerNoodrem(nepDatabase({ ai_usage: ai, onderhoud_meldingen: [] }).svc, 'proef', nu)).rejects.toBeInstanceOf(NoodremFout);
    });
});

describe('de ochtendlijst heeft twee kloktijden', () => {
    const lijst = alleTaken().find((t) => t.taak === 'kantoor-lijst')!;
    const over = { uitslag: { ok: true, overgeslagen: 'niet 07:00 in Amsterdam' } };
    it('de overgeslagen aanroep telt niet als gelukt', async () => {
        const runs = [eersteRegel, ...[0, 1, 2].map((n) => run('kantoor-lijst', dagen(n, '05:00:02'), true, over)), run('kantoor-lijst', dagen(3, '06:00:02'))];
        expect(await bol(runs, 'kantoor-lijst')).toMatchObject({ kleur: 'rood', laatsteGelukt: dagen(3, '06:00:02') });
        expect(await bol([...runs, run('kantoor-lijst', dagen(0, '06:00:02'))], 'kantoor-lijst')).toMatchObject({ kleur: 'groen' });
    });
    it('in de zomer telt alleen het vroege moment, in de winter alleen het late', () => {
        const op = (gestart: string, om: string) => bolletje(lijst, [{ taak: 'kantoor-lijst', gestart, gelukt: true, melding: null }], new Date(om), new Date('2026-01-01T00:00:00Z')).kleur;
        expect(op('2026-07-10T05:00:02Z', '2026-07-10T09:00:00Z')).toBe('groen');
        expect(op('2026-12-29T06:00:02Z', '2026-12-30T05:40:00Z')).toBe('groen');
        expect(op('2026-12-29T06:00:02Z', '2026-12-30T06:40:00Z')).toBe('oranje');
    });
});

describe('een taak die nog nooit liep', () => {
    const gebouwd = '2026-12-30T08:00:00Z';
    it('blijft rood na een nieuwe versie als het onderhoud hem al kende', async () => {
        vi.stubEnv('BA_GEBOUWD_OP', gebouwd);
        const kende = run('onderhoud', '2026-12-20T05:40:00Z', true, { uitslag: { taken: ['prijzen-lezen'] } });
        expect((await bol([eersteRegel, kende], 'prijzen-lezen')).kleur).toBe('rood');
        const l = await leesLogboek(nepDatabase({ cron_runs: [eersteRegel], onderhoud_meldingen: [{ id: 'm', sleutel: 'fout:prijzen-lezen:nooit', created_at: '2026-12-22T05:40:00Z' }] }).svc, nu);
        expect(maakBolletjes(l, nu).find((b) => b.taak === 'prijzen-lezen')!.kleur).toBe('rood');
    });
    it('is grijs als hij echt nieuw is', async () => {
        vi.stubEnv('BA_GEBOUWD_OP', gebouwd);
        expect((await bol([eersteRegel], 'prijzen-lezen')).kleur).toBe('grijs');
    });
    it('de ronde schrijft op welke taken er zijn, een testversie niet', async () => {
        const db = () => nepDatabase({ cron_runs: [eersteRegel], onderhoud_meldingen: [], ai_usage: [] }).svc;
        expect((await draaiOnderhoud(db(), nu, null)).taken).toContain('prijzen-lezen');
        vi.stubEnv('VERCEL_ENV', 'preview');
        expect((await draaiOnderhoud(db(), nu, null)).taken).toBeUndefined();
    });
});

const melding = (id: string, taak: string, created_at: string, meer: object = {}) => ({ id, soort: 'fout', sleutel: `fout:${taak}:${created_at}`, taak, kleur: 'rood', status: 'nieuw', uitleg: { oorzaak: 'x' }, door_tot_eur: null, issue_url: null, created_at, ...meer });

describe('een storing die over is', () => {
    const tabellen = () => ({
        cron_runs: [eersteRegel, run('mail-ophalen', dagen(0)), run('facturen-kistje', dagen(0, '05:10:03'), false), run('facturen-kistje', dagen(4, '05:10:03')), run('kantoor-lijst', dagen(0, '06:00:02')),
            run('koppelingwachter', dagen(0, '05:20:00'), true, { uitslag: { koppelingen: [{ naam: 'Proefbank', wie: null, kleur: 'groen', zin: 'Werkt.' }, { naam: 'Proefmail', wie: 'een', kleur: 'rood', zin: 'Verlopen.' }] } })],
        onderhoud_meldingen: [
            melding('over', 'mail-ophalen', dagen(3, '05:40:00')),
            melding('over-zomer', 'kantoor-lijst?klok=zomer', dagen(3, '05:41:00'), { status: 'bekeken' }),
            melding('nog-stuk', 'facturen-kistje', dagen(2, '05:40:00')),
            melding('bank', 'Proefbank', dagen(1, '05:40:00'), { soort: 'koppeling', sleutel: `koppeling:Proefbank::${dagen(1).slice(0, 10)}` }),
            melding('mail', 'Proefmail', dagen(1, '05:40:00'), { soort: 'koppeling', sleutel: `koppeling:Proefmail:een:${dagen(1).slice(0, 10)}` }),
            melding('kosten', 'proef', dagen(1, '05:40:00'), { soort: 'kosten', sleutel: 'kosten:proef:x' }),
        ],
        ai_usage: [],
    });
    it('staat niet meer open in beeld; wat nog stuk is wel', async () => {
        const { svc } = nepDatabase(tabellen());
        const m = await leesMeldingen(svc, herstelUit(await leesLogboek(svc, nu), await leesKoppelingen(svc)));
        expect(m!.map((x) => x.id).sort()).toEqual(['kosten', 'mail', 'nog-stuk']);
    });
    it('gaat bij de ochtendronde op opgelost', async () => {
        const t = tabellen(), { svc } = nepDatabase(t);
        expect((await draaiOnderhoud(svc, nu, null)).meldingenOpgelost).toBe(3);
        const stand = Object.fromEntries(t.onderhoud_meldingen.map((m) => [m.id, m.status]));
        expect(stand).toMatchObject({ over: 'opgelost', 'over-zomer': 'opgelost', bank: 'opgelost', 'nog-stuk': 'nieuw', mail: 'nieuw', kosten: 'nieuw' });
    });
});

describe('niet te lezen is niet hetzelfde als niets', () => {
    it('meldingen, kosten en koppelingen zeggen het', async () => {
        const l = await leesLogboek(nepDatabase({ cron_runs: [eersteRegel, ...bel.slice(0, 3)] }).svc, nu);
        const stuk = nepDatabase({}, { fout: ['onderhoud_meldingen', 'cron_runs', 'ai_usage'] }).svc;
        expect(await leesMeldingen(stuk, herstelUit(l, { koppelingen: [], op: null, gelezen: false }))).toBeNull();
        expect((await leesKoppelingen(stuk)).gelezen).toBe(false);
        expect((await leesKosten(stuk, nu)).gelezen).toBe(false);
        await expect(leesLogboek(stuk, nu)).rejects.toThrow('Logboek lezen');
    });
    it('de samenvatting geeft dan geen nul', async () => {
        const lopen = alleTaken().filter((t) => t.bron === 'cron_runs').map((t) => run(t.taak, nu.toISOString()));
        const { svc } = nepDatabase({ cron_runs: lopen }, { fout: ['onderhoud_meldingen', 'ai_usage', 'rpc'] });
        expect(await onderhoudSamenvatting(svc, nu)).toMatchObject({ kostenVandaagEur: null, noodrem: null, meldingenOpen: null, mist: ['de kosten', 'de meldingen', 'het logboek van de database'] });
    });
    it('een ronde die iets niet kon lezen, is niet gelukt', async () => {
        const { svc } = nepDatabase({ cron_runs: [eersteRegel], onderhoud_meldingen: [] }, { fout: ['ai_usage'] });
        expect(await draaiOnderhoud(svc, nu, null)).toMatchObject({ ok: false, fouten: [expect.stringContaining('kosten')] });
    });
    it('taken van de database verdwijnen niet stil als hun logboek niet te lezen is', async () => {
        const l = await leesLogboek(nepDatabase({ cron_runs: [eersteRegel] }, { fout: ['rpc'] }).svc, nu);
        expect(maakBolletjes(l, nu).find((b) => b.taak === 'logboek_opruimen')).toMatchObject({ kleur: 'oranje', reden: expect.stringContaining('niet te lezen') });
    });
});
