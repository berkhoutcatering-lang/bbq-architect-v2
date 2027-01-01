import {afterEach,expect,it,vi} from 'vitest';
import {leesKopie,schrijfKopie,leesKoppeling,maakKoppeling,komtOvereen,stukken} from './winkelkopie';
import {inpakken,uitpakken} from './apparaat';

const vak={org:'11111111-1234-4321-8543-000000000001',kok:'11111111-1234-4321-8543-000000000002',vak:'boek'};
afterEach(()=>vi.unstubAllGlobals());
it('knipt grote foto’s in delen zonder een Unicode-paar te splitsen',async()=>{
    const bron='a'.repeat(749999)+'🥕'+'b'.repeat(1500001);
    const delen=stukken(bron);
    expect(delen.length).toBe(4);
    expect(delen[0]).toHaveLength(749999);
    const opslag:string[]=[];
    vi.stubGlobal('fetch',async(_:string,init:RequestInit)=>{
        const q=JSON.parse(String(init.body));
        if(q.reeks)opslag.push(q.stuk);
        const resultaat=q.reeks?{totaal:q.aantal,versie:Number(q.nr+1===q.aantal)}:{versie:1,stuk:opslag[q.nr],totaal:opslag.length};
        return Response.json({...vak,nr:q.nr,resultaat});
    });
    expect(await schrijfKopie(vak,bron,0)).toEqual(1);
    expect((await leesKopie(vak)).inhoud===bron).toBe(true);
});
it('weigert een antwoord van een andere winkel en een botsing met een andere versie',async()=>{
    vi.stubGlobal('fetch',async()=>Response.json({...vak,nr:0,org:'ander',resultaat:{versie:1,totaal:1,stuk:'x'}}));
    await expect(leesKopie(vak)).rejects.toThrow();
    vi.stubGlobal('fetch',async()=>new Response(null,{status:409}));
    await expect(schrijfKopie(vak,'x',0)).rejects.toThrow(/Andere versie/);
});
it('neemt alleen tekst over bij hetzelfde product, recept en dezelfde samenstelling',()=>{
    const product={id:vak.org,naam:'Bak',ean:'4006381333931',ingredienten:['boter'],allergenen:null,bewaren:null};
    const tekst={ingredienten:'boter (melk)',allergenen:'melk',bewaren:'voorbeeld',bedrijf:'demo',aanvulling:''};
    const rev='a'.repeat(64);
    const inhoud=maakKoppeling('Recept',product,tekst,rev);
    const k=leesKoppeling({versie:1,inhoud})!;
    expect(k.tekst).toEqual(tekst);
    expect(komtOvereen(k,product,'Recept',rev)).toBe(true);
    expect(komtOvereen(k,product,'Recept','b'.repeat(64))).toBe(false);
    expect(komtOvereen(k,{...product,allergenen:['ei']},'Recept',rev)).toBe(false);
    expect(komtOvereen(k,{...product,id:vak.kok},'Recept',rev)).toBe(false);
    expect(komtOvereen(k,product,'Ander',rev)).toBe(false);
});
it('bewaart zonder open telling uitsluitend in het juiste account en de juiste winkel',()=>{
    const boek={formaat:'HB-kookboek-1' as const,bladen:[{id:'eigen-test',naam:'Test',gang:'Warm',beschrijving:'',accent:'',familie:'',team:'',
        gemak:false,porties:1,regels:[{naam:'Test',hoeveelheid:'450',eenheid:'g' as const,tip:'',schaalregel:'lineair' as const}],
        stappen:[],scheppen:[],vulling:[],opbrengst:'',toets:'',werk:'',aandacht:'',thuis:''}]};
    const raw=inpakken({boek,werk:[]},vak.org,vak.kok)!;
    expect(uitpakken(raw,vak.org,vak.kok)?.boek).toEqual(boek);
    expect(uitpakken(raw,vak.org,'ander')).toBeNull();
    expect(uitpakken(raw,'ander',vak.kok)).toBeNull();
});
