/**
 * Mag er een aantal staan, en zo nee, wat mist er? Puur. Hier wordt niets nieuws
 * gerekend: het aantal komt uit een regel die er al is.
 *
 *   zelf op de lijst gezet  → dat aantal
 *   er is een minimum       → bestelVoorstel (minimum, aanvullen tot)
 *   geen minimum, wel een getelde voorraad en minstens 7 dagen verkoop
 *                           → bijnaOp (genoeg voor twee weken), min wat onderweg is
 *   anders                  → geen aantal, wel wat er mist
 */
import { bijnaOp, dagenTussen, VERKOOP_DAGEN } from '@/lib/kantoor/week/week';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';
import { bestelVoorstel, handmatigeRegel, nodigZin, opEenheden, type BestelProduct, type BestelRegel } from '@/lib/winkel/bestellen';
import { beschikbaar, hoeveelheidKort } from '@/lib/winkel/voorraad';
import type { Verkoop } from './verkoop';

export type Mist = 'voorraad' | 'minimum' | 'verkoop' | 'besteleenheid' | 'prijs' | 'leverancier';
export const MIST_TEKST: Record<Mist, string> = {
    voorraad: 'voorraad', minimum: 'minimum', verkoop: 'genoeg dagen verkoop', besteleenheid: 'besteleenheid', prijs: 'prijs', leverancier: 'leverancier',
};
/** Waar het aantal vandaan komt. */
export type Herkomst = 'recepten' | 'minimum' | 'verkoop' | 'zelf';

export interface TeBeoordelen extends BestelProduct {
    bestel_handmatig: number | null;
    leverancier_id: number | null;
}
export interface Oordeel {
    /** null = geen aantal: er is niets nodig (`mist` leeg) of het is niet te berekenen. */
    regel: BestelRegel | null;
    herkomst: Herkomst | null;
    mist: Mist[];
    uitleg: string;
    /** Verkocht per week; null = nog te kort bijgehouden om iets te zeggen. */
    perWeek: number | null;
}

const MIN_DAGEN = 7;
const rond = (n: number) => Math.round(n * 1000) / 1000;

/** Per product hoeveel er in de gemeten dagen verkocht is, met de dagen waarover dat gaat. */
export function verkoopVan(v: Verkoop | null, productId: string, nu: Date): { afboekingen: Verkoop['afboekingen']; sinds: string | null; dagen: number } {
    if (!v?.sinds) return { afboekingen: [], sinds: null, dagen: 0 };
    const eigen = v.begonnen.get(productId), sinds = eigen && eigen > v.sinds ? eigen : v.sinds;
    return { afboekingen: v.afboekingen.filter((a) => a.winkel_product_id === productId), sinds, dagen: Math.min(VERKOOP_DAGEN, dagenTussen(sinds, amsterdamDag(nu))) };
}

/** Wat er aan een regel mét een aantal nog ontbreekt. Het aantal blijft staan; de lezer weet waar hij op moet letten. */
function aanvulling(p: TeBeoordelen): Mist[] {
    return [
        ...(p.bestel_hoeveelheid && p.bestel_hoeveelheid > 0 ? [] : ['besteleenheid' as const]),
        ...(p.bestel_prijs_cents == null ? ['prijs' as const] : []),
        ...(p.leverancier_id == null ? ['leverancier' as const] : []),
    ];
}

export function beoordeel(p: TeBeoordelen, onderweg: number, verkoop: Verkoop | null, nu: Date): Oordeel {
    const k = (n: number) => hoeveelheidKort(n, p.eenheid);
    const v = verkoopVan(verkoop, p.id, nu);
    const rij = { id: p.id, naam: p.naam, eenheid: p.eenheid, bestel_handmatig: null };
    /* Bij een lege plank noemt de bestaande regel altijd wat er per week weggaat; zo is er maar één som voor de verkoop. */
    const perWeek = v.dagen < MIN_DAGEN ? null : bijnaOp([{ ...rij, voorraad: 0 }], v.afboekingen, v.sinds, nu)[0]?.perWeek ?? 0;
    const wel = (regel: BestelRegel, herkomst: Herkomst): Oordeel => ({ regel, herkomst, mist: aanvulling(p), uitleg: regel.uitleg, perWeek });
    const niet = (uitleg: string, mist: Mist[] = []): Oordeel => ({ regel: null, herkomst: null, mist, uitleg, perWeek });

    if (p.bestel_handmatig != null) return wel(handmatigeRegel(p, p.bestel_handmatig, onderweg), 'zelf');
    const vrij = beschikbaar(p);
    if (vrij == null) return niet('Nog niet geteld, dus er is niet te zeggen of dit op raakt.', ['voorraad', ...(p.minimum == null ? ['minimum' as const] : [])]);
    if (p.minimum != null) {
        const r = bestelVoorstel(p, onderweg);
        return r ? wel(r, 'minimum') : niet('Boven het minimum.');
    }
    if (perWeek === null) return niet(`Geen minimum, en de verkoop ${!v.sinds ? 'is nog niet' : v.dagen < 1 ? 'wordt pas sinds vandaag' : `is pas ${v.dagen === 1 ? '1 dag' : `${v.dagen} dagen`}`} bijgehouden. Na ${MIN_DAGEN} dagen kan het kantoor rekenen.`, ['minimum', 'verkoop']);
    if (perWeek === 0) return niet(`Geen minimum, en in de laatste ${v.dagen} dagen niets verkocht.`, ['minimum']);
    const op = bijnaOp([{ ...rij, voorraad: vrij }], v.afboekingen, v.sinds, nu)[0];
    if (!op) return niet('Er ligt nog voor een week of langer.');
    /* Onder nul is er al meer besteld dan er ligt; dat komt er bovenop. */
    const nodig = rond(op.voorstel + Math.max(0, -vrij) - onderweg);
    if (nodig <= 0) return niet('Er is al genoeg onderweg.');
    const regel = opEenheden(p, nodig);
    const delen = [`${k(vrij)} vrij`, ...(onderweg > 0 ? [`${k(onderweg)} onderweg`] : []), `${k(op.perWeek)} per week verkocht (${v.dagen} dagen)`, 'genoeg voor twee weken'];
    return wel({ ...regel, uitleg: `${delen.join(' · ')} → ${nodigZin(regel)}`, beschikbaar: vrij, onderweg, minimum: null, aanvullen_tot: null }, 'verkoop');
}
