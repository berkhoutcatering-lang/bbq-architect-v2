import { notFound, redirect } from 'next/navigation';
import { ruimte } from '@/lib/kantoor/ruimtes';
import RuimteLive from './RuimteLive';

/** /kantoor/ruimte/[kamer] — een kamer van de voordeur. De agents zelf staan op /kantoor/kamer/[slug]. */
export default async function RuimtePagina({ params }: { params: Promise<{ kamer: string }> }) {
    const r = ruimte((await params).kamer);
    if (!r) notFound();
    if (r.id === 'penthouse') redirect('/');
    return <RuimteLive id={r.id} />;
}
