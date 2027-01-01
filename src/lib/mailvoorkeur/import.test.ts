import {expect,it} from 'vitest';
import {kop,leesImport} from './import';
const contact='a@example.invalid;contact;specials;;';
const af='a@example.invalid;afgemeld;specials;2026-01-02T10:00:00Z;zonder_link';
const test=(...regels:string[])=>leesImport([kop,...regels].join('\n'),Date.UTC(2027,0,1));
it('geeft voorrang aan afmeldingen en behoudt aparte doelen',()=>{
    const r=test(contact,contact,af,contact.replace('specials','afhaalmoment'));
    expect(r.regels?.map(x=>x.status)).toEqual(['afgemeld','contact']);
    expect(r.overgeslagen).toBe(2);
    expect(test(contact,'A@example.invalid;klacht;alle;;').regels?.length).toBe(1);
    expect(test(contact,'a@example.invalid;harde_bounce;alle;;').regels?.length).toBe(1);
});
it('weigert de gehele lijst bij een ontbrekend veld, toestemming of ongeldige datum',()=>{
    for(const fout of [af.slice(0,-1),af.replace('2026','2099'),af.replace('01-02','02-31'),contact.replace('contact','bevestigd'),
        contact.replace('specials','alle'),contact.replace('a@',''),contact+';x'])expect(test(contact,fout).regels).toBeUndefined();
    expect(test(...Array(101).fill(contact)).regels).toBeUndefined();
});
it('leest UTF-8 met BOM en accepteert een hash voor één adres',()=>{
    const rij=af.replace('zonder_link','a'.repeat(64));
    expect(leesImport('\ufeff'+(kop+'\r\n'+rij).replaceAll(';',','),Date.UTC(2027,0,1)).regels?.length).toBe(1);
    expect(test(rij,rij.replace('a@','b@')).regels).toBeUndefined();
});
