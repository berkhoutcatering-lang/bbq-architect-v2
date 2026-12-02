/**
 * Kadopakketten en bestellingen aan de toonbank (contract toonbank/v1 1.4).
 *
 *   POST pakketten                          → maakPakket: een kant-en-klaar pakket als artikel
 *   POST bestellingen                       → maakBestelling: betalen bij ophalen, met reservering
 *   POST bestellingen/{order_id}/verlengen  → wijzigBestelling: een andere ophaaldag
 *   POST bestellingen/{order_id}/annuleren  → wijzigBestelling: de reservering vervalt
 *
 * BBQ Architect beslist en rekent: de database (migratie 20261202120000) controleert de
 * goedkeuring van de eigenaar, de inhoud, "vrij" voor alle onderdelen samen en de btw-verdeling.
 * Hier: de uitkomst in de vorm van het contract, plus de versies die de tablet nodig heeft om
 * catalogus en vrij opnieuw op te halen. De versies gaan pas omhoog bij het vastleggen, dus ze
 * worden na de aanroep apart gelezen.
 */
import type {
    BestellingAntwoord, BestellingVerzoek, BestellingWijzigAntwoord, PakketAntwoord, PakketVerzoek,
} from './contract';
import type { ToonbankStore } from './store';
import { gelukt, mislukt, type Uitkomst } from './uitkomst';
import { catalogusAntwoord } from './vragen';

export interface BestellingContext {
    orgId: string;
    apparaatId: string;
    medewerkerId: string;
}

export async function maakPakket(store: ToonbankStore, ctx: BestellingContext, v: PakketVerzoek, supabaseUrl: string | null): Promise<Uitkomst<PakketAntwoord>> {
    const r = await store.pakketMaken({
        orgId: ctx.orgId, apparaatId: ctx.apparaatId, gebeurtenisId: v.gebeurtenis_id.toLowerCase(), goedkeuringId: v.goedkeuring_id.toLowerCase(),
        naam: v.naam, prijsCents: v.prijs_cents, inhoud: v.inhoud,
    });
    if (r.uitkomst === 'goedkeuring_onjuist') {
        return mislukt('eigenaarcode_onjuist', 'De goedkeuring van de eigenaar is verlopen of al gebruikt. Laat de eigenaar opnieuw de code invoeren.');
    }
    if (r.uitkomst === 'ongeldig') return gelukt({ uitkomst: 'ongeldig', reden: r.reden });

    // Het nieuwe artikel zoals het in de catalogus staat, met de catalogusversie van daarna.
    const catalogus = catalogusAntwoord(await store.catalogus(ctx.orgId), supabaseUrl);
    const artikel = catalogus.artikelen.find((a) => a.artikel_id === r.artikel_id);
    if (!artikel) {
        return gelukt({ uitkomst: 'ongeldig', reden: 'Het pakket staat niet (meer) in de catalogus. Kijk het na in BBQ Architect.' });
    }
    return gelukt({ uitkomst: 'aangemaakt', artikel, catalogus_versie: catalogus.versie });
}

export async function maakBestelling(store: ToonbankStore, ctx: BestellingContext, v: BestellingVerzoek): Promise<Uitkomst<BestellingAntwoord>> {
    const r = await store.bestellingMaken({
        orgId: ctx.orgId, gebeurtenisId: v.gebeurtenis_id.toLowerCase(), medewerkerId: ctx.medewerkerId,
        naam: v.naam, ophaaldag: v.ophaaldag, regels: v.regels,
    });
    if (r.uitkomst === 'aangemaakt') {
        const stand = await store.voorraadStand(ctx.orgId);
        return gelukt({ uitkomst: 'aangemaakt', order_id: Number(r.order_id), nummer: String(r.nummer), voorraad_versie: stand.versie });
    }
    if (r.uitkomst === 'te_weinig_vrij') {
        return gelukt({
            uitkomst: 'te_weinig_vrij',
            tekorten: r.tekorten.map((t) => ({ product_id: t.product_id, naam: t.naam || 'Onbekend', vrij: Number(t.vrij), nodig: Number(t.nodig) })),
        });
    }
    return gelukt({ uitkomst: 'ongeldig', reden: r.reden });
}

/**
 * Verlengen of annuleren. Twee keer kan geen kwaad: nog een keer annuleren geeft weer
 * "geannuleerd". Een order die niet van de toonbank komt, niet bestaat of (bij verlengen) al
 * geannuleerd is, geeft "onbekend".
 */
export async function wijzigBestelling(
    store: ToonbankStore, ctx: BestellingContext, orderId: number | null, actie: 'verlengen' | 'annuleren', ophaaldag: string | null,
): Promise<Uitkomst<BestellingWijzigAntwoord>> {
    const r = orderId === null ? { uitkomst: 'onbekend' as const } : await store.bestellingWijzigen(ctx.orgId, orderId, actie, ophaaldag);
    const stand = await store.voorraadStand(ctx.orgId);
    return gelukt({ uitkomst: r.uitkomst, voorraad_versie: stand.versie });
}

/** Een order-ID uit het adres, of null. */
export function orderIdUit(ruw: string | undefined): number | null {
    return /^\d{1,15}$/.test(ruw ?? '') && Number(ruw) > 0 ? Number(ruw) : null;
}
