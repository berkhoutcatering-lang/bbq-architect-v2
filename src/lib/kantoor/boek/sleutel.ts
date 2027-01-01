/**
 * Eenmaligheidssleutel (boek: overdracht.eenmaligheid).
 *
 * organisatie + gebeurtenis + object + taakcode + versie. Een nieuwe poging
 * houdt dezelfde sleutel. Een nieuwe deelontvangst is een nieuwe gebeurtenis
 * en krijgt dus een eigen sleutel.
 */
import { TAAKCODE } from './typen';

export interface SleutelDelen {
    orgId: string;
    gebeurtenisId: string;
    objectId: string;
    taakCode: string;
    versie: number;
}

export function taakSleutel(d: SleutelDelen): string {
    for (const [k, v] of Object.entries({ orgId: d.orgId, gebeurtenisId: d.gebeurtenisId, objectId: d.objectId })) {
        if (!v || v.includes('|')) throw new Error(`Sleutel: ${k} ontbreekt of bevat "|"`);
    }
    if (!TAAKCODE.test(d.taakCode)) throw new Error(`Sleutel: onbekende taakcode "${d.taakCode}"`);
    if (!Number.isInteger(d.versie) || d.versie < 1) throw new Error('Sleutel: versie moet een heel getal vanaf 1 zijn');
    return [d.orgId, d.gebeurtenisId, d.objectId, d.taakCode, `v${d.versie}`].join('|');
}

/**
 * Taakregister in geheugen: zelfde sleutel geeft het bestaande resultaat terug,
 * nooit een tweede uitvoering. De database-versie volgt na akkoord op de migratie.
 */
export class Taakregister<T> {
    private readonly klaar = new Map<string, T>();
    private readonly pogingen = new Map<string, number>();

    async eenmaal(sleutel: string, doe: () => Promise<T>): Promise<{ resultaat: T; nieuw: boolean; poging: number }> {
        const bestaand = this.klaar.get(sleutel);
        const poging = (this.pogingen.get(sleutel) ?? 0) + 1;
        this.pogingen.set(sleutel, poging);
        if (bestaand !== undefined) return { resultaat: bestaand, nieuw: false, poging };
        const resultaat = await doe();
        this.klaar.set(sleutel, resultaat);
        return { resultaat, nieuw: true, poging };
    }

    get aantal(): number {
        return this.klaar.size;
    }
}
