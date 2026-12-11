/**
 * Test-only render-page voor het Kerst-overzicht in blokken.
 *
 * Het echte scherm leest bestellingen uit de database achter een login. Hier staat
 * hetzelfde overzicht met vaste nepcijfers, om uiterlijk en telefoonbreedte na te lopen.
 * Geen auth, geen database. Gated achter NEXT_PUBLIC_E2E=1: zonder die env een 404.
 */
import { notFound } from 'next/navigation';
import '@/app/verkoop/webshop/webshop.css';
import '@/styles/blokken.css';
import '@/app/verkoop/kerst/kerst.css';
import Proef from './Proef';

export const dynamic = 'force-dynamic';

export default async function KerstProefPagina({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    const { tab } = await searchParams;
    return <Proef tab={tab} />;
}
