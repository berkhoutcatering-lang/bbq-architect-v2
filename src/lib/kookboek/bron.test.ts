import { afterEach, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { leesBoek, leesRecept } from '@/app/recepten/boek/actions';
import { createServerSupabase } from '@/lib/supabase-server';
import { kaartVan, vanChef, vanGerecht } from './bron';

vi.mock('@/lib/supabase-server',()=>({createServerSupabase:vi.fn()}));
vi.mock('@/lib/website/verversSignaal',()=>({verversNaAfloop:vi.fn()}));
vi.mock('@/lib/voorraad/meldingen',()=>({evalueerWinkelMeldingen:vi.fn()}));

const org='11111111-1234-4321-8543-000000000001';
const klant='11111111-1234-4321-8543-000000000002';
const id='11111111-1234-4321-8543-000000000003';
const v='11111111-1234-4321-8543-000000000004';
const ander='11111111-1234-4321-8543-000000000005';
const component='9007199254740993';
const winkel={organization_id:org};
const lid={...winkel,user_id:klant,status:'active'};
const gerecht={...winkel,id,naam:'Broodje',status:'actief',gang_slug:'lunch',foto_url:null,beschrijving:null,
    ingredienten:['Brood','Saus'],bereidingswijze:'Beleg het brood.',porties:10};
const gebruik={...winkel,gerecht_id:id,component_id:component,quantity_used:'125.25',unit:'gram'};
const saus={...winkel,id:component,name:'Saus',type:'prepared',base_unit:'kg',yield_factor:'0.750',uit_gerecht_id:id};
const stap={...winkel,id:ander,gerecht_id:null,component_id:component,step_order:1,tekst:'Meng.',duur_actief_min:5,temp_doel_c:8};
const product={...winkel,id,naam:'Kaart',belofte:'Voor twee',status:'actief'};
const vast={...winkel,id:v,product_id:id,status:'vastgelegd',nummer:3,vastgelegd_at:'2027-01-01T10:00:00Z',
    basis_gram:'20000',stappen:['Weeg af.',{tekst:'Meng.',duur_passief_min:10,kern_temp_c:2}]};
const regel={...winkel,versie_id:v,id:ander,naam:'Saus',gram:'350.000',schaalregel:'lineair',basis:'rauw_vlees',ontbreekt:null};
const archief={...winkel,id:17,naam:'Oude kaart',categorie:'Oven',porties:20,
    ingredienten:[{naam:'Ui',hoeveelheid:'5',eenheid:'stuks'}],instructies:'Snijd de ui.'};

type Antwoord = {rijen:unknown[]; totaal?:number; fout?:boolean};
const geef = (...rijen:unknown[]):Antwoord=>({rijen});

/** Werkelijke querybuilder met alleen een lokale transportlaag, geen databaseverbinding. */
function bron(antwoorden:Antwoord[], ingelogd=true) {
    const vragen:URL[] = [];
    const lokaal = async (input:RequestInfo|URL, init?:RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        vragen.push(url);
        const antwoord = antwoorden.shift();
        if (!antwoord || antwoord.fout || init?.method!=='GET') return Response.json({message:'privé'}, {status:400});
        const r = antwoord.rijen;
        const enkel = new Headers(init.headers).get('accept')?.includes('vnd.pgrst.object');
        return Response.json(enkel ? r[0] ?? null : r,{headers:{
            'content-range':'0-'+Math.max(0,r.length-1)+'/'+(antwoord.totaal ?? r.length),
        }});
    };
    const db = createClient('https://voorbeeld.invalid','test',{global:{fetch:lokaal},
        auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
    vi.spyOn(db.auth,'getUser').mockResolvedValue({data:{user:ingelogd ? {id:klant} : null},error:null} as never);
    vi.mocked(createServerSupabase).mockResolvedValue(db as never);
    return vragen;
}

afterEach(()=>{ vi.restoreAllMocks(); vi.clearAllMocks(); vi.unstubAllEnvs(); vi.useRealTimers(); });

it('wijst willekeurige tabellen, filters en sleutels af voor het openen van een sessie',async()=>{
    for (const k of [null,'','chef:'+id+',or',id+'-','archief:0','chef:x','archief:1.5'])
        expect(await leesRecept(org,k)).toHaveProperty('error');
    expect(await leesBoek(org,'',0)).toHaveProperty('error');
    expect(await leesBoek(org,'',1,'klanten')).toHaveProperty('error');
    expect(await leesBoek('ander')).toHaveProperty('error');
    expect(await leesBoek(org,'a'.repeat(81))).toHaveProperty('error');
    expect(createServerSupabase).not.toHaveBeenCalled();
});

it('vereist een sessie en actief lidmaatschap voor deze gebruiker in deze winkel',async()=>{
    const leeg=bron([],false);
    expect(await leesBoek(org)).toHaveProperty('error');
    expect(leeg).toHaveLength(0);
    for (const l of [null,{...lid,status:'inactive'},{...lid,user_id:ander},{...lid,organization_id:ander}]) {
        const vragen = bron([geef(l)]);
        expect(await leesRecept(org,id)).toHaveProperty('error');
        expect(vragen).toHaveLength(1);
        expect(vragen[0].searchParams.get('user_id')).toBe('eq.'+klant);
        expect(vragen[0].searchParams.get('organization_id')).toBe('eq.'+org);
        expect(vragen[0].searchParams.get('status')).toBe('eq.active');
    }
});

it('pagineert stabiel per collectie, op naam en id, met alleen kaartvelden', async()=>{
    const vragen=bron([geef(lid),{rijen:[gerecht],totaal:25}]);
    expect(await leesBoek(org,'Brood',2)).toEqual({gebruiker:klant,organisatie:org,totaal:25,
        kaarten:[{id,naam:'Broodje',gang:'lunch',beschrijving:'',foto:null}]});
    const p=vragen[1].searchParams;
    expect(p.get('order')).toBe('naam.asc,id.asc');
    expect(p.get('naam')).toBe('ilike.%Brood%');
    expect(p.get('limit')).toBe('24');
    expect(p.get('offset')).toBe('24');
    expect(p.get('select')).not.toContain('ingredienten');
    for (const [collectie,rij,code] of [['chef',product,'chef:'+id],['archief',archief,'archief:17']] as const) {
        bron([geef(lid),geef(rij)]);
        expect(await leesBoek(org,'',1,collectie)).toMatchObject({kaarten:[{id:code}]});
    }
});

it('weigert onvolledige, dubbele en vreemde resultaten zonder privégegevens terug te geven', async()=>{
    for (const antwoord of [{rijen:[gerecht],totaal:10},geef(gerecht,gerecht),geef({...gerecht,organization_id:ander}),
        {rijen:[],fout:true}]) {
        bron([geef(lid),antwoord]);
        const resultaat=await leesBoek(org);
        expect(resultaat).toHaveProperty('error');
        expect(JSON.stringify(resultaat)).not.toContain('privé');
    }
    bron([geef(lid),geef(gerecht),{rijen:[gebruik],totaal:5}]);
    expect(await leesRecept(org,id)).toHaveProperty('error');
});

it('houdt de oorspronkelijke porties en de hoeveelheden per bord gescheiden en leest gekoppelde stappen',async()=>{
    const vragen=bron([geef(lid),geef(gerecht),geef(gebruik),geef(saus),geef(stap,{...stap,id:v,tekst:'Beleg.',component_id:null,gerecht_id:id})]);
    const antwoord=await leesRecept(org,id);
    expect(antwoord).toMatchObject({gebruiker:klant,organisatie:org,recept:{
        porties:10,ingredienten:'Brood\nSaus',bereidingswijze:'Beleg het brood.',blokkades:[],
        regels:[{id:component,naam:'Saus',hoeveelheid:'125.25',eenheid:'g',bereid:true,rendement:'0.750'}],
        stappen:[{deel:'Saus',tekst:'Meng.',minuten:5,temperatuur:8},{deel:'Broodje',tekst:'Beleg.'}],
    }});
    expect(vragen.map(q=>q.pathname.split('/').pop())).toEqual(['organization_members','gerechten','gerecht_components','components','recipe_steps']);
    expect(vragen.every(q=>q.searchParams.get('organization_id')==='eq.'+org)).toBe(true);
    expect(vragen[3].searchParams.get('or')).toContain('id.in.('+component+')');
    expect(vragen[4].searchParams.get('or')).toContain('gerecht_id.is.null');
});

it('vraagt ook bij grote gerechten alle onderdelen en stappen op, zonder dubbeltellingen',async()=>{
    const rijen=Array.from({length:103},(_,i)=>({...gebruik,component_id:String(i+1)}));
    const delen=rijen.map(r=>({...saus,id:r.component_id}));
    const vragen=bron([geef(lid),geef(gerecht),geef(...rijen),geef(...delen.slice(0,101)),geef(...delen.slice(101)),geef(),geef()]);
    const antwoord=await leesRecept(org,id);
    expect('recept' in antwoord && antwoord.recept.regels.length).toBe(103);
    expect(vragen[4].searchParams.get('id')).toBe('in.(102,103)');
    expect(vragen[6].searchParams.get('gerecht_id')).toBe('is.null');
});

it('kiest de laatste vastgelegde versie en interpreteert gram als massa, ook bij oorspronkelijke invoer in kg',async()=>{
    const vragen=bron([geef(lid),geef(product),geef(vast),geef({...regel,eenheid:'kg',ruw:'0,350 kg'})]);
    expect(await leesRecept(org,'chef:'+id)).toMatchObject({recept:{
        id:'chef:'+id,porties:null,versie:3,basisGram:'20000',basis:'rauw_vlees',blokkades:[],
        regels:[{hoeveelheid:'350.000',eenheid:'g',schaalregel:'lineair'}],
        stappen:[{tekst:'Weeg af.'},{tekst:'Meng.',passief:10,kern:2}],
    }});
    expect(vragen[2].searchParams.get('status')).toBe('eq.vastgelegd');
    expect(vragen[2].searchParams.get('order')).toBe('nummer.desc');
    expect(vragen[3].searchParams.get('versie_id')).toBe('eq.'+v);
    expect(vragen.every(q=>q.searchParams.get('organization_id')==='eq.'+org)).toBe(true);
});

it('houdt chefkaarten zonder vastgelegde versie en archief zonder gewogen regels leesbaar',async()=>{
    bron([geef(lid),geef(product),geef()]);
    expect(await leesRecept(org,'chef:'+id)).toMatchObject({recept:{regels:[],blokkades:[expect.any(String)]}});
    bron([geef(lid),geef(archief)]);
    expect(await leesRecept(org,'archief:17')).toMatchObject({recept:{ingredienten:'5 stuks Ui',bereidingswijze:'Snijd de ui.',
        porties:20,regels:[],blokkades:[expect.any(String)]}});
});

it('accepteert geen verkeerde versie, product, organisatie, koppeling of stap',()=>{
    for (const afwijking of [{status:'concept'},{product_id:ander},{organization_id:ander}])
        expect(()=>vanChef(org,product,{...vast,...afwijking},[regel])).toThrow();
    for (const afwijking of [{versie_id:ander},{organization_id:ander}])
        expect(()=>vanChef(org,product,vast,[{...regel,...afwijking}])).toThrow();
    expect(()=>vanChef(org,product,vast,[regel,regel])).toThrow();
    expect(()=>vanGerecht(org,gerecht,[gebruik],[],[])).toThrow();
    expect(()=>vanGerecht(org,gerecht,[{...gebruik,gerecht_id:ander}],[saus],[])).toThrow();
    expect(()=>vanGerecht(org,gerecht,[gebruik],[saus],[{...stap,gerecht_id:ander}])).toThrow();
    expect(()=>vanGerecht(org,gerecht,[gebruik],[{...saus,organization_id:ander}],[])).toThrow();
});

it('maakt ontbrekende gewichten, onleesbare stappen en uiteenlopende grondslagen zichtbaar',()=>{
    for (const r of [{...regel,gram:null},{...regel,ontbreekt:'nog_te_meten'},{...regel,gram:'0'},{...regel,schaalregel:'onbekend'}])
        expect(vanChef(org,product,vast,[r]).blokkades.length).toBeGreaterThan(0);
    expect(vanChef(org,product,vast,[regel,{...regel,id:v,basis:'saus'}]).blokkades.length).toBeGreaterThan(0);
    expect(vanChef(org,product,{...vast,stappen:[{privé:'intern'}]},[regel]).blokkades.length).toBeGreaterThan(0);
    const bijzonder=vanChef(org,product,{...vast,basis_gram:null},[{...regel,schaalregel:'per_bak'}]);
    expect(bijzonder.basisGram).toBeUndefined();
    expect(bijzonder.regels[0].schaalregel).toBe('per_bak');
});

it('laat ontbrekende hoeveelheden, ongeldige eenheden en inactieve gerechten nooit ongemerkt door',()=>{
    expect(vanGerecht(org,gerecht,[],[saus],[]).blokkades.join()).toContain('Saus');
    expect(vanGerecht(org,gerecht,[{...gebruik,unit:'ml'}],[saus],[]).blokkades.length).toBeGreaterThan(0);
    expect(vanGerecht(org,gerecht,[gebruik],[{...saus,yield_factor:'1.1'}],[]).blokkades.length).toBeGreaterThan(0);
    expect(vanGerecht(org,{...gerecht,status:'review_nodig'},[gebruik],[saus],[]).blokkades.length).toBeGreaterThan(0);
});

it('toont alleen openbare gerechtenfoto’s van deze winkel uit de eigen opslag',()=>{
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL','https://voorbeeld.invalid');
    const goed='https://voorbeeld.invalid/storage/v1/object/public/gerechten-fotos/'+org+'/gerecht_10.webp';
    expect(kaartVan(org,'gerechten',{...gerecht,foto_url:goed}).foto).toBe(goed);
    for (const pad of [goed.replace(org,ander),goed.replace('voorbeeld','ander'),goed+'?token=oud','javascript:alert(1)',goed+'.svg'])
        expect(kaartVan(org,'gerechten',{...gerecht,foto_url:pad}).foto).toBeNull();
});
