'use client';

/** De kamer Bestellen, nagespeeld in het geheugen: klaarzetten, besteld, toch niet, binnen en gegevens invullen. */
import { useState } from 'react';
import '@/styles/werkruimte.css';
import Bestelblad, { type BestelActies } from '@/app/kantoor/_werk/Bestelblad';
import { Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import { AppProvider } from '@/lib/AppContext';
import { schrijfBesteltijd } from '@/lib/kantoor/bestellen/besteltijd';
import { bouwBestelblad, hoeveelVan, leveringTeken, type BladBron, type LeverancierRij } from '@/lib/kantoor/bestellen/blad';
import { vindAdressen } from '@/lib/kantoor/bestellen/gegevens';

const VANDAAG = '2027-01-05';
const LEVERING = '00000000-0000-4000-8000-0000000000b1';
const lev = (id: number, naam: string, over: Partial<LeverancierRij> = {}): LeverancierRij => ({ id, naam, type: 'Groothandel', email: null, tel: null, lead_time_days: null, order_cutoff: null, voorkeur_rang: null, ...over });
const regel = { price_unknown: false, est_total_eur: 0, pack_label: null };

const BEGIN: BladBron = {
    vandaag: VANDAAG, klok: '11:20', winkelproducten: 41, metMinimum: 12, ongekoppeld: 2, vaak: new Map([[1, 9], [2, 6], [3, 4], [4, 2]]),
    leveranciers: [
        lev(1, 'Proefslagerij Voorbeeld', { email: 'bestellen@proefslagerij.example', tel: '0591 000 000', lead_time_days: 1, order_cutoff: 'di do 15:00' }),
        lev(2, 'Drankhandel Testwijk'), lev(3, 'Kaasmakerij Nergenshuizen met een lange naam', { tel: '0591 000 001', order_cutoff: 'wo' }),
        lev(4, 'Kruidenhuis Fictief', { email: 'verkoop@kruidenhuis.example', lead_time_days: 3 }), lev(5, 'Zelden Gebruikt'),
    ],
    keuken: [
        { leverancier_id: 1, leverancier_naam: '', items: [
            { ...regel, naam: 'Procureur zonder been', qty_ordered: 12, unit: 'kg', est_total_eur: 96, herkomst: 'recepten', reserved_buffered_qty: 14.5, par_level: 2, current_stock: 4.5, in_flight_qty: 0, mist: [] },
            { ...regel, naam: 'Runderrib', qty_ordered: 4, unit: 'kg', price_unknown: true, herkomst: 'recepten', reserved_buffered_qty: 5, current_stock: 1, mist: ['voorraad', 'prijs'] },
        ] },
        { leverancier_id: null, leverancier_naam: '', items: [{ ...regel, naam: 'Grof zeezout', qty_ordered: 2, unit: 'kg', price_unknown: true, herkomst: 'recepten', reserved_buffered_qty: 2.5, current_stock: 0.5, mist: ['voorraad', 'besteleenheid', 'prijs', 'leverancier'] }] },
    ],
    winkel: [{ leverancier_id: 2, leverancier_naam: '', items: [
        { ...regel, naam: 'Blond bier 33 cl', qty_ordered: 24, unit: 'stuk', est_total_eur: 21.6, pack_label: '1 krat (24)', herkomst: 'minimum', verkocht_per_week: 9, mist: [], uitleg: '7 st. vrij · minimum 10 st. · aanvullen tot 30 st. → 23 st. nodig → 1 krat (24)' },
        { ...regel, naam: 'Gemberlimonade', qty_ordered: 12, unit: 'stuk', est_total_eur: 14.4, pack_label: '1 doos (12)', herkomst: 'verkoop', verkocht_per_week: 5, mist: [], uitleg: '2 st. vrij · 5 st. per week verkocht (28 dagen) · genoeg voor twee weken → 8 st. nodig → 1 doos (12)' },
    ] }],
    zonderAantal: [
        { naam: 'Gerookt paprikapoeder', plek: 'keuken', leverancier_id: 4, mist: ['voorraad'], uitleg: 'Nog nooit geteld, dus er is niet te zeggen hoeveel erbij moet. Nodig voor het werk 0,4 kg · altijd in huis 1 kg.' },
        { naam: 'Alcoholvrij bier', leverancier_id: 2, mist: ['voorraad', 'minimum'], uitleg: 'Nog niet geteld, dus er is niet te zeggen of dit op raakt.' },
        { naam: 'Tonic klein', leverancier_id: 2, mist: ['minimum', 'verkoop'], uitleg: 'Geen minimum, en de verkoop is pas 5 dagen bijgehouden. Na 7 dagen kan het kantoor rekenen.' },
        { naam: 'Mosterd', leverancier_id: null, mist: ['minimum'], uitleg: 'Geen minimum, en in de laatste 28 dagen niets verkocht.' },
    ],
    verstuurd: [
        { id: 'o1', leverancier_id: 4, sent_at: '2027-01-04T09:00:00Z', regels: 3, wat: '24 x Dubbel, 24 x Tripel, 24 x Quadrupel, en nog 1' },
        { id: 'o2', leverancier_id: 3, sent_at: '2026-11-20T09:00:00Z', regels: 5, plek: 'winkel', wat: '4 kg Proefkip' },
        { id: 'o3', leverancier_id: 1, sent_at: '2027-01-02T09:00:00Z', regels: 2, wat: '4 kg Proefkip' },
    ],
    leveringen: [{ id: LEVERING, leverancier_id: 1, geboekt_at: '2027-01-04T14:00:00Z' }], klaar: [],
};
const LEEG: BladBron = { ...BEGIN, keuken: [], winkel: [], verstuurd: [], leveringen: [], zonderAantal: [], ongekoppeld: 0, vaak: new Map(), leveranciers: [] };

const even = () => new Promise((r) => setTimeout(r, 250));

export default function Proef({ leeg, fout, laden, weiger }: { leeg: boolean; fout: boolean; laden: boolean; weiger: 'kaart' | 'weg' | null }) {
    const [bron, setBron] = useState<BladBron>(leeg ? LEEG : BEGIN);
    const [teller, setTeller] = useState(0);
    const doe = async (werk: (b: BladBron) => BladBron) => { await even(); setBron(werk); setTeller((n) => n + 1); return null; };
    const zonderKlaar = (b: BladBron, id: string) => (b.klaar ?? []).filter((k) => k.id !== id);
    const acties: BestelActies = {
        zetKlaar: (id, plek) => doe((b) => {
            const items = b[plek].find((r) => r.leverancier_id === id)?.items ?? [];
            const nieuw = { id: `k-${id}-${plek}`, leverancier_id: id, plek, op: VANDAAG, versie: String(teller), regels: items.map((i) => ({ naam: i.naam, hoeveel: hoeveelVan(i) })) };
            return { ...b, klaar: [...zonderKlaar(b, nieuw.id), nieuw] };
        }),
        haalWeg: (id) => doe((b) => ({ ...b, klaar: zonderKlaar(b, id) })),
        besteld: async (k) => {
            /* Net als het echte scherm: eerst staat de verse stand er, dan komt de fout. */
            if (weiger === 'weg') { await doe((b) => ({ ...b, klaar: zonderKlaar(b, k.id) })); await even(); return 'Deze bestelling staat al onderweg.'; }
            if (weiger === 'kaart') {
                const meer = (r: BladBron['keuken'][number]) => (r.leverancier_id === k.leverancier_id ? { ...r, items: r.items.map((i, n) => (n ? i : { ...i, qty_ordered: i.qty_ordered * 2, pack_label: null })) } : r);
                await doe((b) => ({ ...b, [k.plek]: b[k.plek].map(meer), klaar: b.klaar!.map((x) => (x.id === k.id ? { ...x, versie: `${teller}-nieuw` } : x)) }));
                await even();
                return 'Deze bestelling is intussen opnieuw klaargezet. Kijk de aantallen nog eens na.';
            }
            return doe((b) => ({
                ...b, klaar: zonderKlaar(b, k.id), [k.plek]: b[k.plek].filter((r) => r.leverancier_id !== k.leverancier_id),
                verstuurd: [{ id: k.id, leverancier_id: k.leverancier_id, sent_at: `${VANDAAG}T10:20:00Z`, regels: k.regels.length, plek: k.plek }, ...b.verstuurd],
            }));
        },
        tochNiet: (id) => doe((b) => ({ ...b, verstuurd: b.verstuurd.filter((o) => o.id !== id), keuken: id.endsWith('keuken') ? BEGIN.keuken : b.keuken, winkel: id.endsWith('winkel') ? BEGIN.winkel : b.winkel })),
        binnen: (id) => doe((b) => ({ ...b, verstuurd: b.verstuurd.filter((o) => o.id !== id) })),
        levering: (id, leveringId, ja) => doe((b) => ({ ...b, verstuurd: ja ? b.verstuurd.filter((o) => o.id !== id) : b.verstuurd.map((o) => (o.id === id ? { ...o, notitie: leveringTeken(leveringId, false) } : o)) })),
        zoekAdres: async (id) => {
            await even();
            const naam = bron.leveranciers.find((l) => l.id === id)?.naam ?? '';
            return { adressen: vindAdressen(naam, [
                { van_naam: 'Drankhandel Testwijk', van_email: 'bestelling@testwijk.example', aan: '', onderwerp: 'Uw levering van deze week', ontvangen_at: '2026-12-15T09:00:00Z', van_mij: false },
                { van_naam: 'Drankhandel Testwijk', van_email: 'facturen@testwijk.example', aan: '', onderwerp: 'Factuur', ontvangen_at: '2026-12-16T09:00:00Z', van_mij: false },
            ]) };
        },
    };
    return (
        <AppProvider>
            <div className="wr-app"><div className="wr-hoofd"><main id="main-content" className="wr-main mobile-safe-bottom">
                <Werkblad>
                    <WerkbladKop titel="Bestellen" zin="Proefscherm met verzonnen gegevens." />
                    <div style={{ display: 'grid', gap: 16 }}>
                        <Bestelblad blad={laden || fout ? null : bouwBestelblad(bron)} fout={fout} vandaag={VANDAAG} acties={acties}
                            bewaar={(g) => doe((b) => ({ ...b, leveranciers: b.leveranciers.map((l) => (l.id === g.leverancierId ? { ...l, email: g.email, tel: g.telefoon, lead_time_days: g.levertijd, order_cutoff: schrijfBesteltijd(g) } : l)) }))} />
                    </div>
                </Werkblad>
            </main></div></div>
        </AppProvider>
    );
}
