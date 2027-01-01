'use client';

/** De kamers zonder eigen werkblad, met de echte gegevens. Alleen lezen. */
import { soortDag } from '@/lib/kantoor/dagsoort';
import { planningBlokken, type Bladkamer, type Blok } from '@/lib/kantoor/kamerblad/blokken';
import type { KamerStand } from '@/lib/kantoor/hotel/stand';
import { ruimte } from '@/lib/kantoor/ruimtes';
import type { HalTaak } from '@/lib/kantoor/voordeur';
import type { ZichtbaarheidOpties } from '@/lib/navigation';
import { bouwPlanning } from '@/lib/planning/planning';
import { usePlanning } from '@/lib/planning/usePlanning';
import { plusDagen } from '@/lib/today/vandaagBlokken';
import RuimteBeeld from '../_voordeur/RuimteBeeld';
import KamerBlad from './KamerBlad';
import { ALLEEN_EIGENAAR, useOphalen } from './useBlad';

export interface KamerProps { taken: HalTaak[] | null; /** De stand van de teams; null = nog niet bekend. */ kamers: KamerStand[] | null; mist: string[]; opties: ZichtbaarheidOpties; vandaag: string }

export function BladRuimte({ id, taken, kamers, mist, opties, vandaag }: KamerProps & { id: Bladkamer }) {
    const { data, fout, geenToegang } = useOphalen<{ blokken: Blok[] }>(`/api/kantoor/ruimte/${id}`);
    return <RuimteBeeld ruimte={ruimte(id)!} taken={taken} kamers={kamers} mist={mist} opties={opties} werkdag={soortDag(vandaag) === 'werk'}>{geenToegang ? <p role="status">{ALLEEN_EIGENAAR}</p> : <KamerBlad blokken={data?.blokken ?? null} fout={fout} />}</RuimteBeeld>;
}

/** Vandaag en de twee dagen erna; de rest staat in de planning zelf. */
export function PlanningRuimte({ taken, kamers, mist, opties, vandaag }: KamerProps) {
    const b = { van: vandaag, tot: plusDagen(vandaag, 2) };
    const plan = usePlanning(b);
    return (
        <RuimteBeeld ruimte={ruimte('planning')!} taken={taken} kamers={kamers} mist={[...new Set([...mist, ...(plan?.mist ?? [])])]} opties={opties} werkdag={soortDag(vandaag) === 'werk'}>
            <KamerBlad blokken={plan ? planningBlokken(bouwPlanning(plan.rijen, b, true), vandaag) : null} />
        </RuimteBeeld>
    );
}
