/**
 * Pakketten (T07): PAKKET-01 t/m 05. Zuiver.
 *
 * De webshop heeft een eigen rekenwijze voor pakketten (winkel/voorraad en
 * winkel/rekenen) en blijft daarvan. Tot na de kerst verandert er niets aan
 * Kerst-Box of bestellingen; dit staat er los naast.
 */
import { som, type Persoon } from './basis';

/* ---------- PAKKET-01 Pakketontleder ---------- */

export interface Vak { naam: string; productId: string | null; perPakket: number }
export interface Pakketrecept { id: string; versie: number; vakken: Vak[] }
export interface Stuklijst { pakketId: string; versie: number; aantal: number; regels: { productId: string; aantal: number }[] }
export function ontleedPakket(r: Pakketrecept, aantal: number): Stuklijst | { nietVerkoopbaar: string } {
    if (!Number.isInteger(aantal) || aantal < 1) return { nietVerkoopbaar: 'het aantal pakketten ontbreekt' };
    const leeg = r.vakken.filter((v) => !v.productId || !(v.perPakket > 0));
    if (!r.vakken.length || leeg.length) return { nietVerkoopbaar: leeg.length ? `nog geen keuze in: ${leeg.map((v) => v.naam).join(', ')}` : 'het pakket is leeg' };
    const m = new Map<string, number>();
    for (const v of r.vakken) m.set(v.productId!, Math.round(((m.get(v.productId!) ?? 0) + v.perPakket * aantal) * 1000) / 1000);
    return { pakketId: r.id, versie: r.versie, aantal, regels: [...m].map(([productId, n]) => ({ productId, aantal: n })) };
}

/* ---------- PAKKET-02 Pakketcapaciteitsplanner ---------- */

/** Vrij is al zonder andere reserveringen. Is één onderdeel niet bijgehouden, dan is het maximum niet zeker. */
export function planCapaciteit(perPakket: { productId: string; aantal: number }[], vrij: Record<string, number | null | undefined>): { maximum: number | null; begrenst: string | null; onbekend: string[]; hooguit: number | null } {
    const onbekend = perPakket.filter((p) => vrij[p.productId] == null).map((p) => p.productId);
    const bekend = perPakket.filter((p) => vrij[p.productId] != null).map((p) => ({ id: p.productId, n: Math.max(0, Math.floor(Math.round((vrij[p.productId]! / p.aantal) * 1e6) / 1e6)) })).sort((a, b) => a.n - b.n)[0];
    return { maximum: onbekend.length || !bekend ? null : bekend.n, begrenst: bekend?.id ?? null, onbekend, hooguit: bekend?.n ?? null };
}

/* ---------- PAKKET-03 Pakketcalculator ---------- */

export interface Pakketpost { naam: string; /** Per pakket. null = onbekend. */ cents: number | null; /** Zit deze post al in een onderdeel? Dan telt hij niet nog een keer. */ zitAlIn?: string | null }
export function rekenPakket(onderdelen: { naam: string; aantal: number; kostCents: number | null }[], verpakking: Pakketpost[], arbeid: { minuten: number | null; uurloonCents: number | null }): { kostCents: number | null; bekendCents: number; onbekend: string[]; opbouw: { naam: string; cents: number | null }[]; nietDubbel: string[] } {
    const opbouw = [
        ...onderdelen.map((o) => ({ naam: o.naam, cents: o.kostCents === null ? null : o.aantal * o.kostCents })), ...verpakking.filter((v) => !v.zitAlIn).map((v) => ({ naam: v.naam, cents: v.cents })),
        ...(arbeid.minuten !== null && arbeid.uurloonCents !== null ? [{ naam: 'arbeid', cents: (arbeid.minuten / 60) * arbeid.uurloonCents }] : []),
    ];
    const onbekend = opbouw.filter((o) => o.cents === null).map((o) => o.naam), bekendCents = Math.round(som(opbouw.map((o) => o.cents ?? 0)));
    return { kostCents: onbekend.length || !onderdelen.length ? null : bekendCents, bekendCents, onbekend, opbouw, nietDubbel: verpakking.filter((v) => v.zitAlIn).map((v) => `${v.naam} zit al in ${v.zitAlIn}`) };
}

/* ---------- PAKKET-04 Inpakcontroleur ---------- */

export interface Inpakregel { productId: string; aantal: number; stand: 'open' | 'erin' | 'vervangen'; vervangenDoor: string | null }
export interface Inpakstaat { doos: string; regels: Inpakregel[]; status: 'open' | 'klaar' | 'wacht op Mathijs'; akkoord: string | null }
export const beginInpakken = (doos: string, s: { productId: string; aantal: number }[]): Inpakstaat => ({ doos, regels: s.map((r) => ({ ...r, stand: 'open', vervangenDoor: null })), status: 'open', akkoord: null });
const standVan = (s: Inpakstaat): Inpakstaat => ({ ...s, status: !s.regels.length || s.regels.some((r) => r.stand === 'open') ? 'open' : s.regels.some((r) => r.stand === 'vervangen') && !s.akkoord ? 'wacht op Mathijs' : 'klaar' });
export function vinkAf(s: Inpakstaat, productId: string, vervangenDoor: string | null = null): Inpakstaat {
    if (!s.regels.some((r) => r.productId === productId)) throw new Error('dit hoort niet in deze doos');
    /* Een nieuwe vervanging vraagt ook een nieuw akkoord. */
    return standVan({ ...s, akkoord: vervangenDoor ? null : s.akkoord, regels: s.regels.map((r) => (r.productId === productId ? { ...r, stand: vervangenDoor ? 'vervangen' : 'erin', vervangenDoor } : r)) });
}
export function keurVervanging(s: Inpakstaat, door: Persoon): Inpakstaat {
    if (door.rol !== 'mathijs') throw new Error('een vervanging keurt alleen Mathijs goed');
    return standVan({ ...s, akkoord: door.naam });
}

/* ---------- PAKKET-05 Doosbeheerder ---------- */

export interface Doos { code: string; orderId: string; nummer: number; qr: string }
/** Eén code per doos, ook bij een herprint. De maker van de code komt van buiten; dubbele codes worden overgeslagen. */
export class Doosregister {
    readonly dozen: Doos[] = [];
    constructor(private maakCode: () => string, private basisUrl: string) {}
    voor(orderId: string, nummer: number): Doos {
        const er = this.dozen.find((d) => d.orderId === orderId && d.nummer === nummer);
        if (er) return er;
        for (let i = 0; i < 20; i++) {
            const code = this.maakCode();
            if (!code || this.dozen.some((d) => d.code === code)) continue;
            const d: Doos = { code, orderId, nummer, qr: `${this.basisUrl.replace(/\/+$/, '')}/${encodeURIComponent(code)}` };
            this.dozen.push(d);
            return d;
        }
        throw new Error('er kwam geen vrije dooscode');
    }
}
