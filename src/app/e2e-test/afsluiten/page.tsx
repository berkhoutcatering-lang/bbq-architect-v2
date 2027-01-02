/** Test-only: Toonbank → Nog af te sluiten met verzonnen bestellingen en bonnen. Zonder NEXT_PUBLIC_E2E=1 een 404. */
import { notFound } from 'next/navigation';
import Proef from './Proef';

export const dynamic = 'force-dynamic';

export default function AfsluitenProefPagina() {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    return <Proef />;
}
