/** /kantoor/ruimte/[kamer] — een kamer van het gebouw, met alles wat erbij hoort. ?voorbeeld=1 toont verzonnen gegevens. */
import { notFound } from 'next/navigation';
import { ruimte } from '@/lib/kantoor/ruimtes';
import { hotelStand } from '../../_hotel/toegang';
import RuimteLive, { RuimteVoorbeeld } from './RuimteLive';

export default async function RuimtePagina({ params, searchParams }: { params: Promise<{ kamer: string }>; searchParams: Promise<{ voorbeeld?: string }> }) {
    const r = ruimte((await params).kamer);
    if (!r) notFound();
    if ((await searchParams).voorbeeld === '1') return <RuimteVoorbeeld id={r.id} stand={await hotelStand(`/kantoor/ruimte/${r.id}?voorbeeld=1`, true)} />;
    return <RuimteLive id={r.id} />;
}
