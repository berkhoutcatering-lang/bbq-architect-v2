import { createHash, createHmac } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GET, POST } from '@/app/api/cron/weekendmail/route';
import { POST as terug } from '@/app/api/public-mailvoorkeur/terug/route';
import { createServiceSupabase } from '@/lib/supabase-server';
import { leesBrief, planningInstelling } from './inhoud';

vi.mock('@/lib/supabase-server',()=>({createServiceSupabase:vi.fn()}));
vi.mock('./inhoud',()=>({leesBrief:vi.fn(),planningInstelling:vi.fn()}));

const org='aaa92725-800f-4f20-a96c-6806d9765ef8';
const campagne='90c1f1d2-8b12-4321-89b1-ef23db1c56f6';
const inschrijving='897eb300-1c27-485c-a3ae-6a44aee98d32';
const naam='winkel@example.invalid';
const email='keuze@example.invalid';
const website='https://winkel.invalid';
const basis='https://architect.invalid';
const pad=basis+'/api/cron/weekendmail';
const controle='taak'.repeat(10);
const proefGeheim=Buffer.from('lokale-test-voor-de-terugmelding');
const label=createHash('sha256').update('weekendmail-'+org).digest('hex').slice(0,24);
const inhoud={org,campagne,inschrijving,email,van:naam,website,afmeldToken:'x'.repeat(43),versie:3,
    doel:'specials',onderwerp:'Testpakket',tekst:'Dit is een oefening.'};
const opdracht={aan:email,doel:'specials',kenmerk:inschrijving};
const claim={id:org,campagne,inschrijving};
const insert=vi.fn();
const rpc=vi.fn((_naam:string,_params:Record<string,string>)=>({
    abortSignal:async ()=>({data:_naam==='mail_pak'?claim:_naam==='mail_bevestigingsbrief'?opdracht:true,error:null}),
}));
const lokaal=vi.fn(async (_url:string,_opties:RequestInit)=>Response.json({id:'lokaal'}));
const verzoek=(auth='Bearer '+controle,url=pad,method='GET',body?:string)=>
    new Request(url,{method,headers:{authorization:auth},body});
beforeEach(()=>{
    vi.stubEnv('VERCEL_ENV','production');
    vi.stubEnv('HB_MAIL_TAAK','aan');
    vi.stubEnv('CRON_SECRET',controle);
    vi.stubEnv('HB_MAIL_BRUG','aan');
    vi.stubEnv('HB_MAIL_SLEUTEL','brug'.repeat(10));
    vi.stubEnv('HB_MAIL_ORGANISATIE_ID',org);
    vi.stubEnv('HB_MAIL_TERUG','aan');
    vi.stubEnv('HB_MAIL_WEBHOOK_SECRET','whsec_'+proefGeheim.toString('base64'));
    vi.stubEnv('HB_MAIL_RESEND_API_KEY','re_'+'proef'.repeat(6));
    vi.stubEnv('HB_MAIL_VAN',naam);
    vi.stubEnv('HB_MAIL_PLANNING','aan');
    vi.stubEnv('HB_MAIL_BEVESTIGING','aan');
    vi.stubEnv('HB_MAIL_BEVESTIGINGSORIGIN',basis);
    vi.stubEnv('RESEND_BASE_URL','');
    // De echte client krijgt uitsluitend een lokaal antwoord. Ook fouten blijven lokaal.
    vi.stubGlobal('fetch',lokaal);
    vi.spyOn(console,'error').mockImplementation(()=>undefined);
    vi.mocked(createServiceSupabase).mockReturnValue({rpc,from:()=>({insert})} as never);
    insert.mockResolvedValue({error:null});
    vi.mocked(leesBrief).mockResolvedValue({...inhoud,op:Date.now()-1000});
    vi.mocked(planningInstelling).mockReturnValue({org,van:naam,website});
});
afterEach(()=>{
    vi.restoreAllMocks(); vi.resetAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals();
});

it('staat standaard uit, eist Bearer en accepteert geen handmatige ontvangers, aantallen of HEAD',async()=>{
    vi.stubEnv('HB_MAIL_TAAK',undefined);
    expect((await GET(verzoek())).status).toBe(404);
    vi.stubEnv('HB_MAIL_TAAK','aan');
    for (const waarde of ['',controle,'Bearer verkeerd','Bearer '+'brug'.repeat(10)]) {
        expect((await GET(verzoek(waarde))).status).toBe(401);
    }
    expect((await GET(verzoek(undefined,pad+'?aantal=100'))).status).toBe(400);
    expect((await POST(verzoek(undefined,pad,'POST',email))).status).toBe(400);
    expect((await GET(verzoek(undefined,pad,'HEAD'))).status).toBe(405);
    vi.stubEnv('CRON_SECRET','');
    expect((await GET(verzoek())).status).toBe(401);
    expect(createServiceSupabase).not.toHaveBeenCalled();
    expect(lokaal).not.toHaveBeenCalled();
});

it('controleert alle ingeschakelde onderdelen en terugmeldingen voordat iets wordt opgehaald',async()=>{
    for (const env of ['HB_MAIL_BRUG','HB_MAIL_ORGANISATIE_ID','HB_MAIL_TERUG','HB_MAIL_WEBHOOK_SECRET','HB_MAIL_RESEND_API_KEY','HB_MAIL_VAN','HB_MAIL_BEVESTIGINGSORIGIN']) {
        const eerder=process.env[env];
        vi.stubEnv(env,'');
        expect((await GET(verzoek())).status).toBe(503);
        vi.stubEnv(env,eerder);
    }
    vi.mocked(planningInstelling).mockReturnValueOnce(null);
    expect((await GET(verzoek())).status).toBe(503);
    vi.stubEnv('HB_MAIL_PLANNING','onbekend');
    expect((await GET(verzoek())).status).toBe(503);
    expect(rpc).not.toHaveBeenCalled();
    expect(lokaal).not.toHaveBeenCalled();
});

it('beperkt een aanroep tot één bevestiging en één campagnemail met afzonderlijke sleutels',async()=>{
    const r=await GET(verzoek());
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ok:true,bevestiging:'overgedragen',campagne:'overgedragen'});
    expect(lokaal).toHaveBeenCalledTimes(2);
    const sleutels=[];
    for (const [,opties] of lokaal.mock.calls) {
        expect(opties.signal).toBeTruthy();
        expect(opties.redirect).toBe('error');
        const brief=JSON.parse(String(opties.body));
        expect(brief.to).toEqual([email]);
        expect(brief.tags).toEqual([{name:'hb_mail',value:label}]);
        sleutels.push(new Headers(opties.headers).get('idempotency-key'));
    }
    expect(sleutels[0]).toBe('bevestiging/'+inschrijving);
    expect(sleutels[1]).toMatch(/^weekendmail-[0-9a-f]{64}$/);
    expect(rpc.mock.calls.filter(([naam])=>naam==='mail_pak')).toHaveLength(1);
    expect(rpc.mock.calls.filter(([naam])=>naam==='mail_bevestigingsbrief')).toHaveLength(1);
    expect(insert).toHaveBeenCalledTimes(1);
    for(const geheim of [email,org,controle,inhoud.afmeldToken,inhoud.tekst]) {
        expect(JSON.stringify(insert.mock.calls)).not.toContain(geheim);
    }
});

it('voert ook alleen bevestigingen uit zonder een campagne te starten',async()=>{
    vi.stubEnv('HB_MAIL_PLANNING','uit');
    const r=await POST(verzoek(undefined,pad,'POST'));
    expect(await r.json()).toEqual({ok:true,bevestiging:'overgedragen',campagne:'uit'});
    expect(lokaal).toHaveBeenCalledTimes(1);
    expect(leesBrief).not.toHaveBeenCalled();
});

it('houdt de tweede opdracht vast na een onzekere eerste overdracht',async()=>{
    lokaal.mockRejectedValueOnce(Error(email));
    const r=await GET(verzoek());
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ok:false,bevestiging:'onzeker',campagne:'uit'});
    expect(lokaal).toHaveBeenCalledTimes(1);
    expect(leesBrief).not.toHaveBeenCalled();
    expect(JSON.stringify(insert.mock.calls)).not.toContain(email);
});

it('boekt een onzekere campagne precies eenmaal, zonder informatie van de dienst terug te geven',async()=>{
    vi.stubEnv('HB_MAIL_BEVESTIGING','uit');
    lokaal.mockResolvedValueOnce(Response.json({message:email},{status:503}));
    const r=await GET(verzoek());
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ok:false,bevestiging:'uit',campagne:'onzeker'});
    expect(rpc).toHaveBeenLastCalledWith('mail_boek_brief',{p_org:org,p_id:org,p_status:'onzeker'});
    expect(lokaal).toHaveBeenCalledTimes(1);
});

const melding={from:naam,to:[email],tags:{hb_mail:label}};
function bericht(type:string,data:unknown=melding,geldig=true) {
    const payload=JSON.stringify({type,data});
    const id='proef', tijd=String(Math.floor(Date.now()/1000));
    // Lokale, fictieve webhook voor de ongewijzigde verificatie van de SDK.
    const handtekening=createHmac('sha256',proefGeheim).update([id,tijd,payload].join('.')).digest('base64');
    return terug(new Request(basis+'/api/public-mailvoorkeur/terug',{
        method:'POST',headers:{'svix-id':id,'svix-timestamp':tijd,'svix-signature':'v1,'+handtekening},
        body:geldig ? payload : payload+' ',
    }));
}

it('controleert de handtekening, afzender en winkeltag en negeert tijdelijke bounces',async()=>{
    expect((await bericht('email.complained',melding,false)).status).toBe(401);
    expect((await bericht('email.complained',{...melding,to:[email,naam]})).status).toBe(422);
    expect((await bericht('email.complained',{...melding,from:'ander@example.invalid'})).status).toBe(200);
    expect((await bericht('email.complained',{...melding,tags:{hb_mail:'ander'}})).status).toBe(200);
    expect((await bericht('email.bounced',{...melding,bounce:{type:'Transient'}})).status).toBe(200);
    expect((await bericht('email.bounced',{...melding,bounce:{type:'?'}})).status).toBe(422);
    expect((await bericht('email.delivered')).status).toBe(200);
    expect(rpc).not.toHaveBeenCalled();
    expect(lokaal).not.toHaveBeenCalled();
});

it('verwerkt klachten en permanente fouten ook bij gepauzeerde verzending',async()=>{
    vi.stubEnv('HB_MAIL_TAAK','uit');
    expect((await bericht('email.complained')).status).toBe(200);
    expect(rpc).toHaveBeenLastCalledWith('mail_blokkeren',{p_org:org,p_email:email,p_reden:'klacht'});
    expect((await bericht('email.bounced',{...melding,bounce:{type:'Permanent'}})).status).toBe(200);
    expect(rpc).toHaveBeenLastCalledWith('mail_blokkeren',{p_org:org,p_email:email,p_reden:'harde_bounce'});
    rpc.mockImplementationOnce(()=>{throw Error(email);});
    const mislukt=await bericht('email.complained');
    expect(mislukt.status).toBe(503);
    expect(await mislukt.json()).toEqual({ok:false});
    expect(lokaal).not.toHaveBeenCalled();
});

it('stopt vóór overdracht als tijdens een campagne de laatste controle afwijst',async()=>{
    vi.stubEnv('HB_MAIL_BEVESTIGING','uit');
    vi.mocked(leesBrief).mockResolvedValueOnce(null);
    const resultaat=await GET(verzoek());
    expect(await resultaat.json()).toEqual({ok:true,bevestiging:'uit',campagne:'geblokkeerd'});
    expect(rpc).toHaveBeenLastCalledWith('mail_boek_brief',{p_org:org,p_id:org,p_status:'geblokkeerd'});
    expect(lokaal).not.toHaveBeenCalled();
});

it('verwerkt geen terugmelding zonder eigen sleutel, correcte vorm of actieve feedback',async()=>{
    expect((await terug(new Request(basis+'/api/public-mailvoorkeur/terug',{method:'POST'}))).status).toBe(401);
    expect((await bericht('email.complained',{...melding,tags:{}})).status).toBe(422);
    expect((await bericht('email.complained',{...melding,tekst:'x'.repeat(33000)})).status).toBe(413);
    vi.stubEnv('HB_MAIL_TERUG','uit');
    expect((await bericht('email.complained')).status).toBe(404);
    expect(rpc).not.toHaveBeenCalled();
    expect(lokaal).not.toHaveBeenCalled();
});

function reeks() {
    vi.stubEnv('HB_MAIL_BEVESTIGING','uit');
    vi.stubEnv('HB_MAIL_BRIEVEN_PER_MINUUT','8');
    let volg=0;
    rpc.mockImplementation(naam=>({abortSignal:async()=>{
        if (naam!=='mail_pak') return {data:true,error:null};
        const id=org.slice(0,-2)+String(++volg).padStart(2,'0');
        return {data:{...claim,id,inschrijving:id},error:null};
    }}));
    vi.mocked(leesBrief).mockImplementation(async(_winkel,_campagne,id)=>({
        ...inhoud,inschrijving:id,email:'proef'+id.slice(-2)+'@example.invalid',op:Date.now()-1000,
    }));
}
it('verwerkt acht afzonderlijke opdrachten met een nieuwe controle per adres',async()=>{
    reeks();
    const r=await GET(verzoek());
    expect(r.status).toBe(200);
    expect(lokaal).toHaveBeenCalledTimes(8);
    expect(new Set(lokaal.mock.calls.map(([,opties])=>JSON.parse(String(opties.body)).to[0])).size).toBe(8);
    const namen=rpc.mock.calls.map(([naam])=>naam);
    expect(namen).toEqual(Array(8).fill(['mail_pak','mail_check_brief','mail_mag_verzenden','mail_check_brief','mail_boek_brief']).flat());
});
it('stopt bij onzekerheid in de tweede opdracht en haalt geen derde op',async()=>{
    reeks();
    lokaal.mockResolvedValueOnce(Response.json({id:'een'})).mockRejectedValueOnce(Error('timeout'));
    const r=await GET(verzoek());
    expect((await r.json()).campagne).toBe('onzeker');
    expect(rpc.mock.calls.filter(([naam])=>naam==='mail_pak')).toHaveLength(2);
    expect(lokaal).toHaveBeenCalledTimes(2);
});
it('begint na twintig seconden niet aan een volgende claim',async()=>{
    reeks();
    const tijd=vi.spyOn(performance,'now').mockReturnValue(0);
    lokaal.mockImplementationOnce(async()=>{tijd.mockReturnValue(20000);return Response.json({id:'eerste'});});
    const r=await GET(verzoek());
    expect((await r.json()).campagne).toBe('tijdslimiet');
    expect(rpc.mock.calls.filter(([naam])=>naam==='mail_pak')).toHaveLength(1);
    expect(lokaal).toHaveBeenCalledTimes(1);
});
it('pauzeert tussen brieven bij uitschakeling en geeft een herhaalde claim niet nogmaals door',async()=>{
    vi.stubEnv('HB_MAIL_BEVESTIGING','uit');
    vi.stubEnv('HB_MAIL_BRIEVEN_PER_MINUUT','8');
    expect((await (await GET(verzoek())).json()).campagne).toBe('gestopt');
    expect(lokaal).toHaveBeenCalledTimes(1);
    reeks();
    lokaal.mockImplementationOnce(async()=>{vi.stubEnv('HB_MAIL_TAAK','uit');return Response.json({id:'een'});});
    expect((await (await GET(verzoek())).json()).campagne).toBe('gestopt');
    expect(lokaal).toHaveBeenCalledTimes(2);
});

it('een preview en een zwakke of gedeelde taaksleutel kunnen geen opdrachten claimen',async()=>{
    vi.stubEnv('VERCEL_ENV','preview');
    expect((await GET(verzoek())).status).toBe(404);
    vi.stubEnv('VERCEL_ENV','production');
    vi.stubEnv('CRON_SECRET','kort');
    expect((await GET(verzoek('Bearer kort'))).status).toBe(401);
    vi.stubEnv('CRON_SECRET',controle);
    vi.stubEnv('HB_MAIL_TOKEN_SLEUTEL',controle);
    expect((await GET(verzoek())).status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
    expect(lokaal).not.toHaveBeenCalled();
});
