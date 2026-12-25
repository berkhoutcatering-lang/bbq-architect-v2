'use client';

import { soortDag } from '@/lib/kantoor/dagsoort';
import { ruimte, type RuimteId } from '@/lib/kantoor/ruimtes';
import { useVandaag } from '@/lib/today/useVandaag';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';
import { useOnderdelen } from '@/lib/useOnderdelen';
import RuimteBeeld from '../../_voordeur/RuimteBeeld';
import { useHal } from '../../_voordeur/useHal';
import BestelRuimte from '../../_werk/BestelRuimte';
import CijferRuimte from '../../_werk/CijferRuimte';
import { BladRuimte, PlanningRuimte } from '../../_werk/KamerRuimte';
import KlantRuimte from '../../_werk/KlantRuimte';
import { isBladkamer } from '@/lib/kantoor/kamerblad/blokken';

export default function RuimteLive({ id }: { id: RuimteId }) {
    const { opties } = useOnderdelen();
    const { nu, rand, mist, klokNu } = useHal(useVandaag(), null);
    const taken = nu && rand ? [...nu, ...rand].filter((t) => t.ruimte === id) : null;
    const vandaag = amsterdamDag(klokNu);
    if (id === 'bestellen') return <BestelRuimte taken={taken} mist={mist} opties={opties} vandaag={vandaag} />;
    if (id === 'cijfers') return <CijferRuimte taken={taken} mist={mist} opties={opties} vandaag={vandaag} />;
    if (id === 'klant') return <KlantRuimte taken={taken} mist={mist} opties={opties} vandaag={vandaag} />;
    if (id === 'planning') return <PlanningRuimte taken={taken} mist={mist} opties={opties} vandaag={vandaag} />;
    if (isBladkamer(id)) return <BladRuimte id={id} taken={taken} mist={mist} opties={opties} vandaag={vandaag} />;
    return <RuimteBeeld ruimte={ruimte(id)!} taken={taken} mist={mist} opties={opties} werkdag={soortDag(vandaag) === 'werk'} />;
}
