/**
 * De opslag van de Toonbank-API — één interface, twee implementaties
 * (zoals src/lib/winkel/store.ts):
 *
 *   supabaseStore.ts   de echte: service-role client + de databasefuncties
 *                      uit 20261028130000_toonbank_apparaten (en later BA-8)
 *   geheugenStore.ts   in het geheugen, voor de tests van de routes en logica
 *
 * De logica (koppelen.ts, sessie.ts, …) kent alleen deze interface. De
 * organisatie komt altijd uit de apparaatsleutel: elke methode met orgId
 * krijgt die van de guard, nooit van de tablet.
 */

import type { EanOpslag } from '@/lib/winkel/eanKoppelen';
import type { BonKop, Meetregel } from './contract';

export type ToonbankRol = 'medewerker' | 'eigenaar';
export type SessieDoel = 'dienst' | 'vrij_overschrijden' | 'pakket_maken';

/** Een rij van toonbank_apparaten, zonder de hashes. */
export interface Apparaat {
    id: string;
    organization_id: string;
    naam: string;
    code: string;
    locatie: 'winkel' | 'event';
    ingetrokken_at: string | null;
    hoogste_volgnummer_gemeld: number;
    bevestigd_tot_volgnummer: number;
}

/** Een open koppelcode (toonbank_koppel_kandidaten). */
export interface KoppelKandidaat {
    apparaat_id: string;
    organization_id: string;
    koppelcode_hash: string;
}

/** Wat toonbank_koppel_af teruggeeft. */
export interface Koppeling {
    apparaat_id: string;
    organization_id: string;
    code: string;
    naam: string;
}

/** Een persoon uit personeel, met wat inloggen nodig heeft. Nooit naar de tablet. */
export interface Medewerker {
    id: string;
    organization_id: string;
    naam: string;
    actief: boolean;
    toonbank_rol: ToonbankRol | null;
    kds_pin_hash: string | null;
    kds_pin_lockout_until: string | null;
}

export interface InlogTeller {
    mislukt: number;
    over: number;
    /** Gezet als de persoon nu geblokkeerd is. */
    geblokkeerd_tot: string | null;
}

export interface NieuweSessie {
    organization_id: string;
    apparaat_id: string;
    medewerker_id: string;
    token_hash: string;
    rol: ToonbankRol;
    doel: SessieDoel;
    geldig_tot: string;
}

export interface Sessie {
    id: string;
    organization_id: string;
    apparaat_id: string;
    medewerker_id: string;
    rol: ToonbankRol;
    doel: SessieDoel;
    geldig_tot: string;
    beeindigd_at: string | null;
}

/** Wat toonbank_status teruggeeft (alles van GET status behalve contract). */
export interface StatusBron {
    servertijd: string;
    apparaat: { apparaat_id: string; code: string; naam: string };
    catalogus_versie: number;
    voorraad_versie: number;
    vrij_verloopt_at: string | null;
    afhaallijst_versie: number;
    wegzetten_open: number;
    wegzetten_binnen_24u: number;
    hoogste_volgnummer_gemeld: number;
    bevestigd_tot_volgnummer: number;
    hoogste_bon_volgnummer: number;
    instellingen: { alcohol_toegestaan: boolean; contant_aan: boolean; contant_limiet_cents: number; beschikbaar_grens: number };
    te_controleren: number;
}

export interface ApparaatGezien {
    volgnummer: number | null;
    app_versie: string | null;
    contract_versie: string | null;
}

/* ── BA-8: wat de databasefuncties teruggeven ───────────────────────────── */

/** Een artikel uit toonbank_catalogus, met de ruwe foto (de API maakt er een URL van). */
export interface CatalogusArtikelRuw {
    artikel_id: string;
    naam: string;
    prijs_cents: number;
    btw_pct: number;
    btw_verdeling: { pct: number; gewicht: number }[] | null;
    alcohol: boolean;
    groep: string | null;
    volgorde: number;
    favoriet: boolean;
    /** winkel_producten.foto van het product bij een één-slot-artikel (winkel-fotos). */
    foto: unknown;
    /** winkel_producten.foto_url (oud veld), als terugval. */
    foto_url_ruw: string | null;
    onderdelen: { product_id: string; hoeveelheid: number; eenheid: string }[];
    actief: boolean;
    kanalen: string[];
    /** Contract 1.4 (migratie 20261103120000); ontbreekt zonder die migratie. */
    verkoop_per?: string | null;
    /** 20261118130000_winkel_prijscode: het artikelnummer in de prijscode. */
    prijscode_nr?: string | null;
    kiloprijs_cents?: number | null;
    etiket?: Record<string, unknown> | null;
    /** 20261120120000_winkel_wegen_bij_afrekenen; ontbreken zonder die migratie. */
    wegen_bij_afrekenen?: boolean | null;
    tarra_g?: number | null;
}

/** Een open partij uit toonbank_partijen (contract 1.4). */
export interface PartijRuw {
    partij_id: string;
    product_id: string;
    artikel_ids: string[];
    leverancier: string | null;
    geleverd_op: string;
    productiedatum: string | null;
    tht: string;
    gestickerd: number;
}

export interface CatalogusRuw {
    versie: number;
    volledig: boolean;
    artikelen: CatalogusArtikelRuw[];
    producten: { product_id: string; naam: string; statiegeld_cents: number; voorraad_bijgehouden: boolean; alcohol: boolean }[];
    codes: { code: string; soort: 'ean' | 'plu'; artikel_id: string }[];
    groepen: { groep_id: string; naam: string; volgorde: number; open_prijs: boolean; btw_pct: number | null; alcohol: boolean }[];
}

/** Een rij uit de view winkel_wegzet_taken (BA-6). */
export interface WegzetTaakRij {
    order_id: number;
    nummer: string;
    naam: string | null;
    afhaalmoment: string | null;
    ophalen_binnen_24u: boolean;
    regels: { regel_id: number; artikel: string; aantal: number; producten: { product_id: string | null; naam: string | null; hoeveelheid: number; eenheid: string | null }[] }[];
}

export interface WegzetVraag {
    orgId: string;
    apparaatId: string;
    orderId: number;
    actie: 'apart' | 'ongedaan';
    gebeurtenisId: string;
    moment: string;
    medewerkerId: string;
    contractVersie: string | null;
    reden: string | null;
}

/** Wat toonbank_wegzet_vraag teruggeeft. */
export interface WegzetVraagRuw {
    journaal: 'nieuw' | 'bestond';
    soort: string;
    payload: Record<string, unknown>;
    /** {ok: true, uitkomst, order_id, nummer, boekingen, apart_gezet_at?} of {ok: false, sqlstate, melding, detail}. */
    resultaat: Record<string, unknown> | null;
}

/* ── BA-9: het journaal (eerst opslaan, dan verwerken) ──────────────────── */

export interface JournaalOpslag {
    orgId: string;
    apparaatId: string;
    /** De meldingen zoals de tablet ze stuurde (de envelop is al gecontroleerd). */
    meldingen: unknown[];
    contractVersie: string | null;
    /** Te oude app (contract §6.6): wel opslaan, als fout contract_verouderd. */
    verouderd: boolean;
    /**
     * De strenge controle (zod) vóór het opslaan: gebeurtenis_id (kleine letters) → wat er niet klopt.
     * Zo'n nieuwe melding komt meteen als fout (code schema) in het journaal (review M2, klein 12).
     */
    schemaFouten?: Record<string, string>;
}

export interface JournaalResultaat {
    gebeurtenis_id: string;
    journaal: 'nieuw' | 'bestond';
    journaal_id: number;
    /** De verwerk_status op dit moment (wacht, verwerkt, niet_nodig, fout, conflict, opgelost). */
    verwerking: string;
    soort: string;
}

/** Wat toonbank_journaal_opslaan teruggeeft. */
export interface JournaalOpslagRuw {
    resultaten: JournaalResultaat[];
    bevestigd_tot_volgnummer: number;
}

/** Eén verwerkte melding uit toonbank_verwerk_wachtrij. */
export interface VerwerktRij {
    journaal_id: number;
    gebeurtenis_id: string;
    soort: string;
    status: string;
    /** De producten waarvan de voorraad veranderde (voor de meldingen en het ververs-signaal). */
    product_ids: string[];
}

/* ── BA-10: ophalen en dagstaten ────────────────────────────────────────── */

export interface OphaalVraag {
    orgId: string;
    apparaatId: string;
    soort: 'order' | 'doos';
    orderId: number | null;
    code: string | null;
    gebeurtenisId: string;
    moment: string;
    medewerkerId: string;
    bonId: string | null;
    restMethode: 'pin' | 'contant' | null;
    restBedragCents: number | null;
    leeftijd: 'vastgesteld' | 'geweigerd' | null;
    /** leeftijd.at van de tablet; de database begrenst hem op nu (review M2, klein 11). */
    leeftijdAt: string | null;
    contractVersie: string | null;
}

/** Wat toonbank_ophaal_vraag teruggeeft. */
export interface OphaalVraagRuw {
    journaal: 'nieuw' | 'bestond';
    soort: string;
    payload: Record<string, unknown>;
    /** De uitkomst van winkel_order_ophalen of winkel_doos_ophalen, plus ok en rest_dubbel. */
    resultaat: Record<string, unknown> | null;
}

export interface DagstaatStand {
    status: string;
    verschillen: { veld: string; tablet_cents: number; ba_cents: number }[];
}

/** De envelop van een melding klopt niet (de database zegt 22023): 400 ongeldig_verzoek. */
export class OngeldigeMelding extends Error {
    constructor(melding: string, public readonly index: number | null = null) {
        super(melding);
        this.name = 'OngeldigeMelding';
    }
}

/* ── Contract 1.3: pinnen via de koppeling met de myPOS ─────────────────── */

export type PinStand = 'wacht' | 'gelukt' | 'mislukt' | 'geannuleerd';

/** Een rij van toonbank_pinbetalingen: per pinpoging hooguit één betaling bij myPOS. */
export interface Pinbetaling {
    organization_id: string;
    apparaat_id: string;
    poging_id: string;
    bon_id: string;
    bonnummer: string;
    bedrag_cents: number;
    mypos_terminal_id: string;
    mypos_payment_id: string | null;
    stand: PinStand;
    mypos_status: string | null;
    mypos_referentie: string | null;
    melding: string | null;
}

export type PinbetalingWijziging = Partial<Pick<Pinbetaling, 'mypos_payment_id' | 'stand' | 'mypos_status' | 'mypos_referentie' | 'melding'>>;

/* ── Contract 1.2: cadeaubonnen ─────────────────────────────────────────── */

export type CadeaubonStatusRuw = 'actief' | 'leeg' | 'verlopen' | 'geblokkeerd';

/** Wat toonbank_cadeaubon_opzoeken teruggeeft (al in de vorm van GET cadeaubonnen/{code}). */
export interface CadeaubonStand {
    code: string;
    status: CadeaubonStatusRuw;
    saldo_cents: number;
    gereserveerd_cents: number;
    beschikbaar_cents: number;
    waarde_cents: number;
    geldig_tot: string | null;
}

export interface CadeaubonReserveerVraag {
    orgId: string;
    apparaatId: string;
    /** Al genormaliseerd (hoofdletters, zonder spaties). */
    code: string;
    reserveringId: string;
    bonId: string;
    bedragCents: number;
    medewerkerId: string | null;
}

export type CadeaubonReserveerFout = 'cadeaubon_onbekend' | 'cadeaubon_geblokkeerd' | 'cadeaubon_verlopen' | 'cadeaubon_saldo_te_laag' | 'reservering_anders';

/** Wat toonbank_cadeaubon_reserveren teruggeeft. */
export type CadeaubonReserveerRuw =
    | { ok: true; reservering_id: string; code: string; bedrag_cents: number; beschikbaar_na_cents: number; verloopt_at: string }
    | { ok: false; fout: CadeaubonReserveerFout; beschikbaar_cents: number; geldig_tot?: string | null };

export interface CadeaubonVrijgeefVraag {
    orgId: string;
    apparaatId: string;
    code: string;
    reserveringId: string;
    medewerkerId: string | null;
}

/** Wat toonbank_cadeaubon_vrijgeven teruggeeft. */
export type CadeaubonVrijgeefRuw =
    | { ok: true; reservering_id: string; vrijgegeven: boolean; beschikbaar_cents: number }
    | { ok: false; fout: 'cadeaubon_onbekend' };

export interface ToonbankStore {
    /* ── Koppelen (BA-7a) ── */
    koppelKandidaten(): Promise<KoppelKandidaat[]>;
    /**
     * Een foute code van deze bron (SHA-256 van het IP-adres): de eerste 5 per 15 minuten tellen bij
     * alle open codes, na 25 vervalt een code. Geeft hoeveel codes daardoor vervielen.
     */
    koppelMislukt(bron: string | null): Promise<number>;
    /** Heeft deze bron al 5 foute codes in 15 minuten? Dan 429 zonder te proberen (review M2 klein 7). */
    koppelGeblokkeerd(bron: string): Promise<boolean>;
    /** null = de code was net niet meer open (verlopen, gebruikt, ingetrokken). */
    koppelAf(apparaatId: string, sleutelHash: string, sleutelPrefix: string): Promise<Koppeling | null>;

    /* ── Sleutel (BA-7b, de guard) ── */
    /** Op SHA-256 van de sleutel; ook een ingetrokken apparaat komt terug (dan ingetrokken_at gezet). */
    apparaatOpSleutel(sleutelHash: string): Promise<Apparaat | null>;

    /* ── Medewerkers en sessies (BA-7a) ── */
    /** Iedereen met een toonbank_rol en actief, op naam. */
    medewerkers(orgId: string): Promise<Pick<Medewerker, 'id' | 'naam' | 'toonbank_rol'>[]>;
    medewerker(orgId: string, id: string): Promise<Medewerker | null>;
    inlogcodeMislukt(orgId: string, medewerkerId: string, apparaatId: string): Promise<InlogTeller>;
    maakSessie(s: NieuweSessie): Promise<{ id: string }>;
    /** Op SHA-256 van het token, alleen binnen deze organisatie en dit apparaat. */
    sessieOpToken(orgId: string, apparaatId: string, tokenHash: string): Promise<Sessie | null>;

    /* ── Status (BA-7b) ── */
    /** Legt "laatst gezien" en het hoogste volgnummer vast en geeft de stand (toonbank_status). */
    status(orgId: string, apparaatId: string, gezien: ApparaatGezien): Promise<StatusBron>;

    /* ── Vragen en lijsten (BA-8) ── */
    catalogusVersie(orgId: string): Promise<number>;
    catalogus(orgId: string): Promise<CatalogusRuw>;
    /** winkel_voorraad_stand: de versie en het eerste moment waarop een reservering verloopt. */
    voorraadStand(orgId: string): Promise<{ versie: number; vrij_verloopt_at: string | null }>;
    /** toonbank_vrij: al in de vorm van het contract (VrijAntwoord). */
    vrij(orgId: string): Promise<{ versie: number; volledig: boolean; vrij_verloopt_at: string | null; producten: unknown[] }>;
    wegzetTaken(orgId: string): Promise<WegzetTaakRij[]>;
    wegzetVraag(v: WegzetVraag): Promise<WegzetVraagRuw>;
    /**
     * toonbank_afhaallijst: al in de vorm van het contract (AfhaallijstAntwoord). Met
     * metBestellingen (contract 1.4) ook de bestellingen uit de toonbank, met het veld bestelling.
     */
    afhaallijst(orgId: string, datum: string, metBestellingen?: boolean): Promise<{ versie: number; datum: string; orders: unknown[] }>;
    /** scan_resolve: {soort, code, …}. */
    scan(orgId: string, code: string): Promise<Record<string, unknown>>;

    /* ── Het journaal (BA-9) ── */
    /** toonbank_journaal_opslaan. Gooit OngeldigeMelding bij een kapotte envelop (niets opgeslagen). */
    journaalOpslaan(o: JournaalOpslag): Promise<JournaalOpslagRuw>;
    /** toonbank_verwerk_wachtrij: alles op wacht van deze tablet. */
    verwerkWachtrij(orgId: string, apparaatId: string): Promise<VerwerktRij[]>;
    /**
     * Wacht er iets van deze tablet dat nog niet (of alleen met een tijdelijke fout) is verwerkt?
     * Dan verwerkt GET status de wachtrij (review M2, klein 1). Een tegenbon die op zijn bon wacht telt niet.
     */
    wachtrijTeVerwerken(orgId: string, apparaatId: string): Promise<boolean>;

    /* ── Ophalen en dagstaten (BA-10) ── */
    /** toonbank_ophaal_vraag: een order of doos meegeven, idempotent op gebeurtenis_id. */
    ophaalVraag(v: OphaalVraag): Promise<OphaalVraagRuw>;
    /** toonbank_dagstaat_overzicht (GET dagstaat). */
    dagstaatOverzicht(orgId: string, apparaatId: string, datum: string): Promise<Record<string, unknown>>;
    /** Status en verschillen van een dagstaat; null als hij (nog) niet bestaat. */
    dagstaatStand(orgId: string, dagstaatId: string): Promise<DagstaatStand | null>;

    /* ── Contract 1.3: pinnen via de koppeling met de myPOS ── */
    /**
     * De myPOS-terminal van deze tablet (toonbank_apparaten.mypos_terminal_id), of null. Ook null
     * als de kolom nog niet bestaat (de migratie is nog niet gedraaid): dan staat de koppeling uit.
     */
    myposTerminal(orgId: string, apparaatId: string): Promise<{ terminal_id: string; naam: string } | null>;
    pinbetaling(orgId: string, pogingId: string): Promise<Pinbetaling | null>;
    /** Legt een nieuwe pinbetaling vast; bestond hij al (zelfde organisatie en poging_id), dan die. */
    maakPinbetaling(p: Pinbetaling): Promise<{ rij: Pinbetaling; nieuw: boolean }>;
    werkPinbetalingBij(orgId: string, pogingId: string, wijziging: PinbetalingWijziging): Promise<Pinbetaling | null>;

    /* ── Contract 1.2: cadeaubonnen (migratie 20261029120000) ── */
    /**
     * Staat betalen met een cadeaubon aan (winkel_instellingen.toonbank_cadeaubon_aan)? Onwaar als de
     * kolom nog niet bestaat (de migratie is nog niet gedraaid): dan staat het uit.
     */
    cadeaubonAan(orgId: string): Promise<boolean>;
    /** toonbank_cadeaubon_opzoeken; null als de code in deze organisatie niet bestaat. */
    cadeaubon(orgId: string, code: string): Promise<CadeaubonStand | null>;
    /** toonbank_cadeaubon_reserveren: idempotent op reservering_id. */
    cadeaubonReserveren(v: CadeaubonReserveerVraag): Promise<CadeaubonReserveerRuw>;
    /** toonbank_cadeaubon_vrijgeven: twee keer kan geen kwaad. */
    cadeaubonVrijgeven(v: CadeaubonVrijgeefVraag): Promise<CadeaubonVrijgeefRuw>;

    /* ── Contract 1.4: stickers (migratie 20261103120000) ── */
    /** winkel_instellingen.toonbank_gewicht_toegestaan; onwaar zonder de migratie. */
    gewichtToegestaan(orgId: string): Promise<boolean>;
    /** Stap K1: schrijft de kassa mee? Onwaar zolang de eigenaar het niet aanzet of de migratie er niet is. */
    metenAan(orgId: string): Promise<boolean>;
    /** Bewaart meetregels; een regel die er al is (zelfde meet_id) telt niet dubbel. Geeft het aantal nieuwe. */
    bewaarMeetregels(orgId: string, apparaatId: string, regels: Meetregel[]): Promise<number>;
    /** De reden van myPOS bij een mislukte pinbetaling. Mag mislukken: pinnen gaat voor. */
    zetPinReden(orgId: string, pogingId: string, reden: string): Promise<void>;
    /** toonbank_partijen: de open leveringen; leeg zonder de migratie. */
    partijen(orgId: string): Promise<PartijRuw[]>;

    /** De bedrijfsgegevens voor de kassabon (settings); null zonder bedrijfsnaam. */
    bonKop(orgId: string): Promise<BonKop | null>;

    /* ── Contract 1.4: pakjes van de slager binnenmelden (20261119120000, 20261119130000) ── */
    /** winkel_stuk_binnen_prijscode met het pakje_id als stuk-id: idempotent. */
    pakjeBinnen(v: PakjeBinnenVraag): Promise<PakjeBinnenRuw>;
    /** winkel_stuk_weg: onwaar als het stuk er niet (meer) ligt; ook onwaar zonder de migratie. */
    pakjeWeg(orgId: string, stukId: string): Promise<boolean>;
    /* ── Contract 1.4: streepjescodes koppelen vanaf de kassa ── */
    /** Het product achter een artikel, met wat nodig is om te zien of het een code mag krijgen; null als het artikel niet bestaat in deze organisatie. */
    codeArtikel(orgId: string, artikelId: string): Promise<CodeArtikelRuw | null>;
    /** De opslag van winkel_producten.ean voor deze organisatie (lib/winkel/eanKoppelen.ts). */
    eanOpslag(orgId: string): EanOpslag;
    /* ── Contract 1.4: kadopakketten en bestellingen ── */
    /** toonbank_pakket_maken: een pakket als artikel, met de goedkeuring van de eigenaar. Idempotent op gebeurtenis_id. */
    pakketMaken(v: PakketMakenVraag): Promise<PakketMakenRuw>;
    /** toonbank_bestelling_maken: een bestelling, betalen bij ophalen. Idempotent op gebeurtenis_id. */
    bestellingMaken(v: BestellingMakenVraag): Promise<BestellingMakenRuw>;
    /** toonbank_bestelling_wijzigen: een andere ophaaldag, of annuleren. */
    bestellingWijzigen(orgId: string, orderId: number, actie: 'verlengen' | 'annuleren', ophaaldag: string | null): Promise<BestellingWijzigRuw>;
}

/** Een regel van een pakket: een artikel uit de catalogus met een aantal. */
export interface PakketInhoud { artikel_id: string; aantal: number }

export interface PakketMakenVraag {
    orgId: string;
    apparaatId: string;
    gebeurtenisId: string;
    goedkeuringId: string;
    naam: string;
    prijsCents: number;
    inhoud: PakketInhoud[];
}

/** Wat toonbank_pakket_maken teruggeeft. goedkeuring_onjuist: verlopen, al gebruikt of niet van de eigenaar. */
export type PakketMakenRuw =
    | { uitkomst: 'aangemaakt'; artikel_id: string }
    | { uitkomst: 'ongeldig'; reden: string }
    | { uitkomst: 'goedkeuring_onjuist' };

export interface BestellingMakenVraag {
    orgId: string;
    gebeurtenisId: string;
    medewerkerId: string;
    naam: string;
    /** jjjj-mm-dd */
    ophaaldag: string;
    regels: ({ soort: 'artikel'; artikel_id: string; aantal: number } | { soort: 'pakket'; naam: string; prijs_cents: number; inhoud: PakketInhoud[] })[];
}

/** Wat toonbank_bestelling_maken teruggeeft. Bij te_weinig_vrij is er niets vastgelegd. */
export type BestellingMakenRuw =
    | { uitkomst: 'aangemaakt'; order_id: number; nummer: string }
    | { uitkomst: 'te_weinig_vrij'; tekorten: { product_id: string; naam: string; vrij: number; nodig: number }[] }
    | { uitkomst: 'ongeldig'; reden: string };

export interface BestellingWijzigRuw { uitkomst: 'verlengd' | 'geannuleerd' | 'al_opgehaald' | 'onbekend' }

export interface CodeArtikelRuw {
    artikel_id: string;
    verkoop_per: string | null;
    /** De onderdelen van het artikel (winkel_artikel_slots). */
    onderdelen: { product_id: string | null; hoeveelheid: number }[];
    /** Het product van het enige onderdeel, als er precies één is. */
    product: { id: string; naam: string; actief: boolean; eenheid: string; binnen_per_sticker: boolean; prijscode_nr: string | null } | null;
}

export interface PakjeBinnenVraag { orgId: string; stukId: string; code: string; tht: string; productId: string | null }

/** Wat winkel_stuk_binnen_prijscode teruggeeft, plus de twee fouten die hij gooit. */
export type PakjeBinnenRuw =
    | { uitkomst: 'binnen'; stuk_id: string; product_id: string; naam: string; plu: string; prijs_cents: number; tht: string }
    | { uitkomst: 'onbekend'; plu: string; prijs_cents: number }
    | { uitkomst: 'controlecijfer' }
    | { uitkomst: 'geen_prijscode' }
    /** 23505: de PLU hoort al bij een ander product (of het pakje_id is elders gebruikt). */
    | { uitkomst: 'nummer_bezet'; melding: string }
    /** P0002: het product_id bestaat niet in deze organisatie. */
    | { uitkomst: 'product_onbekend' };
