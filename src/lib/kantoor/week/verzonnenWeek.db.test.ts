/**
 * Een verzonnen week van begin tot eind, tegen een echte database: drie bestellingen, twee opdrachten, een levering met en een zonder levertijd,
 * een gerecht met en een zonder stappen. Alles staat in een eigen, tijdelijk bedrijf dat na afloop weer weg is.
 *
 *   TESTDB_ENV=tools/testdb/.api/ba.env npx vitest run src/lib/kantoor/week/verzonnenWeek.db.test.ts
 *
 * Zonder TESTDB_ENV, of met een adres dat niet op deze computer staat, slaat hij zichzelf over.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { laadVoorbereiding, VERSTUURD_KOLOMMEN } from '@/lib/planning/voorbereiding';
import { bouwPlanning, zonderDag, type PlanningRijen } from '@/lib/planning/planning';
import { amsterdamDag, plusDagen } from '@/lib/today/vandaagBlokken';
import { klusFilter, stapSleutel } from './week';

const env = process.env.TESTDB_ENV
    ? Object.fromEntries(readFileSync(process.env.TESTDB_ENV, 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
    : {};
const url: string = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const lokaal = /^http:\/\/(127\.0\.0\.1|localhost):\d+/.test(url);
const sb = lokaal ? createClient(url, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }) : (null as never);
let org = '';
vi.mock('@/app/verkoop/toonbank/_lib/lid', () => ({ toonbankLid: async () => ({ supabase: sb, user: { id: null }, orgId: org, isAdmin: true }) }));
vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock('@/lib/voorraad/meldingen', () => ({ evalueerWinkelMeldingen: async () => {} }));
vi.mock('@/lib/website/verversSignaal', () => ({ verversNaAfloop: () => {} }));

const hex = () => randomBytes(4).toString('hex');
async function zet<T = { id: string }>(tabel: string, rij: Record<string, unknown>): Promise<T> {
    const { data, error } = await sb.from(tabel).insert({ organization_id: org, ...rij }).select('*').single();
    if (error) throw new Error(`${tabel}: ${error.message}`);
    return data as T;
}

describe.skipIf(!lokaal)('een verzonnen week (testdatabase)', () => {
    /* Overmorgen: dan is er op elke dag van de week dat de test draait ruimte om te schuiven. */
    const nu = new Date(), vandaag = amsterdamDag(nu), dag = plusDagen(vandaag, 1), b = { van: vandaag, tot: plusDagen(vandaag, 6) };
    let laden: typeof import('./laden'), acties: typeof import('@/app/kantoor/week/actions'), lijst: typeof import('@/app/verkoop/webshop/bestellijst-actions');
    const orders: Record<string, number> = {}, events: Record<string, number> = {};

    beforeAll(async () => {
        const { data, error } = await sb.from('organizations').insert({ name: 'Proefweek', slug: `proefweek-${hex()}` }).select('id').single();
        if (error) throw error;
        org = data!.id;
        const met = await zet('gerechten', { naam: 'Proefschaal' }), zonder = await zet('gerechten', { naam: 'Proefbrood' });
        for (const [step_order, tekst, duur_actief_min] of [[1, 'Vlees snijden', 45], [2, 'Schaal opmaken', null]] as const) await zet('recipe_steps', { gerecht_id: met.id, step_order, tekst, duur_actief_min });
        const schaal = await zet('winkel_artikelen', { naam: 'Schaal', slug: `s-${hex()}`, gerecht_id: met.id }), brood = await zet('winkel_artikelen', { naam: 'Brood', slug: `b-${hex()}`, gerecht_id: zonder.id });
        const moment = await zet('winkel_momenten', { groep: `week-${hex()}`, datum: dag, van: null, actief: true });
        const bestelling = async (naam: string, regels: [string, string, number][]) => {
            const o = await zet<{ id: number }>('winkel_orders', {
                nummer: `V-${hex()}`, sleutel: randomBytes(12).toString('hex'), terug_url: '', token: randomBytes(16).toString('hex'), status: 'betaald', leverwijze: 'afhalen', moment_id: moment.id, contact_naam: naam, contact_email: 'proef@example.com',
                subtotaal_cents: 4500, leverkosten_cents: 0, totaal_cents: 4500, btw_cents: { 9: 372 }, betaalwijze: 'bij_afhalen', nu_te_betalen_cents: 0, rest_cents: 4500, reservering_tot: nu.toISOString(), bron: 'telefoon',
            });
            for (const [artikel_id, wat, aantal] of regels) await zet('winkel_order_regels', { order_id: o.id, artikel_id, slug: 'x', naam: wat, aantal, eenheid: 'stuk', stuk_cents: 450, bedrag_cents: 450 * aantal, btw_pct: 9, btw_cents: { 9: 372 }, moment_id: moment.id, klaar_op: dag, afhaalmoment_tekst: 'Afhalen' });
            orders[naam] = o.id;
        };
        await bestelling('Proef Een', [[schaal.id, 'Schaal', 8]]);
        await bestelling('Proef Twee', [[brood.id, 'Brood', 3]]);
        await bestelling('Proef Drie', [[schaal.id, 'Schaal', 4], [brood.id, 'Brood', 1]]);

        const feest = async (naam: string, over = {}) => { events[naam] = (await zet<{ id: number }>('events', { name: naam, date: plusDagen(vandaag, 3), guests: 20, status: 'confirmed', start_time: '16:00:00', menu: [], ...over })).id; };
        await feest('Met taken');
        await feest('Zonder taken', { menu: ['Proefschaal', 'Proefbrood'] });
        await feest('Zonder menu', { menu: [] });
        await feest('Tegelijk', { menu: ['Proefschaal', 'Proefbrood'] });
        await feest('Geannuleerd', { status: 'cancelled' });
        await feest('Afhaaldag', { winkel_moment_id: moment.id });
        const taak = (event: string, text: string, over = {}) => zet('prep_tasks', { event_id: events[event], text, qty_source: 'server_recipe', phase: 'other', status: 'planned', dagen: 1, ...over });
        await taak('Met taken', 'Roken', { scheduled_at: `${plusDagen(vandaag, 2)}T10:00:00Z` });
        await taak('Met taken', 'Snijden', { scheduled_at: `${plusDagen(vandaag, 2)}T11:00:00Z`, status: 'done' });
        await taak('Met taken', 'Borden tellen', { qty_source: 'manual' });
        await taak('Met taken', 'Linnen halen', { qty_source: 'manual', dagen: null });
        await taak('Geannuleerd', 'Mag niet mee', { scheduled_at: `${plusDagen(vandaag, 2)}T10:00:00Z` });
        await taak('Afhaaldag', 'Mag ook niet mee', { scheduled_at: `${plusDagen(vandaag, 2)}T10:00:00Z` });

        const lev = [await zet<{ id: number }>('leveranciers', { naam: 'Proefhandel Twee dagen', lead_time_days: 2 }), await zet<{ id: number }>('leveranciers', { naam: 'Proefhandel Onbekend' })];
        for (const l of lev) await zet('concept_inkoop_orders', { leverancier_id: l.id, status: 'sent', sent_at: nu.toISOString(), window_start: vandaag, window_end: plusDagen(vandaag, 7) });
        [laden, acties, lijst] = await Promise.all([import('./laden'), import('@/app/kantoor/week/actions'), import('@/app/verkoop/webshop/bestellijst-actions')]);
    }, 60_000);
    afterAll(async () => {
        if (!org) return;
        for (const t of ['prep_tasks', 'concept_inkoop_orders', 'winkel_orders', 'events', 'recipe_steps', 'winkel_artikelen', 'winkel_momenten', 'gerechten', 'leveranciers']) await sb.from(t).delete().eq('organization_id', org);
        const { error } = await sb.from('organizations').delete().eq('id', org);
        if (error) console.warn('proefbedrijf bleef staan:', error.message);
    });

    const week = () => laden.laadWeek(sb, org, nu);
    const planning = async (): Promise<PlanningRijen> => {
        const [v, o, l] = await Promise.all([laadVoorbereiding(sb, org, b), sb.from('concept_inkoop_orders').select(VERSTUURD_KOLOMMEN).eq('organization_id', org), sb.from('leveranciers').select('id, naam, order_cutoff, lead_time_days').eq('organization_id', org).not('lead_time_days', 'is', null)]);
        expect([v.error, o.error, l.error]).toEqual([null, null, null]);
        return { afhaal: [], klussen: [], afspraken: [], notities: [], vlees: [], voorbereiding: v.data, bestellen: { vanaf: vandaag, leveranciers: l.data!, verstuurd: o.data as unknown as NonNullable<PlanningRijen['bestellen']>['verstuurd'] } };
    };

    it('ligt klaar: een klus met stappen in kleine taken, zonder verzonnen tijd', async () => {
        const w = await week();
        expect(w.mist).toEqual([]);
        const v = (naam: string) => w.voorstellen.find((x) => x.titel === naam)!;
        expect(v('Proef Een').stappen).toEqual([{ nr: 1, tekst: '8× Schaal · Vlees snijden', minuten: 45, eerder: 0, onzeker: true }, { nr: 2, tekst: '8× Schaal · Schaal opmaken', minuten: null, eerder: 0, onzeker: true }]);
        expect(v('Proef Twee')).not.toHaveProperty('stappen');
        expect(v('Proef Drie').stappen!.map((x) => [x.tekst, x.minuten])).toEqual([['4× Schaal · Vlees snijden', 45], ['4× Schaal · Schaal opmaken', null], ['Brood', null]]);
        expect(w.opdrachten.map((o) => [o.naam, o.taken, o.eigen]).sort()).toEqual([['Met taken', 2, 2], ['Tegelijk', 0, 0], ['Zonder menu', 0, 0], ['Zonder taken', 0, 0]]);
        expect(w.stappen.map((x) => [x.id, x.open]).slice(0, 2)).toEqual([['klussen', 3], ['opdrachten', 3]]);
    });

    it('verdelen: elke kleine taak op zijn eigen dag, en alleen zoals hij het zag', async () => {
        const { voorstellen } = await week();
        const een = voorstellen.find((x) => x.titel === 'Proef Een')!, drie = voorstellen.find((x) => x.titel === 'Proef Drie')!;
        const kies = (v: typeof een, d: (nr: number) => string) => ({ sleutel: v.sleutel, dag, stappen: v.stappen!.map((x) => ({ nr: x.nr, dag: d(x.nr) })) });
        /* Zonder de stappen, met een stap te weinig, of op een dag na het ophalen: dan gebeurt er niets. */
        expect(await acties.verdeelKlussen({ klussen: [{ sleutel: een.sleutel, dag }] })).toHaveProperty('error');
        expect(await acties.verdeelKlussen({ klussen: [{ ...kies(een, () => dag), stappen: [{ nr: 1, dag }] }] })).toHaveProperty('error');
        expect(await acties.verdeelKlussen({ klussen: [kies(een, () => plusDagen(dag, 1))] })).toHaveProperty('error');
        expect(await acties.verdeelKlussen({ klussen: [kies(een, (nr) => (nr === 1 ? vandaag : dag)), kies(drie, () => dag)] })).toEqual({ data: { gezet: 5, overgeslagen: 0 } });
        expect(await acties.verdeelKlussen({ klussen: [kies(een, () => dag)] })).toHaveProperty('error');

        const na = await week();
        expect(na.voorstellen.map((x) => x.titel)).toEqual(['Proef Twee']);
        expect(na.klussen.filter((k) => k.orderId === orders['Proef Een']).map((k) => [k.nr, k.dag, k.tekst, k.minuten])).toEqual([[1, vandaag, 'Proef Een: 8× Schaal · Vlees snijden', 45], [2, dag, 'Proef Een: 8× Schaal · Schaal opmaken', null]]);
    });

    it('"Klaar zetten" in de bestellijst vinkt alle kleine taken van die bestelling af, en alleen die', async () => {
        const stand = async () => (await sb.from('prep_tasks').select('batch_key, status').eq('organization_id', org).like('batch_key', 'bestelling:%').order('id')).data!.map((r) => [r.batch_key, r.status]);
        const sleutel = (naam: string) => `bestelling:${orders[naam]}:${dag}`;
        const verwacht = (een: string) => [[stapSleutel(sleutel('Proef Een'), 1), een], [stapSleutel(sleutel('Proef Een'), 2), een], ...[1, 2, 3].map((nr) => [stapSleutel(sleutel('Proef Drie'), nr), 'planned'])];
        expect(await stand()).toEqual(verwacht('planned'));
        expect(await lijst.zetBestellingKlaar({ orderId: orders['Proef Een'], dag, klaar: true })).toEqual({ data: { klaar: 1, totaal: 1 } });
        expect(await stand()).toEqual(verwacht('done'));
        expect(await lijst.zetBestellingKlaar({ orderId: orders['Proef Een'], dag, klaar: false })).toEqual({ data: { klaar: 0, totaal: 1 } });
        expect(await stand()).toEqual(verwacht('planned'));

        /* Wat hij zelf al had afgevinkt, blijft af als hij het klaarzetten terugdraait. */
        const eerste = (await sb.from('prep_tasks').select('id').eq('organization_id', org).eq('batch_key', stapSleutel(sleutel('Proef Een'), 1)).single()).data!.id;
        expect(await acties.zetKlusKlaar({ id: eerste, klaar: true })).toEqual({ data: { klaar: true } });
        for (const klaar of [true, false]) expect(await lijst.zetBestellingKlaar({ orderId: orders['Proef Een'], dag, klaar })).toHaveProperty('data');
        const na = verwacht('planned');
        na[0][1] = 'done';
        expect(await stand()).toEqual(na);
        await acties.zetKlusKlaar({ id: eerste, klaar: false });
    });

    it('twee tabbladen tegelijk: de klus en de voorbereiding staan er daarna precies één keer', async () => {
        const { voorstellen } = await week(), vijf = Array.from({ length: 5 });
        const twee = voorstellen.find((x) => x.titel === 'Proef Twee')!;
        const rijen = async (kolom: string, waarde: string | number) => (await sb.from('prep_tasks').select('id, text, batch_key').eq('organization_id', org).eq(kolom, waarde)).data!;
        const uit = await Promise.all(vijf.map((_, i) => acties.verdeelKlussen({ klussen: [{ sleutel: twee.sleutel, dag: i % 2 ? null : dag }] })));
        expect(uit.filter((x) => 'data' in x).length).toBeGreaterThan(0);
        expect(await rijen('batch_key', twee.sleutel)).toHaveLength(1);
        await sb.from('prep_tasks').delete().eq('organization_id', org).eq('batch_key', twee.sleutel);
        /* "Niet nodig" op het ene scherm en verdelen in kleine taken op het andere: één van de twee, nooit een mengsel. */
        const sleutel = `bestelling:${orders['Proef Drie']}:${dag}`, filter = klusFilter(orders['Proef Drie'], dag);
        for (let keer = 0; keer < 3; keer++) {
            await sb.from('prep_tasks').delete().eq('organization_id', org).or(filter);
            await Promise.all(vijf.map((_, i) => acties.verdeelKlussen({ klussen: [i % 2 ? { sleutel, dag: null } : { sleutel, dag, stappen: [1, 2, 3].map((nr) => ({ nr, dag })) }] })));
            const over = (await sb.from('prep_tasks').select('batch_key').eq('organization_id', org).or(filter).order('id')).data!.map((r) => r.batch_key);
            expect([[sleutel], [1, 2, 3].map((nr) => stapSleutel(sleutel, nr))]).toContainEqual(over);
        }

        const eventId = events['Tegelijk'], kijk = await acties.bekijkVoorbereiding({ eventId });
        if ('error' in kijk) throw new Error(kijk.error);
        await Promise.all(vijf.map(() => acties.maakVoorbereiding({ eventId, gezien: kijk.data })));
        const staat = await rijen('event_id', eventId);
        expect(staat.map((r) => r.text).sort()).toEqual(kijk.data.map((t) => t.tekst).sort());
        await sb.from('prep_tasks').delete().eq('organization_id', org).eq('event_id', eventId);
        await sb.from('events').delete().eq('id', eventId);
    }, 60_000);

    it('een klus in één stuk blijft werken zoals hij deed', async () => {
        const v = (await week()).voorstellen.find((x) => x.titel === 'Proef Twee')!;
        expect(await acties.verdeelKlussen({ klussen: [{ sleutel: v.sleutel, dag }] })).toEqual({ data: { gezet: 1, overgeslagen: 0 } });
        expect(await lijst.zetBestellingKlaar({ orderId: orders['Proef Twee'], dag, klaar: true })).toEqual({ data: { klaar: 1, totaal: 1 } });
        expect((await week()).klussen.find((k) => k.orderId === orders['Proef Twee'])).toMatchObject({ klaar: true, tekst: 'Proef Twee: 3× Brood' });
    });

    it('voorbereiding en leveringen: op hun dag, en wat geen dag heeft staat apart', async () => {
        const rijen = await planning();
        expect(rijen.voorbereiding!.map((r) => r.text)).toEqual(['Roken', 'Snijden', 'Borden tellen', 'Linnen halen']);
        const plan = bouwPlanning(rijen, b, false).flatMap((d) => d.regels.map((r) => [d.dag, r.titel, r.detail]));
        expect(plan).toEqual([[plusDagen(vandaag, 2), 'Voorbereiding Met taken', 'nog 2 van 3 taken, tijd nog invullen'], [plusDagen(vandaag, 2), 'Levering van Proefhandel Twee dagen', 'in de loop van de dag']]);
        expect(zonderDag(rijen, vandaag).map((r) => r.titel)).toEqual(['Levering van Proefhandel Onbekend', 'Voorbereiding Met taken']);
    });

    it('een opdracht voorbereiden: eerst kijken, dan pas bewaren, en nooit dubbel', async () => {
        const eventId = events['Zonder taken'], tel = async () => (await sb.from('prep_tasks').select('id', { count: 'exact', head: true }).eq('organization_id', org).eq('event_id', eventId)).count;
        const kijk = await acties.bekijkVoorbereiding({ eventId });
        if ('error' in kijk) throw new Error(kijk.error);
        expect(kijk.data.map((t) => t.minuten).sort()).toEqual([45, null, null]);
        expect(await tel()).toBe(0);
        const gezien = kijk.data;
        expect(await acties.maakVoorbereiding({ eventId })).toHaveProperty('error');
        expect(await acties.maakVoorbereiding({ eventId, gezien: gezien.slice(1) })).toEqual({ error: 'Er is intussen iets veranderd. Bekijk het voorstel opnieuw.' });
        /* Dezelfde teksten, maar een andere dag of duur: ook dat is niet wat hij zag. */
        await sb.from('events').update({ date: plusDagen(vandaag, 4) }).eq('id', eventId);
        expect(await acties.maakVoorbereiding({ eventId, gezien })).toEqual({ error: 'Er is intussen iets veranderd. Bekijk het voorstel opnieuw.' });
        await sb.from('events').update({ date: plusDagen(vandaag, 3), start_time: null }).eq('id', eventId);
        /* Zonder begintijd rekent hij niet terug vanaf een verzonnen uur. */
        for (const uit of [await acties.bekijkVoorbereiding({ eventId }), await acties.maakVoorbereiding({ eventId, gezien })]) expect(uit).toEqual({ error: expect.stringContaining('nog geen begintijd') });
        await sb.from('events').update({ start_time: '16:00:00' }).eq('id', eventId);
        expect(await tel()).toBe(0);
        expect(await acties.maakVoorbereiding({ eventId, gezien })).toEqual({ data: { gezet: 3 } });
        expect(await acties.maakVoorbereiding({ eventId, gezien })).toEqual({ error: 'De voorbereiding van deze opdracht staat er al.' });
        /* De opdracht zelf leest `dagen`, de planning het tijdstip: dezelfde dag. */
        const rijen = (await sb.from('prep_tasks').select('dagen, scheduled_at').eq('organization_id', org).eq('event_id', eventId)).data!;
        for (const r of rijen) expect(plusDagen(plusDagen(vandaag, 3), -r.dagen)).toBe(amsterdamDag(new Date(r.scheduled_at)));
        expect(await tel()).toBe(3);
        expect((await week()).opdrachten.find((o) => o.id === eventId)).toMatchObject({ taken: 3, eigen: 0 });
        /* Verzet hij de opdracht, later of juist eerder, dan staat het werk in de planning weer zoveel dagen ervoor. */
        const opDag = async () => bouwPlanning(await planning(), b, false).flatMap((d) => d.regels.filter((r) => r.titel === 'Voorbereiding Zonder taken').map((r) => [d.dag, r.taken!.length]));
        for (const over of [5, 2]) {
            await sb.from('events').update({ date: plusDagen(vandaag, over) }).eq('id', eventId);
            expect(await opDag()).toEqual([[plusDagen(vandaag, over), 3]]);
        }
        await sb.from('events').update({ date: plusDagen(vandaag, 3) }).eq('id', eventId);
        expect(await acties.bekijkVoorbereiding({ eventId: events['Zonder menu'] })).toEqual({ error: 'Bij deze opdracht staat nog geen menu.' });
        expect(await acties.maakVoorbereiding({ eventId: 999_999_999, gezien })).toEqual({ error: 'Deze opdracht bestaat niet meer.' });
    });

    it('een ander bedrijf ziet hier niets van en kan er niets mee', async () => {
        const eigen = org;
        const { data } = await sb.from('organizations').select('id').eq('slug', 'e2e-hop-en-bites').single();
        try {
            org = data!.id;
            expect(await acties.maakVoorbereiding({ eventId: events['Zonder menu'], gezien: [{ tekst: 'x', dag, minuten: null }] })).toEqual({ error: 'Deze opdracht bestaat niet meer.' });
            expect((await laadVoorbereiding(sb, org, b)).data.some((r) => r.event_id === events['Met taken'])).toBe(false);
            expect((await laden.laadOpdrachten(sb, org, vandaag)).some((o) => o.id === events['Met taken'])).toBe(false);
        } finally { org = eigen; }
    });
});
