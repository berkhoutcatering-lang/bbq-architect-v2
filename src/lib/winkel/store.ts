/**
 * De opslag van de kassa — één interface, twee implementaties.
 *
 *   supabaseStore.ts   de echte: service-role client + de databasefuncties
 *                      die tellen en schrijven onder vergrendeling
 *   geheugenStore.ts   in het geheugen, voor de route-tests
 *
 * De service (kassa.ts) kent alleen deze interface. Wat atomair moet zijn
 * (plaatsen, betaalpoging starten, betaling bevestigen) is hier één aanroep,
 * zodat de route nooit "eerst lezen, dan schrijven" hoeft te doen.
 */
import type { Artikel, Component, Instellingen, MomentRij, Product, Regelintern, Slot } from './rekenen';
import type { Betaalwijze, Leverwijze, Orderstatussoort } from './types';
import type { PakjesProduct, VoorraadStand, VrijArtikel, VrijProduct } from './vrij';
export type { PakjesProduct } from './vrij';

export interface Tenant {
    orgId: string;
    slug: string;
    bedrijfsnaam: string;
    email: string | null;
    telefoon: string | null;
    brandColor: string | null;
    ondertitel: string | null;
}

export interface Bronnen {
    artikelen: Artikel[];
    momenten: MomentRij[];
    /** Producten (met bezetting) en slots — de templates van pakketten en plank. */
    producten: Product[];
    slots: Slot[];
    instellingen: Instellingen & { site_url: string | null; qr_basis_url?: string | null };
}

export interface OrderRij {
    id: number;
    organization_id: string;
    nummer: string;
    token: string;
    sleutel: string;
    status: Orderstatussoort;
    status_reden: string | null;
    leverwijze: Leverwijze;
    moment_id: string | null;
    contact_naam: string;
    contact_email: string;
    contact_telefoon: string | null;
    adres: { straat: string; postcode: string; plaats: string } | null;
    opmerking: string | null;
    subtotaal_cents: number;
    leverkosten_cents: number;
    totaal_cents: number;
    btw_cents: Record<string, number>;
    reservering_tot: string;
    terug_url: string;
    betaalpoging: number;
    mypos_order_id: string | null;
    mypos_trnref: string | null;
    betaald_cents: number | null;
    betaald_at: string | null;
    betaalmethode: string | null;
    refund_status: 'nodig' | 'gelukt' | 'mislukt' | null;
    refund_fout: string | null;
    mail_status: 'niet_verstuurd' | 'verstuurd' | 'mislukt';
    mail_fout: string | null;
    created_at: string;
    /* Vakjes (plan §2.3): wat er uit de opmerking gelezen is en hoe het plaatsen ging. */
    wensen: Wensen | null;
    wensen_bron: WensenBron | null;
    plaatsing_status: PlaatsingStatus | null;
    plaatsing_fout: string | null;
    plaatsing_at: string | null;
    /* Sinterklaas S5: twee betaalwijzen. Status blijft 'betaald' zodra het
       online deel binnen is; het restbedrag wordt aan de balie geboekt. */
    betaalwijze: Betaalwijze;
    nu_te_betalen_cents: number;
    rest_cents: number;
    rest_betaald_at: string | null;
    rest_betaalmethode: 'contant' | 'pin' | null;
    /* BA-2: de laatste 18+-weigering aan de balie (niets meegegeven). */
    leeftijd_geweigerd_at?: string | null;
    leeftijd_geweigerd_door?: string | null;
    /** Waar de bestelling vandaan kwam: leeg of 'website', of zelf ingevoerd (mail, telefoon, balie, anders). */
    bron?: string | null;
}

/** Wat uit de opmerking van de klant gelezen is. Staat altijd naast het origineel. */
export interface Wensen {
    vegetarisch: number;
    veganistisch: number;
    glutenvrij: number;
    allergenen: string[];
    overig: string[];
}
export type WensenBron = 'geen' | 'ai' | 'handmatig' | 'mislukt';
export type PlaatsingStatus = 'geplaatst' | 'vaste_bak' | 'mislukt';

export interface OrderRegelRij {
    id: number;
    artikel_id: string;
    slug: string;
    naam: string;
    aantal: number;
    eenheid: string;
    stuk_cents: number;
    bedrag_cents: number;
    btw_pct: number;
    moment_id: string | null;
    eenheden: number;
    voorraad_eenheden: number;
    afhaalmoment_tekst: string | null;
    /** De dag van het vakje (plan §2.2). Altijd gevuld. */
    klaar_op: string;
    /** Het event waarin deze regel is geplaatst; leeg = vaste bak of nog niet geplaatst. */
    event_id: number | null;
    klaargezet_at: string | null;
    /** Afgehaald aan de balie (W3); de geheugen-opslag gebruikt het voor WV011 (BA-6). */
    opgehaald_at?: string | null;
    /** Btw per tarief van deze regel (S6); null bij oude regels. */
    btw_cents: Record<string, number> | null;
    /** 18+ op het moment van bestellen. */
    alcohol: boolean;
}

/** Eén component van een regel zoals vastgelegd bij het plaatsen (S2/S7). */
export interface ComponentRij extends Component {
    id: number;
    order_regel_id: number;
}

/* ── Vakjes (plan §4) ─────────────────────────────────────────────────────── */

export interface EventVakje {
    id: number;
    winkel_moment_id: string;
    name: string;
}

export interface NieuwEvent {
    orgId: string;
    momentId: string;
    naam: string;
    datum: string;
    van: string | null;
    tot: string | null;
}

export interface EventTotalen {
    guests: number;
    veg_guests: number;
    vegan_guests: number;
    gluten_free_guests: number;
    /** De gekoppelde gerecht-uuid's — de vorm die de MEP en bulkSchedule lezen. */
    menu: string[];
    /** Per gerecht-uuid het aantal. */
    menu_gasten: Record<string, number>;
    notitie: string;
}

export interface RegelOpEvent {
    regel: OrderRegelRij;
    order: Pick<OrderRij, 'id' | 'nummer' | 'contact_naam' | 'opmerking' | 'wensen' | 'bron'>;
}

export interface NieuweOrder {
    orgId: string;
    sleutel: string;
    token: string;
    leverwijze: Leverwijze;
    momentId: string | null;
    contact: { naam: string; email: string; telefoon: string };
    adres: { straat: string; postcode: string; plaats: string } | null;
    opmerking: string;
    subtotaalCenten: number;
    leverkostenCenten: number;
    totaalCenten: number;
    btwCenten: Record<string, number>;
    terugUrl: string;
    regels: Regelintern[];
    betaalwijze: Betaalwijze;
    nuTeBetalenCenten: number;
    restCenten: number;
}

/** De codes van de databasefuncties (zie de migraties). WK008 = groep vol (A7), WK009 = product op. */
export type OpslagCode = 'WK001' | 'WK002' | 'WK003' | 'WK004' | 'WK005' | 'WK006' | 'WK007' | 'WK008' | 'WK009' | 'onbekend';

export type OpslagUitkomst<T> = { ok: true; waarde: T } | { ok: false; code: OpslagCode; detail?: string };

/** Wat de beschikbaarheidsroute nodig heeft (BA-5b). */
export interface Beschikbaarheidsbron {
    /** Gelezen vóór de artikelen: zo hoort een antwoord nooit bij een oudere versie dan zijn getallen. */
    stand: VoorraadStand;
    /** winkel_instellingen.beschikbaar_grens (standaard 5). */
    grens: number;
    artikelen: VrijArtikel[];
    /** Per product: vrij en of hij wordt bijgehouden (winkel_vrij_producten). Voor "bijna op" (V3). */
    producten: VrijProduct[];
    /** Het eigen minimum per product (winkel_producten.drempel); ontbreekt = geen eigen minimum. */
    drempels: Record<string, number | null>;
    slots: Slot[];
    /** Per pakje bijgehouden producten (laadPakjes). */
    pakjes: PakjesProduct[];
}

export interface WinkelStore {
    laadTenant(slug: string): Promise<Tenant | null>;
    /** null = deze organisatie heeft geen kassa (geen winkel_instellingen). */
    laadBronnen(orgId: string): Promise<Bronnen | null>;
    laadMoment(id: string): Promise<MomentRij | null>;

    vindOrderOpSleutel(orgId: string, sleutel: string): Promise<OrderRij | null>;
    vindOrderOpToken(orgId: string, token: string): Promise<OrderRij | null>;
    /** Op ordernummer (HB-2026-0042); het OrderID richting myPOS is nummer + '-' + poging. */
    vindOrderOpNummer(orgId: string, nummer: string): Promise<OrderRij | null>;
    laadRegels(orderId: number): Promise<OrderRegelRij[]>;
    /** De componenten van de regels van één order (S2/S7). */
    laadComponenten(orderId: number): Promise<ComponentRij[]>;
    /** De balie boekt het restbedrag (S5). Idempotent; alleen een order van deze organisatie (BA-10: winkel_boek_rest met p_org). */
    boekRest(orgId: string, orderId: number, methode: 'contant' | 'pin'): Promise<'geboekt' | 'al_geboekt' | 'geen_rest' | 'niet_betaald' | 'onbekend'>;

    /** Atomair: idempotentie op sleutel, capaciteit/voorraad tellen, nummer uitgeven, schrijven. */
    plaatsOrder(order: NieuweOrder): Promise<OpslagUitkomst<OrderRij>>;
    /** Atomair: (opnieuw) op 'wacht' met verse reservering en een OrderID voor myPOS. */
    startBetaalpoging(orderId: number): Promise<OpslagUitkomst<OrderRij>>;
    /** Atomair en idempotent: betaald / al_betaald / vol (verlopen en geen plek meer). */
    bevestigBetaling(orderId: number, b: { trnref: string | null; centen: number | null; methode: string | null }): Promise<'betaald' | 'al_betaald' | 'vol' | 'onbekend'>;
    zetStatus(orderId: number, status: Orderstatussoort, reden?: string | null): Promise<void>;

    /** false = dit bericht is al eerder gezien. */
    registreerBetaalbericht(orgId: string, referentie: string, methode: string, payload: unknown, orderId: number | null): Promise<boolean>;
    noteerBetaalberichtUitkomst(orgId: string, referentie: string, uitkomst: string): Promise<void>;
    noteerRefund(orderId: number, status: 'gelukt' | 'mislukt', fout?: string | null): Promise<void>;
    noteerMail(orderId: number, status: 'verstuurd' | 'mislukt', fout?: string | null): Promise<void>;

    /* ── Vakjes (plan §4) ── */
    /** Alle artikelen van de organisatie, met hun koppeling (gerecht / voorraad-item / dieet). */
    laadArtikelen(orgId: string): Promise<Artikel[]>;
    /** Het event van dit afhaalmoment, of een nieuw. Bij een botsing wint de eerste; de tweede leest die. */
    vindOfMaakEvent(e: NieuwEvent): Promise<EventVakje>;
    werkRegelsBij(orderId: number, wijzigingen: { id: number; klaar_op: string; event_id: number | null }[]): Promise<void>;
    /** Alle regels van betaalde orders op dit event, met wat de hertelling van de order nodig heeft. */
    laadBetaaldeRegelsOpEvent(eventId: number): Promise<RegelOpEvent[]>;
    werkEventTotalenBij(eventId: number, t: EventTotalen): Promise<void>;
    noteerPlaatsing(orderId: number, status: PlaatsingStatus, fout?: string | null): Promise<void>;

    /* ── Vrij (plan v5, BA-5a/5b) ── */
    /**
     * Ligt er / gereserveerd / vrij per product van de organisatie, in één
     * aanroep (winkel_vrij_producten). Gooit bij een fout: een getal wordt
     * nooit geraden.
     */
    laadVrij(orgId: string): Promise<VrijProduct[]>;
    /**
     * Producten die per pakje worden bijgehouden (Veerbeek, prijscode 21…):
     * hoeveel pakjes er nu in de winkel liggen. Alleen producten waarvan ooit
     * een pakje is binnengemeld (winkel_stuks, bron prijscode). Voorraad uit
     * scans, docs/voorraad-bouwplan.md §6.4. Gooit bij een fout.
     */
    laadPakjes(orgId: string): Promise<PakjesProduct[]>;
    /**
     * Voor de website: eerst de voorraadstand, dan vrij per artikel, en de
     * grens. null = deze organisatie heeft geen kassa. Gooit bij een fout.
     */
    laadBeschikbaarheid(orgId: string): Promise<Beschikbaarheidsbron | null>;

    /* ── Kerst-Box zonder online betalen (kerst.ts) ── */
    /** Een afhaaldag zonder grens en zonder tijdvak. null = mislukt. */
    maakMoment(m: { orgId: string; groep: string; datum: string }): Promise<MomentRij | null>;
    /** Lead en "weet het nog niet precies" op de order zetten. */
    markeerKerstOrder(orderId: number, k: { leadId: number; onzeker: boolean }): Promise<void>;
}
