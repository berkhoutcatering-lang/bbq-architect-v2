/**
 * Voer je een levering zelf in omdat de factuur er nog niet is, dan komt die factuur
 * later alsnog. Zonder controle telt dezelfde doos dan twee keer. Zuiver.
 *
 * Het kantoor beslist hier niets: het vraagt. Of het dezelfde levering is, weet Mathijs.
 */
export interface Ingevoerd { id: string; status: string; leverancier_id: number | null; leverancier_naam: string | null; factuurnummer: string | null; datum: string | null; created_at: string; voorraad_invoer_regels?: { count: number }[] }
export interface Factuur { leverancierId: number | null; leverancier: string | null; factuurnummer: string | null; /** jjjj-mm-dd */ datum: string | null }

/** Zoveel dagen mogen factuur en ontvangst uit elkaar liggen. */
export const DAGEN = 14;
const kaal = (t: string | null) => (t ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const dag = (t: string) => Date.parse(`${t.slice(0, 10)}T12:00:00Z`) / 86_400_000;
const mooi = (t: string) => new Date(`${t.slice(0, 10)}T12:00:00Z`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', timeZone: 'UTC' });

/** De ontvangst die het meest op deze factuur lijkt, met de vraag erbij. Null: er lijkt er geen op. */
export function alIngevoerd(f: Factuur, rijen: Ingevoerd[]): { invoerId: string; vraag: string } | null {
    const gewogen = rijen.flatMap((r) => {
        /* Een leeg begonnen ontvangst zonder regels is nog geen levering. */
        if (r.voorraad_invoer_regels && !((r.voorraad_invoer_regels[0]?.count ?? 0) > 0)) return [];
        const onbekend = r.leverancier_id === null && !kaal(r.leverancier_naam);
        const zelfde = (r.leverancier_id !== null && r.leverancier_id === f.leverancierId) || (kaal(r.leverancier_naam) !== '' && kaal(r.leverancier_naam) === kaal(f.leverancier));
        if (!zelfde && !onbekend) return [];
        if (kaal(f.factuurnummer) && kaal(r.factuurnummer)) return kaal(f.factuurnummer) === kaal(r.factuurnummer) ? [{ r, w: 0, waarom: `met factuurnummer ${r.factuurnummer}` }] : [];
        const wanneer = r.datum ?? r.created_at;
        const afstand = f.datum ? Math.abs(dag(f.datum) - dag(wanneer)) : 0;
        if (afstand > DAGEN) return [];
        return [{ r, w: (zelfde ? 1 : 100) + afstand, waarom: zelfde ? `van ${f.leverancier ?? 'deze leverancier'}` : 'zonder leverancier' }];
    }).sort((a, b) => a.w - b.w);
    const m = gewogen[0];
    if (!m) return null;
    return { invoerId: m.r.id, vraag: `Op ${mooi(m.r.datum ?? m.r.created_at)} voerde je zelf al een ontvangst in ${m.waarom}. Is dat deze levering?` };
}
