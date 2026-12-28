import { afterEach, expect, it } from 'vitest';
import { werkdag } from './werkdag';

const wieg = process.env.TZ;
afterEach(() => { process.env.TZ = wieg; });

it.each(['UTC', 'Europe/Amsterdam', 'America/New_York'])('telt kalenderdagen terug, ook rond de wintertijd en met de klok op %s', (tz) => {
    process.env.TZ = tz;
    expect([['2027-11-01', 2], ['2027-11-03', 3], ['2027-03-29', 1], ['2027-01-01', 1]].map(([d, n]) => werkdag(d as string, n as number))).toEqual(['2027-10-30', '2027-10-31', '2027-03-28', '2026-12-31']);
});
it('een oude min telt als vooraf, nul is de dag zelf en onbekend blijft onbekend', () => {
    expect([-2, 0, null, undefined].map((n) => werkdag('2027-01-08T00:00:00', n))).toEqual(['2027-01-06', '2027-01-08', null, null]);
});
