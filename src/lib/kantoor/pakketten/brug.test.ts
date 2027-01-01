import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GET, POST } from '@/app/api/public-mailvoorkeur/weekpakket/route';
import { createServiceSupabase } from '@/lib/supabase-server';
vi.mock('@/lib/supabase-server',()=>({createServiceSupabase:vi.fn()}));
const sleutel='x'.repeat(48);
const org='11111111-1234-4321-8543-000000000001';
const invoer={pakket:'11111111-1234-4321-8543-000000000002',sleutel:'11111111-1234-4321-8543-000000000003',
    naam:'Test',telefoon:'0600000000',vak:0,aantal:1};
const aanroep=(body?:unknown,auth=sleutel)=>new Request('https://voorbeeld.invalid/api/public-mailvoorkeur/weekpakket',{
    headers:{authorization:'Bearer '+auth,'Content-Type':'application/json'},method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,
});
const rpc=vi.fn();
beforeEach(()=>{
    vi.stubEnv('HB_WEEKPAKKET','aan');vi.stubEnv('HB_WEEKPAKKET_ONLINE','aan');
    vi.stubEnv('HB_WEEKPAKKET_SLEUTEL',sleutel);vi.stubEnv('HB_WEEKPAKKET_ORGANISATIE_ID',org);
    vi.mocked(createServiceSupabase).mockReturnValue({rpc} as unknown as ReturnType<typeof createServiceSupabase>);
});
afterEach(()=>{vi.unstubAllEnvs();vi.clearAllMocks();});
it('weigert ongeldige serversleutels en uitgeschakelde online verkoop',async()=>{
    expect((await GET(aanroep(undefined,'fout'))).status).toBe(404);
    vi.stubEnv('HB_WEEKPAKKET_ONLINE','uit');
    expect((await POST(aanroep(invoer))).status).toBe(404);
    expect(rpc).not.toHaveBeenCalled();
});
it('weigert een meegegeven prijs, verkeerde organisatie, ongeldige aantallen en telefoons',async()=>{
    for(const fout of [{prijs:1},{org},{aantal:11},{aantal:0},{telefoon:'1'},{sleutel:''}]){
        expect((await POST(aanroep({...invoer,...fout}))).status).toBe(422);
    }
    expect(rpc).not.toHaveBeenCalled();
});
it('houdt de website beperkt tot de afhaalcode en de winkelprijs van de order',async()=>{
    rpc.mockReturnValueOnce({abortSignal:async()=>({data:{code:'HB-01',bedrag:1234,naam:'Test'}})});
    const r=await POST(aanroep(invoer));
    expect(await r.json()).toEqual({code:'HB-01',bedrag:1234});
    expect(rpc).toHaveBeenCalledWith('weekactie_reserveer',expect.objectContaining({p_org:org,p_actie:invoer.pakket,p_sleutel:invoer.sleutel}));
});
it('onderscheidt een volle actie van een onbekende uitkomst',async()=>{
    rpc.mockReturnValueOnce({abortSignal:async()=>({data:null,error:null})});
    expect((await POST(aanroep(invoer))).status).toBe(409);
    rpc.mockReturnValueOnce({abortSignal:async()=>({data:null,error:{}})});
    expect((await POST(aanroep(invoer))).status).toBe(503);
});
