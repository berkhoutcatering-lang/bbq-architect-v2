/**
 * Test-only render-page voor de lade met leveranciersnummers. Verzonnen
 * gegevens, geen auth, geen database. Gated achter NEXT_PUBLIC_E2E=1.
 */
import { notFound } from 'next/navigation';
import Proef from './Proef';

export const dynamic = 'force-dynamic';

export default function LeverancierTest() {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    return <Proef />;
}
