/** Test-only: /kantoor met voorbeelddata, zoals een medewerker het ziet. Alleen met NEXT_PUBLIC_E2E=1, anders een 404. */
import { notFound } from 'next/navigation';
import KantoorScherm from '@/app/kantoor/_hotel/KantoorScherm';
import { cellen } from '@/lib/kantoor/gebouw';
import { bouwStand } from '@/lib/kantoor/hotel/stand';
import { voorbeeldBronnen } from '@/lib/kantoor/hotel/voorbeeld';
import { halTaken } from '@/lib/kantoor/voordeur';

export const dynamic = 'force-dynamic';

export default function KantoorProef() {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    const stand = bouwStand(voorbeeldBronnen(new Date('2027-01-05T07:30:00Z'))), taken = halTaken(stand.taken, []);
    return <KantoorScherm cellen={cellen({ soort: 'werk', vandaag: '2027-01-05', ...taken, kamers: stand.kamers, planning: null, aiVandaagEur: stand.kelder.vandaagEur })} nu={taken.nu} rand={taken.rand} werkdag mist={[]} voorbeeld />;
}
