import { describe, expect, it } from 'vitest';
import { opVandaag, type Vandaag } from '@/lib/today/useVandaag';
import { standZin } from '@/components/StandVan';
import { pasIn, type PlanningStand } from './usePlanning';

const stand = (van: string, tot: string): PlanningStand => ({ rijen: { afhaal: [], klussen: [], afspraken: [], notities: [], vlees: [] }, mist: [], bereik: { van, tot } });

describe('een bewaarde planning op een nieuwe dag', () => {
    it('toont alleen de dagen die toen gelezen zijn', () => {
        expect(pasIn(stand('2026-12-30', '2027-01-05'), { van: '2026-12-31', tot: '2027-01-06' })).toMatchObject({ bereik: { van: '2026-12-31', tot: '2027-01-05' }, gevraagdTot: '2027-01-06' });
    });
    it('past niet als vandaag er niet in zat, of als er vroegere dagen gevraagd worden', () => {
        expect(pasIn(stand('2026-12-30', '2026-12-30'), { van: '2026-12-31', tot: '2026-12-31' })).toBeNull();
        expect(pasIn(stand('2026-12-31', '2027-01-06'), { van: '2026-12-28', tot: '2027-01-03' })).toBeNull();
        expect(pasIn(undefined, { van: '2026-12-31', tot: '2026-12-31' })).toBeNull();
    });
});

describe('een bewaarde Vandaag op een nieuwe dag', () => {
    const v = { geladen: true, vandaag: '2026-12-30', omzet: { x: 1 }, planning: [], mail: { totaal: 2, mappen: [] }, bonnenOpen: 3, facturen: null, speedy: null } as unknown as Vandaag;
    it('toont nooit de omzet van gisteren als die van vandaag', () => {
        expect(opVandaag(v, '2026-12-31')).toMatchObject({ vandaag: '2026-12-31', omzet: null, planning: null, mail: { totaal: 2 }, bonnenOpen: 3 });
        expect(opVandaag(v, '2026-12-30')).toBe(v);
    });
});

describe('zeggen van wanneer de stand is', () => {
    const nu = new Date('2026-12-31T11:00:00Z');
    it('vandaag alleen de tijd, eerder ook de dag', () => {
        expect(standZin({ at: Date.parse('2026-12-31T08:12:00Z'), mislukt: false }, nu)).toBe('Stand van 09:12, wordt bijgewerkt');
        expect(standZin({ at: Date.parse('2026-12-30T08:12:00Z'), mislukt: true }, nu)).toBe('Bijwerken lukt niet. Je ziet de stand van woensdag 30 december, 09:12.');
    });
});
