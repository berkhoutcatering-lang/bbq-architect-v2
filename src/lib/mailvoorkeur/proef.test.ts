import { expect, it } from 'vitest';
import { bewaarBrief, openBrief, leesNieuwsbrief, oefenlijst, planProef, toetsProef, uitsluiting, voorbeeld } from './proef';

const dossier = ['Intern concept. Controleer.','Keukenraming · geen bestellingen\n16','Website · maandag','Winkelkaart\nprijs',
    'Nieuwsbrief · specials\nOnderwerp · '+voorbeeld.onderwerp+'\n\n'+voorbeeld.tekst,'Sociale media\nconcept'].join('\n\n──────────\n\n');

it('neemt alleen de mail uit een pakketbestand over',()=>{
    for (const tekst of [dossier,dossier.replaceAll('\n','\r\n')]) expect(leesNieuwsbrief(tekst)).toEqual(voorbeeld);
    for (const tekst of [dossier+dossier,dossier.slice(10),
        dossier.replace('Keukenraming · geen bestellingen','Interne lijst'),dossier.replace('\n\n──────────\n\n','\n'),dossier.replace('specials','kerst'),dossier+'x'.repeat(50000),
        dossier.replace('Hoi,','intern'),dossier.replace('bij Hop','\nkop bij Hop'),dossier.replace('Winkelkaart','Nieuwsbrief · specials')])
        expect(leesNieuwsbrief(tekst)).toBeNull();
});
it('kijkt naar aanbiedingen, onafhankelijk van nieuw aanbod, en telt ook harde blokkades mee',()=>{
    const lijst = oefenlijst();
    expect(lijst.filter(p=>!uitsluiting(p)).map(p=>p.naam)).toEqual(['Sam','Noor','Tim']);
    expect(planProef(voorbeeld,[...lijst,lijst[0]])).toBeNull();
    expect(planProef({...voorbeeld,onderwerp:'  '},lijst)).toBeNull();
    expect(planProef(voorbeeld,[])).toBeNull();
});
it('blokkeert een late afmelding en een klacht ook bij de tweede poging',()=>{
    const lijst = oefenlijst(), ronde = planProef(voorbeeld,lijst)!;
    lijst[0].specials='afgemeld';
    lijst[1].stop='Klacht';
    lijst[3].specials='ja';
    for (let i=0;i<2;i++) expect(toetsProef(ronde,voorbeeld,lijst,true)).toEqual({fout:null,ids:['p3']});
    expect(lijst[0].afhaalmoment).toBe('ja');
});
it('laat een storing, gewijzigde inhoud of een incomplete lijst nooit door',()=>{
    const lijst = oefenlijst(), ronde = planProef(voorbeeld,lijst)!;
    const anders = {...voorbeeld,tekst:voorbeeld.tekst+'!'};
    for (const r of [toetsProef(ronde,voorbeeld,lijst,false),toetsProef(ronde,anders,lijst,true),
        toetsProef(ronde,voorbeeld,lijst.slice(1),true),toetsProef(ronde,voorbeeld,[...lijst,lijst[1]],true)]) {
        expect(r.fout).toBeTruthy(); expect(r.ids).toEqual([]);
    }
});

it('bewaart de twee tekstvelden en opent nooit een oefenlijst of eerdere vrijgave',()=>{
    const brief = {...voorbeeld, tekst:voorbeeld.tekst+'\n\nTot vrijdag!'};
    const bewaard = bewaarBrief({...brief,...{ids:['interne-code'],vrijgegeven:true}})!;
    expect(bewaard).not.toContain('interne-code');
    expect(bewaard).not.toContain('vrijgegeven');
    expect(openBrief(bewaard.replaceAll('\n','\r\n'))).toEqual(brief);
    for (const x of [bewaard+bewaard,dossier,bewaard.replace('aanbiedingen','kerst'),bewaard+'x'.repeat(5000)]) {
        expect(openBrief(x)).toBeNull();
    }
    expect(bewaarBrief({...brief, onderwerp:' '})).toBeNull();
});
