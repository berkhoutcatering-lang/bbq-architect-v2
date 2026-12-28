/**
 * Prijs van een levering: PRIJS-02, 03, 04 en 52. Zuiver, in centen, zonder btw tenzij het erbij staat.
 *
 * Tussendoor wordt niet afgerond. Onbekend is nooit nul: wat ontbreekt blijft zichtbaar.
 * De winkelprijs zelf komt uit ../ontvangst/prijsrekenaar.ts en de kleur uit ../ontvangst/margebewaker.ts.
 */
import { euro } from '../ontvangst/natelling';
import { verdeelVracht } from './regel';

/* ---------- PRIJS-52 Statiegeld ---------- */

export interface Statiegeld { cents: number | null; bonregel: { naam: 'Statiegeld'; cents: number } | null; naarKassa: boolean; openPunt: string | null }

/** Een eigen bedrag op de bon, buiten inkoop, marge en prijs. Leeg = onbekend: dan nog niet naar de kassa. 0 = er zit geen statiegeld op. */
export function statiegeld(cents: number | null | undefined): Statiegeld {
    const goed = typeof cents === 'number' && Number.isInteger(cents) && cents >= 0;
    if (!goed) return { cents: null, bonregel: null, naarKassa: false, openPunt: cents == null ? 'statiegeld onbekend' : 'statiegeld klopt niet' };
    return { cents, bonregel: cents > 0 ? { naam: 'Statiegeld', cents } : null, naarKassa: true, openPunt: null };
}

/* ---------- PRIJS-03 Kostprijs ---------- */

/** stukCents: de gewone inkoop per stuk. regelCents: het regeltotaal, daar gaat de vracht naar (besluit B9). */
export interface Kostregel { nr: number; stukCents: number | null; stuks: number | null; regelCents: number | null }
/** exact: inkoop plus vracht per stuk. Is de vracht onbekend, dan zit die er niet in en staat hij in onbekend. */
export interface Kostprijs { exact: number | null; vrachtCents: number | null; onbekend: ('inkoopprijs' | 'vracht')[] }

/** Een hele factuur. Geef alle productregels mee, ook wat niet naar het schap gaat: elke regel draagt zijn deel van de vracht. */
export function kostprijzenVanFactuur(regels: Kostregel[], vrachtCents: number | null): Map<number, Kostprijs> {
    /* Mist er één regeltotaal, dan is een eerlijk deel niet uit te rekenen. */
    const compleet = regels.every((r) => r.regelCents !== null);
    const deel = vrachtCents === null || !compleet ? null : verdeelVracht(vrachtCents, regels.map((r) => ({ nr: r.nr, cents: r.regelCents! })));
    return new Map(regels.map((r) => {
        const mijn = deel && deel.onverdeeld === 0 ? deel.verdeling.find((v) => v.nr === r.nr)?.cents ?? null : null;
        const vracht = vrachtCents === 0 ? 0 : mijn !== null && r.stuks !== null && r.stuks > 0 ? mijn / r.stuks : null;
        return [r.nr, {
            exact: r.stukCents === null ? null : r.stukCents + (vracht ?? 0), vrachtCents: vracht,
            onbekend: [...(r.stukCents === null ? ['inkoopprijs' as const] : []), ...(vracht === null ? ['vracht' as const] : [])],
        }];
    }));
}

/* ---------- PRIJS-04 Vergelijk met de vorige inkoop ---------- */

export type Inkoopverschil = { soort: 'onbekend' } | { soort: 'eerste' } | { soort: 'gelijk' } | { soort: 'anders'; cents: number; /** Op één cijfer achter de komma. */ pct: number | null };

/** Doe dit vóór het boeken: boeken zet de nieuwe inkoopprijs over de oude heen. */
export function vergelijkInkoop(nieuw: number | null, vorige: number | null): Inkoopverschil {
    if (nieuw === null) return { soort: 'onbekend' };
    if (vorige === null) return { soort: 'eerste' };
    if (nieuw === vorige) return { soort: 'gelijk' };
    return { soort: 'anders', cents: nieuw - vorige, pct: vorige > 0 ? Math.round(((nieuw - vorige) / vorige) * 1000) / 10 : null };
}

/* ---------- PRIJS-02 Korting ---------- */

/** De gewone prijs blijft de basis. Of een korting blijft, weet alleen Mathijs. naam null: korting op de hele factuur. */
export function kortingsvraag(r: { naam: string | null; kortingCents?: number | null; kortingPct?: number | null }): string | null {
    const hoeveel = [...(r.kortingPct ? [`${String(Math.abs(r.kortingPct)).replace('.', ',')}%`] : []), ...(r.kortingCents ? [euro(Math.abs(r.kortingCents))] : [])];
    if (!hoeveel.length) return null;
    return `Op ${r.naam ?? 'deze factuur'} zit ${hoeveel.join(' en ')} korting. Is dat een actie, of blijft het zo? Het kantoor rekent met de gewone prijs.`;
}
