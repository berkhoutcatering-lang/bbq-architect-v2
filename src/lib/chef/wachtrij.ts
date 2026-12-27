/**
 * Invoer die nog niet verstuurd is, op het toestel zelf. Valt de verbinding weg in de keuken,
 * dan blijft de weging staan en gaat hij later één keer mee: de sleutel maakt dubbel versturen onschadelijk.
 * (De bestaande offline-stand van de app hoort bij één event en schrijft zonder sleutel; die past hier niet.)
 */
export interface Wachtend { soort: 'meting' | 'oordeel' | 'afwijking'; invoer: { sleutel: string } & Record<string, unknown>; wat: string; fout?: string }
export type Verstuur = (w: Wachtend) => Promise<{ data: unknown } | { error: string }>;
type Opslag = Pick<Storage, 'getItem' | 'setItem'>;
const VAK = 'chef-wachtrij';

export function lees(opslag: Opslag): Wachtend[] {
    try { const w = JSON.parse(opslag.getItem(VAK) ?? '[]'); return Array.isArray(w) ? w.filter((x) => x?.invoer?.sleutel) : []; } catch { return []; }
}
const schrijf = (opslag: Opslag, w: Wachtend[]) => opslag.setItem(VAK, JSON.stringify(w));

/** Zet erbij; dezelfde sleutel staat er nooit twee keer in en de eerste waarde blijft. */
export function zetErbij(opslag: Opslag, w: Wachtend) {
    const nu = lees(opslag);
    if (!nu.some((x) => x.invoer.sleutel === w.invoer.sleutel)) schrijf(opslag, [...nu, w]);
}
export const gooiWeg = (opslag: Opslag, sleutel: string) => schrijf(opslag, lees(opslag).filter((w) => w.invoer.sleutel !== sleutel));

/** Verstuur alles op volgorde. Geen verbinding: stoppen en alles laten staan. Geweigerd: laten staan met de reden. */
export async function verstuurAlles(opslag: Opslag, verstuur: Verstuur): Promise<{ gelukt: number; over: Wachtend[] }> {
    let gelukt = 0;
    for (const w of lees(opslag)) {
        let uit: Awaited<ReturnType<Verstuur>>;
        try { uit = await verstuur(w); } catch { break; }
        if ('data' in uit) { gooiWeg(opslag, w.invoer.sleutel); gelukt++; } else {
            const fout = uit.error;
            schrijf(opslag, lees(opslag).map((x) => (x.invoer.sleutel === w.invoer.sleutel ? { ...x, fout } : x)));
        }
    }
    return { gelukt, over: lees(opslag) };
}
