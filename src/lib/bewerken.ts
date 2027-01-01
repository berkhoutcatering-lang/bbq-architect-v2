/**
 * Veilig bijwerken: een formulier bewaart alleen wat jij veranderde.
 *
 * Een formulier werd als geheel weggeschreven. Stond het open op oudere gegevens (de bewaarde stand, een
 * tweede tabblad, een ander toestel), dan zette Opslaan ook alles terug wat intussen was gewijzigd: een
 * betaalde factuur werd weer "verzonden" (nagespeeld 31 december 2026). Nu:
 *   - gaan alleen de velden mee die verschillen van de rij waarmee het formulier openging (`basis`);
 *   - is zo'n veld intussen ook ergens anders gewijzigd, dan wordt er niets opgeslagen en hoor je dat.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

type Rij = Record<string, unknown>;

const leeg = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0) || v === '[]';

/** Sleutels op volgorde: de database geeft een object soms anders gesorteerd terug dan het formulier. */
function vast(v: unknown): unknown {
    /* Oude rijen bewaren een lijst soms als tekst. */
    if (typeof v === 'string' && /^\s*[[{]/.test(v)) { try { return vast(JSON.parse(v)); } catch { return v; } }
    if (Array.isArray(v)) return v.map(vast);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as Rij).filter(([, x]) => x !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, vast(x)]));
    return v;
}

/** Hetzelfde voor een mens: leeg is leeg, en "12" uit een invoerveld is 12. */
export function gelijk(a: unknown, b: unknown): boolean {
    if (leeg(a) || leeg(b)) return leeg(a) && leeg(b);
    if (typeof a === 'number' && typeof b === 'string') return b.trim() !== '' && Number(b) === a;
    if (typeof a === 'string' && typeof b === 'number') return gelijk(b, a);
    return JSON.stringify(vast(a)) === JSON.stringify(vast(b));
}

export function gewijzigdeVelden(nieuw: Rij, basis: Rij): string[] {
    return Object.keys(nieuw).filter((k) => nieuw[k] !== undefined && !gelijk(nieuw[k], basis[k]));
}

/** Velden die jij wijzigde en die intussen ook ergens anders zijn gewijzigd (naar iets anders dan jij wilt). */
export function botsing(nieuw: Rij, basis: Rij, huidig: Rij, velden: readonly string[]): string[] {
    return velden.filter((k) => !gelijk(huidig[k], basis[k]) && !gelijk(huidig[k], nieuw[k]));
}

export type Bijgewerkt = { ok: true; velden: string[]; huidig: Rij } | { ok: false; error: string };

export const BOTSING_ZIN = 'Dit is intussen ergens anders gewijzigd. Er is niets opgeslagen: sluit het en open het opnieuw.';

/**
 * Schrijft alleen de gewijzigde velden. `bewaak`: velden die niet veranderd mogen zijn zodra je íets wijzigt
 * (de regels van een factuur die intussen betaald is, pas je niet meer aan).
 */
export async function veiligBijwerken(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    sb: SupabaseClient<any, any, any>, tabel: string, id: number | string, nieuw: Rij, basis: Rij, bewaak: readonly string[] = [],
): Promise<Bijgewerkt> {
    const velden = gewijzigdeVelden(nieuw, basis);
    const { data, error } = await sb.from(tabel).select('*').eq('id', id).maybeSingle();
    if (error) return { ok: false, error: error.message };
    if (!data) return { ok: false, error: 'Dit bestaat niet meer.' };
    const huidig = data as Rij;
    if (velden.length === 0) return { ok: true, velden, huidig };
    if (botsing(nieuw, basis, huidig, velden).length > 0 || bewaak.some((k) => !gelijk(huidig[k], basis[k]))) return { ok: false, error: BOTSING_ZIN };
    const { data: na, error: fout } = await sb.from(tabel).update(Object.fromEntries(velden.map((k) => [k, nieuw[k]]))).eq('id', id).select('*').single();
    if (fout) return { ok: false, error: fout.message };
    return { ok: true, velden, huidig: na as Rij };
}
