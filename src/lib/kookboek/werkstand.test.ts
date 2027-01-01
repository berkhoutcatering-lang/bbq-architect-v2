import { describe, expect, it } from 'vitest';
import type { Blad, Boek } from './boek';
import { legeTelling, meetPartij, telPartij } from './inpaktafel';
import { leesWerkdag, pakWerkdag, type Werkstand } from './werkstand';

// Fictieve gewichten en gebruikers. Ook de W16-proef gebruikt geen privéboek.
const regel=(naam:string,hoeveelheid:string):Blad['regels'][number]=>({
    naam,hoeveelheid,eenheid:'g',tip:'',schaalregel:'lineair',
});
const basis:Blad={
    id:'eigen-test',naam:'Proef A',gang:'Proef',beschrijving:'',accent:'',familie:'',team:'',
    gemak:false,porties:4,regels:[regel('Basis','800'),regel('Bijgerecht','1000')],stappen:[],
    vulling:[['Basis',200],['Bijgerecht',250]],scheppen:[],werk:'',aandacht:'',thuis:'',toets:'',opbrengst:'',
};
const variant:Blad={
    ...basis,id:'W16',naam:'Proef B',scheppen:[['Mengsel',450]],
    regels:[regel('Basis zonder jus','700'),regel('Jus','100'),regel('Bijgerecht','1000')],
    alternatief:{regels:[regel('Basis met jus','800'),regel('Bijgerecht','1000')],stappen:[],opbrengst:''},
};
const boek:Boek={formaat:'HB-kookboek-1',bladen:[basis,variant]};
const los:Werkstand={
    recept:basis.id,jus:false,
    inkoop:{anker:'r:0',gepland:'20',werkelijk:'21,3',maat:'kg',hele:true},
    tafel:{code:'PARTIJ-A',gemengd:false,maat:'kg',metingen:['20,000','25.000'],
        telling:{gevuld:'100',apart:'2',gelabeld:'98',herdruk:'1',reserveringen:'3'}},
};
const samen:Werkstand={
    recept:variant.id,jus:true,
    inkoop:{anker:'porties',gepland:'4',werkelijk:'5',maat:'porties',hele:false},
    tafel:{code:'PARTIJ-B',gemengd:true,maat:'g',metingen:['2250'],telling:legeTelling()},
};
const winkel='winkel-A', gebruiker='kok-A';
const bewaren=(...werk:Werkstand[])=>pakWerkdag(boek,werk,winkel,gebruiker);
const lezen=(bron:string)=>leesWerkdag(bron,winkel,gebruiker);
const dag={formaat:'HB-werkdag-1',winkel,gebruiker,boek,werk:[los,samen]};
const laden=(wijziging:Record<string,unknown>)=>lezen(JSON.stringify({...dag,...wijziging}));

describe('Werkdag met meerdere partijen',()=>{
    it('herstelt de weegbasis, variant, meetwijze en afzonderlijke metingen',()=>{
        const bron=bewaren(los,samen);
        expect(bron).toBeTypeOf('string');
        const hersteld=lezen(bron!);
        expect(hersteld).toEqual({boek,werk:[los,samen]});
        const [a,b]=hersteld!.werk.map(w=>w.tafel);
        const meting=meetPartij(basis.vulling,a.metingen,a.maat);
        expect(meting?.max).toBe(100);
        expect(telPartij(meting!.max,a.telling)).toMatchObject({fout:null,vrij:95});
        expect(meetPartij(variant.scheppen,b.metingen,b.maat)?.max).toBe(5);
        expect(telPartij(5,b.telling).vrij).toBeNull();
    });
    it('controleert winkel en gebruiker afzonderlijk en accepteert geen oude of onbekende indeling',()=>{
        const bron=bewaren(los,samen)!;
        expect(leesWerkdag(bron,'winkel-B',gebruiker)).toBeNull();
        expect(leesWerkdag(bron,winkel,'kok-B')).toBeNull();
        expect(leesWerkdag(bron,gebruiker,winkel)).toBeNull();
        expect(lezen(null as unknown as string)).toBeNull();
        for(const inhoud of ['','{','null',JSON.stringify(boek),JSON.stringify({...dag,formaat:'HB-werkdag-2'})])
            expect(lezen(inhoud)).toBeNull();
    });
    it('weigert de gehele overdracht bij een dubbel, onbekend of niet inpakbaar recept',()=>{
        expect(bewaren()).toBeNull();
        expect(bewaren(los,samen,{...los,jus:false})).toBeNull();
        expect(bewaren(los,{...samen,recept:'eigen-ontbreekt'})).toBeNull();
        for(const aanpassing of [
            {vulling:[]},{vulling:[['Deel',449]]},{regels:[{...basis.regels[0],schaalregel:'per_run'}]},
        ])expect(laden({boek:{...boek,bladen:[{...basis,...aanpassing},variant]}})).toBeNull();
    });
    it('gebruikt de juiste regels per uitvoering en sluit onbruikbare grondslagen uit',()=>{
        expect(bewaren({...los,jus:true})).toBeNull();
        const derde={...los.inkoop,anker:'r:2'};
        expect(bewaren({...samen,jus:false,inkoop:derde})).not.toBeNull();
        expect(bewaren({...samen,inkoop:derde})).toBeNull();
        for(const invoer of [{anker:'r:99'},{werkelijk:'0'},{werkelijk:'0,01'},{gepland:'1e2'},{maat:'porties' as const}])
            expect(bewaren({...los,inkoop:{...los.inkoop,...invoer}})).toBeNull();
    });
    it('weigert een wisseling tussen losse onderdelen en mengsels met de verkeerde meetlijst',()=>{
        expect(bewaren({...los,tafel:{...los.tafel,gemengd:true}})).toBeNull();
        expect(bewaren({...samen,tafel:{...samen.tafel,gemengd:false}})).toBeNull();
        for(const metingen of [[],['2250','450'],['-1'],['1e3'],['2,2,5']])
            expect(bewaren({...samen,tafel:{...samen.tafel,metingen}})).toBeNull();
    });
    it('laat een open weging zonder partijcode en een halverwege gestopte telling hervatten',()=>{
        const open={...los,tafel:{...los.tafel,code:'',metingen:['20,000',''],telling:legeTelling()}};
        const half={...samen,tafel:{...samen.tafel,telling:{...legeTelling(),gevuld:'4',apart:'0'}}};
        const hersteld=lezen(bewaren(open,half)!);
        expect(hersteld?.werk).toEqual([open,half]);
        expect(telPartij(5,hersteld!.werk[1].tafel.telling).vrij).toBeNull();
    });
    it('neemt geen bevestiging, voorraaddata of afgeleide uitkomsten over',()=>{
        expect(laden({akkoord:true})).toBeNull();
        expect(laden({werk:[{...los,prijs:99}]})).toBeNull();
        for(const extra of [{gezien:true},{route:'sticker'},{vrij:100},{voorraad_geboekt:true},{winkel:'winkel-B'}])
            expect(laden({werk:[{...los,tafel:{...los.tafel,...extra}}]})).toBeNull();
        expect(laden({werk:[{...los,tafel:{...los.tafel,telling:{...los.tafel.telling,vrij:'999'}}}]})).toBeNull();
    });
    it('weigert tellen bij onbekende, ongeldige of te lage opbrengst',()=>{
        for(const metingen of [['','25'],['20','0'],['0,199','25'],['20,0001','25']])
            expect(bewaren({...los,tafel:{...los.tafel,metingen}})).toBeNull();
        for(const gevuld of ['-2','0,1','1e3','1 0','1234567890'])
            expect(bewaren({...los,tafel:{...los.tafel,telling:{...los.tafel.telling,gevuld}}})).toBeNull();
    });
    it('een onmogelijke telling kan nooit als voltooide telling terugkomen',()=>{
        for(const afwijking of [{gevuld:'101'},{gevuld:''},{apart:'101'},{gelabeld:'99'},{herdruk:'1000000'}]){
            const telling={...los.tafel.telling,...afwijking};
            const data=laden({werk:[{...los,tafel:{...los.tafel,telling}}]});
            // Een onjuiste waarde mag als corrigeerbaar concept bewaard blijven.
            if(data){
                const terug=data.werk[0].tafel;
                expect(terug.telling).toEqual(telling);
                expect(telPartij(100,terug.telling)).toMatchObject({fout:expect.any(String),vrij:null});
            }
        }
    });
    it('een telverschil in een concept mag geen positieve vrije voorraad opleveren',()=>{
        const telling={...los.tafel.telling,gelabeld:'97',herdruk:'',reserveringen:''};
        const onvolledig={...los,tafel:{...los.tafel,telling}};
        const terug=lezen(bewaren(onvolledig)!)!.werk[0].tafel;
        const max=meetPartij(basis.vulling,terug.metingen,terug.maat)!.max;
        expect(telPartij(max,terug.telling)).toMatchObject({verschil:1,vrij:null});
    });
    it('een tekort aan gereserveerde bakken blijft na heropenen zichtbaar',()=>{
        const tekort={...los,tafel:{...los.tafel,telling:{...los.tafel.telling,reserveringen:'99'}}};
        const terug=lezen(bewaren(tekort)!)!.werk[0].tafel;
        expect(telPartij(100,terug.telling)).toMatchObject({vrij:-1,fout:expect.any(String)});
    });
});
