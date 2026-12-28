import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nepSupabase } from './nepSupabase.test-helper';
import { draaiReceptie } from './receptie';
import { draaiDrankketen } from './drankketenServer';
import { kies, laadLeeg, maakOchtendlijsten } from './ochtendlijst';
import { magPushen, stuurOpenMeldingen } from './pusher';

const UNIEK = {
    kantoor_ketens: [['soort', 'bron_type', 'bron_id']],
    kantoor_lijsten: [['organization_id', 'datum']],
    kantoor_keuzes: [['organization_id', 'datum', 'keten_id'], ['organization_id', 'datum', 'positie']],
    kantoor_afzenders: [['organization_id', 'afzender']],
};

/* 20 december 2026, 07:00 in Amsterdam (wintertijd = 06:00 UTC). */
const ZEVEN_UUR = new Date('2026-12-20T06:00:00Z');

const elingsFactuur = {
    id: 'mail-elings', organization_id: 'org', van_naam: 'Elings Drankenhandel', van_email: 'facturen@elings.nl',
    onderwerp: 'TEST factuur 90001', stukje: '', map: 'facturen', heeft_bijlage: true, van_mij: false,
    created_at: '2026-12-20T05:30:00Z',
    factuur_uitlezing: { items_with_suggestions: [
        { naam: 'Tank 7 (Saison 8,5%) 35,5cl fles doos van 12 stuks', unit: 'stuks', prijs: 38.4, aantal: 1, totaal: 38.4, btw_pct: 21 },
        { naam: 'Statiegeld fles', unit: 'stuks', prijs: 0.1, aantal: 12, totaal: 1.2, btw_pct: 0 },
    ], bon_preview: { totaal_bedrag: 47.66 } },
};

/** Elings niet echt bellen in een test. */
const geenElings = { haal: async () => null };

function kantoor(extra: Record<string, Record<string, unknown>[]> = {}) {
    return nepSupabase({
        mail_berichten: [elingsFactuur],
        winkel_producten: [],
        kantoor_kettingsoorten: [{ soort: 'drank', modus: 'schaduw' }, { soort: 'twijfel', modus: 'schaduw' }],
        ...extra,
    }, UNIEK);
}

const stuurder = () => {
    const verstuurd: string[] = [];
    return { verstuurd, stuur: vi.fn(async (_a: unknown, p: string) => { verstuurd.push(p); return { statusCode: 201 }; }) };
};

describe('Klaar-test: een factuur van Elings start precies één ketting', () => {
    // De drankketen kijkt 60 dagen terug vanaf nu; zonder vaste klok valt de testmail daar ooit buiten.
    beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: ZEVEN_UUR }); });
    afterEach(() => { vi.useRealTimers(); });

    it('drankketen + receptie, twee keer gedraaid: één ketting, geen AI', async () => {
        const { client, db } = kantoor();
        const rechter = vi.fn();
        await draaiDrankketen(client, geenElings);
        await draaiDrankketen(client, geenElings);
        await draaiReceptie(client, rechter, { nu: ZEVEN_UUR });
        await draaiReceptie(client, rechter, { nu: ZEVEN_UUR });
        expect(db.kantoor_ketens).toHaveLength(1);
        expect(db.kantoor_ketens[0]).toMatchObject({ soort: 'drank', bron_id: 'mail-elings', modus: 'schaduw', status: 'wacht_op_jou' });
        expect(rechter).not.toHaveBeenCalled();
    });
    it('twee rondes tegelijk geven ook maar één ketting', async () => {
        const { client, db } = kantoor();
        await Promise.all([draaiDrankketen(client, geenElings), draaiDrankketen(client, geenElings), draaiDrankketen(client, geenElings)]);
        expect(db.kantoor_ketens).toHaveLength(1);
    });
});

describe('Receptie en Twijfelrechter', () => {
    const hanos = (id: string) => ({ id, organization_id: 'org', van_naam: 'Hanos', van_email: 'factuur@hanos.nl', onderwerp: `Factuur ${id}`, stukje: '', map: 'facturen', heeft_bijlage: true, van_mij: false, created_at: '2026-12-19T05:00:00Z' });

    it('vraagt per onbekende afzender één keer, en daarna nooit meer', async () => {
        const { client, db } = kantoor({ mail_berichten: [elingsFactuur, hanos('h1'), hanos('h2')] });
        const rechter = vi.fn(async (_o: string, mails: { id: string }[]) => ({
            costCents: 0, voorstellen: mails.map((m) => ({ mail_id: m.id, ketting: 'inkoopbon', zekerheid: 'hoog' as const, reden: 'Groothandel.' })),
        }));
        const u = await draaiReceptie(client, rechter, { nu: ZEVEN_UUR });
        expect(u).toMatchObject({ twijfel: 2, voorgesteld: 1, herkend: { drank: 1 } });
        expect(rechter).toHaveBeenCalledTimes(1);
        expect(rechter.mock.calls[0][1]).toHaveLength(1);
        await draaiReceptie(client, rechter, { nu: ZEVEN_UUR });
        expect(rechter).toHaveBeenCalledTimes(2);           // h2 is nog niet voorgelegd
        expect(db.kantoor_ketens.filter((k) => k.soort === 'twijfel')).toHaveLength(2);
        await draaiReceptie(client, rechter, { nu: ZEVEN_UUR });
        expect(rechter).toHaveBeenCalledTimes(2);           // niets nieuws: geen aanroep
    });
    it('na jouw keuze kent de Poortwachter de afzender', async () => {
        const { client, db } = kantoor({
            mail_berichten: [hanos('h1')],
            kantoor_kettingsoorten: [{ soort: 'twijfel', modus: 'echt' }],
        });
        const rechter = vi.fn(async (_o: string, mails: { id: string }[]) => ({
            costCents: 0, voorstellen: mails.map((m) => ({ mail_id: m.id, ketting: 'inkoopbon', zekerheid: 'hoog' as const, reden: '' })),
        }));
        await draaiReceptie(client, rechter, { nu: ZEVEN_UUR });
        await maakOchtendlijsten(client, null, ZEVEN_UUR);
        const keuze = db.kantoor_keuzes[0];
        expect(await kies(client, 'org', keuze.id as string, 'A')).toEqual({ ok: true, ketting: 'klaar' });
        expect(db.kantoor_afzenders).toEqual([expect.objectContaining({ afzender: '@hanos.nl', ketting: 'inkoopbon' })]);
        db.mail_berichten.push(hanos('h3'));
        await draaiReceptie(client, rechter, { nu: ZEVEN_UUR });
        expect(rechter).toHaveBeenCalledTimes(1);
    });
});

const LEDEN = [['eigenaar', 'Admin', 'active'], ['teller', 'Medewerker', 'active'], ['weg', 'Admin', 'inactive']].map(([user_id, role, status]) => ({ organization_id: 'org', user_id, role, status }));
const AAN = [{ soort: 'drank', modus: 'echt' }];

describe('Ochtendlijst en Pusher', () => {
    const wachtend = (id: string, p: Record<string, unknown> = {}) => ({
        id, organization_id: 'org', soort: 'drank', bron_type: 'test', bron_id: id, titel: id, status: 'wacht_op_jou', modus: 'echt',
        akkoord_niveau: 1, plan: { leverancier: 'Elings', nieuw: 1, bekend: 0 }, created_at: `2026-12-1${id.slice(-1)}T05:00:00Z`, gepusht_at: null, ...p,
    });

    it('om 07:00 drie keuzes en één melding; twee keer draaien verandert niets', async () => {
        const { client, db } = nepSupabase({
            kantoor_kettingsoorten: AAN,
            kantoor_ketens: [wachtend('k1'), wachtend('k2'), wachtend('k3'), wachtend('k4'), wachtend('k5', { modus: 'schaduw' })],
            organization_members: LEDEN,
            kantoor_push_abonnementen: [{ id: 'p1', organization_id: 'org', user_id: 'eigenaar', endpoint: 'https://push.example/1', p256dh: 'x', auth: 'y' }],
        }, UNIEK);
        const { stuur, verstuurd } = stuurder();
        const a = await maakOchtendlijsten(client, stuur, ZEVEN_UUR);
        const b = await maakOchtendlijsten(client, stuur, ZEVEN_UUR);
        expect(a).toMatchObject({ lijsten: 1, keuzes: 3, doorgeschoven: 1, gepusht: 1 });
        expect(b).toMatchObject({ lijsten: 0, al_gemaakt: 1, gepusht: 0 });
        expect(db.kantoor_keuzes).toHaveLength(3);
        expect(verstuurd).toHaveLength(1);
        expect(JSON.parse(verstuurd[0])).toMatchObject({ title: 'Vandaag 3 keuzes voor jou', data: { url: '/kantoor/vandaag' } });
    });
    it('C schuift door: morgen staat hij er weer', async () => {
        const { client, db } = nepSupabase({
            kantoor_kettingsoorten: AAN,
            kantoor_ketens: [wachtend('k1')] }, UNIEK);
        await maakOchtendlijsten(client, null, ZEVEN_UUR);
        await kies(client, 'org', db.kantoor_keuzes[0].id as string, 'C');
        await maakOchtendlijsten(client, null, new Date('2026-12-21T06:00:00Z'));
        expect(db.kantoor_keuzes.map((k) => [k.datum, k.keten_id])).toEqual([['2026-12-20', 'k1'], ['2026-12-21', 'k1']]);
    });
    it('geen melding voor schaduw, wel voor niveau 2 (één keer), nooit \'s nachts', async () => {
        const { client } = nepSupabase({
            kantoor_kettingsoorten: AAN,
            kantoor_ketens: [wachtend('k1', { akkoord_niveau: 2 }), wachtend('k2', { akkoord_niveau: 2, modus: 'schaduw' }), wachtend('k3')],
            organization_members: LEDEN,
            kantoor_push_abonnementen: [{ id: 'p1', organization_id: 'org', user_id: 'eigenaar', endpoint: 'https://push.example/1', p256dh: 'x', auth: 'y' }],
        }, UNIEK);
        const { stuur, verstuurd } = stuurder();
        expect(await stuurOpenMeldingen(client, stuur, new Date('2026-12-20T23:00:00Z'))).toMatchObject({ rust: true, verstuurd: 0 });
        expect(await stuurOpenMeldingen(client, stuur, new Date('2026-12-20T10:00:00Z'))).toMatchObject({ kettingen: 1, verstuurd: 1 });
        expect(await stuurOpenMeldingen(client, stuur, new Date('2026-12-20T11:00:00Z'))).toMatchObject({ kettingen: 0 });
        expect(verstuurd).toHaveLength(1);
    });
    it('verlopen telefoon wordt opgeruimd', async () => {
        const { client, db } = nepSupabase({
            kantoor_kettingsoorten: AAN,
            kantoor_ketens: [wachtend('k1')],
            organization_members: LEDEN,
            kantoor_push_abonnementen: [{ id: 'p1', organization_id: 'org', user_id: 'eigenaar', endpoint: 'https://push.example/1', p256dh: 'x', auth: 'y' }],
        }, UNIEK);
        const stuur = vi.fn(async () => { throw Object.assign(new Error('gone'), { statusCode: 410 }); });
        await maakOchtendlijsten(client, stuur, ZEVEN_UUR);
        expect(db.kantoor_push_abonnementen).toHaveLength(0);
    });
    it('herinnering: melding ook als alles op proef staat, alleen naar wie de mail kreeg', async () => {
        const telefoon = (id: string, user_id: string) => ({ id, organization_id: 'org', user_id, endpoint: `https://push.example/${id}`, p256dh: 'x', auth: 'y' });
        const mail = { organization_id: 'org', van_naam: 'Proefhandel', van_email: 'admin@proefhandel.test', stukje: '', ontvangen_at: '2026-12-18T09:00:00Z', heeft_bijlage: true, factuur_bedrag_cents: null, van_mij: false, status: 'open', map: 'facturen' };
        const { client, db } = nepSupabase({
            kantoor_kettingsoorten: [{ soort: 'drank', modus: 'schaduw' }], kantoor_ketens: [],
            organization_members: LEDEN,
            kantoor_push_abonnementen: [telefoon('p1', 'eigenaar'), telefoon('p2', 'teller'), telefoon('p3', 'weg')],
            mail_berichten: [{ ...mail, id: 'm1', user_id: 'eigenaar', onderwerp: 'Betalingsherinnering 901' }, { ...mail, id: 'm2', user_id: 'eigenaar', onderwerp: 'Aanmaning 900', status: 'afgehandeld' }],
        }, UNIEK);
        const naar: string[] = [];
        const stuur = vi.fn(async (a: { id: string }, p: string) => { naar.push(`${a.id} ${JSON.parse(p).title}`); return { statusCode: 201 }; });
        expect(await maakOchtendlijsten(client, stuur, ZEVEN_UUR)).toMatchObject({ lijsten: 1, keuzes: 0, gepusht: 1 });
        await maakOchtendlijsten(client, stuur, ZEVEN_UUR);
        expect(naar).toEqual(['p1 Er ligt een betalingsherinnering']);
        expect(db.kantoor_lijsten).toHaveLength(1);
    });
    it('van melding tot keuze: één nee sluit alle vragen over die afzender en boekt of verstuurt niets', async () => {
        const vraag = (id: string, van: string, map = 'facturen') => ({ ...wachtend(id), soort: 'twijfel', plan: { van_email: van, van_naam: 'Geheim', onderwerp: 'Offerte € 12,00', map, voorstel: 'geen' } });
        const { client, db } = nepSupabase({
            kantoor_kettingsoorten: [{ soort: 'twijfel', modus: 'echt' }, { soort: 'drank', modus: 'schaduw' }],
            kantoor_ketens: [vraag('k1', 'a@proefhandel.test'), vraag('k2', 'b@proefhandel.test'), vraag('k3', 'c@anders.test'), vraag('k4', 'd@proefhandel.test', 'aanvragen')],
            organization_members: LEDEN,
            kantoor_push_abonnementen: ['eigenaar', 'teller', 'weg'].map((user_id) => ({ id: user_id, organization_id: 'org', user_id, endpoint: `https://push.example/${user_id}`, p256dh: 'x', auth: 'y' })),
        }, UNIEK);
        const uit: { naar: string; tekst: string }[] = [];
        expect(await maakOchtendlijsten(client, async (a, tekst) => { uit.push({ naar: a.id, tekst }); return { statusCode: 201 }; }, ZEVEN_UUR)).toMatchObject({ gepusht: 1, mislukt: 0 });
        /* Eén melding, alleen naar de eigenaar, zonder naam, onderwerp of bedrag. */
        expect(uit.map((x) => x.naar)).toEqual(['eigenaar']);
        expect(JSON.parse(uit[0].tekst)).toMatchObject({ title: 'Vandaag 2 keuzes voor jou', data: { url: '/kantoor/vandaag' } });
        expect(uit[0].tekst).not.toMatch(/Geheim|Offerte|€/);

        expect(db.kantoor_keuzes.map((x) => x.keten_id)).toEqual(['k1', 'k3']);
        const eerste = db.kantoor_keuzes[0].id as string;
        const standen = () => db.kantoor_ketens.map((x) => x.status);
        await kies(client, 'org', eerste, 'B');
        /* k4 is een aanvraag van iemand anders bij dat bedrijf: die blijft liggen. */
        expect(standen()).toEqual(['afgewezen', 'afgewezen', 'wacht_op_jou', 'wacht_op_jou']);
        expect(db.kantoor_afzenders.map((x) => [x.afzender, x.ketting])).toEqual([['@proefhandel.test', 'negeren'], ['a@proefhandel.test', 'negeren']]);

        /* Toch later: alles wacht weer en de afzender is niet meer genegeerd. */
        await kies(client, 'org', eerste, 'C');
        expect(standen()).toEqual(['wacht_op_jou', 'wacht_op_jou', 'wacht_op_jou', 'wacht_op_jou']);
        expect(db.kantoor_afzenders).toEqual([]);
        expect(db.kantoor_ketens[1].plan).toEqual(vraag('k2', 'b@proefhandel.test').plan);

        /* En van nee naar ja: ook de vragen die met het nee meegingen, en één regel blijft over. */
        await kies(client, 'org', eerste, 'B');
        await kies(client, 'org', eerste, 'A');
        expect(standen()).toEqual(['klaar', 'klaar', 'wacht_op_jou', 'klaar']);
        expect(db.kantoor_afzenders.map((x) => [x.afzender, x.ketting])).toEqual([['@proefhandel.test', 'zelf']]);
        expect(Object.keys(db).sort()).toEqual(['kantoor_afzenders', 'kantoor_ketens', 'kantoor_kettingsoorten', 'kantoor_keuzes', 'kantoor_lijsten', 'kantoor_push_abonnementen', 'mail_berichten', 'organization_members']);
    });
    it('is de mail niet te lezen, dan is de ronde mislukt en zegt de melding dat', async () => {
        const { client } = nepSupabase({ kantoor_kettingsoorten: AAN, kantoor_ketens: [wachtend('k1')], organization_members: LEDEN,
            kantoor_push_abonnementen: [{ id: 'p1', organization_id: 'org', user_id: 'eigenaar', endpoint: 'https://push.example/1', p256dh: 'x', auth: 'y' }] }, UNIEK);
        const from = (client as { from: (t: string) => unknown }).from;
        const kapot = { from: (t: string) => { if (t === 'mail_berichten') throw new Error('mail stuk'); return from(t); } } as never;
        const { stuur, verstuurd } = stuurder();
        expect(await maakOchtendlijsten(kapot, stuur, ZEVEN_UUR)).toMatchObject({ mislukt: 1, fouten: ['mail stuk'], keuzes: 1 });
        expect(JSON.parse(verstuurd[0]).title).toBe('Je mail was niet te lezen');
    });
    it('waarom leeg: proef, geen ronde, een kapotte ronde, of net aangezet', async () => {
        const stand = (modus: string, runs: Record<string, unknown>[], echt_sinds: string | null = null) => nepSupabase({ kantoor_kettingsoorten: [{ soort: 'twijfel', modus, echt_sinds }], cron_runs: runs }).client;
        const run = (taak: string, gelukt = true, uitslag: object | null = null) => ({ taak, gestart_at: '2026-12-20T04:50:00.000Z', gelukt, uitslag });
        const goed = [run('mail-ophalen'), run('kantoor-receptie')];
        const zin = async (sb: never, gemaakt = true) => (await laadLeeg(sb, [], gemaakt, ZEVEN_UUR)).zin;
        expect(await zin(stand('schaduw', goed))).toContain('op proef');
        expect(await zin(stand('echt', []))).toContain('niet gebeurd');
        expect(await zin(stand('echt', [run('mail-ophalen', false), run('kantoor-receptie')]))).toContain('ophalen van je mail gaf vannacht een fout');
        /* Alleen de oude facturen haperden: de nieuwe mail is er gewoon. */
        expect(await zin(stand('echt', [run('mail-ophalen', false, { mislukt: 0, error: 'Nieuwe mail is binnen.' }), run('kantoor-receptie')]))).toContain('geen mail');
        expect(await zin(stand('echt', [run('mail-ophalen', false, { mislukt: 1 }), run('kantoor-receptie')]))).toContain('ophalen van je mail gaf vannacht een fout');
        expect(await zin(stand('echt', [run('mail-ophalen'), run('kantoor-receptie', false)]))).toContain('nakijken van je mail gaf vannacht een fout');
        expect(await zin(stand('echt', goed, '2026-12-20'))).toContain('sinds vandaag aan');
        expect(await laadLeeg(stand('echt', goed), [], true, ZEVEN_UUR)).toMatchObject({ aan: true, zin: expect.stringContaining('geen mail') });
        /* Geen vragen en geen telefoon: er is geen lijst, maar de ronde van 07:00 was er wel. De overgeslagen klok telt niet. */
        expect(await zin(stand('echt', [...goed, run('kantoor-lijst', true, { overgeslagen: 'niet 07:00' })]), false)).toContain('na 07:00');
        expect(await zin(stand('echt', [...goed, run('kantoor-lijst')]), false)).toContain('geen mail');
        expect(await zin(stand('echt', [...goed, run('kantoor-lijst', false)]), false)).toContain('maken van het lijstje gaf een fout');
    });
    it('rusttijden', () => {
        expect(magPushen(new Date('2026-12-20T05:59:00Z'))).toBe(false); // 06:59
        expect(magPushen(new Date('2026-12-20T06:00:00Z'))).toBe(true);  // 07:00
        expect(magPushen(new Date('2026-12-20T20:00:00Z'))).toBe(false); // 21:00
        expect(magPushen(new Date('2026-07-01T05:00:00Z'))).toBe(true);  // zomer 07:00
    });
});
