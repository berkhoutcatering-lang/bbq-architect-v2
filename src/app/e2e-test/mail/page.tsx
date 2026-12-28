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
 *        | schaduw (de controle van bedragen meet mee, maar toont niets) | tussenstand (het blok op het tabblad Schrijfstijl)
 *        | bezig (er loopt al een ophaalronde: het scherm wacht acht seconden en haalt dan op)
 */
import { notFound } from 'next/navigation';
import '@/styles/mail.css';
import ConceptStand from '@/app/mailbox/_components/ConceptStand';
import Proef from './Proef';

export const dynamic = 'force-dynamic';

export default async function MailProefPagina({ searchParams }: { searchParams: Promise<{ stand?: string }> }) {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    const { stand } = await searchParams;
    if (stand === 'tussenstand') {
        const leeg = { beantwoord: 0, zoGebruikt: 0, aangepast: 0, nietGebruikt: 0, onbekend: 0, bedragAnders: 0, letOp: 0, onterecht: 0 };
        return (
            <div className="pagina-rand" style={{ display: 'grid', gap: 16, maxWidth: 720 }}>
                <ConceptStand stand={leeg} />
                <ConceptStand stand={{ ...leeg, beantwoord: 1, zoGebruikt: 1 }} />
                <ConceptStand stand={{ beantwoord: 20, zoGebruikt: 9, aangepast: 7, nietGebruikt: 3, onbekend: 1, bedragAnders: 2, letOp: 4, onterecht: 1 }} />
            </div>
        );
    }
    const keuze = stand === 'schaduw' || stand === 'leeg' || stand === 'koppelen' || stand === 'verlopen' || stand === 'porties' || stand === 'mislukt' || stand === 'bezig' ? stand : 'vol';
    return <div className="pagina-rand"><Proef stand={keuze} /></div>;
}
