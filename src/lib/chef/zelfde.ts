/** Velden die bij een tweede poging anders mogen zijn: hoe lang het invullen duurde zegt niets over de waarde. */
const TELT_NIET = new Set(['invoer_seconden']);
const leeg = (v: unknown) => v === null || v === undefined;

/** Is dit dezelfde inhoud? De volgorde van velden maakt niet uit: de database bewaart die anders. */
function gelijk(a: unknown, b: unknown): boolean {
    if (leeg(a) || leeg(b)) return leeg(a) && leeg(b);
    if (typeof a === 'object' && typeof b === 'object') {
        const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
        return Array.isArray(a) === Array.isArray(b) && [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => gelijk(x[k], y[k]));
    }
    return typeof a === 'number' ? Number(b) === a : String(a) === String(b);
}
/** Vergelijkt alleen wat er verstuurd is met wat er al stond. */
export const zelfde = (nieuw: Record<string, unknown>, bestaand: Record<string, unknown>) => Object.entries(nieuw).every(([k, v]) =>
    TELT_NIET.has(k) || (k.endsWith('_at') && !leeg(v) && !leeg(bestaand[k]) ? new Date(String(v)).getTime() === new Date(String(bestaand[k])).getTime() : gelijk(v, bestaand[k])));
