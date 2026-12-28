/**
 * De best verkochte gerechten: wat er in de winkel wegging en wat er bij opdrachten op het menu stond. Puur; de rijen komen van buiten.
 *
 * Winkel (stuks) en opdrachten (personen) blijven twee getallen, want ze zijn niet hetzelfde. Alleen voor de volgorde worden ze opgeteld.
 * Wat niet aan een gerecht te koppelen is telt niet mee, maar wordt wel genoemd.
 */
import { normalizeGerechtNaam } from '@/lib/gerechtMatch';
import { menuGastenVan } from '@/lib/menuGasten';
import { telVerkocht } from '@/lib/speedy/rekenen';

export interface VerkochteRegel { artikel_id: string | null; naam: string | null; aantal: number | string | null }
export interface Opdracht { id: number; guests: number | null; menu_gasten?: unknown; /** Wat er op het menu staat: een gerecht-id of een naam. */ menu: string[] }
export interface TopGerecht { id: string; naam: string; winkel: number; opdrachten: { keer: number; personen: number; /** Zo vaak stond het aantal personen er niet bij. */ onbekend: number } }
export interface NietGekoppeld { artikelen: { naam: string; aantal: number }[]; menunamen: { naam: string; keer: number }[]; /** Opdrachten zonder menu. */ zonderMenu: number }
export interface TopTien { lijst: TopGerecht[]; nietGekoppeld: NietGekoppeld }

export function topTien(
    { regels, artikelen, opdrachten, gerechten }: { regels: readonly VerkochteRegel[]; artikelen: readonly { id: string; naam: string; gerecht_id: string | null }[]; opdrachten: readonly Opdracht[]; gerechten: readonly { id: string; naam: string }[] },
    n = 10,
): TopTien {
    const bekend = new Map(gerechten.map((g) => [g.id, g.naam]));
    const opNaam = new Map<string, string | null>();
    /* Heten twee gerechten hetzelfde, dan weten we niet welk van de twee het was. */
    for (const g of gerechten) { const k = normalizeGerechtNaam(g.naam); opNaam.set(k, opNaam.has(k) ? null : g.id); }
    const uit = new Map<string, TopGerecht>();
    const van = (id: string) => { const g = uit.get(id) ?? { id, naam: bekend.get(id)!, winkel: 0, opdrachten: { keer: 0, personen: 0, onbekend: 0 } }; uit.set(id, g); return g; };

    const artikel = new Map(artikelen.map((a) => [a.id, a]));
    const naamVan = new Map(regels.map((r) => [r.artikel_id, r.naam]));
    const los: NietGekoppeld = { artikelen: [], menunamen: [], zonderMenu: 0 };
    for (const [id, aantal] of telVerkocht([...regels])) {
        if (aantal <= 0) continue;
        const gerecht = artikel.get(id)?.gerecht_id;
        if (gerecht && bekend.has(gerecht)) van(gerecht).winkel += aantal;
        else los.artikelen.push({ naam: artikel.get(id)?.naam ?? naamVan.get(id) ?? 'Artikel zonder naam', aantal });
    }

    const losseNamen = new Map<string, { naam: string; keer: number }>();
    for (const o of opdrachten) {
        if (!o.menu.length) { los.zonderMenu++; continue; }
        const perGerecht = menuGastenVan({ menu_gasten: o.menu_gasten });
        const ids = new Set<string>();
        for (const ding of new Set(o.menu)) {
            const id = bekend.has(ding) ? ding : opNaam.get(normalizeGerechtNaam(ding));
            if (id) { ids.add(id); continue; }
            const k = normalizeGerechtNaam(ding), al = losseNamen.get(k);
            losseNamen.set(k, { naam: al?.naam ?? ding.trim(), keer: (al?.keer ?? 0) + 1 });
        }
        for (const id of ids) {
            const g = van(id).opdrachten, personen = perGerecht?.[id] ?? (Number(o.guests) || 0);
            g.keer++;
            if (personen > 0) g.personen += personen; else g.onbekend++;
        }
    }
    los.artikelen.sort((a, b) => b.aantal - a.aantal || a.naam.localeCompare(b.naam, 'nl'));
    los.menunamen = [...losseNamen.values()].sort((a, b) => b.keer - a.keer || a.naam.localeCompare(b.naam, 'nl'));
    const lijst = [...uit.values()].map((g) => ({ ...g, winkel: Math.round(g.winkel * 100) / 100 }))
        .sort((a, b) => (b.winkel + b.opdrachten.personen) - (a.winkel + a.opdrachten.personen) || b.opdrachten.keer - a.opdrachten.keer || a.naam.localeCompare(b.naam, 'nl')).slice(0, n);
    return { lijst, nietGekoppeld: los };
}

const lees = (v: unknown): unknown => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return v; } };
/** Het gerecht dat een menuregel zelf noemt, als id of als naam. */
const genoemd = (v: object): string | null => { const o = v as { gerecht_id?: unknown; gerecht_naam?: unknown; naam?: unknown }; for (const ding of [o.gerecht_id, o.gerecht_naam, o.naam]) if (typeof ding === 'string' && ding.trim()) return ding.trim(); return null; };

/** De losse receptnummers op een menu; oude opdrachten bewaarden alleen het nummer. */
export function receptNummers(bron: unknown): number[] {
    const v = lees(lees(bron));
    if (typeof v === 'number') return Number.isInteger(v) && v > 0 && v < 2 ** 31 ? [v] : [];
    if (Array.isArray(v)) return v.flatMap(receptNummers);
    return v && typeof v === 'object' && !genoemd(v) ? Object.values(v).filter((x) => typeof x === 'object').flatMap(receptNummers) : [];
}

/** Wat er op een menu staat, uit elke vorm waarin het bewaard is: namen of ids per gang, of losse receptnummers. */
export function menuVan(bron: unknown, receptNaam: ReadonlyMap<number, string> = new Map()): string[] {
    const v = lees(lees(bron));
    if (v == null) return [];
    if (typeof v === 'number') return receptNaam.has(v) ? [receptNaam.get(v)!] : [];
    if (typeof v === 'string') return v.trim() ? [v.trim()] : [];
    if (Array.isArray(v)) return v.flatMap((x) => menuVan(x, receptNaam));
    const zelf = genoemd(v as object);
    if (zelf) return [zelf];
    return Object.values(v as Record<string, unknown>).filter((x) => typeof x === 'object' || typeof x === 'string').flatMap((x) => (typeof x === 'string' && x.trim() === '' ? [] : menuVan(x, receptNaam)));
}
