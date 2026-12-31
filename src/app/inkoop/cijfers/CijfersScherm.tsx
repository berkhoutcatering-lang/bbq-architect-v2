'use client';

import { AlertTriangle } from 'lucide-react';
import { Melding, Tabs, Werkblad, WerkbladKop, type Uitleg } from '@/components/werkblad/Werkblad';
import type { InkoopProduct, Voorstel, Zonder } from '@/lib/inkoop/bonregels';
import type { LeverancierRij, Marges, Prijswijziging } from '@/lib/inkoop/overzicht';
import type { Tabblad } from './_lib/tabs';
import PrijzenTab from './_components/PrijzenTab';
import LeveranciersTab from './_components/LeveranciersTab';
import MargeTab from './_components/MargeTab';
import '@/styles/menu-hub.css';
import WebTab, { type WebGegevens } from './_components/WebTab';

export interface Gegevens {
    voorstellen: Voorstel[]; zonder: Zonder[]; klopt: number; /** Bonnen met je eigen bedrijf als leverancier. */ eigenNaam: number; producten: InkoopProduct[]; onthouden: boolean; maanden: string[];
    uitgaven: { rijen: LeverancierRij[]; maandtotaal: number[]; zonderBedrag: number; zonderDatum: number }; wijzigingen: Prijswijziging[]; marges: Marges;
    /** Alleen geladen op het tabblad Webprijzen; null = laden mislukte. */
    web?: WebGegevens | null;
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
export default function CijfersScherm({ tab, gegevens: g }: { tab: Tabblad; gegevens: Gegevens | null }) {
    const onbekend = g ? g.producten.filter((p) => p.inkoop_excl_cents === null).length : null;
    return (
        <Werkblad>
            <WerkbladKop titel="Inkoopcijfers" uitleg={UITLEG}
                zin={g ? (onbekend ? `Van ${onbekend} van je ${g.producten.length} winkelproducten is de inkoopprijs nog niet bekend.` : 'Van al je winkelproducten is de inkoopprijs bekend.') : undefined} />
            <Tabs label="Inkoopcijfers" actief={tab} opties={[
                { id: 'prijzen', label: 'Uit bonnen', href: '/inkoop/cijfers', aantal: g?.voorstellen.length, let: true },
                { id: 'leveranciers', label: 'Leveranciers', href: '/inkoop/cijfers?tab=leveranciers' },
                { id: 'marge', label: 'Marge', href: '/inkoop/cijfers?tab=marge' },
                { id: 'web', label: 'Webprijzen', href: '/inkoop/cijfers?tab=web' },
            ]} />
            {!g ? <Melding icoon={<AlertTriangle size={15} />}>De bonnen of producten konden niet helemaal geladen worden. Daarom staan hier geen cijfers. Probeer het zo nog eens.</Melding>
                : tab === 'prijzen' ? <PrijzenTab voorstellen={g.voorstellen} zonder={g.zonder} klopt={g.klopt} producten={g.producten} onthouden={g.onthouden} />
                : tab === 'leveranciers' ? <LeveranciersTab eigenNaam={g.eigenNaam} maanden={g.maanden} uitgaven={g.uitgaven} wijzigingen={g.wijzigingen} />
                : tab === 'marge' ? <MargeTab marges={g.marges} />
                : <WebTab web={g.web ?? null} producten={g.producten} />}
        </Werkblad>
    );
}
