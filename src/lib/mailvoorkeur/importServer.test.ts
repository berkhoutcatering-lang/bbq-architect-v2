import {afterEach,beforeEach,it,expect,vi} from 'vitest';
import {controleerHistorie} from '@/app/kantoor/week/mail/historie/actions';
import {kop} from './import';

const org='11111111-1234-4321-8543-000000000001',gebruiker='11111111-1234-4321-8543-000000000002';
const csv=kop+'\na@example.invalid;contact;specials;;';
const rpc=vi.hoisted(()=>vi.fn(()=>({abortSignal:async()=>({data:{aantal:1,bestaand:0,geblokkeerd:0},error:null})})));
vi.mock('@/lib/supabase-server',()=>({
    createServiceSupabase:()=>({rpc}),
    createServerSupabase:()=>({
        auth:{getUser:async()=>({data:{user:{id:gebruiker}}})},
        from:()=>({select:()=>({eq:()=>({eq:()=>({single:async()=>({data:{role:'Admin',status:'active'}})})})})}),
    }),
}));
beforeEach(()=>{
    vi.stubEnv('HB_MAIL_HISTORIE_EIGENAAR_ID',gebruiker);
    vi.stubEnv('HB_MAIL_ORGANISATIE_ID',org);
    vi.stubEnv('HB_MAIL_TOKEN_SLEUTEL','x'.repeat(48));
    rpc.mockClear();
});
afterEach(()=>{vi.unstubAllEnvs();vi.useRealTimers();});
it('blokkeert een andere winkel en bewerkt alleen de getekende proef',async()=>{
    expect(await controleerHistorie({org:gebruiker,gebruiker},csv)).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
    const proef=await controleerHistorie({org,gebruiker},csv);
    expect(proef).toHaveProperty('zegel');
    expect(JSON.stringify(proef)).not.toContain('@');
    expect(rpc).toHaveBeenCalledWith('mail_historie',expect.objectContaining({p_akkoord:null}));
    expect(await controleerHistorie({org,gebruiker},csv.replace('a@','b@'),proef)).toBeNull();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(await controleerHistorie({org,gebruiker},csv,proef)).toBe('verwerkt');
    expect(rpc).toHaveBeenLastCalledWith('mail_historie',expect.objectContaining({p_akkoord:expect.objectContaining({aantal:1})}));
});
it('blokkeert verwerking na vijf minuten',async()=>{
    vi.useFakeTimers();
    const proef=await controleerHistorie({org,gebruiker},csv);
    vi.advanceTimersByTime(300000);
    expect(await controleerHistorie({org,gebruiker},csv,proef)).toBeNull();
    expect(rpc).toHaveBeenCalledTimes(1);
});
