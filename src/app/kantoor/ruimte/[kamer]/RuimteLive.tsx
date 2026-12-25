'use client';

import { soortDag } from '@/lib/kantoor/dagsoort';
import { ruimte, type RuimteId } from '@/lib/kantoor/ruimtes';
import { useVandaag } from '@/lib/today/useVandaag';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';
import { useOnderdelen } from '@/lib/useOnderdelen';
import RuimteBeeld from '../../_voordeur/RuimteBeeld';
import { useHal } from '../../_voordeur/useHal';

export default function RuimteLive({ id }: { id: RuimteId }) {
    const { opties } = useOnderdelen();
    const { nu, rand, mist, klokNu } = useHal(useVandaag(), null);
    const taken = nu && rand ? [...nu, ...rand].filter((t) => t.ruimte === id) : null;
    return <RuimteBeeld ruimte={ruimte(id)!} taken={taken} mist={mist} opties={opties} werkdag={soortDag(amsterdamDag(klokNu)) === 'werk'} />;
}
