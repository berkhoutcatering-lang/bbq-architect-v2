/**
 * De klushub toont, telt en print alleen echte metingen.
 *
 * Bij een geaccepteerde offerte ontstaan vanzelf rijen van 0,0 °C met status
 * "ok". De hub telde die mee en zette ze in de pdf, en een snelle meting kwam
 * nooit in de database: de fout werd niet getoond. Deze test gaat door de echte
 * routes heen, met een nagebootste database die hetzelfde weigert als de echte.
 * Alle gegevens zijn verzonnen.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

type Rij = Record<string, unknown>;
const db: Record<string, Rij[]> = {};
let nummer = 0;

/** Wat de echte tabel weigert: geen bedrijf (toegangsregel) of geen mens erachter (ck_human_confirmed). */
function bewaar(rij: Rij): { data: Rij | null; error: { message: string } | null } {
    if (!rij.organization_id) return { data: null, error: { message: 'row-level security' } };
    if (rij.auto_logged !== true && !rij.confirmed_by_user_id) return { data: null, error: { message: 'ck_human_confirmed' } };
    const nieuw = { id: ++nummer, created_at: new Date().toISOString(), ...rij };
    db.haccp_records.push(nieuw);
    return { data: nieuw, error: null };
}

function nepDatabase() {
    return {
        auth: { getUser: async () => ({ data: { user: { id: 'kok-1', user_metadata: { name: 'Proefkok' } } } }) },
        from(tabel: string) {
            const eisen: ((r: Rij) => boolean)[] = [];
            let nieuw: Rij | null = null;
            const klaar = () => (nieuw ? bewaar(nieuw) : { data: (db[tabel] ?? []).filter((r) => eisen.every((e) => e(r))), error: null });
            const q = {
                select: () => q, order: () => q, limit: () => q, range: () => q,
                insert: (r: Rij) => { nieuw = r; return q; },
                eq: (k: string, v: unknown) => { eisen.push((r) => r[k] === v); return q; },
                in: (k: string, v: unknown[]) => { eisen.push((r) => v.includes(r[k])); return q; },
                not: (k: string) => { eisen.push((r) => r[k] != null); return q; },
                gte: (k: string, v: string) => { eisen.push((r) => String(r[k]) >= v); return q; },
                single: async () => klaar(),
                then: (ok: (a: ReturnType<typeof klaar>) => unknown) => Promise.resolve(klaar()).then(ok),
            };
            return q;
        },
    };
}
vi.mock('@/lib/supabase-server', () => ({ createServerSupabase: async () => nepDatabase() }));

import { GET as archief } from '@/app/api/haccp/archief/route';
import { POST as logCheck } from '@/app/api/haccp/log-check/route';
import { EventHaccpCard, LaatsteMetingen } from '@/components/events/EventHaccp';
import { generatePDF } from '@/lib/pdfGenerator';
import { bewaarMeting, haalKlusMetingen, rapportRegels } from './klusMetingen';
import { archiefUitMetingen, klusUitEvent, type HaccpMeting } from './metingen';

const KLUS = 7;
const DAG = '2027-01-14';
const basis = { organization_id: 'bedrijf-1', plan_item_id: null, check_type: 'kern', chef: null, notitie: '', status: 'ok', created_at: `${DAG}T16:05:00Z` };
/** Zoals ze tot december 2026 vanzelf ontstonden bij een geaccepteerde offerte. */
const klaargezet = (id: number, over: Rij = {}): Rij => ({
    ...basis, id, event_id: KLUS, wat: 'Proefgerecht — Uitgifte temperatuur', temp: 0, confirmed_by_user_id: null, auto_logged: true, ...over,
});
const gemeten = (id: number, over: Rij = {}): Rij => ({
    ...basis, id, event_id: KLUS, wat: 'Kippendij', temp: 78.4, chef: 'Proefkok', confirmed_by_user_id: 'kok-1', auto_logged: false, ...over,
});

beforeEach(() => {
    nummer = 100;
    db.organization_members = [{ user_id: 'kok-1', organization_id: 'bedrijf-1', status: 'active' }];
    db.events = [{ id: KLUS, organization_id: 'bedrijf-1', name: 'Proefklus', date: DAG }];
    /* De oudste klaargezette rijen hebben auto_logged = false. */
    db.haccp_records = [klaargezet(1), klaargezet(2, { auto_logged: false }), gemeten(3), gemeten(4, { event_id: 8, wat: 'Andere klus' })];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        const vraag = new Request(new URL(url, 'http://proef.test'), init) as unknown as NextRequest;
        return url.startsWith('/api/haccp/log-check') ? logCheck(vraag) : archief(vraag);
    });
});
afterEach(() => vi.unstubAllGlobals());

const rijen = (r: Rij[]) => r as unknown as HaccpMeting[];
const lijst = (metingen: HaccpMeting[] | null | undefined) => renderToStaticMarkup(createElement(LaatsteMetingen, { metingen, klusDag: DAG }));
const kaart = (metingen: HaccpMeting[] | null | undefined) =>
    renderToStaticMarkup(createElement(EventHaccpCard, { eventId: KLUS, metingen, klusDag: DAG, onGemeten: () => {} }));

describe('metingen van een klus', () => {
    it('zijn alleen de echte, van deze klus', async () => {
        expect((await haalKlusMetingen(KLUS)).map((m) => m.id)).toEqual([3]);
    });
    it('zijn er niet als er alleen klaargezette rijen zijn', async () => {
        db.haccp_records = [klaargezet(1), klaargezet(2)];
        expect(await haalKlusMetingen(KLUS)).toEqual([]);
    });
    it('geven een fout als het laden mislukt, geen lege lijst', async () => {
        vi.stubGlobal('fetch', async () => new Response('{}', { status: 500 }));
        await expect(haalKlusMetingen(KLUS)).rejects.toThrow();
    });
});

describe('snelle meting', () => {
    it('staat daarna in het archief van /haccp, met de naam van wie hem deed', async () => {
        const m = await bewaarMeting({ eventId: KLUS, wat: 'Procureur', temp: 82.5, soort: 'kern' });
        expect(m).toMatchObject({ wat: 'Procureur', temp: 82.5, confirmed_by_user_id: 'kok-1', auto_logged: false });

        const { metingen, klussen } = await (await archief(new Request('http://proef.test/api/haccp/archief') as unknown as NextRequest)).json();
        const dossier = archiefUitMetingen(metingen, klussen.map(klusUitEvent)).find((d) => d.event.title === 'Proefklus');
        expect(dossier?.checks.map((c) => c.label)).toContain('Procureur');
        expect(dossier?.logEntries[`m${m.id}`]).toMatchObject({ val: '82,5°C', by: 'Proefkok' });
    });
    it('geeft een fout als hij niet bewaard is', async () => {
        vi.stubGlobal('fetch', async () => new Response('{}', { status: 500 }));
        await expect(bewaarMeting({ eventId: KLUS, wat: 'Procureur', temp: 82.5, soort: 'kern' })).rejects.toThrow();
    });
});

describe('op het scherm', () => {
    it('staat bij een lege klus één zin en geen temperatuur', () => {
        for (const html of [lijst([]), kaart([])]) {
            expect(html).toContain('Er is voor deze klus nog niets gemeten.');
            expect(html).not.toMatch(/\d°C/);
        }
    });
    it('staat er niet "nog niets gemeten" als het laden mislukte', () => {
        for (const html of [lijst(null), kaart(null)]) {
            expect(html).toContain('De metingen zijn niet geladen.');
            expect(html).not.toContain('nog niets gemeten');
        }
    });
    it('staat er tijdens het laden niet dat het mislukt is of dat er niets is', () => {
        for (const html of [lijst(undefined), kaart(undefined)]) {
            expect(html).toContain('Metingen laden…');
            expect(html).not.toMatch(/niet geladen|nog niets gemeten/);
        }
    });
    it('telt en toont de echte metingen, nieuwste eerst', () => {
        const metingen = rijen([gemeten(3), gemeten(5, { wat: 'Vriezer', check_type: 'bewaring', temp: -18.5, created_at: `${DAG}T17:00:00Z` })]);
        expect(kaart(metingen)).toMatch(/· 2\b/);
        for (const html of [lijst(metingen), kaart(metingen)]) {
            expect(html).toContain('78,4°C');
            expect(html.indexOf('Vriezer')).toBeLessThan(html.indexOf('Kippendij'));
            expect(html).toContain('-18,5°C');
        }
    });
});

describe('pdf uit de hub', () => {
    it('bevat alleen echte metingen, met de tijd van de klok hier', () => {
        expect(rapportRegels(rijen(db.haccp_records.slice(0, 3)), DAG)).toEqual([
            { tijd: '17:05', wat: 'Kippendij', type: 'Kerntemp', temp: '78,4', status: 'ok', chef: 'Proefkok', notitie: '' },
        ]);
    });
    it('maakt van een controle zonder temperatuur geen 0 graden', () => {
        const [regel] = rapportRegels(rijen([gemeten(6, { wat: 'Handen', check_type: 'handhygiene', temp: null, notitie: 'Gewassen' })]), DAG);
        expect(regel).toMatchObject({ temp: null, status: 'genoteerd', notitie: 'Gewassen' });
    });
    it('komt er niet zonder metingen', async () => {
        await expect(generatePDF({ type: 'haccp', eventName: 'Proefklus', records: [] })).rejects.toThrow(/geen metingen/i);
    });
});

describe('broncode van de klushub', () => {
    it('leest en schrijft haccp_records niet zelf', () => {
        const hub = readFileSync(path.resolve(__dirname, '../../app/events/[id]/hub/page.tsx'), 'utf8');
        expect(hub).not.toContain("from('haccp_records')");
    });
});
