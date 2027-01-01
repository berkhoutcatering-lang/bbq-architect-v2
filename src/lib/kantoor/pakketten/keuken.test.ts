import { createClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { laadKeukenDagen } from './keuken';

const dag = '2027-01-07';
const prep = { id: 1, status: 'planned', done: false, dagen: 2, events: { date: '2027-01-09' },
    duration_min: 12.5, recipe_step_id: 'stap', batch_key: null, scheduled_at: '2027-01-06T15:00:00Z' };
const los = { id: 90, status: 'planned', done: false, dagen: 1, duration_min: 20, batch_key: 'bestelling:55:2027-01-08:1' };

/** Lokale antwoorden, één rij per pagina. Geen netwerk of echte sleutels. */
function bron(opdrachten: object[], keuken: object[], fout = '', bezoeken: string[] = []) {
    return createClient('https://voorbeeld.invalid', 'test', {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        global: { fetch: async (url, opts) => {
            const u = new URL(String(url));
            const q = u.searchParams;
            expect(opts?.method).toBe('GET');
            expect(u.pathname.endsWith('/prep_tasks')).toBe(true);
            expect(q.get('organization_id')).toBe('eq.winkel');
            expect(q.get('select')).not.toMatch(/text|naam|name|email|telefoon|order_id/i);
            expect(q.get('order')).toBe('id.asc');
            expect(new Headers(opts?.headers).get('prefer')).toContain('count=exact');
            const gekoppeld = !!q.get('select')?.includes('events!');
            bezoeken.push(gekoppeld ? 'voorbereiding' : 'los');
            expect(q.get('or')).toContain('done,skipped');
            if (gekoppeld) {
                expect(q.get('components.organization_id')).toBe('eq.winkel');
                expect(q.get('done')).toBe('not.is.true');
                expect(q.get('events.organization_id')).toBe('eq.winkel');
                expect(q.get('events.date')).toBe('gte.' + dag);
                expect(q.get('events.winkel_moment_id')).toBe('is.null');
                expect(q.get('events.or')).toContain('geannuleerd,cancelled');
            } else {
                expect(q.get('event_id')).toBe('is.null');
                expect(q.get('batch_key')).toBe('like.bestelling:%');
            }
            const i = Number(q.get('offset'));
            const rijen = gekoppeld ? opdrachten : keuken;
            if (fout === 'server') return new Response('', { status: 403 });
            if (i > rijen.length) throw Error('Onverwacht verzoek');
            const n = rijen.length + Number(!!i && fout === 'gewijzigd');
            const regels = i && fout === 'afgekapt' ? [] : rijen.slice(i, i + 1);
            return Response.json(regels, { headers: fout === 'geen totaal' ? {} : { 'content-range': i + '-' + i + '/' + n } });
        } },
    });
}
describe('Deel van de keukenplanning voor één of twee productiedagen', () => {
    it('telt alleen open werk op de gekozen dag en gebruikt de verplaatste opdrachtdatum', async () => {
        const db = bron([
            prep,
            { ...prep, id: 2, dagen: -2, duration_min: 8, recipe_step_id: null, components: { prep_minutes: 8 } },
            { ...prep, id: 3, recipe_step_id: null, duration_min: 30 },
            { ...prep, id: 4, status: 'skipped' },
            { ...prep, id: 5, done: true },
            { ...prep, id: 6, dagen: 1 },
            { ...prep, id: 7, batch_key: 'bestelronde:3:2027-01-07' },
            { ...prep, id: 8, dagen: null, scheduled_at: null },
            { ...prep, id: 9, dagen: null, scheduled_at: '2027-01-06T23:15:00Z', duration_min: 5 },
        ], [
            los,
            { ...los, id: 91, batch_key: 'bestelling:56:2027-01-08' },
            { ...los, id: 92, dagen: 0 },
            { ...los, id: 93, status: 'done' },
        ]);
        expect(await laadKeukenDagen(db, 'winkel', [dag])).toEqual([{ bekend: 46, onbekend: 2 }]);
    });
    it('leest beide bronnen één keer en houdt de volgorde van de gevraagde dagen aan', async () => {
        const bezoeken: string[] = [];
        const db = bron([prep], [{ ...los, dagen: 0 }], '', bezoeken);
        expect(await laadKeukenDagen(db, 'winkel', ['2027-01-08', dag])).toEqual([
            { bekend: 20, onbekend: 0 }, { bekend: 13, onbekend: 0 },
        ]);
        expect(bezoeken.sort()).toEqual(['los', 'voorbereiding']);
    });
    it('leest geen dubbele of lege dagen', async () => {
        const bezoeken: string[] = [];
        const db = bron([], [], '', bezoeken);
        for (const dagen of [[], [dag, dag], [dag, '2027-01-08', '2027-01-09']])
            expect(await laadKeukenDagen(db, 'winkel', dagen)).toBeNull();
        expect(bezoeken).toHaveLength(0);
    });
    it('breekt beide verzoeken na zes seconden af, ook als een bron blijft hangen', async () => {
        vi.useFakeTimers();
        try {
            const signalen: AbortSignal[] = [];
            const db = createClient('https://voorbeeld.invalid', 'test', {
                auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
                global: { fetch: (_url, init) => {
                    if (init?.signal) signalen.push(init.signal);
                    return new Promise<Response>(() => {});
                } },
            });
            const uit = laadKeukenDagen(db, 'winkel', [dag, '2027-01-08']);
            await vi.advanceTimersByTimeAsync(5999);
            expect(signalen.map(s => s.aborted)).toEqual([false, false]);
            await vi.advanceTimersByTimeAsync(1);
            expect(await uit).toBeNull();
            expect(signalen.map(s => s.aborted)).toEqual([true, true]);
        } finally {
            vi.useRealTimers();
        }
    });
    it('een lege leesbare dag verschilt van een onleesbare bron', async () => {
        expect(await laadKeukenDagen(bron([], []), 'winkel', [dag])).toEqual([{ bekend: 0, onbekend: 0 }]);
        expect(await laadKeukenDagen(bron([], []), 'winkel', ['2027-02-29'])).toBeNull();
        expect(await laadKeukenDagen(bron([], []), '', [dag])).toBeNull();
        expect(await laadKeukenDagen(bron([prep, prep], []), 'winkel', [dag])).toBeNull();
        expect(await laadKeukenDagen(bron([], [{ ...los, batch_key: 'bestelling:?' }]), 'winkel', [dag])).toBeNull();
    });
    for (const f of ['afgekapt', 'gewijzigd', 'server', 'geen totaal'])
        it('geeft geen schijnbaar vrije minuten bij ' + f, async () => {
            expect(await laadKeukenDagen(bron([prep, { ...prep, id: 2 }], [los], f), 'winkel', [dag])).toBeNull();
        });
});
