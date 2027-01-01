'use client';

import { soortDag } from '@/lib/kantoor/dagsoort';
import type { HotelStand } from '@/lib/kantoor/hotel/stand';
import { isBladkamer } from '@/lib/kantoor/kamerblad/blokken';
import { ruimte, type RuimteId } from '@/lib/kantoor/ruimtes';
import { halTaken } from '@/lib/kantoor/voordeur';
import { useVandaag } from '@/lib/today/useVandaag';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';
import { useOnderdelen } from '@/lib/useOnderdelen';
import RuimteBeeld from '../../_voordeur/RuimteBeeld';
import { useHal } from '../../_voordeur/useHal';
import BestelRuimte from '../../_werk/BestelRuimte';
import Boekenplank from '../../_werk/Boekenplank';
import CijferRuimte from '../../_werk/CijferRuimte';
import KamerBlad from '../../_werk/KamerBlad';
import { BladRuimte, PlanningRuimte } from '../../_werk/KamerRuimte';
import KlantRuimte from '../../_werk/KlantRuimte';

/** De lijsten die bij jou horen en geen eigen kamer hebben. */
const JOUW_LIJSTEN = [{
    kop: 'Jouw lijsten',
    rijen: [
        { id: 'lijstje', titel: 'Mijn lijstje', sub: 'Hooguit drie keuzes per dag', href: '/kantoor/vandaag' },
        { id: 'besluiten', titel: 'Besluiten', sub: 'Facturen en vragen waar jij over gaat', href: '/kantoor/besluiten' },
        { id: 'randzaken', titel: 'Randzaken', sub: 'Wat tot zondag kan wachten', href: '/kantoor/randzaken' },
    ],
}];

export default function RuimteLive({ id }: { id: RuimteId }) {
    const { opties } = useOnderdelen();
    const { nu, rand, mist, klokNu, kamers } = useHal(useVandaag());
    const vandaag = amsterdamDag(klokNu);
    const deel = { taken: nu && rand ? [...nu, ...rand].filter((t) => t.ruimte === id) : null, kamers, mist, opties, vandaag };
    if (id === 'bestellen') return <BestelRuimte {...deel} />;
    if (id === 'cijfers') return <CijferRuimte {...deel} />;
    if (id === 'klant') return <KlantRuimte {...deel} />;
    if (id === 'planning') return <PlanningRuimte {...deel} />;
    if (isBladkamer(id)) return <BladRuimte id={id} {...deel} />;
    return <RuimteBeeld ruimte={ruimte(id)!} {...deel} werkdag={soortDag(vandaag) === 'werk'}>{id === 'bibliotheek' ? <Boekenplank /> : id === 'penthouse' ? <KamerBlad blokken={JOUW_LIJSTEN} /> : null}</RuimteBeeld>;
}

/** De kamer met verzonnen gegevens: het werkblad blijft weg, want dat leest de echte. */
export function RuimteVoorbeeld({ id, stand }: { id: RuimteId; stand: HotelStand }) {
    const { opties } = useOnderdelen();
    const { nu, rand } = halTaken(stand.taken, []);
    return <RuimteBeeld ruimte={ruimte(id)!} taken={[...nu, ...rand].filter((t) => t.ruimte === id)} kamers={stand.kamers} mist={[]} opties={opties} werkdag={soortDag(amsterdamDag(new Date(stand.bijgewerkt))) === 'werk'} voorbeeld />;
}
