/**
 * Test-only render-page voor het uitpakscherm (agentenkantoor, ontvangst).
 *
 * Een levering van Elings met vier bieren: één al afgetikt, één met te weinig,
 * één nieuw zonder barcode en één nog open. Geen auth, geen database (de
 * knoppen doen hier niets nuttigs). ?stand=echt toont de boekknop, ?geteld=1
 * alles afgetikt. Gated achter NEXT_PUBLIC_E2E=1.
 */
import { notFound } from 'next/navigation';
import Uitpakscherm, { type UitpakRegel } from '@/app/m/uitpakken/[id]/Uitpakscherm';

export const dynamic = 'force-dynamic';

const id = (i: number) => `00000000-0000-4000-8000-00000000000${i}`;

const REGELS: UitpakRegel[] = [
    { id: id(1), naam: 'Outer Range · In The Steep - DDH Strata', bron: 'In The Steep - DDH Strata', nieuw: false, foto: null, maat: '44 cl blik', gefactureerd: 12, ontvangen: 12, afwijking: null, notitie: null, barcode: '0850074928430', afgetikt: true },
    { id: id(2), naam: 'Kessemus', bron: 'Kessemus (Quadrupel 9,4%) 33cl blik doos van 24 stuks', nieuw: false, foto: null, maat: '33 cl blik', gefactureerd: 12, ontvangen: 10, afwijking: 'te_weinig', notitie: 'Doos was open', barcode: '8712345678906', afgetikt: true },
    { id: id(3), naam: "Shepard's Haze", bron: "Shepard's Haze (Triple NEIPA 10%) 44cl blik", nieuw: true, foto: null, maat: '44 cl blik', gefactureerd: 12, ontvangen: null, afwijking: null, notitie: null, barcode: null, afgetikt: false },
    { id: id(4), naam: 'Zwoel Blondje', bron: 'Zwoel Blondje (Blond 7,2%) 33cl fles', nieuw: false, foto: null, maat: '33 cl fles', gefactureerd: 12, ontvangen: null, afwijking: null, notitie: null, barcode: '8719326100012', afgetikt: false },
];

export default async function UitpakkenTest({ searchParams }: { searchParams: Promise<{ stand?: string; geteld?: string }> }) {
    const { stand, geteld } = await searchParams;
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    return <Uitpakscherm invoerId={id(9)} leverancier="Elings" datum="2026-12-20" geboekt={false} schaduw={stand !== 'echt'}
        regels={geteld ? REGELS.map((r) => ({ ...r, afgetikt: true, ontvangen: r.ontvangen ?? r.gefactureerd })) : REGELS} />;
}
