/**
 * Test-only: de kamer Bestellen met verzonnen gegevens, zonder login of
 * database. Alleen met NEXT_PUBLIC_E2E=1, anders een 404. De knoppen werken op
 * een nagemaakte stand in het geheugen; er wordt niets bewaard of verstuurd.
 * ?leeg=1, ?fout=1 en ?laden=1. Met ?weiger=kaart is de bestelling intussen
 * veranderd als je op besteld drukt, met ?weiger=weg staat hij er niet meer.
 */
import { notFound } from 'next/navigation';
import Proef from './Proef';

export const dynamic = 'force-dynamic';

export default async function BestelbladProef({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    const q = await searchParams;
    return <Proef leeg={q.leeg === '1'} fout={q.fout === '1'} laden={q.laden === '1'} weiger={q.weiger === 'kaart' || q.weiger === 'weg' ? q.weiger : null} />;
}
