import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import { planningInstelling, leesBrief } from './inhoud';
import { voorstelTijd } from './planning';
import { bekijkPlanning, bekijkSelectie, keurCampagneGoed, trekPlanningIn } from '@/app/kantoor/week/mail/akkoord';

vi.mock('@/lib/supabase-server',()=>({createServerSupabase:vi.fn(),createServiceSupabase:vi.fn()}));

const org='4e8d0b32-0fb1-4036-83d9-2bf3b45ae4ed';
const gebruiker='ce74fcf8-0079-49e8-9899-021991321e3c';
const inschrijving='4696c986-0384-47a3-b47a-a61a09af61e0';
const email='ontvanger@example.invalid';
const moment=voorstelTijd(Date.now());
const winkel={org,gebruiker};
const invoer={...winkel,moment,sluit:moment.slice(0,10)+'T10:00',brief:{onderwerp:'Smokerbox',tekst:'Dit is een oefening.'}};
const reactie=vi.fn();
const rpc=vi.fn((_naam:string,_invoer:Record<string,unknown>)=>({abortSignal:reactie}));
const getUser=vi.fn();
const sleutel='sleutel'.repeat(7);

beforeEach(()=>{
    vi.stubEnv('HB_MAIL_BRUG','aan');
    vi.stubEnv('HB_MAIL_SLEUTEL','test'.repeat(12));
    vi.stubEnv('HB_MAIL_ORGANISATIE_ID',org);
    vi.stubEnv('HB_MAIL_PLANNING','aan');
    vi.stubEnv('HB_MAIL_VAN','winkel@example.invalid');
    vi.stubEnv('HB_MAIL_WEBSITE','https://website.example.invalid');
    vi.stubEnv('HB_MAIL_TOKEN_SLEUTEL',sleutel);
    vi.mocked(createServiceSupabase).mockReturnValue({rpc} as never);
    vi.mocked(createServerSupabase).mockResolvedValue({auth:{getUser}} as never);
    getUser.mockResolvedValue({data:{user:{id:gebruiker}},error:null});
    reactie.mockResolvedValue({data:[{id:inschrijving,email}],error:null});
});
afterEach(()=>{ vi.unstubAllEnvs(); vi.resetAllMocks(); });

it('sluit alle routes zonder eigen configuratie en zonder de juiste winkel of sessie',async()=>{
    expect(planningInstelling()).toEqual({org,van:'winkel@example.invalid',website:'https://website.example.invalid'});
    for (const naam of ['HB_MAIL_RESEND_API_KEY','HB_MAIL_WEBHOOK_SECRET','CRON_SECRET']) {
        vi.stubEnv(naam,sleutel);
        expect(planningInstelling()).toBeNull();
        vi.stubEnv(naam,'');
    }
    vi.stubEnv('HB_MAIL_PLANNING','uit');
    expect(await bekijkPlanning(winkel)).toBeNull();
    expect(await bekijkSelectie(invoer)).toBeNull();
    expect(await leesBrief(org,gebruiker,inschrijving)).toBeNull();
    expect(await trekPlanningIn(winkel,inschrijving)).toBe(false);
    expect(createServerSupabase).not.toHaveBeenCalled();
    vi.stubEnv('HB_MAIL_PLANNING','aan');
    expect(await bekijkSelectie({...invoer,org:gebruiker})).toBeNull();
    getUser.mockResolvedValueOnce({data:{user:null},error:null});
    expect(await bekijkSelectie(invoer)).toBeNull();
    expect(await bekijkSelectie({...invoer,gebruiker:org})).toBeNull();
    expect(createServiceSupabase).not.toHaveBeenCalled();
});

it('geeft alleen een telling en een kort geldig bewijs voor de exacte selectie',async()=>{
    const r=await bekijkSelectie(invoer);
    expect(r?.aantal).toBe(1);
    expect(JSON.stringify(r)).not.toContain('@');
    expect(JSON.stringify(r)).not.toContain(inschrijving);
    expect(await keurCampagneGoed(invoer,r?.bewijs,false)).toBeNull();
    expect(await keurCampagneGoed({...invoer,brief:{...invoer.brief,tekst:'Anders'}},r?.bewijs,true)).toBeNull();
    expect(await keurCampagneGoed(invoer,{...r?.bewijs,vervalt:Date.now()-1},true)).toBeNull();
    reactie.mockResolvedValueOnce({data:[{id:inschrijving,email:'ander@example.invalid'}],error:null});
    expect(await keurCampagneGoed(invoer,r?.bewijs,true)).toBeNull();
    expect(rpc.mock.calls.every(([naam])=>naam==='mail_selectie')).toBe(true);
    reactie.mockResolvedValueOnce({data:[{id:inschrijving,email}],error:null}).mockResolvedValueOnce({data:true,error:null});
    const akkoord=await keurCampagneGoed(invoer,r?.bewijs,true);
    expect(akkoord?.staat).toBe('ingepland');
    const [,args]=rpc.mock.calls.at(-1)!;
    expect(Object.keys((args.p_regels as object[])[0]).sort()).toEqual(['inschrijving','kenmerk','token_hash']);
    expect(JSON.stringify(args)).not.toContain(email);
    expect(JSON.stringify(args)).not.toContain(sleutel);
});

it('weigert rechtstreeks meegegeven adressen, verlopen bewijs, knip- en plakwerk en gedeeltelijke antwoorden',async()=>{
    expect(await bekijkSelectie({...invoer,ontvangers:[email]})).toBeNull();
    expect(await bekijkSelectie({...invoer,sluit:moment})).toBeNull();
    expect(await bekijkSelectie({...invoer,brief:{onderwerp:'Test\nBcc',tekst:'Mail'}})).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
    reactie.mockResolvedValueOnce({data:[{id:inschrijving,email},{id:'kort'}],error:null});
    expect(await bekijkSelectie(invoer)).toBeNull();
    reactie.mockRejectedValueOnce(Error(email));
    expect(await bekijkPlanning(winkel)).toBeNull();
    const r=await bekijkSelectie(invoer);
    const klok=vi.spyOn(Date,'now').mockReturnValue(r!.bewijs.vervalt+1);
    try { expect(await keurCampagneGoed(invoer,r?.bewijs,true)).toBeNull(); }
    finally { klok.mockRestore(); }
});

it('bindt de goedgekeurde snelheid aan de voorvertoning en staat geen tempo uit de browser toe',async()=>{
    vi.stubEnv('HB_MAIL_BRIEVEN_PER_MINUUT','8');
    const voorbeeld=await bekijkSelectie(invoer);
    expect(voorbeeld?.tempo).toBe(8);
    expect(await bekijkSelectie({...invoer,tempo:2})).toBeNull();
    vi.stubEnv('HB_MAIL_BRIEVEN_PER_MINUUT','7');
    expect(await keurCampagneGoed(invoer,voorbeeld?.bewijs,true)).toBeNull();
    expect(rpc.mock.calls.every(([naam])=>naam==='mail_selectie')).toBe(true);
    vi.stubEnv('HB_MAIL_BRIEVEN_PER_MINUUT','9');
    expect(await bekijkSelectie(invoer)).toBeNull();
});
