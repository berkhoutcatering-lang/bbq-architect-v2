/**
 * Test-only render-page voor het ochtendlijstje (/kantoor/vandaag).
 * Vaste nepdata, geen auth, geen database. Gated achter NEXT_PUBLIC_E2E=1:
 * zonder die env een 404, dus nooit in productie.
 */
import { notFound } from 'next/navigation';
import { waaromLeeg } from '@/lib/kantoor/lijstmaker';
import Vandaag from '@/app/kantoor/vandaag/Vandaag';

export const dynamic = 'force-dynamic';

/** Zet niets om: dit is een proefscherm. */
async function doeAlsof(aan: boolean): Promise<string | null> { 'use server'; return typeof aan === 'boolean' ? null : 'Fout'; }

export default async function KantoorProefPagina({ searchParams }: { searchParams: Promise<{ leeg?: string }> }) {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    const { leeg } = await searchParams;
    const vandaag = { datum: '2026-12-21', vapidPublic: '', leeg: waaromLeeg({ gemaakt: true, aan: leeg !== 'proef', proef: 41, wacht: 0, fout: null }), onbekendeMail: leeg !== 'proef', zetOnbekendeMail: doeAlsof };
    const herinneringen = [
        { mailId: 'm1', van: 'Proefgroothandel Noord', aantal: 2, titel: '2 betalingsherinneringen van Proefgroothandel Noord', onder: '€ 127,40 en het bedrag staat alleen in de bijlage · laatste mail 18 december' },
        { mailId: 'm2', van: 'Proefverpakking', aantal: 1, titel: 'Betalingsherinnering van Proefverpakking', onder: 'Het bedrag staat alleen in de bijlage · 9 december' },
    ];
    if (leeg) return <Vandaag {...vandaag} doorgeschoven={0} herinneringen={leeg === 'proef' ? herinneringen : []} kaarten={[]} schaduw={[]} />;
    return (
        <Vandaag
            {...vandaag}
            herinneringen={herinneringen}
            doorgeschoven={2}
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
                    reden: 'Factuur van een groothandel met factuurnummer en klantnummer.',
                    vraag: 'Telt deze afzender? Proefgroothandel stuurde "Informatieve factuur P-1001".',
                    opties: [{ letter: 'A', tekst: 'Ja, telt als inkoopbon' }, { letter: 'B', tekst: 'Nee, vraag er niet meer naar' }, { letter: 'C', tekst: 'Later' }],
                    regels: [],
                },
                {
                    id: 'c', ketenId: 'k3', positie: 3, soort: 'twijfel', gekozen: null,
                    reden: 'Eerste contact met leverancier, nog geen order of levering.',
                    vraag: 'Telt deze afzender? Kruidenier Proef stuurde "RE: Contactformulier".',
                    opties: [{ letter: 'A', tekst: 'Ja, ik lees zijn mail zelf' }, { letter: 'B', tekst: 'Nee, vraag er niet meer naar' }, { letter: 'C', tekst: 'Later' }],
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
