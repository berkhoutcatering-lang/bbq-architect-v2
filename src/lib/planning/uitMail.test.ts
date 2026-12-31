import { describe, expect, it } from 'vitest';
import { bouwPlanning } from './planning';
import { naarUitMail } from './uitMail';

const rij = (ophaaldag: string | null) => naarUitMail({ id: 'v1', velden: { naam: 'Testman', ophaaldag, tijd: '10:00', regels: [{ soort: 'op-maat', naam: 'charcuterie', aantal: 8 }, { soort: 'gewicht', omschrijving: 'rollade', gram: 1500 }] } });
const leeg = { afhaal: [], klussen: [], afspraken: [], notities: [], vlees: [] };
const week = { van: '2026-12-28', tot: '2027-01-03' };

describe('bestelling uit de mail in de planning', () => {
    it('staat op zijn ophaaldag, met "nog niet bevestigd", en telt niet mee bij afhalen', () => {
        const dag = bouwPlanning({ ...leeg, uitMail: [rij('2027-01-02')] }, week, true).find((d) => d.dag === '2027-01-02')!;
        expect(dag.regels).toEqual([{ id: 'uitmail-v1', soort: 'uitmail', tijd: '10:00', titel: 'Testman', detail: '8× charcuterie, rollade 1,5 kg, nog niet bevestigd', klaar: false, href: '/kantoor/planning#uit-mail' }]);
        expect(dag.afhalen).toBe(0);
    });
    it('zonder dag staat hij op geen enkele dag (wel in het blok bovenaan)', () => {
        expect(bouwPlanning({ ...leeg, uitMail: [rij(null)] }, week, true).flatMap((d) => d.regels)).toEqual([]);
    });
    it('onleesbare velden geven nog steeds een regel', () => {
        expect(naarUitMail({ id: 'x', velden: null })).toEqual({ id: 'x', naam: 'Naam onbekend', dag: null, tijd: null, wat: '' });
    });
});
