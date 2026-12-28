/** De wegwijzer voor iemand die alleen telt. Alle gegevens verzonnen. */
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

let user: { id: string } | null;
let lid: { organizations: { onboarding_completed: boolean } } | null;
let ledenfout: { message: string } | null;
let telOrg: { data: string | null; error: { code: string } | null };
let gevraagd: string[];
let ververst: boolean;
type Cookies = { setAll(c: { name: string; value: string; options: object }[]): void };
vi.mock('@supabase/ssr', () => ({ createServerClient: (_u: string, _k: string, o: { cookies: Cookies }) => ({
    auth: { getUser: async () => { if (ververst) o.cookies.setAll([{ name: 'sb-inlog', value: 'nieuw', options: {} }]); return { data: { user }, error: null }; } },
    from: (t: string) => { const q: Record<string, unknown> = { maybeSingle: async () => { gevraagd.push(t); return { data: lid, error: ledenfout }; } }; for (const f of ['select', 'eq', 'limit']) q[f] = () => q; return q; },
    rpc: async (n: string) => { gevraagd.push(n); return telOrg; },
}) }));
import { proxy } from './proxy';

const ga = async (pad: string, cookies: Record<string, string> = {}) => {
    const r = await proxy(new NextRequest(`http://localhost${pad}`, { headers: { cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ') } }));
    return { status: r.status, naar: r.headers.get('location')?.replace('http://localhost', '') ?? null, cookie: (n: string) => r.cookies.get(n)?.value };
};
beforeEach(() => { user = { id: 'u' }; lid = null; ledenfout = null; telOrg = { data: 'org', error: null }; gevraagd = []; ververst = false; });

describe('Een teller', () => {
    it.each([['/'], ['/geld'], ['/voorraad'], ['/m/uitpakkenanders']])('%s: naar het uitpakken', async (pad) => {
        const r = await ga(pad);
        expect([r.status, r.naar, r.cookie('ba_tel')]).toEqual([307, '/m/uitpakken', 'u']);
    });
    it.each([['/m/uitpakken'], ['/m/uitpakken/abc']])('%s: gewoon door', async (pad) => { expect(await ga(pad)).toMatchObject({ status: 200, naar: null }); });
    it('een ververste inlog gaat mee, anders ben je na de omweg uitgelogd', async () => {
        ververst = true;
        expect((await ga('/geld')).cookie('sb-inlog')).toBe('nieuw');
        expect((await ga('/api/send-email', { ba_tel: 'u' })).cookie('sb-inlog')).toBe('nieuw');
    });
    it('van de API alleen het aannemen van een uitnodiging', async () => {
        expect((await ga('/api/send-email', { ba_tel: 'u' })).status).toBe(403);
        expect((await ga('/api/org/accept-invite', { ba_tel: 'u' })).status).toBe(200);
        expect((await ga('/api/invite/lookup', { ba_tel: 'u' })).status).toBe(200);
        expect(gevraagd).toEqual([]);
    });
    it('begint geen eigen bedrijf via onboarding', async () => { expect((await ga('/onboarding', { ba_tel: 'u' })).naar).toBe('/m/uitpakken'); });
    it('het recht is weg: het vinkje ook', async () => {
        telOrg = { data: null, error: null };
        const r = await ga('/', { ba_tel: 'u' });
        expect([r.status, r.naar, r.cookie('ba_tel')]).toEqual([200, null, '']);
    });
    it('het vinkje van een ander telt niet', async () => { expect((await ga('/api/send-email', { ba_tel: 'v' })).status).toBe(200); });
});

describe('Een lid merkt niets', () => {
    it('met het vinkje: geen enkele vraag, ook als er een oud tellersvinkje ligt', async () => {
        for (const pad of ['/geld', '/api/send-email', '/onboarding']) expect(await ga(pad, { ba_onb: 'u', ba_tel: 'u' })).toMatchObject({ status: 200, naar: null });
        expect(gevraagd).toEqual([]);
    });
    it('zonder het vinkje: dezelfde ene vraag als altijd', async () => {
        lid = { organizations: { onboarding_completed: true } };
        const r = await ga('/geld', { ba_tel: 'u' });
        expect([r.status, r.cookie('ba_onb'), r.cookie('ba_tel')]).toEqual([200, 'u', '']);
        expect(gevraagd).toEqual(['organization_members']);
    });
    it('onboarding nog niet af: daarheen, zonder rondje', async () => {
        lid = { organizations: { onboarding_completed: false } };
        const r = await ga('/geld', { ba_tel: 'u' });
        expect([r.naar, r.cookie('ba_tel')]).toEqual(['/onboarding', '']);
    });
    it('de ledenvraag mislukt: gewoon door, en geen tweede vraag', async () => {
        ledenfout = { message: 'even weg' };
        expect(await ga('/geld')).toMatchObject({ status: 200, naar: null });
        expect(gevraagd).toEqual(['organization_members']);
    });
});

it('zonder de migratie gaat iemand zonder bedrijf gewoon door, zoals altijd', async () => {
    telOrg = { data: null, error: { code: 'PGRST202' } };
    const r = await ga('/');
    expect([r.status, r.naar, r.cookie('ba_tel')]).toEqual([200, null, undefined]);
});
it('niet ingelogd: naar inloggen, behalve om een uitnodiging te bekijken', async () => {
    user = null;
    expect((await ga('/m/uitpakken')).naar).toBe('/login?redirect=%2Fm%2Fuitpakken');
    expect((await ga('/api/invite/lookup')).status).toBe(200);
});
