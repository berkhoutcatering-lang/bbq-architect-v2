/**
 * Tekort afhandelen (T04): VERSCHIL-03, 04 en 05, licht gebouwd. Eén melding
 * met bewijs; Mathijs handelt af en verstuurt zelf. Zuiver, geen AI: een vast
 * sjabloon is hier genoeg (H5, Regel of AI).
 */
import type { hertelling } from './ontvangst';

export interface Claimgegevens { leverancier: string | null; factuurnummer: string | null; product: string; verwacht: number; hertelling: ReturnType<typeof hertelling> }

/* ---------- VERSCHIL-03 Claimschrijver ---------- */

export function schrijfClaim(c: Claimgegevens): { status: 'concept'; onderwerp: string; tekst: string } | { geenConcept: string } {
    if (!('vast' in c.hertelling)) return { geenConcept: 'het verschil is nog niet herteld' };
    if (c.hertelling.verschil <= 0) return { geenConcept: 'er is geen tekort' };
    if (!c.leverancier || !c.factuurnummer) return { geenConcept: 'leverancier of factuurnummer ontbreekt' };
    const n = c.hertelling.verschil;
    return {
        status: 'concept', onderwerp: `Factuur ${c.factuurnummer}: ${n} te weinig geleverd`,
        tekst: `Hallo ${c.leverancier},\n\nBij het uitpakken van factuur ${c.factuurnummer} kwamen we ${n} stuks ${c.product} tekort. Op de factuur staan er ${c.verwacht}, wij telden er twee keer ${c.hertelling.vast}. Kunnen jullie die ${n} nog leveren of crediteren?\n\nGroet,\nMathijs\nHop & Bites`,
    };
}

/* ---------- VERSCHIL-04 Afhandelaar ---------- */

export type Claimkeuze = 'nalevering' | 'credit' | 'later';
export interface Claim { id: string; dossierId: string; aantal: number; open: number; keuze: Claimkeuze | null; geopendOp: string; verwerkt: string[] }

export function kiesAfhandeling(c: Claim, keuze: Claimkeuze, door: string): Claim {
    if (door !== 'mathijs') throw new Error('alleen Mathijs kiest hoe een tekort wordt afgehandeld');
    return { ...c, keuze };
}
/** Zonder keuze (of met "later") blijft de claim open, en na een dag staat hij bovenaan. */
export function claimstand(c: Claim, nu: string): { open: boolean; wachtOp: string | null; bovenaan: boolean } {
    if (c.open === 0) return { open: false, wachtOp: null, bovenaan: false };
    const wachtOp = c.keuze === 'nalevering' ? `nieuwe ontvangst van ${c.open}` : c.keuze === 'credit' ? `creditnota voor ${c.open}` : null;
    return { open: true, wachtOp, bovenaan: wachtOp === null && Date.parse(nu) - Date.parse(c.geopendOp) >= 86_400_000 };
}

/* ---------- VERSCHIL-05 Restantbewaker ---------- */

/** Sluit alleen het deel met bewijs. Hetzelfde bewijs telt één keer; te veel gaat niet onder nul maar wordt gemeld. */
export function verwerkBewijs(c: Claim, b: { id: string; aantal: number }): { claim: Claim; melding: string | null } {
    if (c.verwerkt.includes(b.id) || b.aantal <= 0) return { claim: c, melding: null };
    const dicht = Math.min(c.open, b.aantal);
    return { claim: { ...c, open: c.open - dicht, verwerkt: [...c.verwerkt, b.id] }, melding: b.aantal > dicht ? `${b.aantal - dicht} meer dan er openstond` : null };
}
