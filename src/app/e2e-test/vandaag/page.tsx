/**
 * Test-only render-page voor de blokken van Vandaag.
 *
 * Het echte scherm leest alles uit de database achter een login. Hier staan
 * dezelfde blokken met vaste nepcijfers, zodat het uiterlijk en de telefoonbreedte
 * na te lopen zijn. Geen auth, geen database. Gated achter NEXT_PUBLIC_E2E=1:
 * zonder die env een 404, dus nooit in productie.
 */
import { notFound } from 'next/navigation';
import '@/styles/vandaag.css';
import Proef from './Proef';

export const dynamic = 'force-dynamic';

export default function VandaagProefPagina() {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    return <Proef />;
}
