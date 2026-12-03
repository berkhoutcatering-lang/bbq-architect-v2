// Snijlijst voor borrelplanken: alles tegelijk en per bon. Uit de oude souschef (rekenen.js).

export interface Vak { naam: string; hoeveelheid: number; eenheid: string }
export interface Plank { artikel_id: string; naam: string; vakken: Vak[] }
export interface Bon { nummer: string; naam: string; artikel_id: string; personen: number; wens?: string }
export interface Groep { vak: string; soorten: number; per_soort: number; eenheid: string }
export interface Totaal extends Groep { planken: string[] }
export interface PerBon { nummer: string; naam: string; plank: string; personen: number; wens: string; vakken: Groep[] }

/** "Ham, soort 2" → "Ham". Andere namen blijven zoals ze zijn. */
export function vakGroep(naam: string): string {
    return String(naam).replace(/, soort \d+$/, '');
}

/** Hoeveel van één vak voor één plank. Stuks onder 1 per persoon per plank naar boven afgerond. */
function voorPlank(v: Vak, personen: number): number {
    const h = Number(v.hoeveelheid) * personen;
    return v.eenheid === 'stuk' && Number(v.hoeveelheid) < 1 ? Math.ceil(h - 1e-9) : Math.round(h * 100) / 100;
}

function groepeer(vakken: Vak[], personen: number): Groep[] {
    const groepen: Groep[] = [];
    for (const v of vakken) {
        const naam = vakGroep(v.naam);
        let g = groepen.find((x) => x.vak === naam && x.eenheid === v.eenheid);
        if (!g) { g = { vak: naam, soorten: 0, per_soort: voorPlank(v, personen), eenheid: v.eenheid }; groepen.push(g); }
        g.soorten += 1;
    }
    return groepen;
}

/** De werklijst voor een dag: totalen (alles tegelijk) en per bon. */
export function bundel({ planken, bonnen }: { planken: Plank[]; bonnen: Bon[] }): { totalen: Totaal[]; perBon: PerBon[] } {
    const totalen: Totaal[] = [];
    const perBon: PerBon[] = [];
    for (const b of bonnen ?? []) {
        const plank = (planken ?? []).find((p) => p.artikel_id === b.artikel_id);
        if (!plank || !Number.isInteger(b.personen) || b.personen < 1) continue;
        const vakken = groepeer(plank.vakken, b.personen);
        perBon.push({ nummer: b.nummer, naam: b.naam, plank: plank.naam, personen: b.personen, wens: b.wens ?? '', vakken });
        for (const g of vakken) {
            let t = totalen.find((x) => x.vak === g.vak && x.eenheid === g.eenheid);
            if (!t) { t = { vak: g.vak, soorten: g.soorten, per_soort: 0, eenheid: g.eenheid, planken: [] }; totalen.push(t); }
            t.soorten = Math.max(t.soorten, g.soorten);
            t.per_soort = Math.round((t.per_soort + g.per_soort) * 100) / 100;
            if (!t.planken.includes(plank.naam)) t.planken.push(plank.naam);
        }
    }
    return { totalen, perBon };
}
