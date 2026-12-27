/**
 * Welke werkbonnen nu nog gelden. Zuiver, en alleen voor het tonen: in
 * kantoor_opdrachten verandert niets.
 *
 * Het bord schrijft er alleen regels bij en sluit een oude bon nooit zelf.
 * Daarom rekenen we hier uit wat nog waar is:
 *  1. van dezelfde klus (kamer, wie, ketting) telt alleen de nieuwste bon;
 *  2. keurde de reviewer die ketting in die kamer, dan is de bon van de manager af;
 *  3. "bezig" van langer dan een dag geleden loopt niet meer.
 */
import { kamerVan } from './register';
import type { OpdrachtRij } from './stand';

const DAG_MS = 24 * 3_600_000;
/** Het kantoor werkt in dagrondes: wat langer dan een dag geleden stukging, gebeurt nu niet meer. */
export const isOud = (sinds: string | null, nu: Date): boolean => sinds !== null && nu.getTime() - Date.parse(sinds) > DAG_MS;

const moment = (o: OpdrachtRij) => o.updated_at ?? o.created_at;
const af = (o: OpdrachtRij) => o.status === 'klaar' || o.status === 'vast';
const sleutel = (kamer: string, wie: string, o: OpdrachtRij) => [kamer, wie, o.keten_id ?? `los:${o.onderwerp ?? ''}`].join('|');

export function geldendeBonnen(ops: readonly OpdrachtRij[], nu: Date): OpdrachtRij[] {
    const nieuwste = new Map<string, OpdrachtRij>();
    for (const o of ops) {
        const s = sleutel(o.kamer, o.wie, o);
        const al = nieuwste.get(s);
        if (!al || moment(o) > moment(al)) nieuwste.set(s, o);
    }
    return [...nieuwste.values()].map((o) => {
        if (af(o)) return o;
        const keur = o.wie === 'manager' && o.keten_id ? nieuwste.get(sleutel(o.kamer, kamerVan(o.kamer)?.reviewer.id ?? '', o)) : undefined;
        if (keur && af(keur) && keur.created_at >= o.created_at) return { ...o, status: keur.status, fout: keur.fout, updated_at: moment(keur) };
        return o.status === 'bezig' && isOud(moment(o), nu) ? { ...o, status: 'vast', fout: 'Niet afgemeld' } : o;
    });
}
