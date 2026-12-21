/**
 * Mensen en machines: KENNIS-54 (T02) en RIT-06 (T08). Zuiver.
 */
import type { Persoon } from './basis';
import { Rechtenboek, type Rechtenversie } from './beheer';
import { tel, type Telling } from './ontvangst';

/* ---------- KENNIS-54 Medewerker inwerken ---------- */

export interface Inwerkdossier { medewerker: string; rechten: Rechtenversie; schermen: { scherm: string; uitgelegdOp: string | null }[]; proeftelling: { totaal: number; verwacht: number; op: string } | null }
/** Eerst rechten, dan uitleg per scherm, dan één proeftelling. De proeftelling boekt niets. */
export class Inwerkboek {
    readonly dossiers = new Map<string, Inwerkdossier>();
    constructor(readonly rechten = new Rechtenboek()) {}
    begin(o: { medewerker: string; rechten: string[]; schermen: string[]; door: Persoon; vanaf: string }): Inwerkdossier {
        if (o.door.rol !== 'mathijs') throw new Error('rechten geeft alleen Mathijs');
        if (!o.medewerker.trim()) throw new Error('wie is de medewerker?');
        const d: Inwerkdossier = { medewerker: o.medewerker, rechten: this.rechten.zet('mathijs', o.medewerker, o.rechten, o.vanaf), schermen: o.schermen.map((scherm) => ({ scherm, uitgelegdOp: null })), proeftelling: null };
        this.dossiers.set(o.medewerker, d);
        return d;
    }
    legUit(medewerker: string, scherm: string, op: string): void {
        const s = this.dossiers.get(medewerker)?.schermen.find((x) => x.scherm === scherm);
        if (!s) throw new Error('dit scherm hoort niet bij deze medewerker');
        s.uitgelegdOp ??= op;
    }
    telProef(medewerker: string, t: Telling, verwacht: number, op: string): { geboekt: false; klaar: boolean } {
        const d = this.dossiers.get(medewerker), u = tel(t, verwacht);
        if (!d) throw new Error('deze medewerker wordt nog niet ingewerkt');
        if (!('totaal' in u)) return { geboekt: false, klaar: false };
        d.proeftelling = { totaal: u.totaal, verwacht, op };
        return { geboekt: false, klaar: true };
    }
    /** Een proeftelling die niet klopt telt niet als gedaan. */
    isIngewerkt(medewerker: string): boolean {
        const d = this.dossiers.get(medewerker);
        return !!d && d.schermen.every((s) => s.uitgelegdOp) && d.proeftelling !== null && d.proeftelling.totaal === d.proeftelling.verwacht;
    }
    magAfronden(medewerker: string): boolean { return this.isIngewerkt(medewerker) && this.rechten.mag(medewerker, 'afronden'); }
    alsPersoon(medewerker: string): Persoon { return { naam: medewerker, rol: 'medewerker', ingewerkt: this.isIngewerkt(medewerker) }; }
}

/* ---------- RIT-06 Onderhoudsplanner ---------- */

export interface Apparaatmelding { id: string; apparaat: string; soort: 'storing' | 'onderhoud'; tekst: string; op: string; opgelost: boolean }
export interface Onderhoudstaak { meldingId: string; apparaat: string; tekst: string; eigenaar: string | null; /** Af vóór deze dag. */ voor: string | null; haast: boolean; vraag: string | null }
/** Een open melding die botst met geplande inzet krijgt haast. Zonder eigenaar staat dat als vraag open. */
export function planOnderhoud(meldingen: Apparaatmelding[], inzet: { apparaat: string; dag: string; opdracht: string }[], eigenaars: Record<string, string>, vandaag: string): Onderhoudstaak[] {
    return meldingen.filter((m, i) => !m.opgelost && meldingen.findIndex((x) => x.id === m.id) === i).map((m) => {
        const eerst = inzet.filter((x) => x.apparaat === m.apparaat && x.dag >= vandaag).sort((a, b) => a.dag.localeCompare(b.dag))[0] ?? null, eigenaar = eigenaars[m.apparaat] ?? null;
        return { meldingId: m.id, apparaat: m.apparaat, tekst: eerst ? `${m.tekst}: nodig op ${eerst.dag} voor ${eerst.opdracht}` : m.tekst, eigenaar, voor: eerst?.dag ?? null, haast: eerst !== null, vraag: eigenaar ? null : 'wie pakt dit op?' };
    }).sort((a, b) => (a.voor ?? '9').localeCompare(b.voor ?? '9'));
}
