/**
 * Test-only: de vakjes van de webshop met verzonnen bestellingen, zonder login
 * of database. Alleen met NEXT_PUBLIC_E2E=1, anders een 404. #order=HB-2 opent
 * één bestelling, #prijs de lijst zonder prijs.
 */
import { notFound } from 'next/navigation';
import Proef from './Proef';

export const dynamic = 'force-dynamic';

export default function WebshopProef() {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    return <Proef />;
}
