import { expect, it } from 'vitest';
import { alleTaken } from './taken';
import { bolletjes } from './bolletjes';

const nu = new Date('2027-01-01T10:00:00Z');
const logboekSinds = new Date('2026-12-24T10:00:00Z');
const taak = 'weekendmail';
const taken = alleTaken([]).filter(t => t.taak === taak);
const oud = { taak, gestart: '2026-12-25T09:00:00Z', gelukt: true, melding: null };

it('registreert de handmatige taak zonder een uitgeschakelde taak als gemist te tellen', () => {
    expect(taken).toHaveLength(1);
    expect(taken[0]).toMatchObject({ bron:'cron_runs', opAanroep:true });
    expect(bolletjes({taken, runs:[], nu, logboekSinds})).toEqual([]);
});

it('toont alleen het resultaat van de laatste aanroep zolang er geen rooster is', () => {
    const fout = { ...oud, gestart:'2026-12-26T10:00:00Z', gelukt:false, melding:'Onzeker' };
    const lees = (runs:(typeof oud | typeof fout)[]) => bolletjes({taken, runs, nu, logboekSinds})[0];
    expect(lees([oud])).toMatchObject({kleur:'groen', reden:'Laatste aanroep gelukt. Geen vast rooster.'});
    expect(lees([fout,oud])).toMatchObject({kleur:'rood', fout:'Onzeker', laatsteGelukt:oud.gestart});
});

it('gebruikt bij latere planning alleen het echte rooster en signaleert gemiste taken', () => {
    const rooster = alleTaken([{path:'/api/cron/weekendmail', schedule:'0 9 * * *'}]).filter(t => t.taak === taak);
    expect(rooster).toHaveLength(1);
    expect(bolletjes({taken:rooster,runs:[oud],nu,logboekSinds})[0]).toMatchObject({kleur:'rood'});
});

it('signaleert bij een minutenrooster een gemiste start al binnen het verzendvenster', () => {
    const rooster = alleTaken([{path:'/api/cron/weekendmail',schedule:'* * * * *'}]).filter(t=>t.taak===taak);
    const lees=(gestart:string)=>bolletjes({taken:rooster,runs:[{...oud,gestart}],nu,logboekSinds})[0].kleur;
    expect(lees('2027-01-01T09:58:00Z')).toBe('groen');
    expect(lees('2027-01-01T09:57:30Z')).toBe('oranje');
    expect(lees('2027-01-01T09:56:30Z')).toBe('rood');
});
