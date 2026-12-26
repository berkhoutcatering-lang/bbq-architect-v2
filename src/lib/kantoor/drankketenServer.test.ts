import { describe, expect, it } from 'vitest';
import { draaiDrankketen } from './drankketenServer';

// Echte regels uit de facturen van De Meteoor (2026-0168) en De Kwint (F00631).
const meteoor = [
    { naam: 'Kessemus (Quadrupel 9,4%) 33cl blik doos van 24 stuks', unit: 'stuks', prijs: 51.6, aantal: 0.5, totaal: 25.8, btw_pct: 21 },
    { naam: 'Kessemus statiegeld blik', unit: 'stuks', prijs: 0.15, aantal: 36, totaal: 5.4, btw_pct: 0 },
    { naam: "Shepard's Haze (Triple NEIPA 10%) 44cl blik doos van 24 stuks", unit: 'stuks', prijs: 76, aantal: 0.5, totaal: 38, btw_pct: 21 },
    { naam: 'Planet of Mosaic (NEIPA 7,6%) fust á 20 liter', unit: 'stuks', prijs: 110, aantal: 0.5, totaal: 55, btw_pct: 21 },
    { naam: 'Zwoel Blondje (Blond 7,2%) 33cl fles doos van 24 stuks', unit: 'stuks', prijs: 43.5, aantal: 0.5, totaal: 21.75, btw_pct: 21 },
];
const kwint = [
    { naam: 'De Kwint Losbol Blond', unit: 'stuks', prijs: 1.8, aantal: 12, totaal: 21.6, btw_pct: 21 },
    { naam: 'De Kwint Mafkees Nieuw', unit: 'stuks', prijs: 2.1, aantal: 12, totaal: 25.2, btw_pct: 21 },
];
const producten = [
    { id: 'p1', naam: 'De Meteoor · Kessemus', type: 'bier' },
    { id: 'p2', naam: "De Meteoor · Shepard's Haze", type: 'bier' },
    { id: 'p3', naam: 'De Meteoor Zwoel Blondje', type: 'bier' },
    { id: 'p4', naam: 'De Kwint · Losbol Blond', type: 'bier' },
];

/** Kleine nep-Supabase: select/eq/not/gte/in/limit, upsert met een uniek slot (Poortwachter), insert(.select().single()) en rpc. */
function nepClient(mails: unknown[], bestaand: string[] = [], afzenders: { afzender: string; ketting: string }[] = []) {
    const ingevoegd: Record<string, unknown>[] = [];
    const perTabel: Record<string, Record<string, unknown>[]> = {};
    const aangeraakt: string[] = [];
    const gevraagd: string[] = [];
    const slot = new Set(bestaand.map((b) => `drank|mail_berichten|${b}`));
    let teller = 0;
    const tabel = (naam: string) => {
        const data = naam === 'mail_berichten' ? mails
            : naam === 'kantoor_ketens' ? bestaand.map((bron_id) => ({ bron_id }))
            : naam === 'winkel_producten' ? producten
            : naam === 'kantoor_afzenders' ? afzenders
            : naam === 'kantoor_kettingsoorten' ? [{ soort: 'drank', modus: 'schaduw' }] : [];
        const q: Record<string, unknown> = {};
        for (const k of ['select', 'eq', 'not', 'gte', 'in', 'limit', 'order']) q[k] = (...a: unknown[]) => { gevraagd.push(`${naam}.${k}:${JSON.stringify(a)}`); return q; };
        q.then = (ok: (v: unknown) => unknown) => ok({ data, error: null });
        q.insert = (rij: Record<string, unknown> | Record<string, unknown>[]) => {
            const rijen = Array.isArray(rij) ? rij : [rij];
            (perTabel[naam] ??= []).push(...rijen);
            const id = `${naam}-${++teller}`;
            const klaar = { data: { id }, error: null };
            const r: Record<string, unknown> = { select: () => ({ single: async () => klaar }) };
            r.then = (ok: (v: unknown) => unknown) => ok({ error: null });
            return r;
        };
        q.upsert = (rij: Record<string, unknown>) => {
            if (naam !== 'kantoor_ketens') { aangeraakt.push(`upsert:${naam}`); return q; }
            return {
                select: async () => {
                    const sleutel = `${rij.soort}|${rij.bron_type}|${rij.bron_id}`;
                    if (slot.has(sleutel)) return { data: [], error: null };
                    slot.add(sleutel);
                    ingevoegd.push(rij);
                    (perTabel[naam] ??= []).push(rij);
                    return { data: [{ id: `kantoor_ketens-${++teller}` }], error: null };
                },
            };
        };
        for (const k of ['update', 'delete']) q[k] = () => { aangeraakt.push(`${k}:${naam}`); return q; };
        return q;
    };
    const rpc = (f: string) => { aangeraakt.push(`rpc:${f}`); return Promise.resolve({ data: null, error: null }); };
    return { client: { from: tabel, rpc } as never, ingevoegd, perTabel, aangeraakt, gevraagd };
}

/** Elings niet echt bellen in een test. */
const geenElings = { haal: async () => null };

const mail = (id: string, van: string, onderwerp: string, items: unknown[], totaal: number | null, van_email: string | null = null) => ({
    id, organization_id: 'org', van_naam: van, van_email, onderwerp, map: 'facturen', heeft_bijlage: true, van_mij: false,
    factuur_uitlezing: { items_with_suggestions: items, bon_preview: totaal === null ? null : { totaal_bedrag: totaal } },
});

describe('draaiDrankketen (schaduw)', () => {
    it('maakt per drankfactuur één plan en slaat andere mail over', async () => {
        const { client, ingevoegd } = nepClient([
            mail('m1', 'Bierbrouwerij De Meteoor', 'Factuur 2026-0168', meteoor, 175.47),
            mail('m2', 'Brouwerij De Kwint', 'Factuur F00631', kwint, 56.63),
            mail('m3', 'Hanos', 'Factuur 999', kwint, 56.63),
        ]);
        const uit = await draaiDrankketen(client);
        expect(uit).toMatchObject({ bekeken: 2, nieuw: 2, mislukt: 0 });
        const [a, b] = ingevoegd as { plan: { nieuw: number; bekend: number; regels: { actie: string }[] }; status: string }[];
        expect(a.plan.regels.map((r) => r.actie)).toEqual(['bekend', 'overslaan', 'bekend', 'overslaan', 'bekend']);
        expect(a.status).toBe('wacht_op_jou'); // er moet nog uitgepakt worden
        expect(b.plan).toMatchObject({ nieuw: 1, bekend: 1 });
    });
    it('een oude factuur die later is teruggehaald is geen nieuwe levering', async () => {
        const bier = [{ naam: 'Testbier Blond', unit: 'stuks', prijs: 2, aantal: 12, totaal: 24, btw_pct: 21 }];
        const oud = { ...mail('m1', 'Bierbrouwerij De Meteoor', 'Factuur 1', bier, 24), ontvangen_at: '2026-10-26T09:00:00Z', created_at: '2026-12-28T04:31:00Z' };
        const nieuw = { ...mail('m2', 'Bierbrouwerij De Meteoor', 'Factuur 2', bier, 24), ontvangen_at: '2026-12-27T09:00:00Z', created_at: '2026-12-28T04:31:00Z' };
        const { client, ingevoegd, gevraagd } = nepClient([oud, nieuw]);
        expect(await draaiDrankketen(client)).toMatchObject({ bekeken: 1, nieuw: 1 });
        expect(ingevoegd.map((r) => r.bron_id)).toEqual(['m2']);
        /* Zonder deze kolommen ziet hij het verschil niet, en zonder volgorde kan oude mail een nieuwe uit de eerste 200 duwen. */
        expect(gevraagd.find((g) => g.startsWith('mail_berichten.select'))).toMatch(/ontvangen_at.*created_at/);
        expect(gevraagd).toContain('mail_berichten.order:["ontvangen_at",{"ascending":false}]');
    });
    it('doet een factuur nooit twee keer', async () => {
        const { client, ingevoegd } = nepClient([mail('m1', 'Bierbrouwerij De Meteoor', 'Factuur 2026-0168', meteoor, 175.47)], ['m1']);
        const uit = await draaiDrankketen(client);
        expect(uit.nieuw).toBe(0);
        expect(ingevoegd).toHaveLength(0);
    });
    it('test-factuur: concepten klaar, voorraad blijft gelijk', async () => {
        const { client, perTabel, aangeraakt } = nepClient([mail('m2', 'Brouwerij De Kwint', 'Factuur F00631', kwint, 56.63)]);
        const uit = await draaiDrankketen(client);
        expect(uit).toMatchObject({ nieuw: 1, mislukt: 0 });
        const [invoer] = perTabel.voorraad_invoer;
        expect(invoer).toMatchObject({ status: 'concept', bron: 'mail', ketting_id: 'kantoor_ketens-1' });
        const regels = perTabel.voorraad_invoer_regels as Record<string, unknown>[];
        expect(regels).toHaveLength(2);
        expect(regels.every((r) => r.aantal === undefined && r.ean === null)).toBe(true);
        expect(regels.map((r) => r.gefactureerd_aantal)).toEqual([12, 12]);
        expect(regels[1]).toMatchObject({ winkel_product_id: null, concept: { nieuw: true, prijs_voorstel_cents: 425 } }); // € 2,10 → 40% → € 4,24 → € 4,25
        // geen enkele update, upsert, delete of voorraadfunctie
        expect(aangeraakt).toEqual([]);
        expect(perTabel.winkel_producten).toBeUndefined();
    });
    it('stopt de ketting als de regels niet optellen tot het factuurtotaal', async () => {
        const { client, ingevoegd, perTabel } = nepClient([mail('m2', 'Brouwerij De Kwint', 'Factuur F00631', kwint, 60)]);
        await draaiDrankketen(client);
        expect(ingevoegd[0]).toMatchObject({ status: 'fout' });
        expect((ingevoegd[0] as { plan: { gestopt: string } }).plan.gestopt).toMatch(/verschil/);
        expect(perTabel.voorraad_invoer).toBeUndefined();
    });
    it('stopt ook zonder factuurtotaal', async () => {
        const { client, ingevoegd, perTabel } = nepClient([mail('m2', 'Brouwerij De Kwint', 'Factuur F00631', kwint, null)]);
        await draaiDrankketen(client);
        expect(ingevoegd[0]).toMatchObject({ status: 'fout' });
        expect(perTabel.voorraad_invoer).toBeUndefined();
    });
    it('start in schaduw en is idempotent als dezelfde factuur twee keer in één ronde zit', async () => {
        const { client, ingevoegd } = nepClient([
            mail('m1', 'Elings Drankenhandel', 'Factuur 7001', kwint, 56.63, 'facturen@elings.nl'),
            mail('m1', 'Elings Drankenhandel', 'Factuur 7001', kwint, 56.63, 'facturen@elings.nl'),
        ]);
        const uit = await draaiDrankketen(client, geenElings);
        expect(uit.nieuw).toBe(1);
        expect(ingevoegd).toHaveLength(1);
        expect(ingevoegd[0]).toMatchObject({ soort: 'drank', modus: 'schaduw', akkoord_niveau: 1 });
    });
    it('volgt jouw keuze voor een onbekende drankleverancier', async () => {
        const { client, ingevoegd } = nepClient(
            [mail('m9', 'Bierhandel Noord', 'Factuur 12', kwint, 56.63, 'info@bierhandelnoord.nl')],
            [],
            [{ afzender: '@bierhandelnoord.nl', ketting: 'drank' }],
        );
        const uit = await draaiDrankketen(client);
        expect(uit.nieuw).toBe(1);
        expect(ingevoegd[0]).toMatchObject({ titel: 'Bierhandel Noord · Factuur 12' });
    });
});
