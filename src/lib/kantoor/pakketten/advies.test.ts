import { describe, expect, it } from 'vitest';
import { basis, bewaarPlan, dagruimte, leegPlan, mogelijkheden, openPlan, verdeel, vergelijk, type ActieBron, type Plan } from './advies';
import { bereken, MAX_LEEFTIJD, nieuw } from './pakket';

const nu = new Date('2027-01-11T09:00:00Z');
const bron: ActieBron = {
    vandaag:'2027-01-11', gelezen:+nu,
    producten:[
        { id:'v', naam:'Pulled pork', eenheid:'gram', vrij:6600, prijsPer:100, winkelCent:495 },
        { id:'b', naam:'Broodjes', eenheid:'stuk', vrij:40, prijsPer:1, winkelCent:95 },
        { id:'k', naam:'Coleslaw', eenheid:'gram', vrij:3600, prijsPer:100, winkelCent:200 },
    ],
    taken:[{ bekend:20, onbekend:0 }, { bekend:15, onbekend:1 }],
    kassa:{ v:9, b:0, k:-1 }, buffers:{ v:600, b:2, k:0 },
};
const doos = mogelijkheden(bron)[0];
const sleutel = basis(doos, bron).sleutel;

function plan(): Plan {
    return {
        ...leegPlan(), uur:'24', ondergrens:'0', vast:'2,50', opstart:'10',
        dagen:[{ tijd:'120', overig:'10', plekken:'9' }, { tijd:'90', overig:'15', plekken:'4' }],
        normen:{ [sleutel]:{ prijs:'24,95', bijdrage:'9', per:'10', vraag:'50' } },
    };
}

describe('keuze tussen vrijdag, zaterdag en beide dagen', () => {
    it('vindt hetzelfde positieve resultaat en dezelfde kortste tijd als alle afhaalaantallen proberen', () => {
        for (const [per, start, uur, perSet, vast] of [
            [5,10,2400,600,100], [3,0,1850,350,120], [9,20,1900,400,0], [8,3,2000,110,600],
            [6,0,1500,150,0], [10,0,2999,500,0], [1,0,59,1,0], [1,2,999999,999999,999999],
        ]) {
            for (let vr=0; vr<=6; vr++) for (let za=0; za<=6; za++) for (let max=0; max<=10; max++) {
                let cent=0, minuten=0;
                for (let v=0; v<=vr; v++) for (let z=0; z<=za; z++) {
                    if (v+z > max) continue;
                    const tijd = (v+z)*per + (v ? start : 0) + (z ? start : 0);
                    const netto = (v+z)*perSet - vast - Math.floor((tijd*uur + 30)/60);
                    if (netto > cent || (netto === cent && tijd < minuten)) {
                        cent = netto;
                        minuten = tijd;
                    }
                }
                const r = verdeel(max, [vr,za], per, start, uur, perSet, vast);
                if (cent === 0 && (!r || r.cent <= 0)) continue;
                if (!r || r.cent !== cent || r.minuten !== minuten || r.aantal > max ||
                    r.verdeling[0] > vr || r.verdeling[1] > za || r.verdeling[0] + r.verdeling[1] !== r.aantal)
                    throw Error(JSON.stringify({vr,za,max,per,start,uur,perSet,vast,cent,minuten,r}));
            }
        }
    });
    it('spaart veertig minuten als afronding op centen dezelfde netto bijdrage oplevert', () => {
        expect(verdeel(8,[8,0],10,0,2999,500,0)).toEqual({ aantal:4, verdeling:[4,0], minuten:40, cent:1 });
    });
    it('schuift de keuze door naar de pakketberekening met juiste omzet en producthoeveelheden', () => {
        const actie = vergelijk(bron, plan(), nu);
        expect(actie.opties[0]).toMatchObject({ winkel:1975, voorraad:19, steun:1 });
        // 8 op vrijdag, 4 op zaterdag. 12 × 900 cent min 140 minuten × 40 cent en 250 cent vaste kosten.
        expect(actie.beste).toMatchObject({ aantal:12, verdeling:[8,4], minuten:140, cent:4950 });
        const p = actie.beste!.pakket;
        expect(p.afhalen).toEqual([
            { dag:'2027-01-22', van:'15:00', tot:'19:00', aantal:'8' },
            { dag:'2027-01-23', van:'10:00', tot:'14:00', aantal:'4' },
        ]);
        expect(p.keuken).toBe('12');
        const uit = bereken(p,bron,nu);
        expect(uit.fouten).toEqual([]);
        expect(uit.prijs * uit.totaal).toBe(29940);
        expect(uit.onderdelen.map(r=>[r.id,r.vrij-r.apart-r.per*uit.totaal])).toEqual([['v',2400],['b',14],['k',1800]]);
        expect(uit.concept?.keukenplan).toContain('Pulled pork · 3.600 g');
        expect(uit.concept?.keukenplan).toContain('Broodjes · 24 stuks');
        expect(uit.concept?.keukenplan).toContain('Coleslaw · 1.800 g');
    });
    it('laat een extra bestelling vallen als de tweede opstart meer kost', () => {
        const p = plan();
        p.normen[sleutel].vraag = '9';
        p.normen[sleutel].bijdrage = '7';
        const r = vergelijk(bron,p,nu).beste!;
        expect(r).toMatchObject({ aantal:8, verdeling:[8,0], minuten:90, cent:1750 });
        expect(r.pakket.afhalen.map(a=>a.dag)).toEqual(['2027-01-22']);
        expect(bereken(r.pakket,bron,nu).concept?.mail).not.toContain('zaterdag');
    });
    it('rekent met resterende minuten, opstart, resterende plekken, de afzet en een gesloten dag', () => {
        const p = plan();
        expect(dagruimte(p.dagen[0],bron,0)).toEqual({ minuten:90, plekken:9 });
        expect(dagruimte(p.dagen[1],bron,1)).toEqual({ minuten:60, plekken:4 });
        expect(dagruimte({ ...p.dagen[1], overig:'0' },bron,1)).toBeNull();
        p.dagen[0] = { tijd:'', overig:'', plekken:'0' };
        p.normen[sleutel].vraag = '3';
        const r = vergelijk(bron,p,nu).beste!;
        expect(r).toMatchObject({ verdeling:[0,3], aantal:3, minuten:40, cent:850 });
        expect(r.pakket.afhalen.map(a=>a.dag)).toEqual(['2027-01-23']);
        p.dagen[1].tijd = '49';
        expect(vergelijk(bron,p,nu).beste).toBeNull();
    });
    it('past handmatige winkelbuffer één keer toe en accepteert precies genoeg voorraad', () => {
        const p = plan();
        p.buffers.v = '6000';
        expect(vergelijk(bron,p,nu).beste?.aantal).toBe(2);
        p.buffers.v = '6001';
        expect(vergelijk(bron,p,nu).opties[0].voorraad).toBe(1);
        p.buffers.v = '6301';
        expect(vergelijk(bron,p,nu).beste).toBeNull();
    });
    it('slaat over bij vraag nul, zelfs zonder andere instellingen', () => {
        const p = leegPlan();
        p.normen[sleutel] = { prijs:'', bijdrage:'', per:'', vraag:'0' };
        const r = vergelijk({ ...bron, buffers:null }, p, nu);
        expect(r.beste).toBeNull();
        expect(r.opties[0].reden).toMatch(/overgeslagen/i);
    });
    it('houdt de ondergrens inclusief en accepteert geen verlies of onmogelijke invoer', () => {
        const p = plan();
        p.ondergrens = '49,50';
        expect(vergelijk(bron,p,nu).beste?.cent).toBe(4950);
        p.ondergrens = '49,51';
        expect(vergelijk(bron,p,nu).beste).toBeNull();
        for (const fout of [{prijs:'0'}, {bijdrage:'25'}, {bijdrage:'4'}, {per:'0'}, {vraag:'10000'}, {vraag:'1.2'}]) {
            const q = plan();
            Object.assign(q.normen[sleutel],fout);
            expect(vergelijk(bron,q,nu).beste).toBeNull();
        }
        for (const fout of [{opstart:'1441'}, {uur:'0'}, {vast:'100'}, {ondergrens:'-1'}])
            expect(vergelijk(bron,{ ...plan(), ...fout },nu).beste).toBeNull();
    });
});

describe('actualiteit, signalen en hergebruik', () => {
    it('weigert oude of toekomstige meting en ververst na middernacht in Nederland', () => {
        for (const gelezen of [+nu - MAX_LEEFTIJD, +nu + 1, NaN])
            expect(vergelijk({ ...bron, gelezen },plan(),nu)).toMatchObject({ verlopen:true, opties:[], beste:null });
        expect(vergelijk({ ...bron, gelezen:+nu - MAX_LEEFTIJD + 1 }, plan(), nu).beste).not.toBeNull();
        const maandag = new Date('2027-01-10T23:00:00Z');
        const zondag = { ...bron, vandaag:'2027-01-10', gelezen:+maandag - 1 };
        expect(vergelijk(zondag,plan(),maandag)).toMatchObject({ verlopen:true, opties:[], beste:null });
        const oud = mogelijkheden(zondag)[0];
        expect(oud.afhalen[0].dag).toBe('2027-01-15');
        expect(mogelijkheden(bron,oud)[0].afhalen[0].dag).toBe('2027-01-22');
    });
    it('houdt ontbrekende signalen apart van echt nul en rekent alleen met gecontroleerde buffers', () => {
        expect(vergelijk({ ...bron, taken:null },plan(),nu).beste).toBeNull();
        expect(vergelijk({ ...bron, buffers:null },plan(),nu).beste).toBeNull();
        const p = plan();
        p.buffers = { v:'0', b:'0', k:'0' };
        const zonder = vergelijk({ ...bron, kassa:null, buffers:null },p,nu);
        expect(zonder.opties[0]).toMatchObject({ steun:null, voorraad:20 });
        expect(zonder.beste?.aantal).toBe(12);
        expect(vergelijk({ ...bron, kassa:{} },p,nu).opties[0].steun).toBe(0);
    });
    it('gebruikt de kassa alleen bij gelijke opbrengst en werktijd', () => {
        const beide: ActieBron = { ...bron, producten:[...bron.producten,
            { id:'w', naam:'Droge worst', eenheid:'stuk', vrij:12 },
            { id:'a', naam:'Oude kaas', eenheid:'gram', vrij:1200 },
        ], kassa:{ ...bron.kassa, w:1, a:1 }, buffers:{ ...bron.buffers, w:0, a:0 } };
        const p = plan();
        const plank = basis(mogelijkheden(beide)[1],beide).sleutel;
        p.normen[plank] = { ...p.normen[sleutel] };
        expect(vergelijk(beide,p,nu).beste?.sleutel).toBe(plank);
        p.normen[plank].bijdrage = '8,99';
        expect(vergelijk(beide,p,nu).beste?.sleutel).toBe(sleutel);
    });
    it('neemt een eigen pakket één keer mee en negeert de oude planning en buffer', () => {
        const eigen = { ...doos, ...nieuw('2026-10-12'), titel:doos.titel, keuken:'80',
            regels:doos.regels.map(r => ({ ...r, apart:'99999' })) };
        const r = vergelijk(bron,plan(),nu,eigen);
        expect(r.opties).toHaveLength(1);
        expect(r.beste?.pakket.afhalen[0]).toMatchObject({ dag:'2027-01-22', aantal:'8' });
        expect(r.beste?.pakket.regels[0].apart).toBe('600');
    });
    it('herlaadt alleen vaste kosten en normen voor dezelfde opzet, zonder weekgegevens of vraag', () => {
        const p = plan();
        p.buffers = { v:'300' };
        const { opties } = vergelijk(bron,p,nu);
        const tekst = bewaarPlan(p,opties);
        expect(JSON.parse(tekst)).toEqual({
            versie:1, uur:'24', ondergrens:'0', vast:'2,50', opstart:'10',
            regels:[{ sleutel, prijs:'24,95', bijdrage:'9', per:'10' }],
        });
        const herladen = openPlan(tekst,opties)!;
        expect(herladen.normen[sleutel]).toEqual({ ...p.normen[sleutel], vraag:'' });
        expect(herladen.dagen).toEqual(leegPlan().dagen);
        expect(herladen.buffers).toEqual({});
        expect(vergelijk(bron,{ ...herladen, dagen:p.dagen },nu).beste).toBeNull();
        const nieuwBedrag = { ...bron, producten:bron.producten.map(x=>({ ...x, winkelCent:500 })) };
        expect(openPlan(tekst,vergelijk(nieuwBedrag,p,nu).opties)?.normen).toEqual({});
        const gewijzigd = { ...doos, regels:doos.regels.map(r=>({ ...r, per:'1' })) };
        expect(openPlan(tekst,vergelijk(bron,p,nu,gewijzigd).opties)?.normen).toEqual({});
        for (const t of ['{', 'x'.repeat(20001), JSON.stringify({ ...JSON.parse(tekst), vraag:1 }),
            JSON.stringify({ ...JSON.parse(tekst), versie:2 })]) expect(openPlan(t,opties)).toBeNull();
    });
});

it('laat een optionele saus weg als die door de winkelbuffer het aantal zou beperken', () => {
    const extra: ActieBron = { ...bron, producten:[...bron.producten,
        {id:'saus',naam:'Saus',eenheid:'gram',vrij:800,prijsPer:40,winkelCent:100}],
        buffers:{...bron.buffers,saus:800} };
    const p = plan();
    expect(vergelijk(extra,p,nu).beste?.aantal).toBe(12);
    expect(vergelijk(extra,p,nu).beste?.pakket.regels.find(r => r.id === 'saus')).toBeUndefined();
    p.buffers.saus = '40';
    const gewijzigd = vergelijk(extra,p,nu);
    expect(gewijzigd.opties[0].p.regels.find(r=>r.id==='saus')?.per).toBe('40');
    expect(gewijzigd.beste).toBeNull();
    p.buffers.saus = '41';
    expect(vergelijk(extra,p,nu).beste?.aantal).toBe(12);
});
