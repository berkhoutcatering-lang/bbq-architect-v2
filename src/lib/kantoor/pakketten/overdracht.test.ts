import { expect, it } from 'vitest';
import { bereken, MAX_LEEFTIJD, nieuw, type Pakket } from './pakket';
import { leesNieuwsbrief } from '@/lib/mailvoorkeur/proef';
import { briefRuimte, tijdstip } from '@/lib/mailvoorkeur/planning';

it('geeft alleen de nieuwsbrief door en stopt bij een gram tekort of verlopen telling',()=>{
    const nu = new Date('2027-01-11T09:00:00Z');
    const pakket:Pakket = {
        ...nieuw('2027-01-11'), titel:'Vrijdagpakket', prijs:'24,95', keuken:'11',
        regels:[{id:'p',eenheid:'gram',per:'300',apart:'10',klantnaam:'Pulled pork'}],
        afhalen:[{dag:'2027-01-22',van:'15:00',tot:'19:00',aantal:'10'}],
    };
    const maak = (vrij:number,leeftijd=0)=>bereken(pakket,{
        gelezen:+nu-leeftijd,producten:[{id:'p',naam:'Interne voorraadnaam',eenheid:'gram',vrij}],
    },nu).concept;
    const brief = leesNieuwsbrief(maak(3010)!.dossier);
    expect(brief?.onderwerp).toContain(pakket.titel);
    expect(brief?.tekst).toContain('24,95');
    expect(brief?.tekst).toContain('300 g Pulled pork');
    expect(brief?.tekst).not.toMatch(/Interne voorraadnaam|Keukenraming|Winkelkaart|Sociale media/);
    expect(maak(3009)).toBeNull();
    expect(maak(3010,MAX_LEEFTIJD)).toBeNull();
});

it('respecteert het ingestelde tempo per volle minuut en stopt na een kwartier',()=>{
    const op = tijdstip('2027-01-20T12:53')!;
    const sluit = tijdstip('2027-01-20T13:00')!;
    expect(briefRuimte(op,sluit)).toBe(7);
    expect(briefRuimte(op,sluit-1)).toBe(6);
    expect(briefRuimte(op,sluit+3600000)).toBe(15);
    expect(briefRuimte(op,sluit,8)).toBe(56);
    expect(briefRuimte(op,sluit+3600000,8)).toBe(120);
    for(const n of [0,1.2,9,NaN]) expect(briefRuimte(op,sluit,n)).toBe(0);
    expect(briefRuimte(op,op)).toBe(0);
    expect(briefRuimte(op,NaN)).toBe(0);
});
