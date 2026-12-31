import { describe, expect, it, vi } from 'vitest';

const lid = vi.hoisted(() => ({ nu: { supabase: {}, orgId: 'org' as string | null, isAdmin: false } }));
const geladen = vi.hoisted(() => vi.fn(async () => ({ ok: true })));
vi.mock('@/app/verkoop/toonbank/_lib/lid', () => ({ toonbankLid: async () => lid.nu }));
vi.mock('@/lib/kantoor/cijfers/laden', () => ({ laadCijfers: geladen }));
vi.mock('@/lib/kantoor/week/laden', () => ({ laadWeek: async () => ({ stappen: ['x'], rapport: { cents: 12345 }, mist: ['de omzet', 'de opdrachten'] }) }));
vi.mock('@/lib/kantoor/kamerblad/laden', () => ({ laadBlad: geladen, laadKlant: geladen }));
vi.mock('@/lib/onderhoud/toegang', () => ({ onderhoudGebruiker: async () => null }));
vi.mock('@/lib/supabase-server', () => ({ createServiceSupabase: () => ({}) }));

const routes = {
    cijfers: async () => (await import('./cijfers/route')).GET(),
    factuur: async () => (await import('./ruimte/[kamer]/route')).GET(new Request('http://localhost/'), { params: Promise.resolve({ kamer: 'factuur' }) }),
};

describe.each(Object.entries(routes))('%s', (_naam, haal) => {
    it('geeft een medewerker niets, en leest ook niets', async () => {
        geladen.mockClear(); lid.nu = { supabase: {}, orgId: 'org', isAdmin: false };
        expect((await haal()).status).toBe(403);
        expect(geladen).not.toHaveBeenCalled();
    });
    it('werkt voor de eigenaar', async () => {
        lid.nu = { supabase: {}, orgId: 'org', isAdmin: true };
        expect((await haal()).status).toBe(200);
    });
});

describe('de week', () => {
    const haal = async (isAdmin: boolean) => { lid.nu = { supabase: {}, orgId: 'org', isAdmin }; return (await (await import('./week/route')).GET()).json(); };
    it('mag een medewerker inrichten, zonder de omzet', async () => {
        expect(await haal(false)).toEqual({ stappen: ['x'], rapport: null, mist: ['de opdrachten'] });
    });
    it('toont de eigenaar de omzet wel', async () => { expect((await haal(true)).rapport.cents).toBe(12345); });
});
