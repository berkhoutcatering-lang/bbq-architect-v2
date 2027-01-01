/**
 * Logboeklezer: per geplande taak één bolletje — groen, oranje of rood.
 *
 *   groen   de laatste run lukte en hij liep op tijd
 *   oranje  één geplande run gemist, nog geen logregel sinds het logboek begon,
 *           of wel gelopen maar zonder resultaat (geen adres, 0 verwerkt)
 *   rood    de laatste run mislukte, twee of meer runs gemist,
 *           of nog nooit gelopen terwijl het logboek al een dag draait
 *
 * Zuiver: krijgt de taken, de runs en de klok; geen database. Software, geen AI.
 */
import { runsTussen } from './rooster';
import type { GeplandeTaak } from './taken';

export type Kleur = 'groen' | 'oranje' | 'rood';

export interface Run { taak: string; gestart: string; gelukt: boolean; melding: string | null }

export interface Bolletje {
    taak: string;
    wat: string;
    kleur: Kleur;
    /** Eén zin waarom. */
    reden: string;
    laatsteRun: string | null;
    laatsteGelukt: string | null;
    /** De laatste mislukte melding, als die er is. */
    fout: string | null;
}

/** Zo laat mag een taak zijn voordat hij als gemist telt (Vercel start soms een paar minuten later). */
export const SPEELRUIMTE_MS = 20 * 60_000;
/** Zo lang moet het logboek al draaien voordat "nooit gelopen" rood is. */
export const INLOOP_MS = 26 * 60 * 60_000;

const tijd = (iso: string) => new Date(iso).getTime();

export function bolletje(t: GeplandeTaak, runs: Run[], nu: Date, logboekSinds: Date | null): Bolletje {
    const eigen = runs.filter((r) => r.taak === t.taak).sort((a, b) => tijd(b.gestart) - tijd(a.gestart));
    const laatste = eigen[0] ?? null;
    const laatsteGelukt = eigen.find((r) => r.gelukt) ?? null;
    const basis = { taak: t.taak, wat: t.wat, laatsteRun: laatste?.gestart ?? null, laatsteGelukt: laatsteGelukt?.gestart ?? null };

    /* Wat had er moeten lopen sinds de laatste run (of sinds het logboek begon), met speelruimte? */
    const peil = new Date(nu.getTime() - SPEELRUIMTE_MS);
    const vanaf = laatste ? new Date(tijd(laatste.gestart)) : logboekSinds;
    const gemist = !t.opAanroep && vanaf && peil > vanaf ? runsTussen(t.rooster, vanaf, peil, 3).length : 0;

    if (!laatste) {
        const lang = logboekSinds && nu.getTime() - logboekSinds.getTime() > INLOOP_MS;
        if (lang && gemist > 0) return { ...basis, kleur: 'rood', reden: 'Nog nooit gelopen sinds het logboek begon.', fout: null };
        return { ...basis, kleur: 'oranje', reden: 'Nog geen logregel.', fout: null };
    }
    if (!laatste.gelukt) {
        return { ...basis, kleur: 'rood', reden: 'De laatste run mislukte.', fout: laatste.melding };
    }
    if (gemist >= 2) return { ...basis, kleur: 'rood', reden: `${gemist === 3 ? '3 of meer' : gemist} geplande runs gemist.`, fout: null };
    if (gemist === 1) return { ...basis, kleur: 'oranje', reden: 'Eén geplande run gemist.', fout: null };
    if (laatste.melding) return { ...basis, kleur: 'oranje', reden: laatste.melding, fout: null };
    return { ...basis, kleur: 'groen', reden: t.opAanroep ? 'Laatste aanroep gelukt. Geen vast rooster.' : 'Laatste run gelukt, op tijd.', fout: null };
}

const VOLGORDE: Record<Kleur, number> = { rood: 0, oranje: 1, groen: 2 };

/** Alle bolletjes, rood bovenaan. Taken uit pg_cron die daar (nog) niet bestaan, vallen weg. */
export function bolletjes(o: { taken: GeplandeTaak[]; runs: Run[]; nu: Date; logboekSinds: Date | null; pgCronJobs?: Set<string> }): Bolletje[] {
    const bekend = new Set(o.taken.map((t) => t.taak));
    /* Een taak die wel logt maar (nog) niet in dit rooster staat, bijvoorbeeld van
       een andere branch: alleen op de laatste run beoordelen. */
    const onbekend = [...new Set(o.runs.map((r) => r.taak))].filter((t) => !bekend.has(t)).map((taak): Bolletje => {
        const laatste = o.runs.filter((r) => r.taak === taak).sort((a, b) => tijd(b.gestart) - tijd(a.gestart))[0];
        const gelukt = o.runs.filter((r) => r.taak === taak && r.gelukt).sort((a, b) => tijd(b.gestart) - tijd(a.gestart))[0];
        return {
            taak, wat: taak, kleur: laatste.gelukt ? 'groen' : 'rood',
            reden: laatste.gelukt ? 'Laatste run gelukt (rooster onbekend in deze versie).' : 'De laatste run mislukte.',
            laatsteRun: laatste.gestart, laatsteGelukt: gelukt?.gestart ?? null, fout: laatste.gelukt ? null : laatste.melding,
        };
    });
    return [...o.taken
        .filter((t) => !t.opAanroep || o.runs.some((r) => r.taak === t.taak))
        .filter((t) => t.bron !== 'pg_cron' || !o.pgCronJobs || o.pgCronJobs.has(t.taak))
        .map((t) => bolletje(t, o.runs, o.nu, o.logboekSinds)), ...onbekend]
        .sort((a, b) => VOLGORDE[a.kleur] - VOLGORDE[b.kleur] || a.taak.localeCompare(b.taak));
}

/** Telling per kleur, voor een kop of een pushmelding. */
export function telling(b: Bolletje[]): Record<Kleur, number> {
    return { groen: b.filter((x) => x.kleur === 'groen').length, oranje: b.filter((x) => x.kleur === 'oranje').length, rood: b.filter((x) => x.kleur === 'rood').length };
}
