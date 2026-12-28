/**
 * Test-only: /gebruikers met verzonnen mensen, zonder auth of database.
 * ?tellen=uit: de migratie van de teller is er nog niet. ?lid=1: iemand die geen Admin is.
 * Gated achter NEXT_PUBLIC_E2E=1.
 */
import { notFound } from 'next/navigation';
import Proef from './Proef';

export const dynamic = 'force-dynamic';

export default async function GebruikersTest({ searchParams }: { searchParams: Promise<{ tellen?: string; lid?: string }> }) {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    const { tellen, lid } = await searchParams;
    return <Proef tellen={tellen !== 'uit'} isAdmin={!lid} />;
}
