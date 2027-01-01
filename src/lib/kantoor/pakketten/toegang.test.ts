import { beforeEach, expect, it, vi } from 'vitest';
import { leesActieBron, leesPakketVoorraad } from '@/app/kantoor/week/pakketten/actions';
import { createServerSupabase } from '@/lib/supabase-server';
import { laadKeukenDagen } from './keuken';
import { laadBuffers } from './buffer';
import { laadKassaverkoop } from './verkoop';
import { laadBron } from './laden';

vi.mock('@/lib/supabase-server', () => ({ createServerSupabase: vi.fn() }));
vi.mock('./laden', () => ({ laadBron: vi.fn() }));

const winkel = '03fd0000-d901-4252-8340-b0bd69494034';
beforeEach(() => vi.clearAllMocks());

function bron(ingelogd = true, lid = true) {
    const filter = vi.fn().mockReturnThis();
    const db = {
        auth: { getUser: async () => ({ data: { user: ingelogd ? { id:'maker' } : null } }) },
        from: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), eq: filter,
        maybeSingle: async () => ({ data:lid ? { organization_id:winkel } : null, error:null }),
    };
    vi.mocked(createServerSupabase).mockResolvedValue(db as never);
    return db;
}

it('leest geen voorraad bij ongeldige invoer, uitloggen of een andere winkel', async () => {
    expect(await leesPakketVoorraad('willekeurige invoer')).toHaveProperty('error');
    expect(createServerSupabase).not.toHaveBeenCalled();
    const db = bron(false);
    expect(await leesPakketVoorraad(winkel)).toHaveProperty('error');
    expect(db.from).not.toHaveBeenCalled();
    bron(true, false);
    expect(await leesPakketVoorraad(winkel)).toHaveProperty('error');
    expect(laadBron).not.toHaveBeenCalled();
});
it('leest via het actieve lidmaatschap en de gebruikersclient', async () => {
    const db = bron();
    vi.mocked(laadBron).mockResolvedValue({ producten:[], gelezen:123 });
    expect(await leesPakketVoorraad(winkel)).toEqual({ organisatie:winkel, gebruiker:'maker', data:{ producten:[], gelezen:123 } });
    expect(db.from).toHaveBeenCalledWith('organization_members');
    expect(db.eq.mock.calls).toEqual([['user_id','maker'], ['status','active'], ['organization_id',winkel]]);
    expect(laadBron).toHaveBeenCalledWith(db, winkel);
});

vi.mock('./keuken', () => ({ laadKeukenDagen:vi.fn() }));
vi.mock('./buffer', () => ({ laadBuffers:vi.fn() }));
vi.mock('./verkoop', () => ({ laadKassaverkoop:vi.fn() }));

it('houdt de extra bronnen achter dezelfde sessie- en winkelcontrole', async () => {
    bron(true,false);
    expect(await leesActieBron(winkel)).toHaveProperty('error');
    expect(laadKeukenDagen).not.toHaveBeenCalled();
    expect(laadKassaverkoop).not.toHaveBeenCalled();
    expect(laadBuffers).not.toHaveBeenCalled();
    const db = bron();
    vi.mocked(laadBron).mockResolvedValue({ producten:[{id:'p',naam:'Kaas',eenheid:'gram',vrij:900}], gelezen:123 });
    vi.mocked(laadKeukenDagen).mockResolvedValue(null);
    vi.mocked(laadKassaverkoop).mockResolvedValue({p:2,verborgen:15});
    vi.mocked(laadBuffers).mockResolvedValue({p:50,verborgen:400});
    const r = await leesActieBron(winkel);
    expect(r).toMatchObject({ organisatie:winkel, gebruiker:'maker', data:{ taken:null,kassa:{p:2},buffers:{p:50} } });
    expect(JSON.stringify(r)).not.toContain('verborgen');
    expect(laadKeukenDagen).toHaveBeenCalledWith(db,winkel,[expect.any(String),expect.any(String)]);
    expect(laadKassaverkoop).toHaveBeenCalledWith(db,winkel,expect.any(Date));
    expect(laadBuffers).toHaveBeenCalledWith(db,winkel,expect.any(Date));
});
