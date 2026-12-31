'use client';

/** De kamer Cijfers met de echte gegevens. Alleen lezen. */
import { soortDag } from '@/lib/kantoor/dagsoort';
import type { CijferStand } from '@/lib/kantoor/cijfers/laden';
import { ruimte } from '@/lib/kantoor/ruimtes';
import RuimteBeeld from '../_voordeur/RuimteBeeld';
import CijferBlad from './CijferBlad';
import type { KamerProps } from './KamerRuimte';
import { ALLEEN_EIGENAAR, useOphalen } from './useBlad';

export default function CijferRuimte({ taken, kamers, mist, opties, vandaag }: KamerProps) {
    const { data, fout, geenToegang } = useOphalen<CijferStand>('/api/kantoor/cijfers');
    return (
        <RuimteBeeld ruimte={ruimte('cijfers')!} taken={taken} kamers={kamers} mist={[...new Set([...mist, ...(data?.mist ?? [])])]} opties={opties} werkdag={soortDag(vandaag) === 'werk'}>
            {geenToegang ? <p role="status">{ALLEEN_EIGENAAR}</p> : <CijferBlad cijfers={data} fout={fout} />}
        </RuimteBeeld>
    );
}
