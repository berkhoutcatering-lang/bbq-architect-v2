/** Regels achter "alleen wat echt gemeten is". Alle gegevens zijn verzonnen. */
import { describe, expect, it } from 'vitest';
import type { HaccpCheck } from '@/app/haccp/_data';
import {
    afwijkingVanGemiddelde, archiefUitMetingen, beoordeelNorm, isEchteMeting, klusUitEvent, leesWaarde, maakDossier, metingenBijPlan,
    planBruikbaar, trendsUitMetingen, vraagtTemperatuur, type HaccpMeting,
} from './metingen';

const meting = (over: Partial<HaccpMeting> = {}): HaccpMeting => ({
    id: 1, event_id: 7, plan_item_id: 'c1', wat: 'Koelcel', temp: 3.4, check_type: 'bewaring', status: 'ok', chef: 'Proefkok',
    notitie: '', confirmed_by_user_id: 'gebruiker-1', auto_logged: false, created_at: '2027-01-14T08:12:00Z', ...over,
});
const check = (id: string, over: Partial<HaccpCheck> = {}): HaccpCheck => ({
    id, dishIds: [], type: 'bewaring', label: 'Koelcel', target: '≤ 4°C', time: '10:00', hour: 10, risk: 'hoog', enabled: true, ...over,
});

describe('isEchteMeting', () => {
    it('telt een door een mens bevestigde meting', () => {
        expect(isEchteMeting(meting())).toBe(true);
    });
    it('telt de rijen niet die bij een geaccepteerde offerte vanzelf ontstaan (0,0 °C, "ok")', () => {
        expect(isEchteMeting(meting({ temp: 0, confirmed_by_user_id: null, auto_logged: true }))).toBe(false);
        expect(isEchteMeting(meting({ temp: 0, confirmed_by_user_id: null, auto_logged: false }))).toBe(false);
        expect(isEchteMeting(meting({ auto_logged: true }))).toBe(false);
    });
});

describe('leesWaarde', () => {
    it.each([['4,2', 4.2], ['4.2°C', 4.2], ['-18', -18], [' 75 °C ', 75], ['75 graden', 75]])('leest %s als temperatuur', (invoer, temp) => {
        expect(leesWaarde(invoer).temp).toBe(temp);
    });
    it('maakt van tekst met cijfers geen temperatuur', () => {
        expect(leesWaarde('THT 12-12-2027 OK')).toEqual({ temp: null, tekst: 'THT 12-12-2027 OK' });
        expect(leesWaarde('2 dozen kapot').temp).toBeNull();
    });
});

describe('beoordeelNorm', () => {
    it.each<[string, number, string | null]>([
        ['≥ 75°C', 76, 'ok'], ['≥ 75°C', 74.9, 'afwijking'], ['≤ 7°C', 5, 'ok'], ['≤ 7°C', 7.1, 'afwijking'],
        ['≥ 75°C in ≤ 2u', 80, 'ok'], ['≤ -18°C', -20, 'ok'], ['≤ 4,5°C', 4.6, 'afwijking'],
        ['≤ 7°C (koud) / ≥ 65°C (warm)', 5, 'ok'], ['≤ 7°C (koud) / ≥ 65°C (warm)', 70, 'ok'], ['≤ 7°C (koud) / ≥ 65°C (warm)', 30, 'afwijking'],
        ['≥ 2°C / ≤ 7°C', 1, 'afwijking'], ['≥ 2°C / ≤ 7°C', 5, 'ok'], ['max. 7 °C', 8, 'afwijking'],
        ['Visueel + THT-controle', 5, null], ['Van ≥ 60°C naar ≤ 7°C', 65, null],
    ])('%s met %s is %s', (norm, temp, uit) => {
        expect(beoordeelNorm(norm, temp)).toBe(uit);
    });
    it('weet of een controle een temperatuur vraagt', () => {
        expect(vraagtTemperatuur('≤ 7°C')).toBe(true);
        expect(vraagtTemperatuur('Visueel + THT-controle')).toBe(false);
    });
});

describe('maakDossier', () => {
    it('zet naast elke controle de eigen meting of niets, en telt dat ook zo', () => {
        const eigen = { at: '09:12', val: '3,4°C', status: 'ok' as const, by: 'Proefkok' };
        const d = maakDossier([check('c1'), check('c2'), check('c3', { enabled: false })], { c1: eigen });
        expect(d.regels.map((r) => r.entry)).toEqual([eigen, null]);
        expect(d).toMatchObject({ ingevuld: 1, nietIngevuld: 1, afwijkingen: 0 });
    });
});

describe('metingenBijPlan', () => {
    it('zet opgeslagen metingen terug bij hun controle, de laatste wint', () => {
        const uit = metingenBijPlan([check('c1')], [meting({ id: 1, temp: 9, status: 'danger' }), meting({ id: 2, temp: 3.1, created_at: '2027-01-14T09:00:00Z' })]);
        expect(uit.c1).toMatchObject({ val: '3,1°C', at: '10:00', status: 'ok', by: 'Proefkok', recordId: 2 });
    });
    it('hangt een meting niet aan een andere controle met hetzelfde nummer', () => {
        expect(metingenBijPlan([check('c1', { label: 'Kerntemperatuur' })], [meting()])).toEqual({});
    });
    it('neemt vanzelf aangemaakte rijen niet mee', () => {
        expect(metingenBijPlan([check('c1')], [meting({ confirmed_by_user_id: null, temp: 0 })])).toEqual({});
    });
});

describe('archiefUitMetingen', () => {
    const klus = klusUitEvent({ id: 7, name: 'Proefklus', date: '2027-01-14', start_time: null, guests: 20, status: 'confirmed', type: 'Zakelijk' });
    it('is leeg zonder echte metingen', () => {
        expect(archiefUitMetingen([], [klus])).toEqual([]);
        expect(archiefUitMetingen([meting({ confirmed_by_user_id: null, temp: 0 })], [klus])).toEqual([]);
    });
    it('maakt één dossier per klus, met de tijd in Nederland en de dag als die afwijkt', () => {
        const [d] = archiefUitMetingen([meting({ id: 1, created_at: '2027-01-13T19:30:00Z' }), meting({ id: 2, temp: 9, status: 'danger' })], [klus]);
        expect(d.event.title).toBe('Proefklus');
        expect(d.checks).toHaveLength(2);
        expect(Object.values(d.logEntries).map((e) => [e.at, e.val, e.status])).toEqual([['13-01 20:30', '3,4°C', 'ok'], ['09:12', '9°C', 'afwijking']]);
    });
    it('zet metingen zonder klus per dag bij elkaar', () => {
        const uit = archiefUitMetingen([meting({ id: 1, event_id: null }), meting({ id: 2, event_id: null, created_at: '2027-01-15T08:00:00Z' })], []);
        expect(uit.map((d) => d.event.title)).toEqual(['Losse metingen', 'Losse metingen']);
        expect(uit.map((d) => d.event.date)).toEqual(['2027-01-15', '2027-01-14']);
    });
    it('toont een meting die ver van het gemiddelde ligt ook in het archief als afwijking', () => {
        const [d] = archiefUitMetingen([meting({ anomaly: 'Ver van het gemiddelde' })], [klus]);
        expect(Object.values(d.logEntries)[0]).toMatchObject({ status: 'afwijking', anomaly: 'Ver van het gemiddelde' });
    });
    it('noemt een controle zonder temperatuur genoteerd, niet goedgekeurd', () => {
        const [d] = archiefUitMetingen([meting({ temp: null, notitie: 'THT in orde' })], [klus]);
        expect(Object.values(d.logEntries)[0]).toMatchObject({ val: 'THT in orde', status: 'genoteerd' });
    });
});

describe('klusUitEvent', () => {
    it('verzint geen tijd, soort of aantal gasten', () => {
        expect(klusUitEvent({ id: 7, name: 'Proefklus', date: '2027-01-14', start_time: null, guests: 0, status: 'pending', type: '' }))
            .toMatchObject({ servingTime: '', servingHour: null, guests: null, type: '', status: null });
    });
    it('neemt de echte begintijd over zonder seconden', () => {
        expect(klusUitEvent({ id: 7, name: 'Proefklus', date: '2027-01-14', start_time: '18:30:00', guests: 20, status: 'confirmed', type: '' }))
            .toMatchObject({ servingTime: '18:30', servingHour: 18.5, guests: 20, status: 'bevestigd' });
    });
});

describe('planBruikbaar', () => {
    it('weigert een bewaard plan dat op de oude voorbeeldgerechten is gemaakt', () => {
        expect(planBruikbaar([check('c1', { dishIds: ['d1', 'd2'] })])).toBe(false);
        expect(planBruikbaar([])).toBe(false);
        expect(planBruikbaar(undefined)).toBe(false);
        expect(planBruikbaar([check('c1', { dishIds: ['7f0c9a52-0000-4000-8000-000000000001'] })])).toBe(true);
    });
});

describe('trendsUitMetingen', () => {
    it('rekent alleen met echte metingen', () => {
        const [t, ...rest] = trendsUitMetingen([
            meting({ id: 1, temp: 3 }), meting({ id: 2, temp: 9, status: 'danger', anomaly: 'wijkt af' }), meting({ id: 3, temp: 0, confirmed_by_user_id: null, auto_logged: true }),
        ]);
        expect(rest).toEqual([]);
        expect(t).toMatchObject({ wat: 'Koelcel', total_checks: 2, ok_count: 1, deviation_count: 1, anomaly_count: 1, avg_temp: 6, min_temp: 3, max_temp: 9, deviation_pct: 50 });
    });
    it('laat de temperatuur leeg als er geen gemeten is', () => {
        expect(trendsUitMetingen([meting({ temp: null })])[0]).toMatchObject({ avg_temp: null, min_temp: null, max_temp: null });
    });
});

describe('afwijkingVanGemiddelde', () => {
    const eerder = [3, 3.2, 2.8, 3.1, 2.9, 3, 3.2, 2.8, 3.1, 2.9].map((temp, i) => meting({ id: i + 1, temp }));
    it('herkent een uitschieter tussen de eigen metingen', () => {
        expect(afwijkingVanGemiddelde(6, eerder)).toMatchObject({ isAnomaly: true, n: 10 });
        expect(afwijkingVanGemiddelde(3.1, eerder)?.isAnomaly).toBe(false);
    });
    it('rekent de vanzelf aangemaakte 0,0-rijen niet mee', () => {
        const leeg = eerder.map((m) => ({ ...m, temp: 0, confirmed_by_user_id: null }));
        expect(afwijkingVanGemiddelde(3, leeg)).toBeNull();
        expect(afwijkingVanGemiddelde(3, [...eerder, ...leeg])?.mean).toBeCloseTo(3, 5);
    });
    it('zegt niets met te weinig metingen', () => {
        expect(afwijkingVanGemiddelde(20, eerder.slice(0, 9))).toBeNull();
    });
});

describe('een uitgevinkte controle', () => {
    const check = (id: string, enabled: boolean) =>
        ({ id, dishIds: [], type: 'kern', label: id, target: '≥ 75°C', time: '12:00', hour: 12, risk: 'hoog', enabled }) as HaccpCheck;
    const gemeten = { val: '60°C', at: '12:01', by: 'Proefkok', status: 'afwijking' } as const;

    it('blijft in het dossier staan als hij al gemeten is', () => {
        const d = maakDossier([check('gemeten-uit', false), check('leeg-uit', false), check('leeg-aan', true)], { 'gemeten-uit': gemeten });
        expect(d.regels.map((r) => r.check.id)).toEqual(['gemeten-uit', 'leeg-aan']);
        expect(d).toMatchObject({ ingevuld: 1, nietIngevuld: 1, afwijkingen: 1 });
    });
});
