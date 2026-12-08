/**
 * De cijfers van de blokken op Vandaag. Lukte het laden niet, dan null:
 * het blok toont dan een streepje in plaats van een verzonnen nul.
 */

const DAG = 86_400_000;

export interface Omzet { cents: number; aantal: number }

export interface WebshopRij { status: string; totaal_cents: number | null; betaald_at: string | null; created_at: string }
export interface ToonbankRij { status: string; omzet_incl_cents: number | null; gebeurd_at: string }
export interface MailRijKort { map: string }

function binnen(iso: string | null, nu: Date, dagen: number): boolean {
    if (!iso) return false;
    const t = Date.parse(iso);
    return Number.isFinite(t) && t > nu.getTime() - dagen * DAG && t <= nu.getTime();
}

/** Betaalde webshop-bestellingen van de laatste 30 dagen. */
export function webshopOmzet(rijen: WebshopRij[] | null, nu: Date): Omzet | null {
    if (!rijen) return null;
    const tel = rijen.filter((r) => r.status === 'betaald' && binnen(r.betaald_at ?? r.created_at, nu, 30));
    return { cents: tel.reduce((s, r) => s + (r.totaal_cents ?? 0), 0), aantal: tel.length };
}

/** Afgeronde toonbankbonnen van de laatste 7 dagen. */
export function toonbankOmzet(rijen: ToonbankRij[] | null, nu: Date): Omzet | null {
    if (!rijen) return null;
    const tel = rijen.filter((r) => r.status === 'afgerond' && binnen(r.gebeurd_at, nu, 7));
    return { cents: tel.reduce((s, r) => s + (r.omzet_incl_cents ?? 0), 0), aantal: tel.length };
}

/** Dezelfde mapnamen als het mailscherm. Overig en Verstuurd vragen niet om jou. */
const MAPPEN = [
    ['aanvragen', 'Aanvragen'], ['offertes', 'Offertes'], ['facturen', 'Facturen betalen'], ['vragen', 'Vragen'],
] as const;

export interface MailTelling { totaal: number; mappen: { map: string; naam: string; aantal: number }[] }

/** Open mail per map, alleen de mappen die om een antwoord of betaling vragen. */
export function mailTelling(rijen: MailRijKort[] | null): MailTelling | null {
    if (!rijen) return null;
    const mappen = MAPPEN.map(([map, naam]) => ({ map, naam, aantal: rijen.filter((r) => r.map === map).length }));
    return { totaal: mappen.reduce((s, m) => s + m.aantal, 0), mappen };
}
