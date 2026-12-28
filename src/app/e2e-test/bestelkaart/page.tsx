/**
 * Test-only: het bestelkaartje en de planning met bestellingen uit de mail, met verzonnen gegevens.
 * Alleen met NEXT_PUBLIC_E2E=1, anders een 404. Ja en "Geen bestelling" schrijven niets.
 */
import { notFound } from 'next/navigation';
import { BestelVoorstelSchema, kaartVanBestelling, type ArtikelInfo } from '@/lib/souschef/bestelling';
import Proef from './Proef';

export const dynamic = 'force-dynamic';

const VANDAAG = '2026-12-28';
const art = (slug: string, naam: string, centen: number, eenheid: string, minimum = 1, kg = false): ArtikelInfo =>
    ({ slug, naam, actief: true, prijs_cents: centen, verkoop_per: kg ? 'kg' : 'stuk', kiloprijs_cents: kg ? centen : null, btw_pct: 9, minimum, eenheid });
const ARTIKELEN = [
    art('charcuterie', 'Charcuterie', 825, 'per persoon', 4), art('charcuterie-de-luxe', 'Charcuterie de luxe', 1250, 'per persoon', 4),
    art('droge-worst', 'Droge worst', 300, 'per stuk'), art('varkensrollade-per-kg', 'Varkensrollade', 1650, 'per kg', 1, true),
];
const kaart = (id: string, v: Record<string, unknown>) => ({ ...kaartVanBestelling(BestelVoorstelSchema.parse(v), ARTIKELEN, VANDAAG, id), status: 'open' as const });
const maat = (naam: string, aantal: number, toelichting = '') => ({ soort: 'op-maat', naam, aantal, toelichting });

export default function BestelkaartProef() {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    return <Proef
        vandaag={VANDAAG}
        briefje={kaart('00000000-0000-4000-8000-000000000001', { naam: 'Testman', ophaaldag: null, bron: 'balie', regels: [maat('charcutterie', 8)] })}
        mails={[
            { kaart: kaart('00000000-0000-4000-8000-000000000002', { naam: 'Test Klant', email: 'test@voorbeeld.nl', ophaaldag: '2027-01-02', tijd: '10:00', bron: 'mail', regels: [maat('charcuterie', 8, '2 plankjes'), { soort: 'gewicht', slug: null, omschrijving: 'rollade', gram: 1500 }] }), mail: { id: 'm1', van: 'Test Klant', onderwerp: 'Bestelling voor zaterdag', ontvangen: 1 } },
            { kaart: kaart('00000000-0000-4000-8000-000000000003', { naam: 'Proef Persoon', email: 'proef@voorbeeld.nl', ophaaldag: null, bron: 'mail', regels: [maat('droge worst', 3)] }), mail: { id: 'm2', van: 'Proef Persoon', onderwerp: 'Worst', ontvangen: 2 } },
        ]}
    />;
}
