import { describe, expect, it } from 'vitest';
import { bolletje, bolletjes, telling, type Run } from './bolletjes';
import { alleTaken, taakVanPad } from './taken';

const nu = new Date('2026-12-20T10:00:00Z');
const sinds = new Date('2026-12-10T00:00:00Z');
const mail = { taak: 'mail-ophalen', rooster: '30 4 * * *', bron: 'cron_runs' as const, wat: 'Mail' };
const run = (gestart: string, gelukt = true, melding: string | null = null): Run => ({ taak: 'mail-ophalen', gestart, gelukt, melding });

describe('logboeklezer', () => {
    it('groen: vandaag gelukt, op tijd', () => {
        expect(bolletje(mail, [run('2026-12-20T04:30:04Z')], nu, sinds).kleur).toBe('groen');
    });
    it('rood: laatste run mislukt, met de foutmelding', () => {
        const b = bolletje(mail, [run('2026-12-20T04:30:04Z', false, 'Gmail verlopen'), run('2026-12-19T04:30:04Z')], nu, sinds);
        expect(b).toMatchObject({ kleur: 'rood', fout: 'Gmail verlopen', laatsteGelukt: '2026-12-19T04:30:04Z' });
    });
    it('oranje: één run gemist', () => {
        expect(bolletje(mail, [run('2026-12-19T04:30:04Z')], nu, sinds).kleur).toBe('oranje');
    });
    it('rood: sinds 15 december niets meer (de stille mailtaak)', () => {
        const b = bolletje(mail, [run('2026-12-15T04:30:04Z')], nu, sinds);
        expect(b.kleur).toBe('rood');
        expect(b.reden).toMatch(/gemist/);
    });
    it('speelruimte: om 04:40 is de run van 04:30 nog niet gemist', () => {
        expect(bolletje(mail, [run('2026-12-19T04:30:04Z')], new Date('2026-12-20T04:40:00Z'), sinds).kleur).toBe('groen');
    });
    it('nog geen logregel: oranje net na de start, rood na een dag', () => {
        expect(bolletje(mail, [], nu, new Date('2026-12-20T04:00:00Z')).kleur).toBe('oranje');
        expect(bolletje(mail, [], nu, sinds).kleur).toBe('rood');
        expect(bolletje(mail, [], nu, null).kleur).toBe('oranje');
    });
    it('nog niet aan de beurt geweest is geen storing', () => {
        const later = new Date('2026-12-20T09:00:00Z');
        expect(bolletje(mail, [], nu, later)).toMatchObject({ kleur: 'grijs', reden: 'Nog niet aan de beurt geweest.' });
        /* Nieuwe taak: het logboek draait al langer dan deze versie. */
        expect(bolletje(mail, [], nu, sinds, later).kleur).toBe('grijs');
        /* Zodra het moment na de nieuwe versie voorbij is, telt het wel. */
        expect(bolletje(mail, [], new Date('2026-12-21T04:40:00Z'), sinds, later).kleur).toBe('grijs');
        expect(bolletje(mail, [], new Date('2026-12-21T05:00:00Z'), sinds, later).kleur).toBe('rood');
        /* Een taak die eerder wel liep, wordt door een nieuwe versie niet stil. */
        expect(bolletje(mail, [run('2026-12-15T04:30:04Z')], nu, sinds, later).kleur).toBe('rood');
    });
    it('rood bovenaan, pg_cron-taken die niet bestaan vallen weg', () => {
        const taken = [mail, { taak: 'logboek_opruimen', rooster: '20 3 * * *', bron: 'pg_cron' as const, wat: '' }];
        const b = bolletjes({ taken, runs: [run('2026-12-20T04:30:04Z', false)], nu, logboekSinds: sinds, pgCronJobs: new Set() });
        expect(b.map((x) => x.taak)).toEqual(['mail-ophalen']);
        expect(telling(b)).toEqual({ groen: 0, oranje: 0, rood: 1, grijs: 0 });
    });
});

describe('taken buiten het rooster', () => {
    it('een taak die logt maar niet in vercel.json staat, telt toch mee', () => {
        const b = bolletjes({ taken: [mail], runs: [run('2026-12-20T04:30:04Z'), { taak: 'kantoor-lijst', gestart: '2026-12-20T06:00:00Z', gelukt: false, melding: 'stuk' }], nu, logboekSinds: sinds });
        expect(b[0]).toMatchObject({ taak: 'kantoor-lijst', kleur: 'rood', fout: 'stuk' });
    });
});

describe('takenlijst', () => {
    it('namen uit vercel.json zijn gelijk aan de namen in metLogboek', () => {
        expect(taakVanPad('/api/cron/mail-ophalen')).toBe('mail-ophalen');
        expect(taakVanPad('/api/cron/prijslijsten-poll')).toBe('prijslijsten-poll');
        const namen = alleTaken().map((t) => t.taak);
        expect(namen).toContain('kantoor-drankketen');
        expect(namen).toContain('souschef-bel');
        expect(new Set(namen).size).toBe(namen.length);
    });
});

describe('elke gelogde taak heeft een bolletje', () => {
    it('namen in metLogboek(…) staan allemaal in de takenlijst', async () => {
        const { execSync } = await import('node:child_process');
        const uit = execSync(`grep -rhoE "metLogboek\\('[^']+'" src/app`, { encoding: 'utf8' });
        const gelogd = [...new Set(uit.trim().split('\n').map((r) => r.replace("metLogboek('", '').replace("'", '')))];
        const namen = new Set(alleTaken().map((t) => t.taak));
        expect(gelogd.filter((n) => !namen.has(n))).toEqual([]);
        expect(gelogd.length).toBeGreaterThanOrEqual(16);
    });
});

describe('taken uit het rooster', () => {
    it('twee roosters voor één taak (zomer- en wintertijd) zijn één taak, zonder toevoeging in de naam', () => {
        const t = alleTaken([{ path: '/api/cron/kantoor-lijst?klok=zomer', schedule: '0 5 * * *' }, { path: '/api/cron/kantoor-lijst', schedule: '0 6 * * *' }]).filter((x) => x.taak.startsWith('kantoor-lijst'));
        expect(t).toEqual([{ taak: 'kantoor-lijst', rooster: '0 6 * * *', ookRooster: '0 5 * * *', uurNL: 7, bron: 'cron_runs', wat: 'Ochtendlijst klaarzetten' }]);
        expect(taakVanPad('/api/cron/kantoor-lijst?klok=zomer')).toBe('kantoor-lijst');
    });
    it('elke taak in het echte rooster heeft een naam in gewone taal', () => {
        expect(alleTaken().filter((t) => t.wat === t.taak).map((t) => t.taak)).toEqual([]);
    });
});
