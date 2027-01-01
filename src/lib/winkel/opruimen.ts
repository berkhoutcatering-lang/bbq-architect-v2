/**
 * Pakjes over de datum in één keer schoon tellen. Zuiver: krijgt groepen en
 * jouw telling, geeft de stuks die eraf mogen. Een leeg vakje is niet geteld:
 * daar gebeurt niets mee. Het oudste pakje gaat er als eerste af.
 */
import type { DatumGroep } from './afdelingen';

export const OPRUIM_NOTITIE = 'Schoon geteld: lag er niet meer (over de datum)';

export interface OpruimRij { product_id: string; naam: string; stukIds: string[]; oudste: string; nieuwste: string }

export function opruimRijen(groepen: readonly (DatumGroep & { naam: string })[]): OpruimRij[] {
    const op = new Map<string, OpruimRij>();
    for (const g of groepen.filter((x) => x.urgentie === 'over').sort((a, b) => a.tht.localeCompare(b.tht))) {
        const ids = g.stuks.map((s) => s.id);
        const r = op.get(g.product_id);
        if (r) { r.stukIds.push(...ids); r.nieuwste = g.tht; }
        else op.set(g.product_id, { product_id: g.product_id, naam: g.naam, stukIds: ids, oudste: g.tht, nieuwste: g.tht });
    }
    return [...op.values()].sort((a, b) => a.naam.localeCompare(b.naam, 'nl'));
}

/** `ligt`: wat er volgens jou echt nog ligt, per product. Leeg, geen heel getal of onder nul = niet geteld. */
export function afTeBoeken(rijen: readonly OpruimRij[], ligt: Readonly<Record<string, string>>): { ids: string[]; producten: number; meer: string[] } {
    const uit = { ids: [] as string[], producten: 0, meer: [] as string[] };
    for (const r of rijen) {
        const t = (ligt[r.product_id] ?? '').trim();
        if (!/^\d+$/.test(t)) continue;
        const n = Number(t);
        if (n > r.stukIds.length) { uit.meer.push(r.naam); continue; }
        uit.producten++;
        uit.ids.push(...r.stukIds.slice(0, r.stukIds.length - n));
    }
    return uit;
}

export function schoonZin(u: { afgeboekt: number; alWeg: number }): string {
    const weg = `${u.afgeboekt} ${u.afgeboekt === 1 ? 'pakje' : 'pakjes'} van de lijst.`;
    return u.alWeg ? `${weg} ${u.alWeg} ${u.alWeg === 1 ? 'was' : 'waren'} er intussen al af.` : weg;
}
