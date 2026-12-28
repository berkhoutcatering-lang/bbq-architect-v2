/**
 * Wat er vlak voor een open ingave gebeurde (stap K1). Zuiver: krijgt meetregels, geeft tellingen.
 * Laden doet ./ingetiktLaden.ts.
 *
 * Regels
 *  - Elke open ingave valt in precies een groep: de eerste die past, van zeker naar vaag. Zo tellen de
 *    groepen op tot het totaal.
 *  - Dat iets vlak ervoor gebeurde, bewijst niet dat het de oorzaak was.
 *  - Een code of zoekwoord telt per keer dat het misging, ook als er geen open ingave op volgde.
 */
import { Meetregel } from './contractMeten';

export type ErvoorGroep = 'scan' | 'zoek_leeg' | 'zoek_wel' | 'verbinding' | 'niets';

export const GROEP_TEKST: Record<ErvoorGroep, string> = {
    scan: 'Een scan lukte niet',
    zoek_leeg: 'Gezocht, niets gevonden',
    zoek_wel: 'Gezocht, wel iets gevonden maar niet gekozen',
    verbinding: 'De verbinding was weg',
    niets: 'Niets: meteen een bedrag ingetikt',
};
const VOLGORDE: ErvoorGroep[] = ['scan', 'zoek_leeg', 'zoek_wel', 'verbinding', 'niets'];

const SCAN_MIS = new Set(['tegengehouden', 'onbekend', 'niets', 'venster_open', 'afgebroken']);

export interface Teller { wat: string; keer: number; laatst: string }

export interface ErvoorCijfers {
    open_ingaves: number;
    groepen: { groep: ErvoorGroep; keer: number }[];
    /** Codes die de kassa niet kent, vaakst eerst. */
    codes: Teller[];
    /** Zoekwoorden zonder treffer, vaakst eerst. */
    woorden: Teller[];
    /** Halve scans en scans waar de kassa niets op deed. */
    stille_scans: number;
    scans: number;
}

function top(m: Map<string, Teller>): Teller[] {
    return [...m.values()].sort((a, b) => b.keer - a.keer || b.laatst.localeCompare(a.laatst));
}
function tel(m: Map<string, Teller>, wat: string, moment: string): void {
    const t = m.get(wat);
    if (!t) m.set(wat, { wat, keer: 1, laatst: moment });
    else { t.keer++; if (moment > t.laatst) t.laatst = moment; }
}

export function telErvoor(rijen: unknown[]): ErvoorCijfers {
    const per: Record<ErvoorGroep, number> = { scan: 0, zoek_leeg: 0, zoek_wel: 0, verbinding: 0, niets: 0 };
    const codes = new Map<string, Teller>();
    const woorden = new Map<string, Teller>();
    let open = 0, stil = 0, scans = 0;
    for (const rij of rijen) {
        /* Een regel van een andere versie die niet past, telt niet mee; hij breekt het scherm niet. */
        const p = Meetregel.safeParse(rij);
        if (!p.success) continue;
        const r = p.data;
        const moment = new Date(r.moment).toISOString();
        if (r.soort === 'scan') {
            scans++;
            if (r.gegevens.uitslag === 'onbekend' && r.gegevens.code) tel(codes, r.gegevens.code, moment);
            if (r.gegevens.uitslag === 'niets' || r.gegevens.uitslag === 'afgebroken') stil++;
        } else if (r.soort === 'zoek') {
            if (r.gegevens.treffers === 0 && r.gegevens.woord) tel(woorden, r.gegevens.woord, moment);
        } else if (r.soort === 'open_ingave') {
            open++;
            const e = r.gegevens.ervoor;
            per[
                e.some((x) => x.soort === 'scan' && SCAN_MIS.has(x.uitslag)) ? 'scan'
                    : e.some((x) => x.soort === 'zoek' && x.uitslag === 'geen_treffer') ? 'zoek_leeg'
                        : e.some((x) => x.soort === 'zoek' && x.uitslag === 'niet_gekozen') ? 'zoek_wel'
                            : !r.online || e.some((x) => x.soort === 'verbinding' && x.uitslag === 'weg') ? 'verbinding' : 'niets'
            ]++;
        }
    }
    return { open_ingaves: open, groepen: VOLGORDE.map((groep) => ({ groep, keer: per[groep] })), codes: top(codes), woorden: top(woorden), stille_scans: stil, scans };
}
