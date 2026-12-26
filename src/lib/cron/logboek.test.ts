import { describe, expect, it, vi } from 'vitest';

const insert = vi.fn(async (_rij: Record<string, unknown>) => ({ error: null as null | { message: string } }));
vi.mock('@/lib/supabase-server', () => ({ createServiceSupabase: () => ({ from: () => ({ insert }) }) }));

import { beoordeel, metLogboek } from './logboek';

describe('beoordeel', () => {
    it('gelukt bij een gewoon antwoord', () => {
        expect(beoordeel(200, { ok: true })).toEqual({ gelukt: true, melding: null });
        expect(beoordeel(200, null)).toEqual({ gelukt: true, melding: null });
    });
    it('mislukt bij een foutstatus, met de foutmelding', () => {
        expect(beoordeel(500, { error: 'db weg' })).toEqual({ gelukt: false, melding: 'db weg' });
        expect(beoordeel(502, null)).toEqual({ gelukt: false, melding: 'HTTP 502' });
    });
    it('mislukt bij ok: false', () => {
        expect(beoordeel(200, { ok: false })).toEqual({ gelukt: false, melding: 'ok: false' });
    });
    it('zegt bij ok: false waarom, als de taak dat meestuurt', () => {
        expect(beoordeel(200, { ok: false, mislukt: 1, fouten: ['mail 12: 1 bijlage te groot en niet bewaard, de rest wel'] }))
            .toEqual({ gelukt: false, melding: '1 mislukt: mail 12: 1 bijlage te groot en niet bewaard, de rest wel' });
    });
    it('zegt bij ok: false hoeveel er mislukten, als er geen reden bij staat', () => {
        expect(beoordeel(200, { ok: false, mislukt: 4 })).toEqual({ gelukt: false, melding: '4 mislukt' });
    });
    it('een eigen foutmelding van de taak gaat voor', () => {
        expect(beoordeel(200, { ok: false, error: 'Gmail is niet gekoppeld', mislukt: 1 })).toEqual({ gelukt: false, melding: 'Gmail is niet gekoppeld' });
    });
    it('mislukt als er gebruikers mislukten, ook bij status 200 (de mailtaak)', () => {
        expect(beoordeel(200, { gebruikers: 1, gelukt: 0, mislukt: 1, fouten: ['Gmail-toegang verlopen'] }))
            .toEqual({ gelukt: false, melding: '1 van 1 mislukt: Gmail-toegang verlopen' });
    });
});

describe('metLogboek', () => {
    it('schrijft één regel en geeft het antwoord ongewijzigd terug', async () => {
        insert.mockClear();
        const taak = metLogboek('test', async () => Response.json({ ok: true, aantal: 3 }));
        const res = await taak(new Request('http://x'));
        expect(await res.json()).toEqual({ ok: true, aantal: 3 });
        expect(insert).toHaveBeenCalledTimes(1);
        expect(insert.mock.calls[0][0]).toMatchObject({ taak: 'test', gelukt: true, http_status: 200, uitslag: { ok: true, aantal: 3 } });
    });
    it('schrijft niets bij een afgewezen aanroep zonder geheim', async () => {
        insert.mockClear();
        const taak = metLogboek('test', async () => Response.json({ error: 'Forbidden' }, { status: 403 }));
        expect((await taak(new Request('http://x'))).status).toBe(403);
        expect(insert).not.toHaveBeenCalled();
    });
    it('een kapot logboek breekt de taak niet', async () => {
        insert.mockImplementationOnce(async (_rij: Record<string, unknown>) => { throw new Error('tabel bestaat niet'); });
        const taak = metLogboek('test', async () => Response.json({ ok: true }));
        expect((await taak(new Request('http://x'))).status).toBe(200);
    });
    it('logt een crash en gooit hem door', async () => {
        insert.mockClear();
        const taak = metLogboek('test', async () => { throw new Error('boem'); });
        await expect(taak(new Request('http://x'))).rejects.toThrow('boem');
        expect(insert.mock.calls[0][0]).toMatchObject({ gelukt: false, melding: 'boem' });
    });
});
