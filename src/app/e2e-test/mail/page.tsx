/**
 * Test-only render-page voor het mailscherm.
 *
 * Het echte scherm praat met Gmail, en de Google-sleutels staan alleen in
 * Vercel. Hier draait hetzelfde scherm op vaste nepmails, zodat elke knop
 * (openen, versturen, afhandelen, ongedaan maken, verplaatsen, zoeken, nieuwe
 * mail) en de telefoonbreedte na te lopen zijn zonder echte mail te raken.
 *
 * Geen auth, geen database, geen Gmail. Gated achter NEXT_PUBLIC_E2E=1:
 * zonder die env een 404, dus nooit in productie. Zelfde patroon als
 * /e2e-test/keukenscherm.
 *
 * ?stand=vol (standaard) | leeg | koppelen | verlopen | porties (de mail komt in drie keer binnen) | mislukt (ophalen lukt niet)
 *        | bezig (er loopt al een ophaalronde: het scherm wacht acht seconden en haalt dan op)
 */
import { notFound } from 'next/navigation';
import '@/styles/mail.css';
import Proef from './Proef';

export const dynamic = 'force-dynamic';

export default async function MailProefPagina({ searchParams }: { searchParams: Promise<{ stand?: string }> }) {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    const { stand } = await searchParams;
    const keuze = stand === 'leeg' || stand === 'koppelen' || stand === 'verlopen' || stand === 'porties' || stand === 'mislukt' || stand === 'bezig' ? stand : 'vol';
    return <div className="pagina-rand"><Proef stand={keuze} /></div>;
}
