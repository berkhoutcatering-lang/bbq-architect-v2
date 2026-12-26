/** Verzonnen week voor het proefscherm: geen echte klanten, leveranciers of bedragen. */
import { bouwBestelblad, type Bestelblad } from '@/lib/kantoor/bestellen/blad';
import { btwStand, btwKwartaal } from '@/lib/kantoor/cijfers/btw';
import type { CijferStand } from '@/lib/kantoor/cijfers/laden';
import { weekrapport, type Weekrapport } from '@/lib/kantoor/cijfers/rapport';
import { computeBtwAangifte } from '@/lib/financeAnalytics';
import type { WeekStand } from '@/lib/kantoor/week/laden';
import { allergieVragen, keukenklussen, klusSleutel, klusVoorstellen, weekstappen, type KlusRij, type WeekOrder } from '@/lib/kantoor/week/week';
import type { PlanningRijen } from '@/lib/planning/planning';

const GEEN = { vegetarisch: 0, veganistisch: 0, glutenvrij: 0, allergenen: [], overig: [] };
const order = (id: number, naam: string, dag: string, wat: [string, number][], over: Partial<WeekOrder> = {}): WeekOrder => ({
    id, nummer: `HB-${id}`, contact_naam: naam, contact_email: 'proef@example.com', contact_telefoon: null, opmerking: null, wensen: GEEN,
    winkel_order_regels: wat.map(([n, aantal], i) => ({ id: id * 10 + i, naam: n, aantal, klaar_op: dag, klaargezet_at: null, opgehaald_at: null, alcohol: false, event_id: null })), ...over,
});
const ORDERS = [
    order(1, 'Proefklant Jansen', '2027-01-05', [['Rollade', 2]]),
    order(2, 'Proefklant De Boer', '2027-01-07', [['Gourmetschaal basis', 8], ['Satésaus', 1]]),
    order(3, 'Proefbedrijf Noord', '2027-01-08', [['Borrelplank voor 10 personen', 3]], { wensen: { ...GEEN, glutenvrij: 2 } }),
    order(4, 'Proefklant Van Dijk', '2027-01-09', [['Menu met een behoorlijk lange naam voor een groep', 24]], { contact_email: null, contact_telefoon: '0600000000' }),
    order(5, 'Proefklant Smit', '2027-01-12', [['Charcuterie', 6]]),
];
const TAKEN: KlusRij[] = [
    { id: 11, text: 'Proefklant Jansen: 2× Rollade', dagen: 0, status: 'planned', batch_key: klusSleutel(1, '2027-01-05') },
    { id: 12, text: 'Gevraagd', dagen: 0, status: 'done', batch_key: 'allergie:5', completed_at: '2027-01-04T08:00:00Z' },
];
const item = (naam: string, qty_ordered: number, unit: string, eur: number, label: string | null = null) => ({ naam, qty_ordered, unit, pack_label: label, est_total_eur: eur, price_unknown: eur === 0 });
const LEV = [
    { id: 1, naam: 'Proefslagerij Hunze', type: 'Groothandel', email: 'bestel@example.com', tel: null, lead_time_days: 2, order_cutoff: 'di do 15:00', voorkeur_rang: null },
    { id: 2, naam: 'Proefgroothandel Noord', type: 'Groothandel', email: null, tel: null, lead_time_days: null, order_cutoff: null, voorkeur_rang: 1 },
    { id: 3, naam: 'Proefbrouwerij', type: 'Drank', email: null, tel: null, lead_time_days: null, order_cutoff: null, voorkeur_rang: null },
];
const VERSTUURD = [{ id: 'o1', leverancier_id: 1, sent_at: '2027-01-04T07:00:00Z' }];

export function proefBlad(vandaag: string, klok: string, leeg: boolean): Bestelblad {
    return bouwBestelblad({
        keuken: leeg ? [] : [
            { leverancier_id: 1, leverancier_naam: '', items: [item('Procureur', 12, 'kg', 96), item('Buikspek zonder zwoerd', 6, 'kg', 51), item('Runderrib', 4, 'kg', 0)] },
            { leverancier_id: null, leverancier_naam: '', items: [item('Grof zeezout', 2, 'kg', 0)] },
        ],
        winkel: leeg ? [] : [{ leverancier_id: 2, leverancier_naam: '', items: [item('Droge worst', 24, 'stuk', 31.2, '2 dozen (12)')] }],
        leveranciers: LEV, verstuurd: leeg ? [] : [{ ...VERSTUURD[0], regels: 4 }, { id: 'o2', leverancier_id: 2, sent_at: '2027-01-04T07:00:00Z', regels: 1 }],
        vaak: new Map(leeg ? [] : [[2, 4]]), winkelproducten: 388, metMinimum: leeg ? 0 : 41, ongekoppeld: 0, vandaag, klok,
    });
}

export function proefWeek(vandaag: string, klok: string, leeg: boolean): WeekStand {
    const orders = leeg ? [] : ORDERS, taken = leeg ? [] : TAKEN;
    const voorstellen = klusVoorstellen(orders, taken, vandaag), klussen = keukenklussen(taken), allergie = allergieVragen(orders, taken, vandaag), blad = proefBlad(vandaag, klok, leeg);
    const op = leeg ? [] : [{ productId: 'p1', naam: 'Huisgemaakte saus', eenheid: 'stuk' as const, voorraad: 5, perWeek: 10, dagen: 3, voorstel: 15 }, { productId: 'p2', naam: 'Proefkaas belegen', eenheid: 'gram' as const, voorraad: 900, perWeek: 1400, dagen: 4, voorstel: 1900 }];
    return { vandaag, voorstellen, klussen, overgeslagen: leeg ? 0 : 1, rapport: proefRapport(vandaag, leeg), blad, op, allergie, mist: [], stappen: weekstappen({ voorstellen: voorstellen.length, verdeeld: klussen.length, teBestellen: blad.voorstellen.length, bijnaOp: op.length, allergie: allergie.filter((a) => !a.gevraagd).length }) };
}

export const proefWeekRijen = (vandaag: string): Partial<PlanningRijen> => ({
    afhaal: ORDERS.flatMap((o) => o.winkel_order_regels.map((r) => ({ naam: r.naam, aantal: r.aantal, klaar_op: r.klaar_op, opgehaald_at: null, winkel_orders: { id: o.id, nummer: o.nummer, contact_naam: o.contact_naam } }))),
    keuken: TAKEN,
    bestellen: { vanaf: vandaag, leveranciers: LEV, verstuurd: VERSTUURD },
});

const OMZET: [string, number, number][] = [['2026-12-22', 610, 21], ['2026-12-23', 1890, 74], ['2026-12-29', 412.5, 17], ['2026-12-30', 688.2, 24], ['2026-12-31', 1420.75, 51], ['2027-01-02', 1284.5, 46]];
export function proefRapport(vandaag: string, leeg: boolean): Weekrapport {
    const bonnen = leeg ? [] : OMZET.flatMap(([bedrijfsdag, eur, n]) => Array.from({ length: n }, () => ({ bedrijfsdag, status: 'afgerond', soort: 'verkoop', omzet_incl_cents: Math.round(eur * 100 / n) })));
    const regel = (naam: string, eur: number) => ({ naam, bedrag_cents: eur * 100, bedrijfsdag: '2026-12-30' });
    return weekrapport({
        bonnen, online: leeg ? [] : [{ betaald_cents: 14250, betaald_at: '2026-12-31T12:00:00Z' }],
        regels: leeg ? [] : [regel('Rookworst', 412), regel('Gourmetschaal voor een groep met een lange naam', 386), regel('Procureur', 240), regel('Oude boerenkaas', 198), regel('Droge worst', 121)],
        facturen: leeg ? [] : [{ status: 'verzonden', datum: '2026-12-30', items: [{ desc: 'Catering', qty: 1, prijs: 850, btw: 9 }] }, { status: 'betaald', datum: '2026-12-30', items: [{ desc: 'Factuur bij kassabon T1-000012', qty: 1, prijs: 40, btw: 9 }] }],
    }, vandaag);
}
export function proefCijfers(vandaag: string, leeg: boolean): CijferStand {
    const k = btwKwartaal(vandaag), nul = computeBtwAangifte([], [], k, []);
    const r = leeg ? nul : { ...nul, rubriek_5a: 2410.33, rubriek_5b: 1188.12, saldo: 1222.21, voorbelasting_onbevestigd_count: 19, voorbelasting_onbevestigd: 284.6 };
    return { vandaag, week: proefRapport(vandaag, leeg), btw: btwStand(k, r, { zonderDatum: leeg ? 0 : 2, concepten: leeg ? 0 : 1, kassaFout: null, kassabonVragen: leeg ? [] : ['F2026-031: de factuur is € 250,00 en kassabon T1-000012 is € 25,00, dus na versturen telt die verkoop misschien dubbel'], vastgezet: false }, vandaag), mist: [] };
}
