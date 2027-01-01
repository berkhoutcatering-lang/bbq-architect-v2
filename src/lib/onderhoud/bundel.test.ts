import { describe, expect, it } from 'vitest';
import { bundel, stam } from './bundel';

const m = (id: string, soort: string, sleutel: string, taak: string, dag: string) => ({ id, soort, sleutel, taak, created_at: `${dag}T06:40:00Z` });

describe('dezelfde storing is één melding', () => {
    it('drie ochtenden myPOS: één kaart, de nieuwste, met sinds en hoe vaak', () => {
        const uit = bundel([
            m('a', 'koppeling', 'koppeling:myPOS::2026-12-29', 'myPOS', '2026-12-29'),
            m('c', 'koppeling', 'koppeling:myPOS::2026-12-31', 'myPOS', '2026-12-31'),
            m('b', 'koppeling', 'koppeling:myPOS::2026-12-30', 'myPOS', '2026-12-30'),
        ]);
        expect(uit).toHaveLength(1);
        expect(uit[0]).toMatchObject({ id: 'c', keer: 3, sinds: '2026-12-29T06:40:00Z' });
    });
    it('twee Gmail-accounts blijven twee kaarten; kosten blijven per dag', () => {
        expect(bundel([
            m('a', 'koppeling', 'koppeling:Gmail:een:2026-12-31', 'Gmail', '2026-12-31'),
            m('b', 'koppeling', 'koppeling:Gmail:twee:2026-12-31', 'Gmail', '2026-12-31'),
            m('c', 'kosten', 'kosten:mail:2026-12-31', 'mail', '2026-12-31'),
            m('d', 'kosten', 'kosten:mail:2026-12-30', 'mail', '2026-12-30'),
        ])).toHaveLength(4);
    });
    it('een fout met een tijd in de sleutel hoort bij zijn taak', () => {
        expect(stam({ soort: 'fout', sleutel: 'fout:facturen-kistje:2026-12-27T05:30:00Z', taak: 'facturen-kistje' })).toBe('fout:facturen-kistje');
    });
});
