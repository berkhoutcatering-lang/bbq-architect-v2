import { expect, it } from 'vitest';
import { bereken, begin, andereMaat, kosten, weegtekst, wisselBasis, gewicht, type Grondslag } from './rekenkamer';
import { chefPartij, openBoek } from './boek';

const partij:Grondslag={aantal:4,regels:[
    {naam:'Gewogen product', id:'eerste', hoeveelheid:'760', eenheid:'g', bereid:false},
    {naam:'Groente', id:'tweede', hoeveelheid:'0.4', eenheid:'kg', bereid:false},
]};
const meting={...begin(partij,'r:eerste'),maat:'kg' as const,gepland:'20',werkelijk:'21,3'};

it('21,3 na 20 kg rekent vanaf de vaste receptbasis, met exacte rest bij hele porties',()=>{
    const r=bereken(partij,meting);
    expect(r).toMatchObject({verhoud:1.065,verschil:1300,hele:112,rest:0,afwegen:20,gebruikt:21300});
    expect(r.delen?.[1].nu).toBeCloseTo(0.4*21300/760,12);
    expect(bereken(partij,{...meting,hele:true})).toMatchObject({gebruikt:21280,rest:20,hele:112});
    expect(bereken(partij,andereMaat(meting))).toEqual(r);
    expect(bereken(partij,{...meting,werkelijk:'21.3'})).toEqual(r);
    expect(bereken(partij,{...meting,werkelijk:'0,759999999'}).hele).toBe(3);
    expect(bereken(partij,{...meting,werkelijk:'0,76'}).hele).toBe(4);
});
it('nul, verkeerde maten, onbekende basis en delen van ongeldige recepten geven geen werkgewichten',()=>{
    for(const tekst of ['0','-1','1/2','1e2','21,3.0','20 kg','','.','0,0000000001']){
        expect(bereken(partij,{...meting,werkelijk:tekst}).delen).toBeUndefined();
    }
    expect(bereken(partij,{...meting,anker:'r:fout'}).delen).toBeUndefined();
    expect(bereken(partij,{...meting,hele:true,werkelijk:'0,01'}).delen).toBeUndefined();
    expect(bereken({...partij,regels:[partij.regels[0],partij.regels[0]]},meting).delen).toBeUndefined();
    expect(bereken({...partij,regels:[{...partij.regels[0],eenheid:'ml'}]},meting).delen).toBeUndefined();
});
it('houdt de lineaire verhoudingen gescheiden van rondes, stuks, °C, tijd en dikte',()=>{
    const r=bereken({...partij,regels:[...partij.regels,{...partij.regels[1],id:'pan',schaalregel:'per_run'},
        {...partij.regels[1],id:'stuk',hoeveelheid:'1',eenheid:'stuk'}]},meting);
    expect(r.controle).toBe(true);
    expect(r.delen?.[2].nu).toBeNull();
    expect(r.delen?.[3].controle).toContain('heel');
    expect(weegtekst('25 g, 0,5 g, 170 °C, 30 min, 1 cm',2)).toBe('50 g, 1 g, 170 °C, 30 min, 1 cm');
});
it('geeft de batch alleen bij hele porties met bekende gramregels aan Chef door',()=>{
    expect(chefPartij(partij,meting,{})).toBeNull();
    expect(chefPartij(partij,{...meting,hele:true},{eerste:'12,30'})).toMatchObject({
        gevuld:112,regels:[{naam:'Gewogen product',euro_kg:12.3,delen:[{g:190}]},{naam:'Groente',delen:[{g:100}]}],
    });
    expect(kosten(partij,meting,{eerste:'10'})).toMatchObject({bedrag:213,open:1,per:null});
});
it('blijft eindig bij lange prijslijsten en wisselt kg naar gram zonder de limiet te verschuiven',()=>{
    const g={aantal:1,regels:Array.from({length:100},(_,j)=>({...partij.regels[0],id:String(j),hoeveelheid:'100'}))};
    const prijzen=Object.fromEntries(g.regels.map(x=>[x.id,'2,99']));
    expect(kosten(g,begin(g),prijzen)?.bedrag).toBeCloseTo(29.90,9);
    const i={...meting,werkelijk:'1500'};
    expect(bereken(partij,andereMaat(i))).toEqual(bereken(partij,i));
});
it('accepteert geen scripts, netwerkadressen of dubbelzinnige uitwisseling als boek',()=>{
    for(const x of ['<script>alert(1)</script>', '{}', '{"formaat":"HB-kookboek-1","bladen":[]}', '{"omslag":"https://voorbeeld.invalid/"}'])expect(openBoek(x)).toBeNull();
});

it('houdt een kleine hoeveelheid exact bij één en 112 porties en leest twee decimaaltekens',()=>{
    const basis={...partij,regels:[{...partij.regels[0],hoeveelheid:'0.5'}]};
    const per=bereken(basis,{...begin(basis),werkelijk:'1'});
    expect(per.delen?.[0].nu).toBe(0.125);
    expect(gewicht(per.delen![0].nu!)).toBe('0,125 g');
    expect(bereken(basis,{...begin(basis),werkelijk:'112'}).delen?.[0].nu).toBe(14);
    expect(weegtekst('0.5 g en 0,5 g. 12% op 90 °C.',28)).toBe('14 g en 14 g. 12% op 90 °C.');
});

it('verliest geen fracties bij de eenheidswissel en blokkeert ongeldige eenheden',()=>{
    const klein={...meting,maat:'g' as const,werkelijk:'0,000000001'};
    expect(andereMaat(klein)).toBe(klein);
    const basis={...partij,regels:[{...partij.regels[0],hoeveelheid:'1000,123456789'}]};
    const start=begin(basis,'r:eerste');
    expect(start).toMatchObject({werkelijk:'1000,123456789',maat:'g'});
    expect(bereken(basis,start)).toMatchObject({factor:1,hele:4});
    expect(bereken(partij,{...meting,maat:'ml'} as unknown as typeof meting).delen).toBeUndefined();
    const fout={...meting,gepland:'3,2.'};
    expect(andereMaat(fout)).toBe(fout);
    const precies={...meting,werkelijk:'95000,123456789'};
    expect(andereMaat(andereMaat(precies))).toEqual(precies);
});

it('behoudt de ingestelde partij op een andere grondslag of vraagt om opnieuw beginnen',()=>{
    const gewenst={...begin(partij),gepland:'100',werkelijk:'112'};
    const gewicht=wisselBasis(partij,gewenst,'r:eerste')!;
    expect(gewicht).toMatchObject({gepland:'19',werkelijk:'21,28',maat:'kg'});
    const andere=wisselBasis(partij,gewicht,'r:tweede')!;
    expect(andere).toMatchObject({gepland:'10',werkelijk:'11,2',maat:'kg'});
    expect(bereken(partij,andere).delen).toEqual(bereken(partij,gewenst).delen);
    expect(wisselBasis(partij,andere,'porties')).toEqual(gewenst);
    expect(wisselBasis(partij,meting,'porties')).toBeNull();
    expect(wisselBasis(partij,meting,'r:tweede')).toBeNull();
});
