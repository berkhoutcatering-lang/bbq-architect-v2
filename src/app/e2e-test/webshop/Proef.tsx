'use client';

import dynamic from 'next/dynamic';
import type { OrderRij, RegelRij } from '@/app/verkoop/webshop/_lib/vakjes';
import '@/styles/menu-hub.css';
import '@/app/verkoop/webshop/webshop.css';

/* Net als in het echt pas in de browser: het paneel leest het adres. */
const VakjesPaneel = dynamic(() => import('@/app/verkoop/webshop/_components/VakjesPaneel'), { ssr: false });

const order = (id: number, naam: string, dag: string, wat: string, volgt: boolean, overig: string[] = []): OrderRij => ({
    id, nummer: `HB-${id}`, status: 'betaald', status_reden: null, leverwijze: 'afhalen', moment_id: null, contact_naam: naam, contact_email: 'proef@example.com',
    contact_telefoon: '0600000000', adres: null, opmerking: null, subtotaal_cents: volgt ? 0 : 4500, leverkosten_cents: 0, totaal_cents: volgt ? 0 : 4500,
    betaald_at: '2026-12-10T10:00:00Z', created_at: '2026-12-10T10:00:00Z', refund_status: null, refund_fout: null, mail_status: 'verstuurd', mail_fout: null,
    wensen: overig.length ? { vegetarisch: 0, veganistisch: 0, glutenvrij: 0, allergenen: [], overig } : null, wensen_bron: null, plaatsing_status: 'geplaatst', plaatsing_fout: null,
    betaalwijze: 'bij_afhalen', nu_te_betalen_cents: 0, rest_cents: volgt ? 0 : 4500, rest_betaald_at: null, rest_betaalmethode: null, bron: 'telefoon',
    winkel_order_regels: [{ id, artikel_id: 'a', slug: 'op-maat', naam: wat, aantal: 6, eenheid: 'stuk', stuk_cents: 0, bedrag_cents: 0, moment_id: null, eenheden: 6, klaar_op: dag, event_id: null, klaargezet_at: null, opgehaald_at: null, afhaalmoment_tekst: null, btw_pct: 9, prijs_volgt: volgt, toelichting: null } satisfies RegelRij],
} as unknown as OrderRij);

const ORDERS = [
    order(1, 'Proefklant Aa', '2026-12-17', 'Hapjesschaal', true), order(2, 'Proefklant Bee', '2026-12-23', 'De luxe schotel', true, ['geen noten']),
    order(3, 'Proefklant Cee', '2026-12-23', 'Gourmetschaal', false), order(4, 'Proefklant met een heel lange achternaam', '2026-12-24', 'Borrelplank charcuterie voor bij de borrel', true),
    (() => {
        const o = order(5, 'Proefklant website', '2026-12-24', 'Marmelade vijgen (prijs volgt)', true);
        return { ...o, bron: 'website', opmerking: 'Afhaaltas via de website, betalen bij afhalen.\nBij het bestellen was niet elke prijs bekend. De site rekende voor alles samen € 35,70.',
            winkel_order_regels: o.winkel_order_regels.map((r) => ({ ...r, alcohol: true, toelichting: 'Besteld op de website als "marmelade-vijgen", maar nog niet gekoppeld in BBQ Architect. Kijk prijs, btw en 18+ na; tot dan vraagt de kassa om de leeftijd.' })) };
    })(),
];

export default function Proef() {
    return (
        <div className="ws-root" style={{ background: 'var(--bg)', color: 'var(--text)', minHeight: '100vh', padding: 16, display: 'grid', gap: 16, alignContent: 'start' }}>
            <VakjesPaneel gelezen orders={ORDERS} artikelen={[]} momenten={[]} componenten={[]} vandaag="2026-12-22" herlaad={async () => {}} melding={() => {}} />
        </div>
    );
}
