'use client';

import { useState, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle } from 'lucide-react';
import Button from '@/components/Button';
import { Melding, Tabs, Werkblad, WerkbladKop, type Uitleg } from '@/components/werkblad/Werkblad';
import type { InkoopProduct, Voorstel, Zonder } from '@/lib/inkoop/bonregels';
import type { Marges, Prijswijziging, Uitgaven } from '@/lib/inkoop/overzicht';
import { TABBLADEN, type Tabblad } from './_lib/tabs';
import PrijzenTab from './_components/PrijzenTab';
import LeveranciersTab from './_components/LeveranciersTab';
import MargeTab from './_components/MargeTab';
import '@/styles/menu-hub.css';
import WebTab, { type WebGegevens } from './_components/WebTab';

export interface Gegevens {
    voorstellen: Voorstel[]; zonder: Zonder[]; klopt: number; /** Bonnen met je eigen bedrijf als leverancier. */ eigenNaam: number; producten: InkoopProduct[]; onthouden: boolean; maanden: string[];
    uitgaven: Uitgaven; wijzigingen: Prijswijziging[]; marges: Marges;
    /** Null = laden mislukte; de andere tabbladen werken dan gewoon. */
    web: WebGegevens | null;
}

const UITLEG: Uitleg = {
    intro: 'Wat je inkoopt, wat je overhoudt en wat anderen vragen.',
    punten: [
        { lead: 'Prijzen uit bonnen.', text: 'Het kantoor zoekt bij elke bonregel het product en rekent om naar jouw eenheid. Er verandert pas iets als jij de prijs overneemt.' },
        { lead: 'Per leverancier.', text: 'Wat je per maand uitgaf, zonder btw, en welke prijzen veranderden.' },
        { lead: 'Marge.', text: 'Wat je per product overhoudt, zonder btw. Producten zonder inkoopprijs tellen niet mee.' },
        { lead: 'Webprijzen.', text: 'Wat andere winkels voor hetzelfde vragen, elke week gelezen van de link die jij geeft.' },
    ],
};

/** Inkoop en voorraad → Inkoopcijfers. Hoort bij Product en Geld. */
export default function CijfersScherm({ gegevens: g }: { gegevens: Gegevens | null }) {
    const router = useRouter(), q = useSearchParams().get('tab');
    const tab: Tabblad = TABBLADEN.find((t) => t === q) ?? 'prijzen';
    /* Alles is er al: wisselen past alleen het adres aan en vraagt niets aan de server. */
    const kies = (t: Tabblad) => { if (t !== tab) window.history.pushState(null, '', t === 'prijzen' ? '/inkoop/cijfers' : `/inkoop/cijfers?tab=${t}`); };
    /* Een tabblad dat je opende blijft staan, met je zoekwoord en je vinkjes. */
    const [geweest, setGeweest] = useState<Tabblad[]>([tab]);
    if (!geweest.includes(tab)) setGeweest([...geweest, tab]);
    const onbekend = g ? g.producten.filter((p) => p.inkoop_excl_cents === null).length : null;
    return (
        <Werkblad>
            <WerkbladKop titel="Inkoopcijfers" uitleg={UITLEG}
                zin={g ? (onbekend ? `Van ${onbekend} van je ${g.producten.length} winkelproducten is de inkoopprijs nog niet bekend.` : 'Van al je winkelproducten is de inkoopprijs bekend.') : undefined} />
            <Tabs label="Inkoopcijfers" actief={tab} onKies={kies} opties={[
                { id: 'prijzen', label: 'Uit bonnen', aantal: g?.voorstellen.length, let: true },
                { id: 'leveranciers', label: 'Leveranciers' },
                { id: 'marge', label: 'Marge' },
                { id: 'web', label: 'Webprijzen' },
            ]} />
            {!g ? <Melding icoon={<AlertTriangle size={15} />} actie={<Button size="sm" onClick={() => router.refresh()}>Opnieuw proberen</Button>}>De bonnen of producten konden niet helemaal geladen worden. Daarom staan hier geen cijfers. Probeer het zo nog eens.</Melding>
                : TABBLADEN.filter((t) => t === tab || geweest.includes(t)).map((t) => <div key={t} style={{ display: t === tab ? 'contents' : 'none' }}>{inhoud(t, g, () => kies('prijzen'))}</div>)}
        </Werkblad>
    );
}

function inhoud(tab: Tabblad, g: Gegevens, naarPrijzen: () => void): ReactNode {
    return tab === 'prijzen' ? <PrijzenTab voorstellen={g.voorstellen} zonder={g.zonder} klopt={g.klopt} producten={g.producten} onthouden={g.onthouden} />
        : tab === 'leveranciers' ? <LeveranciersTab eigenNaam={g.eigenNaam} maanden={g.maanden} uitgaven={g.uitgaven} wijzigingen={g.wijzigingen} />
        : tab === 'marge' ? <MargeTab marges={g.marges} naarPrijzen={naarPrijzen} />
        : <WebTab web={g.web} producten={g.producten} />;
}
