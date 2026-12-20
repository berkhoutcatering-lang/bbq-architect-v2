/**
 * Het opdrachtenbord: elke klus van een agent wordt een regel op het bord van
 * zijn kamer (tabel kantoor_opdrachten). Zo ziet het hotel per kamer wat er
 * loopt, wat klaar is en wat vastzit.
 *
 * Het boekhouden mag een ketting nooit breken. Lukt schrijven niet (tabel
 * bestaat nog niet, database even weg), dan gaat het werk gewoon door.
 *
 * Wie niets meegeeft, boekt niets (geenBoek). De geplande taken geven een
 * dbBoek mee; tests hoeven er niets van te weten.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { receptVan } from './register';

export type OpdrachtStatus = 'wacht' | 'bezig' | 'klaar' | 'vast' | 'wacht_op_jou';

export interface NieuweOpdracht {
    orgId: string;
    ketenId?: string | null;
    kamer: string;
    /** Agent-id, 'manager' of het id van de reviewer. */
    wie: string;
    onderwerp?: string | null;
    status?: OpdrachtStatus;
    modus?: 'schaduw' | 'echt';
}

export interface Afloop {
    kostenCents?: number;
    uitkomst?: Record<string, unknown>;
    fout?: string | null;
}

export interface Opdracht {
    klaar(a?: Afloop): Promise<void>;
    vast(fout: string, a?: Afloop): Promise<void>;
    wachtOpJou(reden: string, a?: Afloop): Promise<void>;
}

export interface Boek {
    open(o: NieuweOpdracht): Promise<Opdracht>;
}

const niets: Opdracht = { klaar: async () => {}, vast: async () => {}, wachtOpJou: async () => {} };

/** Boekt niets. De standaard, zodat bestaande code en tests niets merken. */
export const geenBoek: Boek = { open: async () => niets };

/** Kort houden: het bord is geen logboek van alles. */
function kort(s: string | null | undefined, max = 300): string | null {
    if (!s) return null;
    return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Boekt in kantoor_opdrachten. Valt stil terug op niets als de tabel er (nog) niet is. */
export function dbBoek(sb: SupabaseClient): Boek {
    let uit = false;
    return {
        async open(o) {
            if (uit) return niets;
            const nu = new Date().toISOString();
            try {
                const { data, error } = await sb.from('kantoor_opdrachten').insert({
                    organization_id: o.orgId,
                    keten_id: o.ketenId ?? null,
                    kamer: o.kamer,
                    wie: o.wie,
                    onderwerp: kort(o.onderwerp, 140),
                    status: o.status ?? 'bezig',
                    modus: o.modus ?? 'schaduw',
                    gestart_at: (o.status ?? 'bezig') === 'bezig' ? nu : null,
                }).select('id').single();
                if (error || !data) {
                    if (error && /kantoor_opdrachten|does not exist|schema cache/i.test(error.message)) uit = true;
                    return niets;
                }
                const id = (data as { id: string }).id;
                const zet = async (status: OpdrachtStatus, a: Afloop = {}) => {
                    try {
                        await sb.from('kantoor_opdrachten').update({
                            status,
                            kosten_cents: a.kostenCents ?? 0,
                            uitkomst: a.uitkomst ?? {},
                            fout: kort(a.fout ?? null),
                            klaar_at: status === 'klaar' || status === 'vast' ? new Date().toISOString() : null,
                            updated_at: new Date().toISOString(),
                        }).eq('id', id);
                    } catch { /* het bord mag nooit iets breken */ }
                };
                return {
                    klaar: (a) => zet('klaar', a),
                    vast: (fout, a) => zet('vast', { ...a, fout }),
                    wachtOpJou: (reden, a) => zet('wacht_op_jou', { ...a, fout: reden }),
                };
            } catch {
                return niets;
            }
        },
    };
}

/**
 * Voert één klus uit en zet hem op het bord: bezig → klaar, of vast met de
 * fout. De fout gaat daarna gewoon door naar de aanroeper.
 */
export async function metKlus<T>(boek: Boek, o: NieuweOpdracht, doe: () => Promise<T>, afloop?: (t: T) => Afloop): Promise<T> {
    const op = await boek.open({ ...o, status: 'bezig' });
    try {
        const t = await doe();
        await op.klaar(afloop ? afloop(t) : {});
        return t;
    } catch (e) {
        await op.vast(e instanceof Error ? e.message : String(e));
        throw e;
    }
}

/**
 * De Verdeler (software): knipt een nieuwe ketting op in werkbonnen, één per
 * kamer uit het recept. De eerste kamer is meteen bezig; de rest wacht. De
 * kamers die "los" meelopen (de Ontvangst) wachten op jou: die starten pas als
 * jij gaat uitpakken.
 */
export async function verdeel(boek: Boek, k: { orgId: string; ketenId: string; soort: string; onderwerp: string; modus?: 'schaduw' | 'echt' }): Promise<number> {
    const recept = receptVan(k.soort);
    if (!recept) return 0;
    const kamers = recept.kamers.filter((s) => s !== 'secretariaat');
    let n = 0;
    for (const [i, kamer] of kamers.entries()) {
        await boek.open({ orgId: k.orgId, ketenId: k.ketenId, kamer, wie: 'manager', onderwerp: k.onderwerp, status: i === 0 ? 'bezig' : 'wacht', modus: k.modus });
        n++;
    }
    for (const kamer of recept.los ?? []) {
        await boek.open({ orgId: k.orgId, ketenId: k.ketenId, kamer, wie: 'manager', onderwerp: k.onderwerp, status: 'wacht_op_jou', modus: k.modus });
        n++;
    }
    return n;
}
