/** Test-only: de besluitenlijst met verzonnen gegevens, zonder auth of database.
 * ?schap=alles: alleen "Naar het schap"; of één geval: duurder, mist, deels, waarschuwing, dubbel, d9 (verschil en schap samen), goedgekeurd, wacht, nooit, veranderd, gewicht, site, op. Gated achter NEXT_PUBLIC_E2E=1. */
import { notFound } from 'next/navigation';
import Proef from './Proef';

export const dynamic = 'force-dynamic';

export default async function BesluitenTest({ searchParams }: { searchParams: Promise<{ schap?: string }> }) {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    return <Proef schap={(await searchParams).schap} />;
}
