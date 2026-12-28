/** Het weekbord: per winkeldag wat eruit gaat, wat je moet maken en wat binnenkomt. Puur. */
import { soortDag } from '@/lib/kantoor/dagsoort';
import { minutenZin } from '@/lib/keukenplanner/duur';
import type { PlanningDag, PlanningSoort } from '@/lib/planning/planning';
import { stapSleutel, type KlusVoorstel } from './week';

/** `duur` leeg = die tijd staat nergens. */
export interface BordTaak { id: string; tekst: string; duur: string | null; klaar: boolean }
export interface BordRegel { id: string; tijd: string; titel: string; detail: string; klaar: boolean; voorstel?: boolean; /** Waar je het afvinkt, als dat niet hier is. */ href?: string; taken?: BordTaak[] }
export interface BordDag { dag: string; eruit: BordRegel[]; maken: BordRegel[]; binnen: BordRegel[]; verder: BordRegel[] }

const VAK: Record<PlanningSoort, 'eruit' | 'maken' | 'binnen' | 'verder'> = { afhalen: 'eruit', uitmail: 'eruit', klus: 'eruit', keuken: 'maken', voorbereiding: 'maken', maken: 'maken', levering: 'binnen', bestellen: 'verder', afspraak: 'verder', notitie: 'verder' };
export const duur = (minuten: number | null) => (minuten ? minutenZin(minuten) : null);

/** Op welke dag een klus of een kleine taak staat: wat hij koos, anders de dag van de klus, anders het voorstel. */
export const gekozenDag = (v: KlusVoorstel, kies: ReadonlyMap<string, string>, nr?: number) => (nr ? kies.get(stapSleutel(v.sleutel, nr)) : undefined) ?? kies.get(v.sleutel) ?? v.dag;

/** `kies`: de dag die hij bij een voorstel of een kleine taak gekozen heeft, voordat het bewaard is. */
export function weekbord(dagen: readonly PlanningDag[], voorstellen: readonly KlusVoorstel[], kies: ReadonlyMap<string, string>, vandaag: string): BordDag[] {
    return dagen.filter((d) => d.dag >= vandaag).map((d) => {
        const uit: BordDag = { dag: d.dag, eruit: [], maken: [], binnen: [], verder: [] };
        for (const { soort, ...r } of d.regels) {
            uit[VAK[soort]].push({
                id: r.id, tijd: r.tijd, titel: r.titel, detail: r.detail, klaar: r.klaar,
                ...(soort === 'voorbereiding' ? { href: r.href ?? undefined, taken: r.taken?.map((t) => ({ id: String(t.id), tekst: t.tekst, duur: duur(t.minuten), klaar: t.klaar })) } : {}),
            });
        }
        for (const v of voorstellen) {
            const nieuw = { id: v.sleutel, tijd: '', titel: v.titel, detail: v.wat, klaar: false, voorstel: true };
            if (!v.stappen) { if (gekozenDag(v, kies) === d.dag) uit.maken.push(nieuw); continue; }
            const hier = v.stappen.filter((x) => gekozenDag(v, kies, x.nr) === d.dag);
            if (hier.length) uit.maken.push({ ...nieuw, taken: hier.map((x) => ({ id: stapSleutel(v.sleutel, x.nr), tekst: x.tekst, duur: duur(x.minuten), klaar: false })) });
        }
        return uit;
    /* Zondag en maandag staan er alleen als er iets op staat. */
    }).filter((d) => soortDag(d.dag) === 'werk' || d.eruit.length + d.maken.length + d.binnen.length + d.verder.length > 0);
}
