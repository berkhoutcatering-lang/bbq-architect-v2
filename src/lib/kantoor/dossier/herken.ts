/**
 * Van wie is deze factuur? Het kantoor zoekt dat eerst zelf uit (vraag Mathijs 23-12-2026).
 *
 * 1. Op KvK, btw-nummer of IBAN: wat bij de leverancier staat, en anders wat er op de eerste
 *    factuur stond die al bij die leverancier hangt.
 * 2. Nog niemand? Is de afzender een bekende drankleverancier, staat diens naam ook op het
 *    papier en lijkt nog geen leverancier in de lijst erop, dan voegt het kantoor hem toe.
 *
 * Aan een bestaande leverancier koppelen gaat nooit op naam. En de nummers bewaren bij de
 * leverancier mag alleen Mathijs: de database weigert dat aan de server.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { DRANKLEVERANCIERS, drankLeverancier } from '../drankketen';
import { keurNummers } from '../leverancier';
import type { Lezing } from './lees';
import { koppel, normBtw, normId, type Identiteit, type Koppeling } from './plek';

export type Kop = Pick<Lezing['kop'], 'kvk' | 'btwNummer' | 'iban'>;
export interface LevRij { id: number; naam: string; kvk: string | null; btw_nummer: string | null; iban: string | null; archived_at: string | null }
export type Eigen = Omit<Identiteit, 'id' | 'naam'>[];
export interface Bekend { alle: LevRij[]; eigen: Eigen; /** Facturen die al bij een leverancier hangen, oudste eerst. */ eerder: { leverancierId: number; kop: Kop }[] }

/** De bekende drankleverancier van deze mail, als zijn naam ook op het papier staat. */
export function naamOpPapier(vanNaam: string | null, vanEmail: string | null, doc: string): string | null {
    const naam = drankLeverancier(vanNaam, vanEmail);
    return naam && DRANKLEVERANCIERS.find((l) => l.naam === naam)!.herken.test(doc) ? naam : null;
}

const alsIdentiteit = (l: LevRij): Identiteit => ({ id: String(l.id), naam: l.naam, kvk: l.kvk, btw: l.btw_nummer, iban: l.iban });

/** Lege vakjes aangevuld met de eerste factuur van die leverancier. Alleen om te herkennen, dit wordt nergens bewaard. */
export function identiteiten(b: Bekend): Identiteit[] {
    return b.alle.filter((l) => !l.archived_at).map((l) => {
        const eerste = b.eerder.find((e) => e.leverancierId === l.id)?.kop;
        const vast = alsIdentiteit(l);
        if (!eerste) return vast;
        const gelezen = { kvk: eerste.kvk, btw: eerste.btwNummer, iban: eerste.iban };
        const fout = keurNummers(gelezen, b.alle.filter((x) => x.id !== l.id).map(alsIdentiteit), b.eigen);
        for (const veld of ['kvk', 'btw', 'iban'] as const) if (!vast[veld] && !fout[veld]) vast[veld] = gelezen[veld];
        return vast;
    });
}

export const zoekLeverancier = (kop: Kop, b: Bekend): Koppeling => koppel(kop, identiteiten(b), b.eigen);

/** Mag het kantoor deze naam zelf aan de lijst toevoegen? Bij twijfel niet: dan blijft het een vraag. */
export function magToevoegen(naam: string | null | undefined, kop: Kop, b: Bekend): naam is string {
    const bekend = DRANKLEVERANCIERS.find((l) => l.naam === naam);
    if (!bekend || !(kop.kvk || kop.btwNummer)) return false;
    /* Ook een gearchiveerde: die heeft Mathijs misschien met reden weggezet. */
    if (b.alle.some((l) => bekend.herken.test(l.naam))) return false;
    return Object.keys(keurNummers({ kvk: kop.kvk, btw: kop.btwNummer, iban: kop.iban }, b.alle.map(alsIdentiteit), b.eigen)).length === 0;
}

/**
 * Lijkt één leverancier in de lijst op de naam op het papier, maar kent het kantoor zijn nummers nog niet? Dan staat hij vast klaar
 * op de vraagkaart. Koppelen doet dit nooit: Mathijs bevestigt, en daarna herkent het kantoor hem op zijn nummers.
 */
export function voorstelLeverancier(naam: string | null | undefined, koppeling: Koppeling | undefined, alle: readonly LevRij[]): number | null {
    const bekend = DRANKLEVERANCIERS.find((l) => l.naam === naam);
    if (!bekend || koppeling?.soort !== 'geen') return null;
    /* Ook een gearchiveerde telt mee als "lijkt erop": bij twee kandidaten kiest het kantoor niet. */
    const lijkt = alle.filter((l) => bekend.herken.test(l.naam));
    return lijkt.length === 1 && !lijkt[0].archived_at && !lijkt[0].kvk && !lijkt[0].btw_nummer && !lijkt[0].iban ? lijkt[0].id : null;
}

/** Stonden er op een eerdere factuur met dezelfde naam andere nummers? Dan is één van de twee misschien niet echt, en zet het kantoor niets klaar. */
export function andereNummers(nu: Nummers, eerder: readonly Nummers[]): boolean {
    const vlak = (n: Nummers) => ({ kvk: normId(n.kvk), btw: normBtw(n.btw), iban: normId(n.iban) });
    const a = vlak(nu);
    return eerder.map(vlak).some((b) => (['kvk', 'btw', 'iban'] as const).some((v) => a[v] && b[v] && a[v] !== b[v]));
}

/** Alleen de naam. null: een andere ronde of Mathijs was net voor. */
export async function voegToe(sb: SupabaseClient, orgId: string, naam: string): Promise<LevRij | null> {
    const { data, error } = await sb.from('leveranciers').insert({ organization_id: orgId, naam, type: 'inkoop' }).select('id, naam, kvk, btw_nummer, iban, archived_at');
    if (error?.code === '23505') return null;
    if (error) throw new Error(`leverancier toevoegen: ${error.message}`);
    return (data as LevRij[])[0];
}

type Nummers = { kvk: string | null; btw: string | null; iban: string | null };
/** Dezelfde nummers bij dezelfde leverancier vraagt het kantoor maar één keer, hoeveel facturen er ook liggen. */
export function eenKeerVragen<T extends { nieuweNummers: Nummers | null }>(rijen: T[], leverancierVan: (r: NoInfer<T>) => number | null): T[] {
    const norm = (n: Nummers) => ({ kvk: normId(n.kvk), btw: normBtw(n.btw), iban: normId(n.iban) });
    const gevraagd = new Map<number, ReturnType<typeof norm>[]>();
    const vol = (n: Nummers) => [n.kvk, n.btw, n.iban].filter(Boolean).length;
    const weg = new Set<T>();
    /* De factuur met de meeste nummers stelt de vraag. */
    for (const r of rijen.filter((x) => x.nieuweNummers).sort((a, b) => vol(b.nieuweNummers!) - vol(a.nieuweNummers!))) {
        const lev = leverancierVan(r);
        if (lev === null) continue;
        const n = norm(r.nieuweNummers!);
        const al = gevraagd.get(lev) ?? [];
        if (al.some((g) => (['kvk', 'btw', 'iban'] as const).every((v) => !n[v] || n[v] === g[v]))) weg.add(r);
        else gevraagd.set(lev, [...al, n]);
    }
    return rijen.map((r) => weg.has(r) ? { ...r, nieuweNummers: null } : r);
}
