import { expect, it } from 'vitest';
import { doorschuiven, keurProefGoed, speelProef, tijdstip, voorstelTijd } from './planning';
import { oefenlijst, planProef, voorbeeld } from './proef';

const tijd = '2027-01-03T11:30';
const op = Date.parse('2027-01-03T10:30:00Z');
const nu = op-60000;
const lijst = oefenlijst();
const ronde = planProef(voorbeeld,lijst)!;
const akkoord = keurProefGoed(ronde,voorbeeld,lijst,tijd,nu,ronde.ids,true,true)!;

it('houdt de tijd van Schoonoord vast in zomer en winter, ook bij doorschuiven',()=>{
    expect(tijdstip(tijd)).toBe(op);
    expect(tijdstip('2027-05-04T11:30')).toBe(Date.parse('2027-05-04T09:30Z'));
    expect(voorstelTijd(Date.parse('2027-12-31T23:45Z'))).toBe('2028-01-02T09:00');
    expect(doorschuiven('2027-03-26T11:30','week')).toBe('2027-04-02T11:30');
    expect(doorschuiven('2027-12-31T11:30','maand')).toBe('2028-01-31T11:30');
    expect(doorschuiven('2027-01-31T11:30','maand')).toBeNull();
});
it('weigert onmogelijke dagen en kloktijden die ontbreken of dubbel voorkomen',()=>{
    for (const x of ['2027-02-29T10:00','2027-03-28T02:25','2027-10-31T02:25','2027-01-01T24:00',tijd+'Z','']) {
        expect(tijdstip(x)).toBeNull();
    }
    expect(doorschuiven('2027-03-21T02:45','week')).toBeNull();
    expect(tijdstip('2027-03-28T03:00')).toBe(Date.parse('2027-03-28T01:00Z'));
});
it('vereist een nieuwe, uitdrukkelijke goedkeuring voor de gecontroleerde groep',()=>{
    expect(akkoord.gecontroleerd).toEqual(['p1','p2','p3']);
    for (const ids of [null,[],['p1'],['p1','p2','p4']]) {
        expect(keurProefGoed(ronde,voorbeeld,lijst,tijd,nu,ids,true,true)).toBeNull();
    }
    expect(keurProefGoed(ronde,voorbeeld,lijst,tijd,nu,ronde.ids,false,true)).toBeNull();
    expect(keurProefGoed(ronde,voorbeeld,lijst,tijd,nu,ronde.ids,true,false)).toBeNull();
    expect(keurProefGoed(ronde,voorbeeld,lijst,tijd,op,ronde.ids,true,true)).toBeNull();
    expect(keurProefGoed(ronde,{...voorbeeld,tekst:'Anders'},lijst,tijd,nu,ronde.ids,true,true)).toBeNull();
});
it('verkleint de groep voor late afmeldingen en voegt niemand aan een akkoord toe',()=>{
    const nieuw = oefenlijst();
    nieuw[0].specials='afgemeld';
    const nieuwPlan = keurProefGoed(ronde,voorbeeld,nieuw,tijd,nu,['p2','p3'],true,true)!;
    nieuw[0].specials='ja';
    nieuw[1].stop='Klacht';
    nieuw[3].specials='ja';
    expect(speelProef(nieuwPlan,ronde,voorbeeld,nieuw,tijd,op,true).ids).toEqual(['p3']);
    nieuw[0].specials='afgemeld';
    expect(speelProef(akkoord,ronde,voorbeeld,nieuw,tijd,op,true).ids).toEqual(['p3']);
});
it('houdt de hele proef tegen bij gewijzigde planning, selectie, inhoud, storing en verlopen tijd',()=>{
    expect(speelProef(akkoord,ronde,voorbeeld,lijst,tijd,nu,true).staat).toBe('wacht');
    for (const uitkomst of [
        speelProef(akkoord,ronde,voorbeeld,lijst,'2027-01-03T11:35',op,true),
        speelProef(akkoord,{...ronde,ids:['p1','p2','p5']},voorbeeld,lijst,tijd,op,true),
        speelProef(akkoord,ronde,{...voorbeeld,onderwerp:'Anders'},lijst,tijd,op,true),
        speelProef(akkoord,ronde,voorbeeld,lijst.slice(1),tijd,op,true),
        speelProef(akkoord,ronde,voorbeeld,lijst,tijd,op,false),
        speelProef(akkoord,ronde,voorbeeld,lijst,tijd,op+900000,true),
    ]) {
        expect(uitkomst.staat).toBe('stop');
        expect(uitkomst.ids).toEqual([]);
    }
});
