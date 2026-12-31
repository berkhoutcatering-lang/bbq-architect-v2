/** Leescontrole voor het dagplan. Een aanwezige code is nog geen geslaagde scan. */
import { euro } from './rekenen';
import { krijgtStreepjescode } from '../winkel/streepjescodes';

export interface Vak { artikel_id: string; standaard_product_id: string | null; hoeveelheid: number | string; eenheid: string }
export interface Winkelstuk {
    id: string; actief: boolean; eenheid: string; winkelprijs_incl_cents: number | null;
    binnen_per_sticker: boolean; ean: string | null; prijscode_nr: string | null;
}
export interface KassaArtikel {
    id: string; actief: boolean; opToonbank: boolean; prijs_cents: number | null; verkoop_per?: string | null;
}
export interface Controle { aandacht: string[]; route: string | null; stuksPerBakje?: number }

export function controleerArtikel(a: KassaArtikel, vakken: Vak[], producten: Map<string, Winkelstuk>): Controle {
    const aandacht: string[] = [];
    if (!a.actief) aandacht.push('Kassa-artikel staat uit.');
    if (!a.opToonbank) aandacht.push('Verkoopkanaal Toonbank staat uit.');
    if (a.verkoop_per !== 'stuk') aandacht.push('Controleer de verkoopeenheid. Speedy rekent per stuk.');
    if (a.prijs_cents == null || a.prijs_cents <= 0) aandacht.push('Geen positieve kassaprijs.');
    const eigen = vakken.filter(v => v.artikel_id === a.id);
    if (eigen.length !== 1) {
        aandacht.push(eigen.length ? 'Meerdere onderdelen. Controleer de samenstelling in Winkel.' : 'Geen zichtbaar onderdeel in Winkel.');
        return { aandacht, route: null };
    }
    const vak = eigen[0];
    const p = vak.standaard_product_id ? producten.get(vak.standaard_product_id) : undefined;
    if (!p) return { aandacht: [...aandacht, 'Winkelproduct niet gevonden. Controleer de koppeling.'], route: null };
    if (!p.actief) aandacht.push('Winkelproduct staat uit.');
    const aantal = Number(vak.hoeveelheid);
    if (p.winkelprijs_incl_cents == null) aandacht.push('Winkelprijs ontbreekt.');
    else if (aantal === 1 && p.eenheid === 'stuk' && vak.eenheid === 'stuk' && a.prijs_cents != null && p.winkelprijs_incl_cents !== a.prijs_cents) {
        aandacht.push(`Winkelprijs ${euro(p.winkelprijs_incl_cents)} wijkt af van de kassa (${euro(a.prijs_cents)}).`);
    }
    if (p.binnen_per_sticker) {
        aandacht.push('Controleer de ontvangst vóór je boekt. Een originele sticker kan al voorraad toevoegen.');
        return { aandacht, route: 'Ontvangst via sticker' };
    }
    if (vak.eenheid !== 'stuk' || p.eenheid !== 'stuk' || !Number.isInteger(aantal) || aantal < 1) {
        return { aandacht: [...aandacht, 'Controleer gewicht en aantal per bakje.'], route: null };
    }
    if (p.prijscode_nr != null) {
        if (!/^[0-9]{4,5}$/.test(p.prijscode_nr) || p.prijscode_nr.startsWith('0000')) aandacht.push('Controleer het slagersnummer.');
        return { aandacht, stuksPerBakje: aantal, route: `Prijscode · ${aantal} per bakje` };
    }
    if (aantal !== 1) return { aandacht: [...aandacht, 'Meerdere stuks zonder slagersnummer. Controleer de bakjescode.'], route: null };
    if (krijgtStreepjescode(p) && !p.ean?.trim()) aandacht.push('EAN ontbreekt. Vul de code in bij Winkel.');
    return { aandacht, stuksPerBakje: aantal, route: p.ean?.trim() ? 'EAN ingevuld' : null };
}

interface PlanProduct { id: string; naam: string; status: string; artikel_id: string | null; prijs_incl_cents: number }

export function controleerDag(
    producten: PlanProduct[], stuks: Record<string, number>, artikelen: KassaArtikel[],
    controles?: Record<string, Controle> | null,
) {
    const kassa = new Map(artikelen.map(a => [a.id, a]));
    return producten.filter(p => stuks[p.id] > 0).map(p => {
        const a = p.artikel_id ? kassa.get(p.artikel_id) : undefined;
        const controle = a ? controles?.[a.id] : undefined;
        const aandacht: string[] = [];
        if (p.status !== 'actief') aandacht.push('Niet actief in Speedy. Controleer of dit voor verkoop is.');
        if (!p.artikel_id) aandacht.push('Nog niet gekoppeld aan de Toonbank.');
        else if (!controle || !a) aandacht.push('Koppeling niet volledig te lezen. Controleer het artikel en ververs.');
        else {
            aandacht.push(...controle.aandacht);
            if (a.prijs_cents != null && a.prijs_cents !== p.prijs_incl_cents) {
                aandacht.push(`Speedy ${euro(p.prijs_incl_cents)}, kassa ${euro(a.prijs_cents)}. Controleer de prijs vóór het bewaren.`);
            }
        }
        const stuksPerBakje = aandacht.length === 0 && controle?.route ? controle.stuksPerBakje : undefined;
        return { id: p.id, naam: p.naam, aandacht, route: controle?.route ?? null, stuksPerBakje };
    });
}
