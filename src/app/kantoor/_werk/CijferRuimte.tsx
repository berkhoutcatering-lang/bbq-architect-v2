'use client';

/** De kamer Cijfers met de echte gegevens. Alleen lezen. */
import { soortDag } from '@/lib/kantoor/dagsoort';
import type { CijferStand } from '@/lib/kantoor/cijfers/laden';
import { ruimte } from '@/lib/kantoor/ruimtes';
import type { HalTaak } from '@/lib/kantoor/voordeur';
import type { ZichtbaarheidOpties } from '@/lib/navigation';
import RuimteBeeld from '../_voordeur/RuimteBeeld';
import CijferBlad from './CijferBlad';
import { useOphalen } from './useBlad';

export default function CijferRuimte({ taken, mist, opties, vandaag }: { taken: HalTaak[] | null; mist: string[]; opties: ZichtbaarheidOpties; vandaag: string }) {
    const { data, fout } = useOphalen<CijferStand>('/api/kantoor/cijfers');
    /* De btw-regel van de voordeur wijst naar deze kamer; hier staat hij al helemaal uitgeschreven. */
    return (
        <RuimteBeeld ruimte={ruimte('cijfers')!} taken={taken?.filter((t) => !t.id.startsWith('btw-')) ?? null} mist={[...new Set([...mist, ...(data?.mist ?? [])])]} opties={opties} werkdag={soortDag(vandaag) === 'werk'}>
            <CijferBlad cijfers={data} fout={fout} />
        </RuimteBeeld>
    );
}
