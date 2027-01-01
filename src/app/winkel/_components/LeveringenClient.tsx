'use client';

/**
 * Leveringen: wat er binnenkomt en wat er ligt. Eén knop om een levering te
 * melden (rechter-lade), daaronder de datums, daaronder de open leveringen.
 */
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ScanLine, Truck } from 'lucide-react';
import Button from '@/components/Button';
import { Werkblad, WerkbladKop, Lijst, Rij, Leeg } from '@/components/werkblad/Werkblad';
import '@/styles/menu-hub.css';
import '@/styles/winkel.css';
import { useToast } from '@/components/Toast';
import type { PartijRij } from '@/lib/winkel/winkelOverzicht';
import { sluitPartij } from '../actions';
import BinnenLade, { type BinnenProduct } from './BinnenClient';
import PakjesLade, { type PakjeProduct } from './PakjesLade';
import DatumLijst, { type Groep } from './DatumsClient';

const datumKort = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/Amsterdam' });

export default function LeveringenClient({ openBinnen, producten, pakjeProducten, leveranciers, partijen, groepen, ontbreekt }: {
    openBinnen: boolean;
    producten: BinnenProduct[];
    /** Alle actieve producten: om een nieuw artikelnummer van de slager aan te koppelen. */
    pakjeProducten: PakjeProduct[];
    leveranciers: { id: number; naam: string }[];
    partijen: (PartijRij & { product: string; gestickerd: number })[];
    groepen: Groep[];
    ontbreekt: boolean;
}) {
    const router = useRouter();
    const toast = useToast();
    const [bezig, start] = useTransition();
    const [binnen, setBinnen] = useState(openBinnen && producten.length > 0);
    const [pakjes, setPakjes] = useState(false);
    const leeg = producten.length === 0 && groepen.length === 0 && partijen.length === 0;

    /* De feiten voor onder de titel: wat er ligt, wat haast heeft en wat er nog open staat. */
    const stuks = groepen.reduce((n, g) => n + g.stuks.length, 0);
    const haast = groepen.filter((g) => g.urgentie !== 'later').reduce((n, g) => n + g.stuks.length, 0);
    const feiten = [
        stuks > 0 ? `${stuks} ${stuks === 1 ? 'stuk ligt' : 'stuks liggen'} in de winkel` : null,
        haast > 0 ? `${haast} bijna of over de datum` : null,
        partijen.length > 0 ? `${partijen.length} open ${partijen.length === 1 ? 'levering' : 'leveringen'}` : null,
    ].filter(Boolean).join(' · ');

    return (
        <Werkblad>
            <WerkbladKop
                titel="Leveringen"
                zin={feiten || undefined}
                actie={ontbreekt ? undefined : <Button icon={<ScanLine size={14} />} onClick={() => setPakjes(true)}>Pakjes scannen</Button>}
                acties={!ontbreekt && producten.length > 0 ? <Button variant="ghost" icon={<Truck size={14} />} onClick={() => setBinnen(true)}>Levering binnenmelden</Button> : undefined}
                uitleg={{
                    intro: 'Wat er binnenkwam en wat er ligt: pakjes van de slager en wat je zelf stickert.',
                    punten: [
                        { lead: 'Pakjes scannen', text: 'voor de pakjes van de slager met een prijscode.' },
                        { lead: 'Levering binnenmelden', text: 'voor wat je zelf weegt en stickert. Je kiest de levering daarna bij het stickeren.' },
                        { lead: 'Bijna over de datum?', text: 'Stuur het naar de keuken of gooi het weg. Is de datum voorbij, dan kan alleen weggooien.' },
                    ],
                }}
            />

            {ontbreekt ? (
                <div className="wb-lijst">
                    <Leeg icoon={<Truck size={20} />} titel="Leveringen staat nog niet aan" tekst="Leveringen en datums komen er zodra de update voor stickers draait (migratie 20261103120000)." />
                </div>
            ) : leeg ? (
                <div className="wb-lijst">
                    <Leeg
                        icoon={<Truck size={20} />}
                        titel="Er ligt nog niets"
                        tekst={<>Scan de pakjes van de slager, of voeg bij <Link href="/voorraad/winkel" style={{ color: 'var(--brand)' }}>Assortiment</Link> een product toe met Op gewicht om zelf te wegen en te stickeren.</>}
                        actie={<Button icon={<ScanLine size={14} />} onClick={() => setPakjes(true)}>Pakjes scannen</Button>}
                    />
                </div>
            ) : (
                <div style={{ display: 'grid', gap: 16 }}>
                    <DatumLijst groepen={groepen} />

                    {partijen.length > 0 && (
                        <Lijst kop="Open leveringen (te kiezen bij het stickeren)">
                            {partijen.map((x) => (
                                <Rij
                                    key={x.id}
                                    titel={x.product}
                                    sub={<span style={{ whiteSpace: 'normal' }}>{x.leverancier ?? 'Levering'} van {datumKort(x.geleverd_op)} · THT {datumKort(x.tht)} · {x.gestickerd} gestickerd</span>}
                                    rechts={
                                        <Button variant="ghost" size="sm" disabled={bezig} onClick={() => start(async () => {
                                            const r = await sluitPartij({ id: x.id });
                                            if ('error' in r) { toast(r.error, 'error'); return; }
                                            toast('Levering afgesloten: hij staat niet meer in de keuze bij het stickeren.', 'success');
                                            router.refresh();
                                        })}>Afsluiten</Button>
                                    }
                                />
                            ))}
                        </Lijst>
                    )}
                </div>
            )}

            {binnen && <BinnenLade producten={producten} leveranciers={leveranciers} onClose={() => setBinnen(false)} />}
            {pakjes && <PakjesLade producten={pakjeProducten} onClose={() => setPakjes(false)} />}
        </Werkblad>
    );
}
