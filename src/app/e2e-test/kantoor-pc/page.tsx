/**
 * Test-only: het kantoor op de pc met verzonnen gegevens, zonder login of
 * database. Alleen met NEXT_PUBLIC_E2E=1, anders een 404. ?leeg=1 toont het
 * scherm zonder taken en planning, ?scherm=planning de grote planning.
 */
import { notFound } from 'next/navigation';
import { bouwStand } from '@/lib/kantoor/hotel/stand';
import { voorbeeldBronnen } from '@/lib/kantoor/hotel/voorbeeld';
import Proef from './Proef';

export const dynamic = 'force-dynamic';

export default async function KantoorPcProef({ searchParams }: { searchParams: Promise<{ leeg?: string; scherm?: string }> }) {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    const q = await searchParams;
    return <Proef stand={bouwStand(voorbeeldBronnen(new Date('2026-12-21T07:30:00Z')))} leeg={q.leeg === '1'} planning={q.scherm === 'planning'} />;
}
