import { expect,it } from 'vitest';
import { openBoek, proefkaart, type Blad } from './boek';
import { meetPartij } from './inpaktafel';

const rij=(naam:string,hoeveelheid:string):Blad['regels'][number]=>({
    naam,hoeveelheid,eenheid:'g',schaalregel:'lineair',tip:'Tip',
});
const basis:Blad={
    id:'eigen-proef',naam:'Proef',gang:'Warm',beschrijving:'Testkaart',
    accent:'Fris',familie:'Groente',team:'Keuken',gemak:true,porties:4,
    regels:[rij('Basis','800'),rij('Saus','1000')],stappen:['Regel 1\nRegel 2','Meng.'],
    vulling:[['Basis',200],['Saus',250]],scheppen:[['Mengsel',450]],
    werk:'Werk',aandacht:'Opmerking',thuis:'Thuis',toets:'Toets',opbrengst:'Totaal',
};
const lezen=(...bladen:Blad[])=>openBoek(JSON.stringify({formaat:'HB-kookboek-1',bladen}));
it('houdt de volledige eigen kaart en de twee 450 g verdelingen bij opnieuw openen',()=>{
    const boek=lezen(basis)!;
    expect(boek.bladen).toEqual([basis]);
    expect(meetPartij(boek.bladen[0].scheppen,['1,800'],'kg')?.max).toBe(4);
    expect(meetPartij(boek.bladen[0].vulling,['800','999'],'g')?.max).toBe(3);
    expect(lezen(basis,basis)).toBeNull();
});
it('weigert onvolledige, dubbele en onjuiste verdelingen, ook bij eigen kaarten',()=>{
    for(const vulling of [[],[['A',451]],[['A',449]],[['A',100],[' a ',350]],
        [['A',0.5],['B',449.5]],[['A',0],['B',450]]] as Blad['vulling'][])
        expect(lezen({...basis,vulling})).toBeNull();
    expect(lezen({...basis,porties:null})).toBeNull();
    expect(lezen({...basis,scheppen:[['Fout',449]]})).toBeNull();
    expect(lezen({...basis,porties:null,scheppen:[],vulling:[]})).not.toBeNull();
    expect(lezen({...basis,porties:null,scheppen:[],vulling:[],regels:[{...rij('A','2'),eenheid:'ml'}]})).toBeNull();
});
it('weigert ongeldige gewichtsbases en niet-lokale foto’s',()=>{
    for(const waarde of ['1e4','0','-1','1,2.1','100000000.000000001'])
        expect(lezen({...basis,regels:[rij('Product',waarde)]})).toBeNull();
    expect(lezen({...basis,regels:[{...rij('Product','100000,01'),eenheid:'kg'}]})).toBeNull();
    expect(lezen({...basis,foto:'https://voorbeeld.invalid/foto.png'})).toBeNull();
    expect(lezen({...basis,regels:[rij('Kruiden','0,125')]})).not.toBeNull();
});
it('controleert de variant met jus, tot op de kleinste ingevoerde decimaal',()=>{
    const vlees=rij('Vlees zonder jus','400,5'), jus=rij('Vleesjus','99,5');
    const samen=rij('Vlees inclusief jus','500');
    const kaart={...basis,id:'W16',regels:[...basis.regels,vlees,jus],
        alternatief:{regels:[...basis.regels,samen],stappen:['Voeg samen.'],opbrengst:'Proef'}};
    const boek=lezen(kaart)!;
    expect(boek.bladen).toEqual([kaart]);
    expect(proefkaart(boek.bladen[0],true).regels).toHaveLength(3);
    expect(proefkaart(boek.bladen[0],false).regels).toHaveLength(4);
    for(const regels of [[...basis.regels,samen,jus],[samen],[...basis.regels,{...samen,hoeveelheid:'500,000000001'}]]){
        expect(lezen({...kaart,alternatief:{...kaart.alternatief,regels}})).toBeNull();
    }
    expect(lezen({...kaart,id:'W11'})).toBeNull();
});
