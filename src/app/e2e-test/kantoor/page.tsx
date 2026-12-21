/**
 * Test-only render-page voor het ochtendlijstje (/kantoor/vandaag).
 * Vaste nepdata, geen auth, geen database. Gated achter NEXT_PUBLIC_E2E=1:
 * zonder die env een 404, dus nooit in productie.
 */
import { notFound } from 'next/navigation';
import Vandaag from '@/app/kantoor/vandaag/Vandaag';

export const dynamic = 'force-dynamic';

export default function KantoorProefPagina() {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    return (
        <Vandaag
            datum="2026-12-21"
            lijstGemaakt
            doorgeschoven={2}
            vapidPublic=""
            kaarten={[
                {
                    id: 'a', ketenId: 'k1', positie: 1, soort: 'drank', reden: null, gekozen: null,
                    vraag: 'Levering Elings: 12 nieuw, 2 bekend, 1 let op.',
                    opties: [{ letter: 'A', tekst: 'Akkoord, ga door' }, { letter: 'B', tekst: 'Eerst bekijken' }, { letter: 'C', tekst: 'Later' }],
                    regels: [
                        { naam: 'Tank 7', actie: 'bekend', prijs: 450, letOp: [] },
                        { naam: "Shepard's Haze", actie: 'nieuw', prijs: 575, letOp: ['voorstel 5,75 is boven € 5'] },
                    ],
                },
                {
                    id: 'b', ketenId: 'k2', positie: 2, soort: 'twijfel', gekozen: 'A',
                    reden: 'Factuur van Bidfood met factuurref en klantnummer.',
                    vraag: 'Onbekende mail van Bidfood: "Informatieve Factuur 11FVN7". Voorstel: Inkoopbon.',
                    opties: [{ letter: 'A', tekst: 'Ja, inkoopbon' }, { letter: 'B', tekst: 'Nee, negeer deze afzender' }, { letter: 'C', tekst: 'Later' }],
                    regels: [],
                },
                {
                    id: 'c', ketenId: 'k3', positie: 3, soort: 'twijfel', gekozen: null,
                    reden: 'Eerste contact met leverancier, nog geen order of levering.',
                    vraag: 'Onbekende mail van Setz-Apart Specerijen: "RE: Contactformulier". Voorstel: negeren.',
                    opties: [{ letter: 'A', tekst: 'Negeer deze afzender voortaan' }, { letter: 'B', tekst: 'Zelf bekijken' }, { letter: 'C', tekst: 'Later' }],
                    regels: [],
                },
            ]}
            schaduw={[
                { id: 's1', soort: 'drank', vraag: 'Levering De Meteoor: 0 nieuw, 5 bekend, 1 let op.' },
                { id: 's2', soort: 'drank', vraag: 'Levering Berghoeve: 3 nieuw, 6 bekend, 9 let op.' },
            ]}
        />
    );
}
