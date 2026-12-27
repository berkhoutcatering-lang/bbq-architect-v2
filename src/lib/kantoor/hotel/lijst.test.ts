import { describe, expect, it } from 'vitest';
import type { Taak } from '@/lib/today/taken-samenvoegen';
import { kantoorTaken, mijnLijst } from './lijst';
import type { Bronnen, KetenRij, OpdrachtRij } from './stand';

const rij = (id: string, kamer: string, status: OpdrachtRij['status'], fout: string | null, wie = 'manager'): OpdrachtRij => ({ id, keten_id: id, kamer, wie, onderwerp: 'Voorbeeldbrouwer 12', status, kosten_cents: null, fout, created_at: '2026-12-22T08:00:00Z' });
const b = (x: Partial<Bronnen>) => ({ keuzes: [], facturen: [], ketens: [], teUitpakken: 0, ...x }) as Pick<Bronnen, 'keuzes' | 'facturen' | 'ketens' | 'teUitpakken' | 'chefProeven'>;
const keten = (id: string, proef: boolean): KetenRij => ({ id, soort: 'twijfel', titel: 'x', status: 'wacht_op_jou', proef, created_at: '' });
const taak = (id: string, urgentie: Taak['urgentie'], bron: Taak['bron'], extra: Partial<Taak> = {}): Taak => ({ id, urgentie, bron, tijd: '', titel: id, detail: '', actie: 'Open', href: '/x', ...extra });

describe('kantoorTaken', () => {
    it('neemt alleen wat op jou wacht: open keuzes en facturen', () => {
        const uit = kantoorTaken(b({
            keuzes: [{ vraag: 'Bestellen?', gekozen: null }, { vraag: 'Al gedaan', gekozen: 'A' }],
            facturen: [rij('1', 'secretariaat', 'wacht_op_jou', 'Van welke leverancier is deze factuur?'), rij('1', 'factuur-prijs', 'klaar', null), rij('2', 'factuur-prijs', 'vast', 'Telt niet op')],
        }));
        expect(uit.map((t) => [t.kamer, t.titel, t.href])).toEqual([
            ['penthouse', 'Bestellen?', '/kantoor/vandaag'],
            ['secretariaat', 'Van welke leverancier is deze factuur?', '/kantoor/besluiten'],
        ]);
    });
    it('proefwerk komt er nooit op, echt werk zonder keuze wel', () => {
        expect(kantoorTaken(b({ ketens: [keten('a', true)] }))).toEqual([]);
        expect(kantoorTaken(b({ ketens: [keten('a', false), keten('b', false)], keuzes: [{ vraag: 'a', gekozen: null }] })).map((t) => t.titel)).toEqual(['a', 'Nog 1 vraag van het kantoor']);
    });
    it('een proef die op een besluit wacht is hooguit één regel', () => {
        const p = (id: string) => ({ id, titel: `Proef ${id}` });
        expect(kantoorTaken(b({ chefProeven: [p('a')] })).map((t) => [t.titel, t.onder, t.href])).toEqual([['Besluit over je proef', 'Proef a', '/keuken/chef/proef/a']]);
        expect(kantoorTaken(b({ chefProeven: [p('a'), p('b')] })).map((t) => [t.titel, t.href])).toEqual([['Besluit over 2 proeven', '/keuken/chef']]);
    });
    it('een telling van een factuur staat er één keer op', () => {
        const facturen = [rij('1', 'ontvangst', 'wacht_op_jou', 'Wacht op uitpakken en tellen')];
        expect(kantoorTaken(b({ facturen, teUitpakken: 1 })).map((t) => [t.titel, t.href])).toEqual([['Levering uitpakken en tellen', '/m/uitpakken']]);
        expect(kantoorTaken(b({ facturen, teUitpakken: 3 })).map((t) => t.titel)).toEqual(['Levering uitpakken en tellen', '2 leveringen uitpakken']);
    });
});

describe('mijnLijst', () => {
    it('dringend werk eerst, dan het kantoor, dan de rest van vandaag', () => {
        const kantoor = kantoorTaken(b({ keuzes: [{ vraag: 'Keuze', gekozen: null }] }));
        expect(mijnLijst(kantoor, [taak('mail', 'vandaag', 'aandacht', { href: '/mailbox' }), taak('zet apart', 'nu', 'winkel')]).map((t) => [t.titel, t.waar])).toEqual([
            ['zet apart', 'Winkel'], ['Keuze', 'Penthouse'], ['mail', 'Mail'],
        ]);
    });
    it('een notitie houdt zijn afvinkknop', () => {
        const opKlik = () => {};
        expect(mijnLijst([], [taak('bellen', 'vandaag', 'notitie', { href: '', opKlik, actie: 'Afvinken' })])[0]).toMatchObject({ waar: 'Notitie', href: null, opKlik, actie: 'Afvinken' });
    });
});
