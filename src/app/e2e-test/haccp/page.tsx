/** Test-only: het HACCP-scherm met nepklussen en een nagebootste server, zonder auth of database. Gated achter NEXT_PUBLIC_E2E=1. */
import { notFound } from 'next/navigation';
import Proef from './Proef';

export const dynamic = 'force-dynamic';

export default function HaccpTest() {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    return <Proef />;
}
