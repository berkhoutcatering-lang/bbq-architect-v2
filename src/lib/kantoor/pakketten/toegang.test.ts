import { beforeEach, expect, it, vi } from 'vitest';
import { leesPakketVoorraad } from '@/app/kantoor/week/pakketten/actions';
import { createServerSupabase } from '@/lib/supabase-server';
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
