import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { maakBezorger, planKenmerk, verwerkVolgende, type CampagneBron } from './campagneServer';
import { createServiceSupabase } from '@/lib/supabase-server';

vi.mock('@/lib/supabase-server', () => ({createServiceSupabase:vi.fn()}));

const id = '24d7c89e-5a51-4bfc-a0cc-b1ccdea3f357';
const org = '081c84be-b787-4bdb-b30c-19a2bc8f1716';
const op = Date.parse('2027-01-01T09:00Z');
const inhoud = {
    org, campagne:'2bad2cce-25ae-4878-847c-de113c86cf68', inschrijving:'40d30dab-b58a-4914-b711-08bbfc9f2574',
    email:'proef@example.invalid', afmeldToken:'X'.repeat(32), onderwerp:'Voor twee', tekst:'Hoi,\nOnze proefbox.',
    van:'winkel@example.invalid', website:'https://winkel.example.invalid', versie:3, doel:'specials', op,
};
const reactie = vi.fn();
const rpc = vi.fn(()=>({abortSignal:reactie}));
const send = vi.fn();
const dienst = {van:inhoud.van, website:inhoud.website, bezorg:maakBezorger({emails:{send}},inhoud.van)};
const sleutel = planKenmerk(inhoud);
function opslag(taak:unknown = inhoud):CampagneBron {
    let open = true;
    return {
        async claim() {
            if (!open) return null;
            open = false;
            return {id,inhoud:taak};
        },
        toegestaan:vi.fn(async (taakId:string,k:string)=>taakId===id && k===sleutel),
        afronden:vi.fn(async ()=>{}),
    };
}
beforeEach(()=>{
    vi.stubEnv('HB_MAIL_BRUG','aan');
    vi.stubEnv('HB_MAIL_SLEUTEL','test'.repeat(12));
    vi.stubEnv('HB_MAIL_ORGANISATIE_ID',org);
    vi.mocked(createServiceSupabase).mockReturnValue({rpc} as never);
    reactie.mockResolvedValue({data:true,error:null});
    send.mockResolvedValue({data:{id:'proef'},error:null});
});
afterEach(()=>{ vi.unstubAllEnvs(); vi.clearAllMocks(); });

it('claimt eenmaal en levert alleen individuele tekst met persoonlijke afmelding na de laatste controle',async()=>{
    const bron = opslag();
    const uitkomsten = await Promise.all([verwerkVolgende(bron,dienst,()=>op),verwerkVolgende(bron,dienst,()=>op)]);
    expect(uitkomsten.sort()).toEqual(['leeg','overgedragen']);
    expect(rpc).toHaveBeenCalledWith('mail_mag_verzenden',expect.objectContaining({p_doel:'specials',p_email:inhoud.email}));
    expect(send).toHaveBeenCalledTimes(1);
    const [mail,opties]=send.mock.calls[0];
    expect(mail).toEqual({from:inhoud.van,to:[inhoud.email],subject:inhoud.onderwerp,
        text:expect.stringContaining(inhoud.website+'/afmelden?token='+inhoud.afmeldToken+'&doel=specials')});
    expect(opties.idempotencyKey).toMatch(/^weekendmail-[0-9a-f]{64}$/);
    expect(bron.afronden).toHaveBeenCalledWith(id,'overgedragen');
    expect(vi.mocked(bron.toegestaan).mock.invocationCallOrder[0]).toBeLessThan(rpc.mock.invocationCallOrder[0]);
    expect(rpc.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(bron.toegestaan).mock.invocationCallOrder[1]);
    expect(vi.mocked(bron.toegestaan).mock.invocationCallOrder[1]).toBeLessThan(send.mock.invocationCallOrder[0]);
});

it('weigert wijzigingen na het akkoord, verkeerde doeleinden en vervangende afmeldlinks',async()=>{
    for (const wijziging of [
        {org:id},{campagne:id},{inschrijving:id},{op:op-1},{email:'tweede@example.invalid'},
        {onderwerp:'Nieuw'},{tekst:'Andere prijs'},{afmeldToken:'Y'.repeat(32)},{versie:4},{doel:'afhaalmoment'},
        {website:'https://anders.example.invalid'},{van:'anders@example.invalid'},{bcc:'ander@example.invalid'},
    ]) expect(await verwerkVolgende(opslag({...inhoud,...wijziging}),dienst,()=>op)).toBe('geblokkeerd');
    expect(send).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
});

it('blokkeert bij een te vroege of verlopen taak, late afmelding of onbereikbaar register',async()=>{
    for (const nu of [op-1,op+900000]) expect(await verwerkVolgende(opslag(),dienst,()=>nu)).toBe('geblokkeerd');
    for (const result of [{data:false},{data:'true'},{data:null},{data:true,error:'fout'}]){
        reactie.mockResolvedValueOnce(result);
        expect(await verwerkVolgende(opslag(),dienst,()=>op)).toBe('geblokkeerd');
    }
    let i=0;
    expect(await verwerkVolgende(opslag(),dienst,()=>++i>2 ? op+900000 : op)).toBe('geblokkeerd');
    vi.stubEnv('HB_MAIL_BRUG','');
    expect(await verwerkVolgende(opslag(),dienst,()=>op)).toBe('gestopt');
    expect(send).not.toHaveBeenCalled();
});

it('geeft geen automatische tweede poging na een onduidelijk antwoord of een mislukte registratie',async()=>{
    for (const r of [{error:null,data:null},{error:'fout',data:{id:'onduidelijk'}}]){
        send.mockResolvedValueOnce(r);
        const bron = opslag();
        expect(await verwerkVolgende(bron,dienst,()=>op)).toBe('onzeker');
        expect(await verwerkVolgende(bron,dienst,()=>op)).toBe('leeg');
    }
    send.mockRejectedValueOnce(Error(inhoud.email));
    expect(await verwerkVolgende(opslag(),dienst,()=>op)).toBe('onzeker');
    const bron = opslag();
    bron.afronden = async ()=>{throw Error('opslag');};
    expect(await verwerkVolgende(bron,dienst,()=>op)).toBe('onzeker');
    expect(send).toHaveBeenCalledTimes(4);
});
it('weert ongeldige briefkoppen, adressen en persoonlijke sleutels', async()=>{
    const mail = {aan:inhoud.email,tekst:inhoud.tekst,onderwerp:inhoud.onderwerp,kenmerk:'test-1'};
    for (const w of [{aan:'x'},{onderwerp:'Kop\nbcc: x'},{kenmerk:inhoud.email},{tekst:'  '}])
        expect(await dienst.bezorg({...mail,...w})).toBe(false);
    expect(send).not.toHaveBeenCalled();
});

it('laat een ingetrokken opdracht tijdens de controle niet door',async()=>{
    const bron = opslag();
    vi.mocked(bron.toegestaan).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect(await verwerkVolgende(bron,dienst,()=>op)).toBe('geblokkeerd');
    expect(send).not.toHaveBeenCalled();
});
