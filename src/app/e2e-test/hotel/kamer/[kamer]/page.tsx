/** Test-only render van één kamer met voorbeelddata. Gated achter NEXT_PUBLIC_E2E=1. */
import { notFound } from 'next/navigation';
import KamerScherm from '@/app/kantoor/kamer/[kamer]/KamerScherm';
import { kamerVan } from '@/lib/kantoor/hotel/register';
import { bouwStand } from '@/lib/kantoor/hotel/stand';
import { voorbeeldBronnen } from '@/lib/kantoor/hotel/voorbeeld';

export const dynamic = 'force-dynamic';

export default async function KamerProef({ params }: { params: Promise<{ kamer: string }> }) {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    const { kamer: slug } = await params;
    const kamer = kamerVan(slug);
    if (!kamer) notFound();
    const st = bouwStand(voorbeeldBronnen(new Date('2026-12-21T07:30:00Z'))).kamers.find((k) => k.slug === slug)!;
    return <KamerScherm kamer={kamer} stand={st} voorbeeld />;
}
