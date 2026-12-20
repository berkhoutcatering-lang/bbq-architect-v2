/**
 * Statuswachter (software): de vier stappen per product en wat blijft hangen.
 *
 *   besteld → gefactureerd → ontvangen → verkoopbaar
 *
 * Elke stap staat los. Ontvangen komt alleen uit de aftik bij het uitpakken;
 * verkoopbaar alleen na het akkoord van Mathijs (product actief).
 */

export type Stap = 'besteld' | 'gefactureerd' | 'ontvangen' | 'verkoopbaar';

export interface ProductStappen {
    naam: string;
    leverancier: string | null;
    besteld: number | null;
    gefactureerd: number | null;
    ontvangen: number | null;
    verkoopbaar: boolean;
    /** Wanneer de oudste open stap begon (bestelling of factuur), ISO. */
    sinds: string;
}

export function verste(p: ProductStappen): Stap | null {
    if (p.verkoopbaar && (p.ontvangen ?? 0) > 0) return 'verkoopbaar';
    if ((p.ontvangen ?? 0) > 0) return 'ontvangen';
    if ((p.gefactureerd ?? 0) > 0) return 'gefactureerd';
    if ((p.besteld ?? 0) > 0) return 'besteld';
    return null;
}

export interface Signaal { soort: 'besteld_niet_binnen' | 'gefactureerd_niet_ontvangen' | 'ontvangen_niet_verkoopbaar'; naam: string; tekst: string; dagen: number }

const dagenTussen = (a: string, nu: Date) => Math.floor((nu.getTime() - new Date(a).getTime()) / 86_400_000);

export function signaleer(lijst: ProductStappen[], nu: Date, wacht = { besteld: 3, factuur: 2, verkoop: 2 }): Signaal[] {
    const uit: Signaal[] = [];
    for (const p of lijst) {
        const dagen = dagenTussen(p.sinds, nu);
        const ontv = p.ontvangen ?? 0;
        const van = p.leverancier ? ` (${p.leverancier})` : '';
        if ((p.besteld ?? 0) > ontv && p.gefactureerd === null && dagen >= wacht.besteld) {
            uit.push({ soort: 'besteld_niet_binnen', naam: p.naam, dagen, tekst: `${p.naam}${van}: ${p.besteld} besteld, ${ontv} binnen, al ${dagen} dagen.` });
        } else if ((p.gefactureerd ?? 0) > ontv && dagen >= wacht.factuur) {
            uit.push({ soort: 'gefactureerd_niet_ontvangen', naam: p.naam, dagen, tekst: `${p.naam}${van}: ${p.gefactureerd} gefactureerd, ${ontv} ontvangen.` });
        } else if (ontv > 0 && !p.verkoopbaar && dagen >= wacht.verkoop) {
            uit.push({ soort: 'ontvangen_niet_verkoopbaar', naam: p.naam, dagen, tekst: `${p.naam}${van}: binnen, maar nog niet verkoopbaar.` });
        }
    }
    return uit.sort((a, b) => b.dagen - a.dagen || a.naam.localeCompare(b.naam));
}
