import { describe, expect, it } from 'vitest';
import type { Taak } from '@/lib/today/taken-samenvoegen';
import { kantoorTaken, mijnLijst } from './lijst';
import type { Bronnen, KetenRij, OpdrachtRij } from './stand';

const rij = (id: string, kamer: string, status: OpdrachtRij['status'], fout: string | null, wie = 'manager'): OpdrachtRij => ({ id, keten_id: id, kamer, wie, onderwerp: 'Voorbeeldbrouwer 12', status, kosten_cents: null, fout, created_at: '2026-12-22T08:00:00Z' });
const b = (x: Partial<Bronnen>) => ({ keuzes: [], facturen: [], ketens: [], teUitpakken: 0, ...x }) as Pick<Bronnen, 'keuzes' | 'facturen' | 'ketens' | 'teUitpakken' | 'herinneringen'>;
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
    it('een telling van een factuur staat er één keer op', () => {
        const facturen = [rij('1', 'ontvangst', 'wacht_op_jou', 'Wacht op uitpakken en tellen')];
        expect(kantoorTaken(b({ facturen, teUitpakken: 1 })).map((t) => [t.titel, t.href])).toEqual([['Levering uitpakken en tellen', '/m/uitpakken']]);
        expect(kantoorTaken(b({ facturen, teUitpakken: 3 })).map((t) => t.titel)).toEqual(['Levering uitpakken en tellen', '2 leveringen uitpakken']);
    });
    it('geteld maar niet geboekt: naar Besluiten, en een andere levering blijft erop staan', () => {
        const facturen = [rij('1', 'ontvangst', 'wacht_op_jou', 'Geteld, maar nog niet geboekt. Bij Besluiten staat waarom'), rij('2', 'ontvangst', 'wacht_op_jou', '1 verschil wacht op jouw besluit')];
        expect(kantoorTaken(b({ facturen, teUitpakken: 1 })).map((t) => t.href)).toEqual(['/kantoor/besluiten', '/kantoor/besluiten', '/m/uitpakken']);
    });
});

const HERINNERING = { mailId: 'm7', van: 'Proefhandel', aantal: 1, titel: 'Betalingsherinnering van Proefhandel', onder: 'Het bedrag staat alleen in de bijlage · 9 december' };
describe('betalingsherinneringen', () => {
    it('staan bovenaan, ook als al het andere op proef staat', () => {
        const kantoor = kantoorTaken(b({ herinneringen: [HERINNERING], ketens: [keten('a', true)] }));
        expect(kantoor.map((t) => [t.titel, t.href])).toEqual([[HERINNERING.titel, '/mailbox?mail=m7']]);
        expect(mijnLijst(kantoor, [taak('zet apart', 'nu', 'winkel')]).map((t) => t.titel)).toEqual([HERINNERING.titel, 'zet apart']);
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
