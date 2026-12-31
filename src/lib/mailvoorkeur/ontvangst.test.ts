import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/public-mailvoorkeur/route';
import { createServiceSupabase } from '@/lib/supabase-server';
import { controleerVlakVoor } from './laatsteControle';
import { formuliertekst, tokenHash } from './ontvangst';

vi.mock('@/lib/supabase-server', () => ({createServiceSupabase:vi.fn()}));
const sleutel = 'test'.repeat(12);
const org = '081c84be-b787-4bdb-b30c-19a2bc8f1716';
const email = 'proef@voorbeeld.invalid';
const aan = {actie:'aanmelden',email:' Proef@Voorbeeld.invalid ',specials:false,herkomst:'/winkel',versie:3,tekst:formuliertekst(false)};
const af = {actie:'afmelden',token:'X'.repeat(32),doel:'specials'};
const plan = {email,inschrijving:'587613a6-39b8-4efb-970a-5e8e53969528',afmeldToken:af.token,doel:'specials',versie:3};
const reactie = vi.fn();
const rpc = vi.fn(() => ({abortSignal:reactie}));
const stuur = (body:unknown, auth='Bearer '+sleutel) => POST(new Request('https://voorbeeld.invalid/api/public-mailvoorkeur',{
    method:'POST',headers:{authorization:auth,'Content-Type':'application/json; charset=utf-8'},body:JSON.stringify(body),
}));
beforeEach(()=>{
    vi.stubEnv('HB_MAIL_BRUG','aan');
    vi.stubEnv('HB_MAIL_SLEUTEL',sleutel);
    vi.stubEnv('HB_MAIL_ORGANISATIE_ID',org);
    vi.mocked(createServiceSupabase).mockReturnValue({rpc} as never);
    reactie.mockResolvedValue({data:true,error:null});
});
afterEach(()=>{ vi.unstubAllEnvs(); vi.resetAllMocks(); });

it('blijft zonder configuratie of geldige website uit',async()=>{
    for (const auth of ['','geen', 'Bearer '+sleutel.toUpperCase()]) expect((await stuur(aan,auth)).status).toBe(404);
    vi.stubEnv('HB_MAIL_BRUG','');
    expect((await stuur(aan)).status).toBe(404);
    expect(await controleerVlakVoor('specials',plan)).toBe(false);
    vi.stubEnv('HB_MAIL_BRUG','aan');
    vi.stubEnv('HB_MAIL_SLEUTEL','');
    expect(await controleerVlakVoor('specials',plan)).toBe(false);
    vi.stubEnv('HB_MAIL_SLEUTEL',sleutel);
    vi.stubEnv('HB_MAIL_ORGANISATIE_ID','');
    expect((await stuur(aan)).status).toBe(404);
    expect(createServiceSupabase).not.toHaveBeenCalled();
});
it('legt exact de twee formulierkeuzes vast zonder de aanwezigheid van een adres terug te geven', async()=>{
    for (const specials of [false,true]) {
        const tekst = formuliertekst(specials);
        const antwoord = await stuur({...aan,specials,tekst});
        expect(await antwoord.json()).toEqual({ok:true});
        expect(antwoord.headers.get('cache-control')).toContain('no-store');
        expect(rpc).toHaveBeenLastCalledWith('mail_aanmelden',{p_email:email,p_herkomst:'/winkel',p_org:org,p_specials:specials,p_tekst:tekst,p_versie:3});
    }
});
it('weigert extra velden, een afwijkend formulier en een onjuist doel vóór de database',async()=>{
    for (const x of [{...aan,org},{...aan,specials:'ja'},{...aan,specials:true},{...aan,versie:4},{...aan,email:' '},
        {...aan,herkomst:'winkel\nnaam'},{...af,token:'kort'},{...af,doel:'kerst'},{...af,email},null]) {
        expect((await stuur(x)).status).toBe(422);
    }
    expect((await stuur('x'.repeat(5000))).status).toBe(413);
    expect(rpc).not.toHaveBeenCalled();
});
it('verwerkt een afmelding alleen met de hash en bewaart de uitkomst voor de website',async()=>{
    for (const verwerkt of [true,false]) {
        reactie.mockResolvedValueOnce({data:verwerkt,error:null});
        expect(await (await stuur(af)).json()).toEqual({ok:true,verwerkt});
        expect(rpc).toHaveBeenLastCalledWith('mail_afmelden',{p_org:org,p_doel:'specials',p_token_hash:tokenHash(af.token)});
    }
    expect(JSON.stringify(rpc.mock.calls)).not.toContain(af.token);
});
it('lekt geen servermelding en bevestigt geen mislukte of onduidelijke mutatie', async()=>{
    for (const r of [{data:false},{data:'true'},{data:null},{data:true,error:{message:email}}]){
        reactie.mockResolvedValueOnce(r);
        const res = await stuur(aan);
        expect(res.status).toBe(503);
        expect(await res.json()).toEqual({ok:false});
    }
    reactie.mockRejectedValueOnce(Error(email));
    expect((await stuur(af)).status).toBe(503);
});
it('controleert opnieuw na plannen en bij opnieuw proberen, zonder terugval bij fouten', async()=>{
    expect(await controleerVlakVoor('afhaalmoment',plan)).toBe(false);
    expect(await controleerVlakVoor('specials',{...plan,versie:1})).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
    expect(await controleerVlakVoor('specials',plan)).toBe(true);
    expect(rpc).toHaveBeenCalledWith('mail_mag_verzenden',{
        p_org:org,p_doel:'specials',p_token_hash:tokenHash(af.token),p_email:email,p_inschrijving:plan.inschrijving,p_versie:3,
    });
    for (const r of [{data:false},{data:null},{data:true,error:{message:'verbinding'}},{data:'true'}]) {
        reactie.mockResolvedValueOnce(r);
        expect(await controleerVlakVoor('specials',plan)).toBe(false);
    }
    reactie.mockRejectedValueOnce(Error());
    expect(await controleerVlakVoor('specials',plan)).toBe(false);
    expect(rpc).toHaveBeenCalledTimes(6);
});
