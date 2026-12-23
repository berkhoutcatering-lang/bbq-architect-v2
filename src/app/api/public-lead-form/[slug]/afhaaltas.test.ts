/**
 * Voorraad aan, V2/V3 op de leadroute: de afhaaltas wordt ook een order als de
 * voorraad aan staat, en wat op is wordt geweigerd vóór er iets wordt opgeslagen.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({
    aan: null as string | null,
    vrij: [] as unknown[],
    pakjes: [] as unknown[],
    inserts: [] as { tabel: string; rij: unknown }[],
    updates: [] as { tabel: string; rij: unknown }[],
    geplaatst: [] as unknown[],
    plaatsUitkomst: { ok: true, nummer: 'W-2026-0001', nieuw: true } as unknown,
    mails: 0,
}));

/* Een kleine nep-Supabase: elke keten eindigt in de gegevens van de tabel. */
function nepSupabase() {
    const data: Record<string, unknown> = {
        organizations: { id: 'org-1', slug: 'hop-en-bites' },
        settings: { bedrijfsnaam: 'Hop & Bites', email: 'winkel@example.test' },
        leads: { id: 77 },
    };
    return {
        from(tabel: string) {
            const keten: Record<string, unknown> = {};
            const zelf = () => keten;
            for (const m of ['select', 'eq', 'is', 'in', 'order', 'limit']) keten[m] = zelf;
            keten.insert = (rij: unknown) => { h.inserts.push({ tabel, rij }); return keten; };
            keten.update = (rij: unknown) => { h.updates.push({ tabel, rij }); return keten; };
            keten.single = async () => ({ data: data[tabel] ?? null, error: null });
            keten.maybeSingle = keten.single;
            keten.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(ok);
            return keten;
        },
    };
}

vi.mock('@/lib/supabase-server', () => ({ createServiceSupabase: () => nepSupabase() }));
vi.mock('@/lib/rateLimit', () => ({ checkRateLimit: () => ({ allowed: true, resetInSeconds: 0 }) }));
vi.mock('@/lib/serverMail', () => ({
    mailLeadBevestiging: async () => { h.mails++; }, mailLeadNotificatie: async () => { h.mails++; }, sendServerMail: async () => ({ success: true }),
}));
vi.mock('@/lib/voorraad/meldingen', () => ({ voorraadAanSinds: async () => h.aan, evalueerWinkelMeldingen: async () => [] }));
vi.mock('@/lib/website/verversSignaal', () => ({ verversNaAfloop: () => undefined }));
vi.mock('@/lib/winkel/supabaseStore', () => ({
    maakSupabaseStore: () => ({
        laadTenant: async () => ({ orgId: 'org-1', slug: 'hop-en-bites' }),
        laadBronnen: async () => ({
            artikelen: [{ id: 'a-mrhop', slug: 'mr-hop', naam: 'Mr. Hop', eenheid: 'per stuk', telt: 'stuks', prijs_cents: 350, btw_pct: 21, minimum: 1, maximum: null, verzendbaar: false, gekoeld: false, moment_soort: 'geen', moment_groep: null, afhaalmoment_tekst: null, capaciteit_soort: 'aantal', doos_klein_max: null, doos_groot: null, voorraad: null, actief: true, publiek: true }],
            producten: [], slots: [{ id: 's1', artikel_id: 'a-mrhop', volgorde: 0, slot_type: 'bier', naam: 'Mr. Hop', hoeveelheid: 1, eenheid: 'stuk', per: 'stuk', standaard_product_id: 'p-mrhop', wisselbaar: false, alternatieven: [] }],
        }),
        laadVrij: async () => h.vrij,
        laadPakjes: async () => h.pakjes,
    }),
}));
vi.mock('@/lib/winkel/afhaaltasPlaatsen', () => ({ plaatsAfhaaltas: async (...args: unknown[]) => { h.geplaatst.push(args[4]); return h.plaatsUitkomst; } }));

import { POST } from './route';

const lead = (extra: Record<string, unknown> = {}) => new NextRequest('http://localhost:3000/api/public-lead-form/hop-en-bites', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.0.0.1' },
    body: JSON.stringify({
        naam: 'Jan', email: 'jan@example.test', event_type: 'Afhaaltas · betalen bij afhalen', event_datum: '2026-12-09',
        bericht: '2 × Mr. Hop', gdpr_consent: true,
        afhaaltas: { regels: [{ slug: 'mr-hop', aantal: 2, datum: '2026-12-09' }] },
        ...extra,
    }),
});
const params = { params: Promise.resolve({ slug: 'hop-en-bites' }) };

beforeEach(() => {
    h.aan = '2026-12-07T08:00:00Z';
    h.vrij = [{ product_id: 'p-mrhop', naam: 'Mr. Hop', eenheid: 'stuk', ligt_er: 10, gereserveerd: 0, vrij: 10, bijgehouden: true }];
    h.inserts = []; h.updates = []; h.geplaatst = []; h.mails = 0; h.pakjes = [];
    h.plaatsUitkomst = { ok: true, nummer: 'W-2026-0001', nieuw: true };
});

describe('afhaaltas op de leadroute', () => {
    it('voorraad aan: lead, order en de gewone mails', async () => {
        const res = await POST(lead(), params);
        expect(res.status).toBe(200);
        expect(h.inserts.filter((i) => i.tabel === 'leads')).toHaveLength(1);
        expect(h.geplaatst).toEqual([expect.objectContaining({ regels: [{ slug: 'mr-hop', aantal: 2, datum: '2026-12-09' }] })]);
        expect(h.mails).toBe(2);
    });

    it('voorraad nog niet aan (nog niets geboekt): alleen de lead, zoals altijd', async () => {
        h.aan = null;
        const res = await POST(lead(), params);
        expect(res.status).toBe(200);
        expect(h.inserts.filter((i) => i.tabel === 'leads')).toHaveLength(1);
        expect(h.geplaatst).toEqual([]);
    });

    it('op: 400 met de naam, zonder aantal, en niets opgeslagen', async () => {
        h.vrij = [{ product_id: 'p-mrhop', naam: 'Mr. Hop', eenheid: 'stuk', ligt_er: 1, gereserveerd: 1, vrij: 0, bijgehouden: true }];
        const res = await POST(lead(), params);
        expect(res.status).toBe(400);
        const b = await res.json();
        expect(b).toEqual({ error: 'validation', fields: { afhaaltas: ['Mr. Hop is even op. Haal het uit je afhaaltas.'] } });
        expect(h.inserts).toEqual([]);
        expect(h.mails).toBe(0);
    });

    it('per pakje geteld (Veerbeek) en geen pakje meer: ook geweigerd', async () => {
        h.vrij = [{ product_id: 'p-mrhop', naam: 'Mr. Hop', eenheid: 'stuk', ligt_er: null, gereserveerd: 0, vrij: null, bijgehouden: false }];
        h.pakjes = [{ product_id: 'p-mrhop', op_voorraad: 0 }];
        const res = await POST(lead(), params);
        expect(res.status).toBe(400);
        expect(h.inserts).toEqual([]);
    });

    it('zonder het veld afhaaltas: alleen de lead (de site stuurt het pas na V5)', async () => {
        const res = await POST(lead({ afhaaltas: undefined }), params);
        expect(res.status).toBe(200);
        expect(h.geplaatst).toEqual([]);
    });

    it('omzetten mislukt: de lead blijft, de reden bij de lead en een melding in de bel, de mails gaan', async () => {
        h.plaatsUitkomst = { ok: false, reden: 'Een onderdeel is net op.' };
        const res = await POST(lead(), params);
        expect(res.status).toBe(200);
        expect(h.updates).toContainEqual({ tabel: 'leads', rij: { omzet_fout: 'Een onderdeel is net op.' } });
        expect(h.inserts).toContainEqual(expect.objectContaining({ tabel: 'notifications', rij: expect.objectContaining({ type: 'afhaaltas_niet_omgezet', title: 'Afhaaltas van Jan staat niet als bestelling' }) }));
        expect(h.mails).toBe(2);
    });

    it('wel een bestelling, maar iets na te kijken: een melding in de bel die naar de bestellingen wijst', async () => {
        h.plaatsUitkomst = { ok: true, nummer: 'W-2026-0002', nieuw: true, nakijken: ['Marmelade abrikoos: geen prijs.'] };
        const res = await POST(lead(), params);
        expect(res.status).toBe(200);
        expect(h.updates.filter((u) => u.tabel === 'leads')).toEqual([]);
        expect(h.inserts).toContainEqual(expect.objectContaining({ tabel: 'notifications', rij: expect.objectContaining({ type: 'afhaaltas_nakijken', title: 'Bestelling W-2026-0002 van Jan: nog iets nakijken', body: expect.stringContaining('Marmelade abrikoos') }) }));
    });
});
