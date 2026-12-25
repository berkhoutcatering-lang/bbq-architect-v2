/** Het weekbord: per winkeldag wat eruit gaat, wat je moet maken en wat binnenkomt. Puur. */
import { soortDag } from '@/lib/kantoor/dagsoort';
import type { PlanningDag, PlanningSoort } from '@/lib/planning/planning';
import type { KlusVoorstel } from './week';

export interface BordRegel { id: string; tijd: string; titel: string; detail: string; klaar: boolean; voorstel?: boolean }
export interface BordDag { dag: string; eruit: BordRegel[]; maken: BordRegel[]; binnen: BordRegel[]; verder: BordRegel[] }

const VAK: Record<PlanningSoort, 'eruit' | 'maken' | 'binnen' | 'verder'> = { afhalen: 'eruit', klus: 'eruit', keuken: 'maken', maken: 'maken', levering: 'binnen', bestellen: 'verder', afspraak: 'verder', notitie: 'verder' };

/** `kies`: de dag die hij bij een voorstel gekozen heeft, voordat het bewaard is. */
export function weekbord(dagen: readonly PlanningDag[], voorstellen: readonly KlusVoorstel[], kies: ReadonlyMap<string, string>, vandaag: string): BordDag[] {
    return dagen.filter((d) => d.dag >= vandaag).map((d) => {
        const uit: BordDag = { dag: d.dag, eruit: [], maken: [], binnen: [], verder: [] };
        for (const { soort, ...r } of d.regels) uit[VAK[soort]].push({ id: r.id, tijd: r.tijd, titel: r.titel, detail: r.detail, klaar: r.klaar });
        for (const v of voorstellen) if ((kies.get(v.sleutel) ?? v.dag) === d.dag) uit.maken.push({ id: v.sleutel, tijd: '', titel: v.titel, detail: v.wat, klaar: false, voorstel: true });
        return uit;
    /* Zondag en maandag staan er alleen als er iets op staat. */
    }).filter((d) => soortDag(d.dag) === 'werk' || d.eruit.length + d.maken.length + d.binnen.length + d.verder.length > 0);
}
