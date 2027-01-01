/** Test-only: het gebouw naast zijn eigen pandtekening. Alleen met NEXT_PUBLIC_E2E=1, anders een 404. */
import { notFound } from 'next/navigation';
import Gebouw from '@/components/kantoor/Gebouw';
import { cellen } from '@/lib/kantoor/gebouw';
import { bouwStand } from '@/lib/kantoor/hotel/stand';
import { voorbeeldBronnen } from '@/lib/kantoor/hotel/voorbeeld';
import { halTaken } from '@/lib/kantoor/voordeur';

export const dynamic = 'force-dynamic';

export default function GebouwProef() {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    const stand = bouwStand(voorbeeldBronnen(new Date('2027-01-05T07:30:00Z')));
    const c = cellen({ soort: 'werk', vandaag: '2027-01-05', ...halTaken(stand.taken, []), kamers: stand.kamers, planning: [], aiVandaagEur: 0.42 });
    return (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, padding: 12, background: '#12110f' }}>
            <div style={{ flex: '1 1 340px', maxWidth: 860 }}><Gebouw cellen={c} href={(id) => `/e2e-test/gebouw/${id}`} /></div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/beeld/pand.webp" alt="De tekening van het pand" style={{ flex: '0 1 340px', width: 340, height: 'auto', alignSelf: 'flex-start' }} />
        </div>
    );
}
