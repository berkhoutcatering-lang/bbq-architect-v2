import { describe, expect, it } from 'vitest';
import {
    factuurTaak, mailTaak, omzetOverzicht, omzetStart, planDagen, prioTaken, staatErAl, zonderAfhalen,
    type AfhaalRij, type KassaBon, type KlusRij,
} from './vandaagBlokken';
import type { Taak } from './taken-samenvoegen';

const bon = (dag: string, cents: number, x: Partial<KassaBon> = {}): KassaBon => ({ bedrijfsdag: dag, status: 'afgerond', soort: 'verkoop', omzet_incl_cents: cents, ...x });

describe('omzetStart', () => {
    it('begint bij de eerste van de maand als die het verst terug ligt', () => {
        expect(omzetStart('2026-12-11')).toBe('2026-12-01');
    });

    it('gaat een maand terug als de week of de zeven dagen daarin beginnen', () => {
        expect(omzetStart('2026-12-02')).toBe('2026-11-26');
    });
});

describe('omzetOverzicht', () => {
    /* Vrijdag 11 december 2026; de week begon op maandag 7 december. */
    const vandaag = '2026-12-11';
    const bonnen = [
        bon('2026-12-11', 10_000), bon('2026-12-11', 2_500),
        bon('2026-12-10', 8_000),
        bon('2026-12-07', 1_000),
        bon('2026-12-06', 4_000),
        bon('2026-12-01', 500),
        bon('2026-11-30', 99_999),
    ];

    it('telt vandaag, gisteren, deze week en deze maand', () => {
        const o = omzetOverzicht(bonnen, [], vandaag);
        expect(o.vandaag).toEqual({ cents: 12_500, bonnen: 2, onlineCents: 0 });
        expect(o.gisteren.cents).toBe(8_000);
        expect(o.week.cents).toBe(21_500);
        expect(o.maand.cents).toBe(26_000);
        expect(o.maand.bonnen).toBe(6);
    });

    it('wat bij het ophalen is afgerekend telt op de dag van afrekenen, en niet als online', () => {
        const o = omzetOverzicht([], [
            { betaald_cents: 2_500, betaald_at: '2026-12-08T10:00:00Z', totaal_cents: 10_000, rest_betaald_at: '2026-12-11T15:00:00Z' },
            { betaald_cents: 0, betaald_at: null, totaal_cents: 4_700, rest_betaald_at: '2026-12-11T16:00:00Z' },
            { betaald_cents: 3_000, betaald_at: '2026-12-10T10:00:00Z', totaal_cents: 9_000, rest_betaald_at: null },
        ], vandaag);
        expect(o.vandaag).toEqual({ cents: 12_200, bonnen: 0, onlineCents: 0 });
        expect(o.week).toEqual({ cents: 17_700, bonnen: 0, onlineCents: 5_500 });
    });

    it('een bon van vandaag onder een kassadag die nog openstond, telt per dag bij vandaag en in week en maand op de kassadag', () => {
        /* Vandaag is vrijdag 1 januari; de kassa staat nog open onder donderdag 31 december. */
        const o = omzetOverzicht([bon('2026-12-31', 3_000, { gebeurd_at: '2026-12-31T12:00:00Z' }), bon('2026-12-31', 7_000, { gebeurd_at: '2027-01-01T12:00:00Z' })], [], '2027-01-01');
        expect([o.vandaag.cents, o.vandaag.bonnen, o.gisteren.cents]).toEqual([7_000, 1, 3_000]);
        expect(o.dagen.slice(-2)).toEqual([{ dag: '2026-12-31', cents: 3_000 }, { dag: '2027-01-01', cents: 7_000 }]);
        expect([o.week.cents, o.maand.cents]).toEqual([10_000, 0]);
    });
    it('geeft de laatste zeven dagen, ook de dagen zonder omzet', () => {
        const o = omzetOverzicht(bonnen, [], vandaag);
        expect(o.dagen.map((d) => d.dag)).toEqual(['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']);
        expect(o.dagen.map((d) => d.cents)).toEqual([0, 4_000, 1_000, 0, 0, 8_000, 12_500]);
    });

    it('slaat geannuleerde bonnen over en telt een tegenbon niet als bon', () => {
        const o = omzetOverzicht([
            bon(vandaag, 5_000),
            bon(vandaag, 9_000, { status: 'geannuleerd' }),
            bon(vandaag, -1_000, { soort: 'tegenbon' }),
        ], [], vandaag);
        expect(o.vandaag).toEqual({ cents: 4_000, bonnen: 1, onlineCents: 0 });
    });

    it('telt alleen wat online echt betaald is, op de Amsterdamse dag van betalen', () => {
        const o = omzetOverzicht([bon(vandaag, 1_000)], [
            { betaald_cents: 2_000, betaald_at: '2026-12-10T23:30:00Z' },
            { betaald_cents: 0, betaald_at: '2026-12-11T10:00:00Z' },
            { betaald_cents: 700, betaald_at: null },
        ], vandaag);
        expect(o.vandaag).toEqual({ cents: 3_000, bonnen: 1, onlineCents: 2_000 });
        expect(o.gisteren.cents).toBe(0);
    });
});

describe('planDagen', () => {
    const vandaag = '2026-12-11';
    const regel = (dag: string, order: number, naam: string, wat: string, aantal = 1, opgehaald: string | null = null): AfhaalRij => ({
        naam: wat, aantal, klaar_op: dag, opgehaald_at: opgehaald, winkel_orders: { id: order, nummer: `HB-${order}`, contact_naam: naam },
    });
    const klus = (dag: string, x: Partial<KlusRij> = {}): KlusRij => ({ id: 1, name: 'Kerstborrel', date: dag, guests: 40, location: 'Schoonoord', start_time: '18:00:00', client_naam: 'Proefklant', ...x });

    it('bundelt de regels van één bestelling op één dag', () => {
        const d = planDagen([regel('2026-12-12', 1, 'Proef A', 'Rollade', 2), regel('2026-12-12', 1, 'Proef A', 'Paté')], [], vandaag);
        expect(d[1]).toEqual({ dag: '2026-12-12', afhalen: [{ orderId: 1, nummer: 'HB-1', naam: 'Proef A', wat: '2× Rollade, 1× Paté', opgehaald: false }], klussen: [] });
    });

    it('zet vandaag altijd bovenaan, ook als er niets staat', () => {
        const d = planDagen([regel('2026-12-14', 2, 'Proef B', 'Worst')], [], vandaag);
        expect(d.map((x) => x.dag)).toEqual(['2026-12-11', '2026-12-14']);
        expect(d[0].afhalen).toEqual([]);
    });

    it('een bestelling is pas opgehaald als elke regel is opgehaald', () => {
        const d = planDagen([
            regel(vandaag, 3, 'Proef C', 'Spek', 1, '2026-12-11T09:00:00Z'),
            regel(vandaag, 3, 'Proef C', 'Ham'),
            regel(vandaag, 4, 'Proef D', 'Kaas', 1, '2026-12-11T09:00:00Z'),
        ], [], vandaag);
        expect(d[0].afhalen.map((a) => [a.naam, a.opgehaald])).toEqual([['Proef C', false], ['Proef D', true]]);
    });

    it('zet klussen op hun dag en laat dagen voor vandaag weg', () => {
        const d = planDagen([regel('2026-12-10', 5, 'Proef E', 'Oud')], [klus('2026-12-17'), klus('2026-12-09')], vandaag);
        expect(d.map((x) => x.dag)).toEqual(['2026-12-11', '2026-12-17']);
        expect(d[1].klussen).toHaveLength(1);
    });
});

describe('prioTaken', () => {
    const taak = (id: string, urgentie: Taak['urgentie'], bron: Taak['bron'] = 'winkel'): Taak => ({ id, urgentie, tijd: '', titel: `Taak ${id}`, detail: '', actie: 'Doe', href: '#', bron, onderwerp: `t:${id}` });

    it('laat alleen zien wat nu of vandaag moet, het dringendste eerst', () => {
        const p = prioTaken({ winkel: [taak('a', 'deze-week'), taak('b', 'vandaag'), taak('c', 'nu')], notitie: [taak('d', 'later', 'notitie')], overig: [] });
        expect(p.taken.map((t) => t.id)).toEqual(['c', 'b']);
        expect(p.meer).toBe(0);
    });

    it('kapt af op het maximum en zegt hoeveel er nog zijn', () => {
        const veel = ['1', '2', '3', '4', '5', '6', '7'].map((i) => taak(i, 'nu'));
        const p = prioTaken({ winkel: veel, notitie: [], overig: [] }, 5);
        expect(p.taken).toHaveLength(5);
        expect(p.meer).toBe(2);
    });
});

describe('mailTaak en factuurTaak', () => {
    it('maakt één regel van aanvragen en offertes in de mail', () => {
        const t = mailTaak({ totaal: 55, mappen: [
            { map: 'aanvragen', naam: 'Aanvragen', aantal: 2 }, { map: 'offertes', naam: 'Offertes', aantal: 1 },
            { map: 'facturen', naam: 'Facturen betalen', aantal: 33 }, { map: 'vragen', naam: 'Vragen', aantal: 19 },
        ] });
        expect(t?.titel).toBe('2 aanvragen en 1 offerte in de mail');
        expect(t?.href).toBe('/mailbox');
    });

    it('geeft niets als er geen aanvragen of offertes wachten, of de mail niet laadde', () => {
        expect(mailTaak({ totaal: 5, mappen: [{ map: 'vragen', naam: 'Vragen', aantal: 5 }] })).toBeNull();
        expect(mailTaak(null)).toBeNull();
    });

    it('meldt facturen die te laat zijn met het bedrag', () => {
        expect(factuurTaak({ aantal: 2, cents: 123_450 })?.titel).toBe('2 facturen te laat · € 1.235');
        expect(factuurTaak({ aantal: 0, cents: 0 })).toBeNull();
    });
});

describe('naast de bestellijst', () => {
    it('een taak over een bestelling die al in beeld staat vervalt; de rest blijft', () => {
        const beeld = new Set([12]);
        expect(['bestelling:12', 'wegzet:12', 'bestelling:120', 'bestellingen:prijs', undefined].map((onderwerp) => staatErAl({ onderwerp }, beeld))).toEqual([true, true, false, false, false]);
        expect(staatErAl({ onderwerp: 'bestelling:12' }, undefined)).toBe(false);
    });
    it('de planning laat alleen klussen zien, en vandaag altijd', () => {
        const d = (dag: string, klus: boolean) => ({ dag, afhalen: [{ orderId: 1, nummer: 'x', naam: 'x', wat: 'x', opgehaald: false }], klussen: klus ? [{ id: 1, name: 'Klus', date: dag, guests: null, location: null, start_time: null, client_naam: null }] : [] });
        expect(zonderAfhalen([d('2026-12-11', false), d('2026-12-12', false), d('2026-12-13', true)], '2026-12-11').map((x) => [x.dag, x.afhalen.length, x.klussen.length])).toEqual([['2026-12-11', 0, 0], ['2026-12-13', 0, 1]]);
    });
});
