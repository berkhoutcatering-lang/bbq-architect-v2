import { describe, expect, it } from 'vitest';
import { leesUitleg, uitlegVraag } from './foutuitleg';
import { issueLink, issuePlan, bestandVoor } from './reparatie';

const bol = { taak: 'mail-ophalen', wat: 'Mail ophalen en sorteren', kleur: 'rood' as const, reden: 'De laatste run mislukte.', laatsteRun: '2026-12-20T04:30:04Z', laatsteGelukt: '2026-12-15T04:30:03Z', fout: 'Gmail-koppeling verlopen' };

describe('foutuitlegger', () => {
    it('de vraag bevat de taak, de fout en de logregels, niets anders', () => {
        const v = uitlegVraag(bol, [{ gestart: '2026-12-20T04:30:04Z', gelukt: false, melding: 'Gmail-koppeling verlopen', httpStatus: 200 }]);
        expect(v).toContain('mail-ophalen');
        expect(v).toContain('Gmail-koppeling verlopen');
        expect(v).toContain('MISLUKT');
    });
    it('leest JSON, ook met tekst eromheen', () => {
        const u = leesUitleg('Hier: {"oorzaak":"Google trok de toegang in.","raakt":"Geen nieuwe mail.","voorstel":"Koppel Gmail opnieuw.","zeker":"hoog"}');
        expect(u).toEqual({ oorzaak: 'Google trok de toegang in.', raakt: 'Geen nieuwe mail.', voorstel: 'Koppel Gmail opnieuw.', zeker: 'hoog' });
    });
    it('kapot antwoord = eerlijk "weet ik niet"', () => {
        expect(leesUitleg('sorry').zeker).toBe('laag');
    });
});

describe('reparatiebouwer', () => {
    const m = { ...bol, uitleg: { oorzaak: 'Google trok de toegang in.', raakt: 'Geen nieuwe mail.', voorstel: 'Koppel opnieuw.', zeker: 'hoog' as const } };
    it('plan noemt het bestand, de test en de afspraken', () => {
        const p = issuePlan(m);
        expect(p).toContain('src/app/api/cron/mail-ophalen/route.ts');
        expect(p).toContain('testversie');
        expect(p).toContain('Niets live zonder akkoord');
    });
    it('link opent een ingevuld issue in de juiste repo', () => {
        const l = issueLink(m);
        expect(l.startsWith('https://github.com/berkhoutcatering-lang/bbq-architect-v2/issues/new?')).toBe(true);
        expect(new URL(l).searchParams.get('title')).toContain('Reparatie: mail-ophalen');
        expect(l.length).toBeLessThan(8000);
    });
    it('bestanden', () => {
        expect(bestandVoor('souschef-bel')).toContain('telegram/herinneringen');
        expect(bestandVoor('souschef_opruimen')).toContain('pg_cron');
    });
});
