/**
 * Test-only: de voordeur met verzonnen gegevens, zonder login of database.
 * Alleen met NEXT_PUBLIC_E2E=1, anders een 404.
 * ?dag=werk|zondag|maandag, ?leeg=1, ?laden=1, ?stuk=1, ?uit=/pad,/pad en ?scherm=kantoor|kamer|schermen|randzaken|gesprek|week (met ?leeg=1 of ?laden=1).
 */
import { notFound } from 'next/navigation';
import { bouwStand } from '@/lib/kantoor/hotel/stand';
import { voorbeeldBronnen } from '@/lib/kantoor/hotel/voorbeeld';
import Proef from './Proef';

export const dynamic = 'force-dynamic';

export default async function VoordeurProef({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    const q = await searchParams;
    return <Proef stand={bouwStand(voorbeeldBronnen(new Date('2027-01-05T07:30:00Z')))} dag={q.dag ?? 'werk'} leeg={q.leeg === '1'} laden={q.laden === '1'} stuk={q.stuk === '1'} scherm={q.scherm ?? 'hal'} kamer={q.kamer ?? 'factuur'} pad={q.pad} uit={q.uit} />;
}
