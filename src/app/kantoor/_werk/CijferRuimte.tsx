'use client';

/** De kamer Cijfers met de echte gegevens. Alleen lezen. */
import { soortDag } from '@/lib/kantoor/dagsoort';
import type { CijferStand } from '@/lib/kantoor/cijfers/laden';
import { ruimte } from '@/lib/kantoor/ruimtes';
import RuimteBeeld from '../_voordeur/RuimteBeeld';
import CijferBlad from './CijferBlad';
import type { KamerProps } from './KamerRuimte';
import { useOphalen } from './useBlad';

export default function CijferRuimte({ taken, kamers, mist, opties, vandaag }: KamerProps) {
    const { data, fout } = useOphalen<CijferStand>('/api/kantoor/cijfers');
    return (
        <RuimteBeeld ruimte={ruimte('cijfers')!} taken={taken} kamers={kamers} mist={[...new Set([...mist, ...(data?.mist ?? [])])]} opties={opties} werkdag={soortDag(vandaag) === 'werk'}>
            <CijferBlad cijfers={data} fout={fout} />
        </RuimteBeeld>
    );
}
