import { describe, expect, it } from 'vitest';
import { nepSupabase } from '../nepSupabase.test-helper';
import { kapotteKoppelingen, laadBronnen } from './bronnen';
import { bouwStand } from './stand';

const NU = new Date('2026-12-22T19:00:00Z');
const TOEN = '2026-12-20T18:00:00Z';
const TEST = 'Elings · TEST kantoor — factuur Elings (niet echt)';
const keten = (id: string, o = {}) => ({ id, organization_id: 'org', soort: 'drank', titel: `Factuur ${id}`, status: 'wacht_op_jou', modus: 'schaduw', plan: {}, created_at: TOEN, updated_at: TOEN, ...o });
const bon = (id: string, keten_id: string, onderwerp: string) => ({ id, organization_id: 'org', keten_id, taak_id: null, kamer: 'ontvangst', wie: 'manager', onderwerp, status: 'wacht_op_jou', kosten_cents: null, fout: null, created_at: TOEN, updated_at: TOEN });
const invoer = (o = {}) => ({ organization_id: 'org', status: 'concept', ketting_id: null, dossier_id: null, ...o });

async function kamer(tabellen: Record<string, Record<string, unknown>[]>, drank = 'schaduw', slug = 'ontvangst') {
    const { client } = nepSupabase({ kantoor_kettingsoorten: [{ soort: 'drank', modus: drank }, { soort: 'levering', modus: 'schaduw' }], ...tabellen });
    const b = await laadBronnen(client, 'org', NU);
    return { b, k: bouwStand(b).kamers.find((x) => x.slug === slug)! };
}

/** Dezelfde nepdatabase, maar één tabel geeft een fout. */
function kapot(client: Awaited<Parameters<typeof laadBronnen>[0]>, tabel: string) {
    const stuk: unknown = new Proxy({}, { get: (_, naam) => (naam === 'then' ? (f: (r: unknown) => void) => f({ data: null, count: null, error: { message: 'stuk' } }) : () => stuk) });
    return new Proxy(client, { get: (c, naam) => (naam === 'from' ? (t: string) => (t === tabel ? stuk : c.from(t)) : Reflect.get(c, naam)) });
}

describe('een bron die niet leest', () => {
    const { client } = nepSupabase({ kantoor_kettingsoorten: [{ soort: 'drank', modus: 'schaduw' }] });
    it('alles gelezen: er ontbreekt niets', async () => expect((await laadBronnen(client, 'org', NU)).mist).toEqual([]));
    it.each([['kantoor_ketens', 'vragen'], ['kantoor_keuzes', 'vragen'], ['kantoor_ketens', 'facturen'], ['voorraad_invoer', 'leveringen'], ['kantoor_kettingsoorten', 'vragen'], ['kantoor_opdrachten', 'het werk van het team'], ['cron_runs', 'de vaste taken'], ['cron_runs', 'de koppelingen'], ['kantoor_concepten', 'de voorstellen'], ['product_paspoort', 'de paspoorten'], ['studio_fotos', 'de foto’s']])('%s stuk: het scherm hoort dat %s ontbreken', async (tabel, wat) => {
        const b = await laadBronnen(kapot(client, tabel), 'org', NU);
        expect(b.mist).toContain(wat);
        expect(bouwStand(b).mist).toEqual(b.mist);
    });
    it('kosten niet te lezen: geen bedrag, ook geen nul', async () => {
        expect(bouwStand(await laadBronnen(kapot(client, 'ai_usage'), 'org', NU)).kelder.vandaagEur).toBeNull();
        expect(bouwStand(await laadBronnen(client, 'org', NU)).kelder.vandaagEur).toBe(0);
    });
});

describe('kapotte koppelingen', () => {
    const wacht = (...koppelingen: object[]) => [{ taak: 'koppelingwachter', gelukt: true, gestart_at: '2026-12-22T05:00:00Z', uitslag: { koppelingen } }];
    const k = (naam: string, kleur: string, wie?: string) => ({ naam, kleur, zin: 'x', ...(wie ? { wie } : {}) });
    const lees = async (cron_runs: Record<string, unknown>[], extra: Record<string, Record<string, unknown>[]> = {}) => kapotteKoppelingen(nepSupabase({ cron_runs, ...extra }).client, 'org');
    it('alleen rood telt; oranje en grijs niet', async () => {
        expect(await lees(wacht(k('Gemini', 'rood'), k('Elings', 'oranje'), k('Metricool', 'grijs')))).toEqual(['Gemini']);
        expect(await lees([])).toEqual([]);
    });
    it('de kassa en de Gmail van een ander bedrijf tellen hier niet mee', async () => {
        const rood = wacht(k('myPOS', 'rood'), k('Gmail', 'rood', 'ander@voorbeeld.test'));
        const van = (organization_id: string) => ({ toonbank_pinbetalingen: [{ id: 'p', organization_id }], google_koppelingen: [{ email: 'ander@voorbeeld.test', organization_id }] });
        expect(await lees(rood, van('ander'))).toEqual([]);
        expect(await lees(rood, van('org'))).toEqual(['myPOS', 'Gmail']);
    });
    it('van uitslag tot het gebouw: Onderhoud staat rood', async () => {
        const { k: kamerOnderhoud } = await kamer({ cron_runs: wacht(k('Gemini', 'rood')) }, 'schaduw', 'onderhoud');
        expect(kamerOnderhoud).toMatchObject({ lampje: 'vast' });
        expect(kamerOnderhoud.storing).toContain('Gemini werkt niet');
    });
});

describe('facturen die blijven wachten', () => {
    const f = (id: string, created_at: string, dossier: object) => ({ kantoor_ketens: [keten(id, { soort: 'levering', bron_type: 'kantoor_post', created_at, plan: { dossier_id: `d${id}` } })], kantoor_dossiers: [{ id: `d${id}`, organization_id: 'org', soort: 'factuur', status: 'bezig', vraag: null, leverancier_id: null, hoort_bij: null, ...dossier }], leveranciers: [], settings: [] });
    it('een vraag van twee maanden oud staat er nog; een oude zonder vraag niet', async () => {
        const oud = '2026-10-20T10:00:00Z';
        const wacht = await kamer(f('o', oud, { vraag: 'leverancier' }), 'schaduw', 'secretariaat');
        expect(bouwStand(wacht.b).taken.map((t) => t.kamer)).toContain('secretariaat');
        expect((await kamer(f('o', oud, {}), 'schaduw', 'secretariaat')).b.facturen).toEqual([]);
    });
});

describe('wat het hotel ophaalt', () => {
    it('schaduw is proef; echt is alleen echt als de schakelaar én de ketting dat zijn', async () => {
        expect((await kamer({ kantoor_ketens: [keten('a')] })).k.lampje).toBe('proef');
        expect((await kamer({ kantoor_ketens: [keten('a', { modus: 'echt' })] })).k.lampje).toBe('proef');
        expect((await kamer({ kantoor_ketens: [keten('a', { modus: 'echt' })] }, 'echt')).k.lampje).toBe('wacht_op_jou');
    });
    it('een teruggedraaide telling telt niet meer mee: de factuur is dan niet geboekt', async () => {
        const lezing = { herkomst: 'ai', verdacht: [], nietGevonden: [], regels: [], kop: { factuurnummer: 'VF-1', datum: null, btwCents: [] } };
        const ontvangst = async (status: string) => (await kamer({
            kantoor_ketens: [keten('f', { soort: 'levering', status: 'schaduw', bron_type: 'kantoor_post', plan: { stap: 'geplaatst', dossier_id: 'd', lezing } })],
            kantoor_dossiers: [{ id: 'd', organization_id: 'org', status: 'open', soort: 'factuur', vraag: null, leverancier_id: 7, hoort_bij: null }],
            leveranciers: [{ id: 7, naam: 'Test', organization_id: 'org' }], voorraad_invoer: [invoer({ ketting_id: 'f', dossier_id: 'd', status })],
        })).b.facturen!.filter((o) => o.kamer === 'ontvangst').map((o) => o.status);
        expect([await ontvangst('geboekt'), await ontvangst('concept'), await ontvangst('verworpen')]).toEqual([['klaar'], ['wacht_op_jou'], []]);
    });
    it('een vraag die al weken wacht blijft staan; wat al klaar is van toen niet', async () => {
        const oud = { created_at: '2026-10-01T05:00:00Z', updated_at: '2026-10-01T05:00:00Z', modus: 'echt' };
        const t = await kamer({ kantoor_ketens: [keten('a', oud), keten('b', { ...oud, status: 'klaar' })] }, 'echt');
        expect([t.b.ketens.map((k) => k.id), t.k.lampje]).toEqual([['a'], 'wacht_op_jou']);
    });
    it('een uitpaklijst van proefwerk wacht niet op jou, een echte wel', async () => {
        const proef = await kamer({ kantoor_ketens: [keten('a')], voorraad_invoer: [invoer({ ketting_id: 'a' })] });
        expect([proef.b.teUitpakken, proef.k.lampje]).toEqual([0, 'proef']);
        const echt = await kamer({ kantoor_ketens: [keten('a', { modus: 'echt' })], voorraad_invoer: [invoer({ ketting_id: 'a' })] }, 'echt');
        expect([echt.b.teUitpakken, echt.k.lampje]).toEqual([1, 'wacht_op_jou']);
    });
    it('een telling van een gelezen factuur moet jij doen, ook in schaduw; gewone invoer telt niet mee', async () => {
        const t = await kamer({ kantoor_ketens: [keten('f', { soort: 'levering', status: 'schaduw' })], voorraad_invoer: [invoer({ ketting_id: 'f', dossier_id: 'd' }), invoer()] });
        expect([t.b.teUitpakken, t.k.lampje]).toEqual([1, 'wacht_op_jou']);
    });
    it('is alles geteld, dan valt er niets meer uit te pakken; op echt wacht het boeken nog', async () => {
        const met = async (modus: string, afgetikt_at: string | null) => {
            const t = await kamer({
                kantoor_kettingsoorten: [{ soort: 'levering', modus }], leveranciers: [{ id: 7, naam: 'Test', organization_id: 'org' }],
                kantoor_ketens: [keten('f', { soort: 'levering', status: 'schaduw', bron_type: 'kantoor_post', plan: { stap: 'geplaatst', dossier_id: 'd', lezing: { herkomst: 'ai', verdacht: [], nietGevonden: [], regels: [], kop: { factuurnummer: 'VF-1', datum: null, btwCents: [] } } } })],
                kantoor_dossiers: [{ id: 'd', organization_id: 'org', status: 'open', soort: 'factuur', vraag: null, leverancier_id: 7, hoort_bij: null }],
                voorraad_invoer: [invoer({ ketting_id: 'f', dossier_id: 'd', voorraad_invoer_regels: [{ afgetikt_at, overslaan: false }, { afgetikt_at: null, overslaan: true }] })],
            });
            return [t.b.teUitpakken, t.b.facturen!.find((o) => o.kamer === 'ontvangst')!.status];
        };
        expect([await met('echt', null), await met('echt', 'nu'), await met('schaduw', 'nu')]).toEqual([[1, 'wacht_op_jou'], [0, 'wacht_op_jou'], [0, 'klaar']]);
    });
    it('een open vraag over het schap wacht op jou; een andere taak van de levering of een ja niet', async () => {
        const met = async (taak_id: string, taakstatus: string) => (await kamer({
            leveranciers: [{ id: 7, naam: 'Test', organization_id: 'org' }], kantoor_dossiers: [{ id: 'd', organization_id: 'org', status: 'open', soort: 'factuur', vraag: null, leverancier_id: 7, hoort_bij: null }],
            kantoor_ketens: [keten('f', { soort: 'levering', status: 'schaduw', bron_type: 'kantoor_post', plan: { stap: 'geplaatst', dossier_id: 'd', lezing: { herkomst: 'ai', verdacht: [], nietGevonden: [], regels: [], kop: { factuurnummer: 'VF-1', datum: null, btwCents: [] } } } })],
            voorraad_invoer: [invoer({ ketting_id: 'f', dossier_id: 'd', status: 'geboekt' })], kantoor_opdrachten: [{ id: 't', organization_id: 'org', dossier_id: 'd', taak_id, taakstatus, created_at: TOEN }],
        })).b.facturen!.filter((o) => o.kamer === 'ontvangst').map((o) => o.status);
        expect([await met('SCHAP-01', 'akkoord_nodig'), await met('SCHAP-01', 'bevestigd'), await met('TEL-01', 'akkoord_nodig'), await met('VERSCHIL-01', 'akkoord_nodig')]).toEqual([['wacht_op_jou'], ['klaar'], ['klaar'], ['klaar']]);
    });
    it('bleef er na zijn ja iets liggen, dan wacht dat op hem; niet als het op gewicht gaat, oud is of al gesloten is', async () => {
        const taak = (n: number, taakstatus: string, mist: string[] | null, o: object = {}) => ({ id: `t${n}`, organization_id: 'org', dossier_id: 'd', taak_id: 'SCHAP-01', object: `schap#${n}`, versie: 1, taakstatus, created_at: TOEN, updated_at: new Date().toISOString(), bewijs: mist && { uitgevoerd: { overgeslagen: [{ regel: 1, mist }] } }, ...o });
        const met = async (...taken: object[]) => (await kamer({
            leveranciers: [{ id: 7, naam: 'Test', organization_id: 'org' }], kantoor_dossiers: [{ id: 'd', organization_id: 'org', status: 'open', soort: 'factuur', vraag: null, leverancier_id: 7, hoort_bij: null }],
            kantoor_ketens: [keten('f', { soort: 'levering', status: 'schaduw', bron_type: 'kantoor_post', plan: { stap: 'geplaatst', dossier_id: 'd', lezing: { herkomst: 'ai', verdacht: [], nietGevonden: [], regels: [], kop: { factuurnummer: 'VF-1', datum: null, btwCents: [] } } } })],
            voorraad_invoer: [invoer({ ketting_id: 'f', dossier_id: 'd', status: 'geboekt' })], kantoor_opdrachten: taken,
        } as never)).b.facturen!.find((o) => o.kamer === 'ontvangst')!.status;
        expect(await met(taak(1, 'bevestigd', ['prijs']))).toBe('wacht_op_jou');
        expect(await met(taak(1, 'bevestigd', ['gewicht']))).toBe('klaar');
        expect(await met(taak(1, 'bevestigd', ['prijs'], { updated_at: '2020-01-01T00:00:00Z' }))).toBe('klaar');
        expect(await met(taak(2, 'verouderd', null), taak(1, 'bevestigd', ['prijs']))).toBe('klaar');
        expect(await met(taak(10, 'bevestigd', ['prijs']), taak(9, 'bevestigd', []))).toBe('wacht_op_jou');
    });
    it('de testfactuur staat nergens, ook niet als werkbon', async () => {
        const t = await kamer({ kantoor_ketens: [keten('t', { titel: TEST })], kantoor_opdrachten: [bon('b', 't', TEST)] });
        expect([t.b.ketens, t.b.opdrachten, t.k.bord]).toEqual([[], [], []]);
        const gewoon = await kamer({ kantoor_ketens: [keten('a')], kantoor_opdrachten: [bon('b', 'a', 'Factuur a')] });
        expect(gewoon.k).toMatchObject({ lampje: 'proef', bord: [{ onderwerp: 'Factuur a' }] });
    });
});
