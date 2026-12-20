/**
 * Rooster van de geplande taken: wanneer had een taak voor het laatst moeten
 * lopen? Leest een gewone cron-regel (vijf velden, UTC), zoals in vercel.json
 * en pg_cron: minuut, uur, dag van de maand, maand, dag van de week.
 *
 * Ondersteunt *, getallen, lijsten (1,2), reeksen (1-5) en stappen (*\/5, 0-30/10).
 * Zuiver: geen klok, geen database.
 */

type Veld = Set<number>;

function leesVeld(tekst: string, min: number, max: number): Veld {
    const uit = new Set<number>();
    for (const deel of tekst.split(',')) {
        const [bereik, stapTekst] = deel.split('/');
        const stap = stapTekst ? Number(stapTekst) : 1;
        if (!Number.isInteger(stap) || stap < 1) throw new Error(`Ongeldige stap in "${tekst}"`);
        let van = min;
        let tot = max;
        if (bereik !== '*') {
            const [a, b] = bereik.split('-').map(Number);
            if (!Number.isInteger(a)) throw new Error(`Ongeldig veld "${tekst}"`);
            van = a;
            tot = b === undefined ? (stapTekst ? max : a) : b;
        }
        if (van < min || tot > max || van > tot) throw new Error(`Buiten bereik: "${tekst}"`);
        for (let i = van; i <= tot; i += stap) uit.add(i);
    }
    return uit;
}

export interface Rooster { minuut: Veld; uur: Veld; dag: Veld; maand: Veld; weekdag: Veld; dagVrij: boolean; weekdagVrij: boolean }

export function leesRooster(regel: string): Rooster {
    const v = regel.trim().split(/\s+/);
    if (v.length !== 5) throw new Error(`Een rooster heeft vijf velden: "${regel}"`);
    const weekdag = leesVeld(v[4].replace(/\b7\b/g, '0'), 0, 6);
    return {
        minuut: leesVeld(v[0], 0, 59),
        uur: leesVeld(v[1], 0, 23),
        dag: leesVeld(v[2], 1, 31),
        maand: leesVeld(v[3], 1, 12),
        weekdag,
        dagVrij: v[2] === '*',
        weekdagVrij: v[4] === '*',
    };
}

function past(r: Rooster, t: Date): boolean {
    if (!r.minuut.has(t.getUTCMinutes()) || !r.uur.has(t.getUTCHours()) || !r.maand.has(t.getUTCMonth() + 1)) return false;
    const dagOk = r.dag.has(t.getUTCDate());
    const wdOk = r.weekdag.has(t.getUTCDay());
    /* Cron-regel: staan dag én weekdag allebei vast, dan is één van de twee genoeg. */
    if (r.dagVrij) return wdOk;
    if (r.weekdagVrij) return dagOk;
    return dagOk || wdOk;
}

/** Het laatste geplande moment op of vóór `nu` (hooguit 40 dagen terug), of null. */
export function vorigeRun(regel: string | Rooster, nu: Date): Date | null {
    const r = typeof regel === 'string' ? leesRooster(regel) : regel;
    const t = new Date(nu);
    t.setUTCSeconds(0, 0);
    for (let i = 0; i < 40 * 24 * 60; i++) {
        if (past(r, t)) return new Date(t);
        t.setUTCMinutes(t.getUTCMinutes() - 1);
    }
    return null;
}

/** De geplande momenten tussen `van` (niet meegeteld) en `tot` (wel), van nieuw naar oud, hooguit `max`. */
export function runsTussen(regel: string, van: Date, tot: Date, max = 10): Date[] {
    const r = leesRooster(regel);
    const uit: Date[] = [];
    let t: Date | null = vorigeRun(r, tot);
    while (t && t > van && uit.length < max) {
        uit.push(t);
        t = vorigeRun(r, new Date(t.getTime() - 60_000));
    }
    return uit;
}
