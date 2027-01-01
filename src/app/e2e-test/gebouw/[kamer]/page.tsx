/** Test-only: binnenlopen vanaf /e2e-test/gebouw, met een trage server. Alleen met NEXT_PUBLIC_E2E=1, anders een 404. */
import { notFound } from 'next/navigation';
import RuimteBeeld from '@/app/kantoor/_voordeur/RuimteBeeld';
import { ruimte } from '@/lib/kantoor/ruimtes';

export const dynamic = 'force-dynamic';

export default async function KamerProef({ params }: { params: Promise<{ kamer: string }> }) {
    const r = ruimte((await params).kamer);
    if (process.env.NEXT_PUBLIC_E2E !== '1' || !r) notFound();
    await new Promise((klaar) => setTimeout(klaar, 400));
    return <RuimteBeeld ruimte={r} taken={[]} kamers={null} mist={[]} opties={{ verborgen: [], isPlatformAdmin: false }} werkdag />;
}
