import { it,expect,vi,beforeEach } from 'vitest';
import {createClient} from '@supabase/supabase-js';
import {createServerSupabase} from '@/lib/supabase-server';
import {boekKeukenpartij,leesWinkelstuk} from '@/app/recepten/boek/actions';
import {partijVoorBoeking} from './ontvangst';

vi.mock('@/lib/supabase-server',()=>({createServerSupabase:vi.fn()}));
vi.mock('next/cache',()=>({revalidatePath:vi.fn()}));
vi.mock('@/lib/website/verversSignaal',()=>({verversNaAfloop:vi.fn()}));
vi.mock('@/lib/voorraad/meldingen',()=>({evalueerWinkelMeldingen:vi.fn()}));
const org='11111111-1234-4321-8543-000000000001', gebruiker='11111111-1234-4321-8543-000000000002';
const product='11111111-1234-4321-8543-000000000003', artikel='11111111-1234-4321-8543-000000000004';
const ean='4006381333931',versie='2026-12-30T01:02:03.001+00:00';
const telling={gevuld:'108',apart:'2',gelabeld:'106',herdruk:'1',reserveringen:'8'};
const invoer={org,gebruiker,product,artikel,ean,versie,partij:' abc-02 ',recept:'W05',verwacht:null,nulmeting:'0',oudste:null,
    datum:'2099-12-29',maat:'kg',weging:[{per:450,waarde:'48,6'}],telling,akkoord:true,ontvangst:'hand'};
beforeEach(()=>vi.clearAllMocks());
it('ontvangt alle fysieke verkoopbare bakken, ook gereserveerde',()=>{
    expect(partijVoorBoeking(invoer)).toMatchObject({p_partij:'ABC-02',p_geteld:106,p_bezet:8,p_nulmeting:0});
    expect(partijVoorBoeking({...invoer,nulmeting:'5',oudste:'2099-12-23'})).toMatchObject({p_nulmeting:5});
    expect(partijVoorBoeking({...invoer,nulmeting:null,verwacht:5})).toMatchObject({p_verwacht:5});
});
it('houdt een onjuiste nulmeting, scan, proef of telling buiten de ontvangst',()=>{
    for(const fout of [{nulmeting:null},{nulmeting:'2'},{oudste:'2099-01-01'},{verwacht:0},{partij:'a b'},{voorbeeld:true},
        {datum:'2025-01-12'},{ontvangst:'sticker'},{akkoord:false},{ean:'4006381333932'},{weging:[{per:450,waarde:'48,599'}]},
        {telling:{...telling,gelabeld:'105'}},{telling:{...telling,reserveringen:'107'}}])expect(partijVoorBoeking({...invoer,...fout})).toBeNull();
});
function winkel(role='Admin',uid=gebruiker,prijs=699){
    const paden:string[]=[];
    const data:Record<string,unknown>={
        organization_members:{user_id:uid,organization_id:org,role,status:'active'},
        winkel_producten:[{id:product,organization_id:org,naam:'Test',eenheid:'stuk',actief:true,binnen_per_sticker:false,ean,
            prijscode_nr:null,updated_at:versie,ingredienten:['Water'],allergenen:[],bewaren:null,winkelprijs_incl_cents:699}],
        scan_resolve:{soort:'artikel',code:ean,artikel_id:artikel},
        winkel_vrij_producten:{product_id:product,naam:'Test',eenheid:'stuk',ligt_er:null,gereserveerd:0,vrij:null,bijgehouden:false},
        winkel_artikelen:{id:artikel,actief:true,kanalen:['toonbank'],verkoop_per:'stuk',prijs_cents:prijs},
        winkel_artikel_slots:{standaard_product_id:product,hoeveelheid:1,eenheid:'stuk',keuze:'vast',per:'stuk'},
        keuken_ontvang_partij:{bestond:false,mutatie:'127',aantal:106,partij:'ABC-02'},
    };
    const db=createClient('https://voorbeeld.invalid','test',{global:{fetch:async(url,init)=>{
        const naam=new URL(String(url)).pathname.split('/').pop()!;
        paden.push(naam);
        const enkel=new Headers(init?.headers).get('accept')?.includes('object');
        const record=data[naam];
        const body=enkel&&Array.isArray(record)?record[0]:record;
        return new Response(JSON.stringify(body),{status:200,headers:{'Content-Type':'application/json'}});
    }}});
    vi.spyOn(db.auth,'getUser').mockResolvedValue({data:{user:{id:uid}},error:null} as Awaited<ReturnType<typeof db.auth.getUser>>);
    vi.mocked(createServerSupabase).mockResolvedValue(db as Awaited<ReturnType<typeof createServerSupabase>>);
    return paden;
}
it('matcht de kassa en weigert een afwijkende prijs',async()=>{
    winkel();
    expect(await leesWinkelstuk(org,ean)).toMatchObject({artikel,prijs:699,beheer:true,voorraad:null});
    winkel('Admin',gebruiker,599);
    expect(await leesWinkelstuk(org,ean)).toMatchObject({artikel:null,prijs:null});
});
it('boekt nooit vanuit een ander account of een onbevoegde sessie',async()=>{
    for(const p of [['Admin',product],['Medewerker',gebruiker]]){
        const route=winkel(p[0],p[1]);
        expect(await boekKeukenpartij(invoer)).toHaveProperty('error');
        expect(route).not.toContain('keuken_ontvang_partij');
    }
});
it('geeft de gecontroleerde ontvangst terug',async()=>{
    const route=winkel();
    expect(await boekKeukenpartij(invoer)).toMatchObject({mutatie:'127',aantal:106});
    expect(route.filter(n=>n==='keuken_ontvang_partij')).toHaveLength(1);
});
