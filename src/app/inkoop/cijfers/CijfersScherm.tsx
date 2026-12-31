'use client';

import { AlertTriangle } from 'lucide-react';
import { Melding, Tabs, Werkblad, WerkbladKop, type Uitleg } from '@/components/werkblad/Werkblad';
import type { InkoopProduct, Voorstel, Zonder } from '@/lib/inkoop/bonregels';
import type { LeverancierRij, Marges, Prijswijziging } from '@/lib/inkoop/overzicht';
import type { Tabblad } from './_lib/tabs';
import PrijzenTab from './_components/PrijzenTab';
import LeveranciersTab from './_components/LeveranciersTab';
import MargeTab from './_components/MargeTab';

export interface Gegevens {
    voorstellen: Voorstel[]; zonder: Zonder[]; klopt: number; producten: InkoopProduct[]; onthouden: boolean; maanden: string[];
    uitgaven: { rijen: LeverancierRij[]; maandtotaal: number[]; zonderBedrag: number; zonderDatum: number }; wijzigingen: Prijswijziging[]; marges: Marges;
}

const UITLEG: Uitleg = {
    intro: 'Alles op dit scherm komt uit je eigen bonnen en de prijzen bij je producten.',
    punten: [
        { lead: 'Prijzen uit bonnen.', text: 'Het kantoor zoekt bij elke bonregel het product en rekent om naar jouw eenheid. Er verandert pas iets als jij de prijs overneemt.' },
        { lead: 'Per leverancier.', text: 'Wat je per maand uitgaf, zonder btw, en welke prijzen veranderden.' },
        { lead: 'Marge.', text: 'Wat je per product overhoudt, zonder btw. Producten zonder inkoopprijs tellen niet mee.' },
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
            ]} />
            {!g ? <Melding icoon={<AlertTriangle size={15} />}>De bonnen of producten konden niet helemaal geladen worden. Daarom staan hier geen cijfers. Probeer het zo nog eens.</Melding>
                : tab === 'prijzen' ? <PrijzenTab voorstellen={g.voorstellen} zonder={g.zonder} klopt={g.klopt} producten={g.producten} onthouden={g.onthouden} />
                : tab === 'leveranciers' ? <LeveranciersTab maanden={g.maanden} uitgaven={g.uitgaven} wijzigingen={g.wijzigingen} />
                : <MargeTab marges={g.marges} />}
        </Werkblad>
    );
}
