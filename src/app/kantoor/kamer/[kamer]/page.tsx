/**
 * /kantoor/kamer/[kamer] — één kamer van het kantoor: de poppetjes aan het
 * werk, het opdrachtenbord en per agent zijn kaart.
 */
import { notFound } from 'next/navigation';
import { kamerVan } from '@/lib/kantoor/hotel/register';
import { hotelStand } from '../../_hotel/toegang';
import KamerScherm from './KamerScherm';

export const dynamic = 'force-dynamic';

export default async function KamerPagina({ params, searchParams }: { params: Promise<{ kamer: string }>; searchParams: Promise<{ voorbeeld?: string }> }) {
    const { kamer: slug } = await params;
    const kamer = kamerVan(slug);
    if (!kamer) notFound();
    const voorbeeld = (await searchParams).voorbeeld === '1';
    const stand = await hotelStand(`/kantoor/kamer/${slug}`, voorbeeld);
    const st = stand.kamers.find((k) => k.slug === slug)!;
    return <KamerScherm kamer={kamer} stand={st} voorbeeld={voorbeeld} />;
}
