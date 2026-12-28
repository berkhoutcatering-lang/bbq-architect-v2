import { describe, expect, it } from 'vitest';
import type { PlanningDag, PlanningRegel } from '@/lib/planning/planning';
import { weekbord } from './bord';
import type { KlusVoorstel } from './week';

const MA = '2027-01-04';
const regel = (r: Partial<PlanningRegel>): PlanningRegel => ({ id: 'r', soort: 'afhalen', tijd: '', titel: 'x', detail: '', klaar: false, href: null, ...r });
const dagen: PlanningDag[] = ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09'].map((dag) => ({ dag, afhalen: 0, regels: dag === '2027-01-07' ? [regel({ id: 'a', titel: 'Proef 1' }), regel({ id: 'k', soort: 'keuken', titel: 'Snijden' })] : [] }));
const v: KlusVoorstel = { sleutel: 's1', orderId: 1, titel: 'Proef 1', wat: '8× schaal', ophaaldag: '2027-01-07', dag: '2027-01-06', dagen: [] };

describe('weekbord', () => {
    it('toont de winkeldagen van de week', () => {
        expect(weekbord(dagen, [], new Map(), MA).map((d) => d.dag)).toEqual(['2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09']);
    });
    it('zet een voorstel op zijn dag, en op de gekozen dag als hij die verandert', () => {
        const waar = (kies: Map<string, string>) => weekbord(dagen, [v], kies, MA).flatMap((d) => d.maken.filter((m) => m.voorstel).map(() => d.dag));
        expect(waar(new Map())).toEqual(['2027-01-06']);
        expect(waar(new Map([['s1', '2027-01-05']]))).toEqual(['2027-01-05']);
        expect(waar(new Map([['s1', MA]]))).toEqual([MA]);
    });
    it('verdeelt over eruit, maken en binnen', () => {
        const do_ = weekbord(dagen, [], new Map(), MA)[2];
        expect([do_.eruit.map((r) => r.titel), do_.maken.map((r) => r.titel), do_.binnen]).toEqual([['Proef 1'], ['Snijden'], []]);
    });
    it('zet elke kleine taak op zijn eigen dag; kiest hij niets, dan op die van de klus', () => {
        const klein: KlusVoorstel = { ...v, stappen: [{ nr: 1, tekst: 'Snijden', minuten: 90, eerder: 0 }, { nr: 2, tekst: 'Opmaken', minuten: null, eerder: 0 }] };
        const waar = (kies: [string, string][]) => weekbord(dagen, [klein], new Map(kies), MA).flatMap((d) => d.maken.filter((m) => m.voorstel).map((m) => [d.dag, m.taken!.map((t) => [t.tekst, t.duur])]));
        expect(waar([])).toEqual([['2027-01-06', [['Snijden', '1 uur 30 min'], ['Opmaken', null]]]]);
        expect(waar([['s1', '2027-01-07'], ['s1:1', '2027-01-05']])).toEqual([['2027-01-05', [['Snijden', '1 uur 30 min']]], ['2027-01-07', [['Opmaken', null]]]]);
    });
    it('voorbereiding van een opdracht staat bij maken, met de weg naar de opdracht', () => {
        const met: PlanningDag[] = [{ dag: '2027-01-06', afhalen: 0, regels: [regel({ id: 'p', soort: 'voorbereiding', titel: 'Voorbereiding Proeffeest', href: '/events/7/hub', taken: [{ id: 3, tekst: 'Roken', minuten: 480, klaar: false }, { id: 4, tekst: 'Snijden', minuten: null, klaar: true }] })] }];
        expect(weekbord(met, [], new Map(), MA)[0].maken).toEqual([{ id: 'p', tijd: '', titel: 'Voorbereiding Proeffeest', detail: '', klaar: false, href: '/events/7/hub', taken: [{ id: '3', tekst: 'Roken', duur: '8 uur', klaar: false }, { id: '4', tekst: 'Snijden', duur: null, klaar: true }] }]);
    });
});
