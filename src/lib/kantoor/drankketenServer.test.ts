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

/** Kleine nep-Supabase: genoeg voor select/eq/not/gte/in/limit en upsert met een uniek slot zoals in de database. */
function nepClient(mails: unknown[], bestaand: string[] = [], afzenders: { afzender: string; ketting: string }[] = []) {
    const ingevoegd: Record<string, unknown>[] = [];
    const slot = new Set(bestaand.map((b) => `drank|mail_berichten|${b}`));
    const tabel = (naam: string) => {
        const data = naam === 'mail_berichten' ? mails
            : naam === 'kantoor_ketens' ? bestaand.map((bron_id) => ({ bron_id }))
            : naam === 'winkel_producten' ? producten
            : naam === 'kantoor_afzenders' ? afzenders
            : naam === 'kantoor_kettingsoorten' ? [{ soort: 'drank', modus: 'schaduw' }] : [];
        const q: Record<string, unknown> = {};
        for (const k of ['select', 'eq', 'not', 'gte', 'in', 'limit']) q[k] = () => q;
        q.then = (ok: (v: unknown) => unknown) => ok({ data, error: null });
        q.upsert = (rij: Record<string, unknown>) => ({
            select: async () => {
                const sleutel = `${rij.soort}|${rij.bron_type}|${rij.bron_id}`;
                if (slot.has(sleutel)) return { data: [], error: null };
                slot.add(sleutel);
                ingevoegd.push(rij);
                return { data: [{ id: `k${ingevoegd.length}` }], error: null };
            },
        });
        return q;
    };
    return { client: { from: tabel } as never, ingevoegd };
}

const mail = (id: string, van: string, onderwerp: string, items: unknown[], van_email: string | null = null) => ({
    id, organization_id: 'org', van_naam: van, van_email, onderwerp, map: 'facturen', heeft_bijlage: true, van_mij: false,
    factuur_uitlezing: { items_with_suggestions: items },
});

describe('draaiDrankketen (schaduw)', () => {
    it('maakt per drankfactuur één plan en slaat andere mail over', async () => {
        const { client, ingevoegd } = nepClient([
            mail('m1', 'Bierbrouwerij De Meteoor', 'Factuur 2026-0168', meteoor),
            mail('m2', 'Brouwerij De Kwint', 'Factuur F00631', kwint),
            mail('m3', 'Hanos', 'Factuur 999', kwint),
        ]);
        const uit = await draaiDrankketen(client);
        expect(uit).toMatchObject({ bekeken: 2, nieuw: 2, mislukt: 0 });
        const [a, b] = ingevoegd as { plan: { nieuw: number; bekend: number; regels: { actie: string }[] }; status: string }[];
        expect(a.plan.regels.map((r) => r.actie)).toEqual(['bekend', 'overslaan', 'bekend', 'overslaan', 'bekend']);
        expect(a.status).toBe('wacht_op_jou'); // Shepard's Haze boven €5
        expect(b.plan).toMatchObject({ nieuw: 1, bekend: 1 });
    });
    it('doet een factuur nooit twee keer', async () => {
        const { client, ingevoegd } = nepClient([mail('m1', 'Bierbrouwerij De Meteoor', 'Factuur 2026-0168', meteoor)], ['m1']);
        const uit = await draaiDrankketen(client);
        expect(uit.nieuw).toBe(0);
        expect(ingevoegd).toHaveLength(0);
    });
    it('start in schaduw en is idempotent als dezelfde factuur twee keer in één ronde zit', async () => {
        const { client, ingevoegd } = nepClient([
            mail('m1', 'Elings Drankenhandel', 'Factuur 7001', kwint, 'facturen@elings.nl'),
            mail('m1', 'Elings Drankenhandel', 'Factuur 7001', kwint, 'facturen@elings.nl'),
        ]);
        const uit = await draaiDrankketen(client);
        expect(uit.nieuw).toBe(1);
        expect(ingevoegd).toHaveLength(1);
        expect(ingevoegd[0]).toMatchObject({ soort: 'drank', modus: 'schaduw', akkoord_niveau: 1 });
    });
    it('volgt jouw keuze voor een onbekende drankleverancier', async () => {
        const { client, ingevoegd } = nepClient(
            [mail('m9', 'Bierhandel Noord', 'Factuur 12', kwint, 'info@bierhandelnoord.nl')],
            [],
            [{ afzender: '@bierhandelnoord.nl', ketting: 'drank' }],
        );
        const uit = await draaiDrankketen(client);
        expect(uit.nieuw).toBe(1);
        expect(ingevoegd[0]).toMatchObject({ titel: 'Bierhandel Noord · Factuur 12' });
    });
});
