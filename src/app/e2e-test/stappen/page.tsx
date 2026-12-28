/**
 * Test-only: de stappen bij gerechten nakijken, met tien verzonnen gerechten. Geen login, geen database.
 * Alleen met NEXT_PUBLIC_E2E=1, anders een 404. ?leeg=1, ?fout=1, ?mist=1, ?gerecht=<id> opent de lade meteen.
 */
import { notFound } from 'next/navigation';
import Proef from './Proef';

export const dynamic = 'force-dynamic';

export default async function StappenProef({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    const q = await searchParams;
    return <Proef leeg={q.leeg === '1'} fout={q.fout === '1'} mist={q.mist === '1'} open={q.gerecht ?? null} />;
}
