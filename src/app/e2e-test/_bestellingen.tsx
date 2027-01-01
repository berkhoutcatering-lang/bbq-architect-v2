'use client';

/**
 * Verzonnen bestellingen voor de proefschermen, met knoppen die alleen in het
 * geheugen werken. Geen echte klanten of bedragen.
 */
import { useMemo, useState } from 'react';
import Bestellijst, { type BestelActies } from '@/components/bestellingen/Bestellijst';
import { bouwBestellijst, type BestelOrderRij, type BestelRegelRij } from '@/lib/bestellingen/bestellijst';
import type { Dagsoort } from '@/lib/kantoor/dagsoort';
import { plusDagen } from '@/lib/today/vandaagBlokken';

const regel = (id: number, dag: string, naam: string, van: string | null, extra: Partial<BestelRegelRij> = {}): BestelRegelRij => ({
    id, naam, aantal: 1, toelichting: null, klaar_op: dag, prijs_volgt: false, klaargezet_at: null, opgehaald_at: null, alcohol: false,
    winkel_momenten: { van, tot: null, groep: 'op-maat' }, ...extra,
});
const order = (id: number, naam: string, cents: number, regels: BestelRegelRij[], extra: Partial<BestelOrderRij> = {}): BestelOrderRij => ({
    id, nummer: `HB-${id}`, status: 'betaald', contact_naam: `Proefklant ${naam}`, contact_telefoon: null, opmerking: null, wensen: null,
    betaalwijze: 'bij_afhalen', betaalmethode: 'bij_afhalen', leverwijze: 'afhalen', bron: 'telefoon', totaal_cents: cents, rest_cents: cents,
    rest_betaald_at: null, leeftijd_geweigerd_at: null, winkel_order_regels: regels, ...extra,
});

export function proefBestellingen(vandaag: string): BestelOrderRij[] {
    const morgen = plusDagen(vandaag, 1);
    return [
        order(1, 'Jansen', 18_500, [regel(1, vandaag, 'Borrelplank voor 10 personen', '11:00')], { wensen: { vegetarisch: 2, veganistisch: 0, glutenvrij: 1, allergenen: ['noten'], overig: [] } }),
        order(2, 'De Boer', 32_250, ['Koud buffet voor 15 personen', 'Huzarensalade', 'Gerookte zalm', 'Stokbrood met kruidenboter', 'Witte wijn'].map((naam, i) => regel(20 + i, vandaag, naam, '16:00', { toelichting: i ? null : 'Schalen komen maandag terug' }))),
        order(3, 'Smit', 6_490, [regel(3, vandaag, 'Rollade', null, { aantal: 2 }), regel(4, vandaag, 'Rode wijn', null, { alcohol: true })]),
        order(4, 'Visser', 4_500, [regel(5, vandaag, 'Gourmetschotel', '09:30', { klaargezet_at: 'x', opgehaald_at: 'x' })], { rest_betaald_at: 'x' }),
        order(5, 'Mulder', 2_950, [regel(6, vandaag, 'Bierpakket', '14:00')], { status: 'bestelling', bron: 'toonbank', rest_cents: 0 }),
        order(6, 'Van der Heide-Oosterling', 0, [regel(7, morgen, 'Vleesbestelling', null, { prijs_volgt: true, klaargezet_at: 'x' })], { opmerking: 'Graag dun gesneden, haalt samen met de buren op' }),
        order(7, 'Bakker', 7_900, [regel(8, morgen, 'Kerstbox', null, { klaargezet_at: 'x', winkel_momenten: { van: '10:00', tot: '16:00', groep: 'kerst-box' } })], { bron: 'website' }),
        order(8, 'Dijk', 12_000, [regel(9, plusDagen(vandaag, 5), 'Borrelplank voor 6 personen', '15:00')], { rest_cents: 0, betaalmethode: 'buiten_kassa' }),
        order(9, 'Vos', 5_600, [regel(10, plusDagen(vandaag, 9), 'Gourmetschotel', null, { aantal: 4 })]),
        order(10, 'Kok', 3_800, [regel(11, plusDagen(vandaag, -3), 'Rollade', '12:00')]),
    ];
}

export function useProefBestellingen(vandaag: string, leeg = false, soort: Dagsoort = 'werk') {
    const [rijen, setRijen] = useState(() => (leeg ? [] : proefBestellingen(vandaag)));
    const acties = useMemo<BestelActies>(() => {
        const wijzig = (id: number, f: (o: BestelOrderRij) => BestelOrderRij) => setRijen((r) => r.map((o) => (o.id === id ? f(o) : o)));
        const regels = (o: BestelOrderRij, f: Partial<BestelRegelRij>) => ({ ...o, winkel_order_regels: o.winkel_order_regels.map((r) => ({ ...r, ...f })) });
        return {
            zetKlaar: async (b, klaar, nagekeken) => {
                if (klaar && !nagekeken && b.letOp.length > 0) return b.letOp;
                wijzig(b.orderId, (o) => regels(o, { klaargezet_at: klaar ? 'x' : null }));
                return null;
            },
            geefMee: async (b, k) => { if (k.leeftijd !== 'geweigerd') wijzig(b.orderId, (o) => ({ ...regels(o, { klaargezet_at: 'x', opgehaald_at: 'x' }), rest_betaald_at: 'x' })); return null; },
            zetTijd: async (b, tijd) => { wijzig(b.orderId, (o) => regels(o, { winkel_momenten: { van: tijd, tot: null, groep: 'op-maat' } })); return true; },
        };
    }, []);
    return { lijst: useMemo(() => bouwBestellijst(rijen, vandaag, soort), [rijen, vandaag, soort]), acties };
}

export function ProefBestellijst({ vandaag, vorm, stand }: { vandaag: string; vorm: 'donker' | 'licht'; stand: ReturnType<typeof useProefBestellingen> }) {
    return <Bestellijst lijst={stand.lijst} acties={stand.acties} vandaag={vandaag} vorm={vorm} />;
}
