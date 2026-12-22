/**
 * Testpagina van het getekende gebouw: een verzonnen levering in zes stappen.
 * Geen database. Open op een Vercel Preview (na inloggen) of lokaal met
 * NEXT_PUBLIC_E2E=1. In productie: 404.
 */
import { notFound } from 'next/navigation';
import { hotelView } from '@/lib/kantoor/hotel/bezetting';
import { bouwStand } from '@/lib/kantoor/hotel/stand';
import { rondeBronnen } from '@/lib/kantoor/hotel/voorbeeldRonde';
import GebouwProef from './GebouwProef';

export const dynamic = 'force-dynamic';

export default function GebouwPagina() {
    if (process.env.NEXT_PUBLIC_E2E !== '1' && process.env.VERCEL_ENV !== 'preview') notFound();
    const stappen = rondeBronnen(new Date()).map((r) => ({ titel: r.titel, views: hotelView(bouwStand(r.bronnen)) }));
    return <GebouwProef stappen={stappen} />;
}
