/**
 * Test-only render van het hotel (/kantoor) met voorbeelddata. Geen auth, geen
 * database. Gated achter NEXT_PUBLIC_E2E=1: zonder die env een 404.
 */
import { notFound } from 'next/navigation';
import HotelScherm from '@/app/kantoor/_hotel/HotelScherm';
import { bouwStand } from '@/lib/kantoor/hotel/stand';
import { voorbeeldBronnen } from '@/lib/kantoor/hotel/voorbeeld';

export const dynamic = 'force-dynamic';

export default function HotelProef() {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    return <HotelScherm stand={bouwStand(voorbeeldBronnen(new Date('2026-12-21T07:30:00Z')))} voorbeeld />;
}
