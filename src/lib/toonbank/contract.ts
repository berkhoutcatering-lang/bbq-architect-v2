/**
 * Contract toonbank/v1, versie 1.3.0 — de kant van BBQ Architect (BA-7b; 1.2: cadeaubonnen; 1.3: pinnen via de koppeling met de myPOS).
 *
 * Bron: hopbites-toonbank/docs/datacontract-toonbank-v1.md (1.1.0-ontwerp)
 * en de zod-schema's in hopbites-toonbank/packages/kern/src/contract/ (branch
 * feat/tb-skelet). BBQ Architect heeft eigen schema's (dit bestand): de
 * Toonbank-repo is een aparte, privé repo zonder gedeeld pakket. Dat ze
 * hetzelfde zeggen, bewaakt contract.test.ts: elk voorbeeldbericht uit
 * contract/v1/voorbeelden (gekopieerd naar ./contract/voorbeelden, met
 * MANIFEST.sha256) parse't hier, zonder onbekende velden, en de hashes zijn
 * vastgepind. Verandert een voorbeeld aan één kant, dan faalt de andere kant.
 *
 * Elk antwoord van /api/toonbank/v1 wordt in de tests tegen deze schema's
 * gelegd; de routes zelf valideren de verzoeken van de tablet ermee.
 */
import { z } from 'zod';
import { MeetregelsAntwoord, MeetregelsVerzoek } from './contractMeten';

export * from './contractMeten';

/* ═══ Versie en headers (contract §3.1, §6) ═══════════════════════════════ */

/** De versie die BBQ Architect spreekt. */
export const CONTRACT_HUIDIG = '1.4.0';
/**
 * Een tablet met een lagere x-toonbank-contract krijgt 426 contract_verouderd. 1.1.0: de
 * Toonbank-app is vanaf het begin op 1.1.0 gebouwd (kern CONTRACT_VERSIE) en het voorbeeld
 * status.json zegt minimaal 1.1.0; een 1.0.0-app bestaat niet (review M2, klein 12).
 */
export const CONTRACT_MINIMAAL = '1.1.0';

export const HEADERS = {
    sleutel: 'x-toonbank-sleutel',
    contract: 'x-toonbank-contract',
    app: 'x-toonbank-app',
    medewerker: 'x-toonbank-medewerker',
} as const;

/** Contant betalen kan alleen onder € 3.000 (Wwft, sinds 1 januari 2026). */
export const CONTANT_GRENS_CENTS = 300_000;

/* ═══ Bouwstenen (contract §0) ════════════════════════════════════════════ */

export const Uuid = z.uuid();
export const Moment = z.iso.datetime({ offset: true });
export const Datum = z.iso.date();
export const Cents = z.int();
export const PositieveCents = z.int().nonnegative();
export const BtwPct = z.int().min(0).max(100);
export const OrderId = z.int().positive();
export const Ordernummer = z.string().min(1);
export const Bonnummer = z.string().regex(/^T\d+-\d{6,}$/, 'bonnummer zoals T1-000412');
export const ApparaatCode = z.string().regex(/^T\d+$/, 'apparaatcode zoals T1');
export const Versie = z.int().nonnegative();
export const Volgnummer = z.int().positive();
export const Aantal = z.int();
export const Hoeveelheid = z.number().positive();
export const Eenheid = z.enum(['stuk', 'gram']);
export const VoorraadGetal = z.number();

export const Onderdeel = z.object({
    product_id: Uuid,
    hoeveelheid: Hoeveelheid,
    eenheid: z.string().min(1),
});

export const Leeftijd = z.object({
    uitkomst: z.enum(['vastgesteld', 'geweigerd']),
    at: Moment,
});

export const Betaalmethode = z.enum(['pin', 'contant']);

/** Hoe een bon betaald is: ook met een cadeaubon (contract 1.2). Ophalen en rest blijven pin of contant. */
export const BonBetaalmethode = z.enum(['pin', 'contant', 'cadeaubon']);

/** De code op een cadeaubon (contract 1.2): hoofdletters, cijfers en streepjes, zoals Cadeauboncode in kern. */
export const Cadeauboncode = z
    .string()
    .trim()
    .min(4)
    .max(40)
    .regex(/^[A-Z0-9-]+$/, 'hoofdletters, cijfers en streepjes');

/**
 * Maakt van wat er ingetikt of gescand is een code: spaties weg, hoofdletters, een adres wordt het
 * laatste stuk. Letterlijk normaliseerCadeauboncode uit kern (packages/kern/src/contract/cadeaubon.ts).
 */
export function normaliseerCadeauboncode(invoer: string): string {
    const t = invoer.trim();
    const laatste = /\/([^/?#]+)\/?(?:[?#].*)?$/.exec(t)?.[1] ?? t;
    return laatste.replace(/\s+/g, '').toUpperCase();
}

/* ═══ Fouten (contract §3.2) ═════════════════════════════════════════════ */

export const FoutAntwoord = z.object({
    fout: z.object({
        code: z.string().min(1),
        melding: z.string(),
        details: z.record(z.string(), z.unknown()),
    }),
});
export type FoutAntwoord = z.infer<typeof FoutAntwoord>;

/** De HTTP-status bij elke foutcode. 401 is alleen voor de apparaatsleutel. */
export const FOUT_STATUS = {
    ongeldig_verzoek: 400,
    sleutel_onbekend: 401,
    sleutel_ingetrokken: 401,
    koppelcode_ongeldig: 403,
    inlogcode_onjuist: 403,
    medewerker_sessie_verlopen: 403,
    medewerker_geblokkeerd: 403,
    geen_recht: 403,
    eigenaarcode_onjuist: 403,
    niet_gevonden: 404,
    ean_bestaat: 409,
    niet_betaald: 409,
    te_groot: 413,
    regel_geweigerd: 422,
    te_weinig_voorraad: 422,
    al_opgehaald: 422,
    niet_zelfde_dag: 422,
    contract_verouderd: 426,
    te_snel: 429,
    serverfout: 500,
    // Contract 1.3: pinnen via de koppeling met de myPOS.
    pin_koppeling_uit: 409,
    terminal_bezet: 409,
    mypos_onbereikbaar: 503,
    // Contract 1.2: cadeaubonnen. Er is dan niets afgeschreven.
    cadeaubon_onbekend: 404,
    cadeaubon_saldo_te_laag: 422,
    cadeaubon_verlopen: 422,
    cadeaubon_geblokkeerd: 422,
    // Contract 1.4: pakjes van de slager binnenmelden. De PLU hoort al bij een ander product.
    nummer_bezet: 409,
} as const;
export type FoutCode = keyof typeof FOUT_STATUS;

export const WV_CODES = {
    niet_betaald: 'WV006',
    te_weinig_voorraad: 'WV010',
    ongedaan_na_ophalen: 'WV011',
} as const;

export const FoutTeWeinigVoorraad = z.object({
    fout: z.object({
        code: z.literal('te_weinig_voorraad'),
        melding: z.string().min(1),
        details: z.object({
            wv_code: z.literal(WV_CODES.te_weinig_voorraad),
            order_id: OrderId,
            nummer: Ordernummer,
            tekorten: z.array(z.object({
                product_id: Uuid,
                naam: z.string().min(1),
                ligt_er: VoorraadGetal,
                nodig: VoorraadGetal.positive(),
            })).min(1),
        }),
    }),
});

export const FoutNietBetaald = z.object({
    fout: z.object({
        code: z.literal('niet_betaald'),
        melding: z.string().min(1),
        details: z.object({
            wv_code: z.literal(WV_CODES.niet_betaald),
            order_id: OrderId,
            nummer: Ordernummer,
            status: z.string().min(1),
        }),
    }),
});

export const FoutNietZelfdeDag = z.object({
    fout: z.object({
        code: z.literal('niet_zelfde_dag'),
        melding: z.string().min(1),
        details: z.object({
            order_id: OrderId,
            nummer: Ordernummer,
            apart_gezet_at: Moment,
        }),
    }),
});

export const FoutAlOpgehaald = z.object({
    fout: z.object({
        code: z.literal('al_opgehaald'),
        melding: z.string().min(1),
        details: z.object({
            wv_code: z.literal(WV_CODES.ongedaan_na_ophalen),
            order_id: OrderId,
            nummer: Ordernummer,
            opgehaald_at: Moment,
        }),
    }),
});

/* ═══ Koppelen, medewerkers, inloggen (contract §3.3) ════════════════════ */

export const KoppelVerzoek = z.object({
    koppelcode: z.string().regex(/^\d{6}$/, 'zes cijfers'),
    naam: z.string().min(1).optional(),
});

export const KoppelAntwoord = z.object({
    apparaat_id: Uuid,
    code: ApparaatCode,
    naam: z.string().min(1),
    sleutel: z.string().startsWith('tb_'),
});
export type KoppelAntwoord = z.infer<typeof KoppelAntwoord>;

export const MedewerkersAntwoord = z.object({
    medewerkers: z.array(z.object({
        medewerker_id: Uuid,
        naam: z.string().min(1),
        rol: z.enum(['medewerker', 'eigenaar']),
    })),
});
export type MedewerkersAntwoord = z.infer<typeof MedewerkersAntwoord>;

/**
 * POST inloggen. Het contract kent doel 'sessie', 'vrij_overschrijden' en
 * (1.4) 'pakket_maken'; BBQ Architect neemt ook 'dienst' aan (zo heet het in
 * toonbank_sessies).
 */
export const InlogVerzoek = z.object({
    medewerker_id: Uuid,
    inlogcode: z.string().regex(/^\d{4,6}$/, '4 tot 6 cijfers'),
    doel: z.enum(['sessie', 'dienst', 'vrij_overschrijden', 'pakket_maken']),
});

export const InlogAntwoord = z.object({
    sessie: z.string().min(1),
    geldig_tot: Moment,
    medewerker_id: Uuid,
    naam: z.string().min(1),
    rechten: z.array(z.string().min(1)),
});

export const EigenaarcodeAntwoord = z.object({
    eigenaar_token: z.string().min(1),
    geldig_tot: Moment,
    medewerker_id: Uuid,
    goedkeuring_id: Uuid,
});

/* ═══ Status (contract §3.3) ═════════════════════════════════════════════ */

/** De kop en voet van de kassabon: bedrijfsgegevens uit Instellingen (settings). */
export const BonKop = z.object({
    naam: z.string().min(1),
    /** Adres en andere regels onder de naam, van boven naar beneden. */
    adresregels: z.array(z.string().min(1)),
    btw_nummer: z.string().min(1).nullable(),
    kvk_nummer: z.string().min(1).nullable(),
    voettekst: z.string().min(1).nullable(),
});
export type BonKop = z.infer<typeof BonKop>;

export const StatusAntwoord = z.object({
    servertijd: Moment,
    contract: z.object({ huidig: z.string().min(1), minimaal: z.string().min(1) }),
    apparaat: z.object({ apparaat_id: Uuid, code: ApparaatCode, naam: z.string().min(1) }),
    catalogus_versie: Versie,
    voorraad_versie: Versie,
    vrij_verloopt_at: Moment.nullable(),
    afhaallijst_versie: Versie,
    wegzetten_open: z.int().nonnegative(),
    wegzetten_binnen_24u: z.int().nonnegative(),
    hoogste_volgnummer_gemeld: z.int().nonnegative(),
    bevestigd_tot_volgnummer: z.int().nonnegative(),
    hoogste_bon_volgnummer: z.int().nonnegative(),
    instellingen: z.object({
        alcohol_toegestaan: z.boolean(),
        contant_aan: z.boolean(),
        contant_limiet_cents: PositieveCents.max(CONTANT_GRENS_CENTS),
        beschikbaar_grens: z.int().positive(),
        /**
         * Contract 1.2: kan er met een cadeaubon betaald worden? BBQ Architect zet het alleen als
         * Instellingen → Toonbank → Cadeaubonnen het aan heeft staan; ontbreekt het, dan niet.
         */
        cadeaubon_aan: z.boolean().optional(),
        /** Contract 1.3: kent BBQ Architect voor dit apparaat een myPOS-terminal en de sleutels? */
        pin_koppeling: z.boolean().optional(),
        /**
         * Contract 1.4: echte stickers met een prijs uit het gewicht. Alleen waar als de eigenaar het
         * aanzet (winkel_instellingen.toonbank_gewicht_toegestaan, na NMi); anders print de Toonbank
         * alleen een PROEF-sticker. Ontbreekt het, dan niet.
         */
        gewicht_toegestaan: z.boolean().optional(),
        /** Stap K1: schrijft de kassa mee waar het misgaat (POST meetregels)? */
        meten_aan: z.boolean().optional(),
    }),
    te_controleren: z.int().nonnegative(),
    /** De kop en voet van de kassabon (contract 1.2, optioneel). Ontbreekt zonder bedrijfsnaam. */
    bon_kop: BonKop.nullable().optional(),
});
export type StatusAntwoord = z.infer<typeof StatusAntwoord>;

/* ═══ Catalogus (contract §3.3) ══════════════════════════════════════════ */

export const Kanaal = z.enum(['toonbank', 'webshop', 'event']);

export const BtwVerdeling = z.array(z.object({ pct: BtwPct, gewicht: z.number().positive() })).min(1);

/**
 * Contract 1.4: het etiket van een artikel op gewicht. Ingrediënten en allergenen komen van het
 * product. tht_uit_partij: de THT komt uit de gekozen partij (voorverpakt vlees van het A4), niet
 * uit snijdag + houdbaar_dagen.
 */
export const Etiket = z.object({
    plu: z.int().min(1).max(99_999),
    ingredienten: z.string().min(1).nullable(),
    allergenen: z.array(z.string().min(1)),
    houdbaar_dagen: z.int().min(0).max(365),
    bewaren: z.string().min(1).nullable(),
    rauwe_melk: z.boolean(),
    beschermende_atmosfeer: z.boolean().optional(),
    tht_uit_partij: z.boolean().optional(),
});

export const Artikel = z.object({
    artikel_id: Uuid,
    naam: z.string().min(1),
    prijs_cents: PositieveCents,
    btw_pct: BtwPct,
    btw_verdeling: BtwVerdeling.nullable(),
    alcohol: z.boolean(),
    groep: z.string().min(1).nullable(),
    volgorde: z.int(),
    favoriet: z.boolean(),
    foto_url: z.url().nullable(),
    onderdelen: z.array(Onderdeel),
    actief: z.boolean(),
    kanalen: z.array(Kanaal),
    /** Contract 1.4: per stuk (standaard) of op gewicht, vooraf gestickerd. */
    verkoop_per: z.enum(['stuk', 'kg']).optional(),
    /** Contract 1.4: de prijs per kilo, inclusief btw. Alleen bij verkoop_per "kg". */
    kiloprijs_cents: PositieveCents.nullable().optional(),
    /**
     * [voorstel, 20 november 2026] Op gewicht zonder sticker: de kassa weegt het bakje bij het
     * afrekenen (olijven, tapenades, dips). Alleen zinvol bij verkoop_per "kg". De bonregel is dan
     * prijs_bron "catalogus" met gewicht_g en kiloprijs_cents; BBQ Architect rekent na
     * (gewogen_prijs, gewogen_kiloprijs, gewogen_gewicht in Te controleren) en weigert nooit.
     */
    wegen_bij_afrekenen: z.boolean().optional(),
    /** [voorstel] Gewicht van bakje plus deksel in gram: de vaste tarra voor de geijkte weegschaal. Leeg = nog niet bekend. */
    tarra_g: z.int().min(0).max(9999).nullable().optional(),
    /**
     * [voorstel] Het artikelnummer (PLU) van de leverancier in de prijscode 21 PPPP K CCCCC E.
     * Alleen bij een artikel dat per pakje met de prijs in de code verkocht wordt.
     * Sinds 19 november 2026 4 cijfers ("0101"); daarvoor 5 (PLU plus het prijscontrolecijfer
     * van één pakje). De kassa vergelijkt alleen de eerste 4 cijfers met de PLU uit de code,
     * dus 5 cijfers blijft geldig.
     */
    prijscode_nr: z.string().regex(/^\d{4,5}$/).optional(),
    /** Contract 1.4: wat er op de sticker komt. Alleen bij verkoop_per "kg"; zonder etiket geen sticker. */
    etiket: Etiket.nullable().optional(),
});

export const Product = z.object({
    product_id: Uuid,
    naam: z.string().min(1),
    statiegeld_cents: PositieveCents,
    voorraad_bijgehouden: z.boolean(),
    alcohol: z.boolean(),
});

export const Code = z.object({
    code: z.string().min(1),
    soort: z.enum(['ean', 'plu']),
    artikel_id: Uuid,
});

export const Groep = z.object({
    groep_id: z.string().min(1),
    naam: z.string().min(1),
    volgorde: z.int(),
    open_prijs: z.boolean(),
    btw_pct: BtwPct.nullable(),
    alcohol: z.boolean(),
});

export const CatalogusAntwoord = z.object({
    versie: Versie,
    volledig: z.boolean(),
    artikelen: z.array(Artikel),
    producten: z.array(Product),
    codes: z.array(Code),
    groepen: z.array(Groep),
});
export type CatalogusAntwoord = z.infer<typeof CatalogusAntwoord>;

/* ═══ Vrij (contract §1.9, §3.3) ═════════════════════════════════════════ */

export const Reservering = z.object({
    order_id: OrderId,
    nummer: Ordernummer,
    naam: z.string().min(1),
    afhaalmoment: Moment.nullable(),
    aantal: VoorraadGetal.positive(),
});

export const VrijProduct = z.object({
    product_id: Uuid,
    eenheid: Eenheid,
    ligt_er: VoorraadGetal.nullable(),
    gereserveerd: VoorraadGetal.nonnegative(),
    vrij: VoorraadGetal.nullable(),
    bijgehouden: z.boolean(),
    reserveringen: z.array(Reservering).optional(),
});

export const VrijAntwoord = z.object({
    versie: Versie,
    volledig: z.boolean(),
    vrij_verloopt_at: Moment.nullable(),
    producten: z.array(VrijProduct),
});
export type VrijAntwoord = z.infer<typeof VrijAntwoord>;

export const PIL_SOORTEN = ['op', 'tekort', 'webshop', 'nog', 'ruim'] as const;

export const PilGevallen = z.object({
    uitleg: z.string().min(1),
    gevallen: z.array(z.object({
        ligt_er: VoorraadGetal,
        gereserveerd: VoorraadGetal,
        grens: z.int().positive(),
        soort: z.enum(PIL_SOORTEN),
        tekst: z.string().min(1),
        aria: z.string().min(1),
    })).min(1),
});

/* ═══ Wegzetten (contract §1.10, §3.3) ═══════════════════════════════════ */

export const WegzetTaak = z.object({
    order_id: OrderId,
    nummer: Ordernummer,
    naam: z.string().min(1),
    afhaalmoment: Moment.nullable(),
    ophalen_binnen_24u: z.boolean(),
    regels: z.array(z.object({
        artikel: z.string().min(1),
        aantal: z.int().positive(),
        producten: z.array(z.object({
            product_id: Uuid,
            naam: z.string().min(1),
            hoeveelheid: z.number().positive(),
        })),
    })).min(1),
});

export const WegzettenAntwoord = z.object({ taken: z.array(WegzetTaak) });
export type WegzettenAntwoord = z.infer<typeof WegzettenAntwoord>;

export const WegzetVerzoek = z.object({ gebeurtenis_id: Uuid, moment: Moment });

export const Boeking = z.object({
    regel_id: z.int().positive().optional(),
    product_id: Uuid,
    hoeveelheid: VoorraadGetal,
    voorraad: VoorraadGetal.nullable(),
    type: z.string().min(1),
});

export const WegzetAntwoord = z.object({
    uitkomst: z.enum(['apart', 'al_apart', 'geen_taak']),
    voorraad_versie: Versie,
    boekingen: z.array(Boeking),
});
export type WegzetAntwoord = z.infer<typeof WegzetAntwoord>;

export const OngedaanVerzoek = z.object({ gebeurtenis_id: Uuid, moment: Moment, reden: z.string().min(1).optional() });

export const OngedaanAntwoord = z.object({
    uitkomst: z.enum(['ongedaan', 'niet_apart', 'geen_taak']),
    voorraad_versie: Versie,
    boekingen: z.array(Boeking),
});
export type OngedaanAntwoord = z.infer<typeof OngedaanAntwoord>;

/* ═══ Afhalen en scannen (contract §3.3) ═════════════════════════════════ */

/**
 * Contract 1.4: de bestelling achter een order uit de toonbank, betaald bij het
 * ophalen. De regels zoals ze bij het bestellen vastlagen; te_betalen_cents is
 * inclusief statiegeld; statiegeld per product zoals het toen was. Alleen voor
 * een tablet met contract 1.4.0 of hoger.
 */
export const AfhaalBestelling = z.object({
    ophaaldag: Datum,
    te_betalen_cents: PositieveCents,
    regels: z.array(z.object({ artikel: Artikel, aantal: z.int().positive() })).min(1),
    statiegeld: z.array(z.object({ product_id: Uuid, statiegeld_cents: PositieveCents })).optional(),
});
export type AfhaalBestelling = z.infer<typeof AfhaalBestelling>;

export const AfhaallijstAntwoord = z.object({
    versie: Versie,
    datum: Datum,
    orders: z.array(z.object({
        order_id: OrderId,
        nummer: Ordernummer,
        naam: z.string().min(1),
        afhaalmoment: Moment.nullable(),
        alcohol: z.boolean(),
        rest_cents: PositieveCents,
        status: z.string().min(1),
        apart_gezet: z.boolean(),
        /** Contract 1.4: alleen bij een bestelling uit de toonbank. */
        bestelling: AfhaalBestelling.nullable().optional(),
        dozen: z.array(z.object({
            code: z.string().min(1),
            omschrijving: z.string(),
            volgnr: z.int().positive(),
            opgehaald_at: Moment.nullable(),
        })),
    })),
});
export type AfhaallijstAntwoord = z.infer<typeof AfhaallijstAntwoord>;

export const Rest = z.object({ methode: Betaalmethode, bedrag_cents: z.int().positive() });

export const OphalenVerzoek = z
    .object({
        gebeurtenis_id: Uuid,
        moment: Moment,
        bon_id: Uuid.nullable(),
        rest: Rest.nullable(),
        leeftijd: Leeftijd.nullable(),
    })
    .refine((v) => v.rest === null || v.bon_id !== null, { message: 'een rest staat op een bon: bon_id is nodig', path: ['bon_id'] });
export type OphalenVerzoek = z.infer<typeof OphalenVerzoek>;
export const OrderOphalenVerzoek = OphalenVerzoek;
export const DoosOphalenVerzoek = OphalenVerzoek;

export const ScanAntwoord = z.discriminatedUnion('soort', [
    z.object({ soort: z.literal('artikel'), code: z.string().min(1), artikel_id: Uuid }),
    z.object({
        soort: z.literal('stuk'),
        code: z.string().min(1),
        artikel_id: Uuid,
        product_id: Uuid,
        stuk_status: z.enum(['op_voorraad', 'verkocht', 'afgeschreven']),
        tht: Datum.nullable(),
    }),
    z.object({ soort: z.literal('doos'), code: z.string().min(1), order_id: OrderId, nummer: Ordernummer }),
    z.object({ soort: z.literal('onbekend'), code: z.string().min(1) }),
]);
export type ScanAntwoord = z.infer<typeof ScanAntwoord>;

/* ═══ Meldingen (contract §1.2–1.4, §3.4) — BA-9 verwerkt ze ═════════════ */

const envelop = {
    gebeurtenis_id: Uuid,
    volgnummer: Volgnummer,
    moment: Moment,
    medewerker_id: Uuid.nullable(),
    vorige_hash: z.string().min(1).optional(),
    hash: z.string().min(1).optional(),
};

const RegelBtw = z.object({ pct: BtwPct, incl_cents: Cents });

const VerkoopRegel = z.object({
    regelnr: z.int().positive(),
    soort: z.literal('verkoop'),
    artikel_id: Uuid.nullable(),
    open_prijs_groep: z.string().min(1).optional(),
    naam: z.string().min(1),
    aantal: Aantal,
    stuk_cents: PositieveCents,
    korting_cents: Cents,
    bedrag_cents: Cents,
    btw: z.array(RegelBtw).min(1),
    alcohol: z.boolean(),
    onderdelen: z.array(Onderdeel),
    scan_code: z.string().min(1).optional(),
    /**
     * Contract 1.4: "sticker" = een gescande sticker; de prijs is gewicht × kiloprijs van de sticker.
     * [voorstel] "prijscode" = een pakje van de leverancier met de prijs in de code (21 AAAAA PPPPP C):
     * scan_code is die code, stuk_cents de prijs uit de code, onderdelen leeg.
     */
    /**
     * Contract 1.4: "bestelling" = een regel van een bestelling uit de toonbank, afgerekend bij het
     * ophalen; prijs, btw-verdeling en onderdelen zoals bij het bestellen, met order_id.
     */
    prijs_bron: z.enum(['catalogus', 'open_prijs', 'sticker', 'prijscode', 'bestelling']),
    /** Contract 1.4: de order van de bestelling; er precies dan als prijs_bron "bestelling" is. */
    order_id: OrderId.optional(),
    verwijst_naar_regelnr: z.int().positive().optional(),
    /**
     * Op een tegenbon: kwam de waar terug (true: retour op de voorraad) of niet (false). De
     * tablet stuurt het daar altijd mee. Ontbreekt het, dan weigert BBQ Architect de tegenbon
     * niet (geen schemafout: het geld moet in de dagstaat), maar boekt hij niets terug en komt
     * de tegenbon in Te controleren (goederen_terug_onbekend; review M2 klein 5, hercontrole).
     * Op een gewone verkoopregel heeft het geen betekenis.
     */
    goederen_terug: z.boolean().optional(),
    /**
     * Contract 1.4: op gewicht verkocht; het nettogewicht in gram, altijd samen met kiloprijs_cents.
     * Bij een sticker (prijs_bron "sticker") en bij een bakje dat bij het afrekenen gewogen is
     * (prijs_bron "catalogus", artikel met wegen_bij_afrekenen).
     */
    gewicht_g: z.int().positive().optional(),
    kiloprijs_cents: PositieveCents.optional(),
});

const StatiegeldRegel = z.object({
    regelnr: z.int().positive(),
    soort: z.literal('statiegeld'),
    hoort_bij_regelnr: z.int().positive(),
    product_id: Uuid,
    aantal: Aantal,
    stuk_cents: PositieveCents,
    bedrag_cents: Cents,
});

const OrderRestRegel = z.object({
    regelnr: z.int().positive(),
    soort: z.literal('order_rest'),
    order_id: OrderId,
    nummer: Ordernummer,
    bedrag_cents: Cents,
});

const BetaalRegel = z.object({
    regelnr: z.int().positive(),
    soort: z.literal('betaling'),
    /** Pin, contant, of (contract 1.2) een cadeaubon: alleen als GET status cadeaubon_aan meldde. */
    betaalmethode: BonBetaalmethode,
    /** Pin: met de hand, of (contract 1.3) door de koppeling met de myPOS. */
    betaal_bevestiging: z.enum(['handmatig', 'koppeling']).optional(),
    bedrag_cents: Cents,
    contant_ontvangen_cents: PositieveCents.optional(),
    wisselgeld_cents: PositieveCents.optional(),
    /**
     * Bij een cadeaubon (contract 1.2): de code en de reservering waarmee BBQ Architect afschrijft.
     * Optioneel, zoals in kern: ontbreekt er een, dan wordt de bon toch geboekt en is het een
     * controle in Te controleren (toonbank_cadeaubon_boek_bon), nooit een weigering.
     */
    cadeaubon_code: Cadeauboncode.optional(),
    reservering_id: Uuid.optional(),
});

const BonRegel = z.discriminatedUnion('soort', [VerkoopRegel, StatiegeldRegel, OrderRestRegel, BetaalRegel]);

const bonVelden = {
    ...envelop,
    bon_id: Uuid,
    bonnummer: Bonnummer,
    bon_volgnummer: z.int().positive(),
    status: z.enum(['afgerond', 'geannuleerd']),
    kanaal: z.enum(['winkel', 'event']),
    event_label: z.string().min(1).nullable().optional(),
    catalogus_versie: Versie,
    voorraad_versie: Versie.optional(),
    leeftijd: Leeftijd.nullable(),
    regels: z.array(BonRegel),
    totaal_cents: Cents,
    afronding_cents: z.int().min(-2).max(2).optional(),
};
const zelfdeId = (b: { bon_id: string; gebeurtenis_id: string }) => b.bon_id === b.gebeurtenis_id;
const zelfdeIdFout = { message: 'bon_id is gelijk aan gebeurtenis_id', path: ['bon_id'] };

export const BonMelding = z.object({ soort: z.literal('bon'), ...bonVelden }).refine(zelfdeId, zelfdeIdFout);
export const TegenbonMelding = z
    .object({ soort: z.literal('tegenbon'), ...bonVelden, verwijst_naar_bon_id: Uuid, reden: z.string().min(1) })
    .refine(zelfdeId, zelfdeIdFout);

export const PinpogingMelding = z.object({
    soort: z.literal('pinpoging'), ...envelop, bon_id: Uuid, bedrag_cents: Cents, uitkomst: z.enum(['gelukt', 'mislukt']),
    /** Contract 1.3: hoe de uitkomst vaststaat; ontbreekt het, dan met de hand. */
    bevestiging: z.enum(['handmatig', 'koppeling']).optional(),
    /** Contract 1.3: de referentie van de transactie bij myPOS. */
    mypos_referentie: z.string().min(1).optional(),
});
export const InloggenMelding = z.object({ soort: z.literal('inloggen'), ...envelop });
export const UitloggenMelding = z.object({ soort: z.literal('uitloggen'), ...envelop, reden: z.enum(['zelf', 'time_out', 'wissel']) });

export const VrijOverschredenMelding = z
    .object({
        soort: z.literal('vrij_overschreden'),
        ...envelop,
        bon_id: Uuid,
        regelnr: z.int().positive(),
        product_id: Uuid,
        vrij_volgens_tablet: VoorraadGetal,
        verkocht: VoorraadGetal.positive(),
        boven_vrij: VoorraadGetal.positive(),
        voorraad_versie: Versie,
        reden: z.string().min(1),
        modus: z.enum(['online', 'offline']),
        eigenaar_medewerker_id: Uuid.nullable(),
        goedkeuring_ids: z.array(Uuid),
    })
    .superRefine((m, ctx) => {
        if (m.boven_vrij > m.verkocht) ctx.addIssue({ code: 'custom', path: ['boven_vrij'], message: 'boven_vrij is nooit meer dan verkocht' });
        if (new Set(m.goedkeuring_ids).size !== m.goedkeuring_ids.length) ctx.addIssue({ code: 'custom', path: ['goedkeuring_ids'], message: 'een goedkeuring geldt een keer' });
        if (m.modus === 'online' && (m.eigenaar_medewerker_id === null || m.goedkeuring_ids.length === 0)) {
            ctx.addIssue({ code: 'custom', path: ['goedkeuring_ids'], message: 'online: eigenaar en minstens een goedkeuring' });
        }
        if (m.modus === 'offline' && (m.eigenaar_medewerker_id !== null || m.goedkeuring_ids.length > 0)) {
            ctx.addIssue({ code: 'custom', path: ['goedkeuring_ids'], message: 'offline: geen eigenaar en geen goedkeuring' });
        }
    });

export const DagOpenenMelding = z.object({ soort: z.literal('dag_openen'), ...envelop, bedrijfsdag: Datum, contant_begin_cents: PositieveCents });

/**
 * Contract 1.4: een geprinte sticker (kaas uit een hele kaas, of een bakje voorverpakt vlees).
 * BBQ Architect maakt er een stuk van (winkel_stuks); bij binnen_per_sticker is het ook de
 * ontvangst. partij_id: de gekozen levering (GET partijen), alleen bij vlees.
 */
export const StickerMelding = z.object({
    soort: z.literal('sticker'),
    ...envelop,
    artikel_id: Uuid,
    plu: z.int().min(1).max(99_999),
    code: z.string().regex(/^29\d{26}$/),
    gewicht_g: z.int().positive(),
    kiloprijs_cents: PositieveCents,
    prijs_cents: PositieveCents,
    tht: Datum,
    tht_hele_kaas: Datum,
    kopie: z.boolean(),
    partij_id: Uuid.optional(),
});

export const Melding = z.discriminatedUnion('soort', [
    BonMelding, TegenbonMelding, PinpogingMelding, InloggenMelding, UitloggenMelding, VrijOverschredenMelding, DagOpenenMelding,
    StickerMelding,
]);

export const MAX_MELDINGEN_PER_VERZOEK = 50;
export const BonnenVerzoek = z.object({ meldingen: z.array(Melding).min(1).max(MAX_MELDINGEN_PER_VERZOEK) });

/** De soorten die via POST bonnen reizen (contract §1.2, plan v5 contractgat 5). */
export const BONNEN_SOORTEN = ['bon', 'tegenbon', 'pinpoging', 'inloggen', 'uitloggen', 'vrij_overschreden', 'dag_openen', 'sticker'] as const;

/**
 * De soepele envelop waarmee BBQ Architect eerst opslaat (review M5, BA-9):
 * alleen wat nodig is om een melding uniek in toonbank_journaal te zetten.
 * Al het andere mag alles zijn; streng controleren (Melding, DagstaatMelding)
 * gebeurt per melding bij het verwerken. Alleen als de envelop zelf niet
 * klopt, antwoordt BBQ Architect 400 ongeldig_verzoek.
 */
export const MeldingEnvelop = z
    .object({
        gebeurtenis_id: Uuid,
        volgnummer: Volgnummer,
        soort: z.string().min(1),
        /** Hier nog los: geen geldige tijd → toch opgeslagen, status fout. */
        moment: z.string().min(1),
    })
    .loose();
export type MeldingEnvelop = z.infer<typeof MeldingEnvelop>;

/** POST bonnen zoals BBQ Architect hem eerst opslaat. Meer dan 50 = 413 te_groot. */
export const BonnenEnvelop = z.object({ meldingen: z.array(MeldingEnvelop).min(1).max(MAX_MELDINGEN_PER_VERZOEK) }).loose();

/** De verwerkstatus in toonbank_journaal (contract §1.2). De tablet bewaart hem alleen. */
export const VERWERK_STATUSSEN = ['wacht', 'verwerkt', 'niet_nodig', 'fout', 'conflict', 'opgelost'] as const;
export type VerwerkStatus = (typeof VERWERK_STATUSSEN)[number];

export const BonnenAntwoord = z.object({
    resultaten: z.array(z.object({
        gebeurtenis_id: Uuid,
        journaal: z.enum(['nieuw', 'bestond']),
        /** Een van VERWERK_STATUSSEN; de tablet accepteert ook een andere tekst (review H2). */
        verwerking: z.string().min(1),
    })),
    bevestigd_tot_volgnummer: z.int().nonnegative(),
});
export type BonnenAntwoord = z.infer<typeof BonnenAntwoord>;

const OmzetPerTarief = z.object({ pct: BtwPct, incl_cents: Cents, grondslag_cents: Cents, btw_cents: Cents });

export const DagstaatMelding = z
    .object({
        soort: z.literal('dagstaat'),
        gebeurtenis_id: Uuid,
        volgnummer: Volgnummer,
        moment: Moment,
        medewerker_id: Uuid.nullable(),
        vorige_hash: z.string().min(1).optional(),
        hash: z.string().min(1).optional(),
        dagstaat_id: Uuid,
        dagstaatnummer: z.int().positive(),
        bedrijfsdag: Datum,
        geopend_at: Moment,
        gesloten_at: Moment,
        eerste_bonnummer: Bonnummer.nullable(),
        laatste_bonnummer: Bonnummer.nullable(),
        aantal_bonnen: z.int().nonnegative(),
        aantal_tegenbonnen: z.int().nonnegative(),
        aantal_geannuleerd: z.int().nonnegative(),
        omzet: z.array(OmzetPerTarief),
        statiegeld_cents: Cents,
        order_rest_cents: Cents,
        /**
         * De som van totaal_cents van de afgeronde tegenbonnen van die dag (negatief), dus met statiegeld,
         * rest en afronding: zoals kern (dagCijfers) en de narekening in BA (review M2 K2). Ter informatie:
         * de netto omzet per tarief bevat de tegenbonnen al.
         */
        tegenbonnen_cents: Cents,
        korting_cents: Cents,
        afronding_cents: Cents,
        pin_toonbank_cents: Cents,
        pin_mypos_app_cents: Cents,
        pin_verschil_cents: Cents,
        pin_verschil_reden: z.string().min(1).nullable(),
        contant_begin_cents: PositieveCents,
        contant_verwacht_cents: Cents,
        contant_geteld_cents: Cents,
        contant_telling: z.array(z.object({ waarde_cents: z.int().positive(), aantal: z.int().nonnegative() })).nullable(),
        contant_verschil_cents: Cents,
        contant_verschil_reden: z.string().min(1).nullable(),
        afgeroomd_cents: PositieveCents,
        /** Contract 1.2: wat er met cadeaubonnen is betaald (geen omzet erbij; de omzet staat op de bonnen). */
        cadeaubon_cents: Cents.optional(),
        verzendbak_leeg: z.boolean(),
    })
    .refine((d) => d.dagstaat_id === d.gebeurtenis_id, { message: 'dagstaat_id is gelijk aan gebeurtenis_id', path: ['dagstaat_id'] });

export const DAGSTAAT_STATUSSEN = ['voorlopig', 'definitief', 'aangevuld', 'goedgekeurd'] as const;

/** Antwoord op POST dagstaten (BA-10). */
export const DagstatenAntwoord = z.object({
    dagstaat_id: Uuid,
    journaal: z.enum(['nieuw', 'bestond']),
    status: z.enum(DAGSTAAT_STATUSSEN),
    verschillen: z.array(z.object({ veld: z.string().min(1), tablet_cents: Cents, ba_cents: Cents })),
});
export type DagstatenAntwoord = z.infer<typeof DagstatenAntwoord>;

/** GET dagstaat?datum: wat BBQ Architect van die dag van dit apparaat kent (BA-10). */
export const DagstaatOverzicht = z.object({
    datum: Datum,
    apparaat_code: ApparaatCode,
    aantal_bonnen: z.int().nonnegative(),
    hoogste_bonnummer: Bonnummer.nullable(),
    omzet: z.array(z.object({ pct: BtwPct, incl_cents: Cents, btw_cents: Cents })),
    pin_cents: Cents,
    contant_cents: Cents,
});
export type DagstaatOverzicht = z.infer<typeof DagstaatOverzicht>;

/* ═══ Ophalen (contract §3.3, BA-10) ═════════════════════════════════════ */

/** De uitkomsten van winkel_order_ophalen (BA-2). Alleen bij "opgehaald" is de order meegegeven. */
export const OPHAAL_UITKOMSTEN = ['onbekend', 'niet_betaald', 'al_opgehaald', 'rest_nodig', 'leeftijd_nodig', 'geweigerd', 'te_weinig_voorraad', 'opgehaald'] as const;
export const OphaalUitkomst = z.enum(OPHAAL_UITKOMSTEN);
export type OphaalUitkomst = z.infer<typeof OphaalUitkomst>;

export const OrderOphalenAntwoord = z.object({
    uitkomst: OphaalUitkomst,
    order_id: OrderId.nullable(),
    nummer: Ordernummer.nullable(),
    /** Bij rest_nodig: wat er nog betaald moet worden. */
    rest_cents: PositieveCents,
    opgehaald_at: Moment.nullable(),
});
export type OrderOphalenAntwoord = z.infer<typeof OrderOphalenAntwoord>;

export const DoosOphalenAntwoord = OrderOphalenAntwoord.extend({
    code: z.string().min(1),
    /** Hoeveel dozen van deze order nog niet zijn opgehaald. */
    nog_open: z.int().nonnegative(),
});
export type DoosOphalenAntwoord = z.infer<typeof DoosOphalenAntwoord>;

/* ═══ De voorbeeldberichten (contract/v1/voorbeelden) ════════════════════ */

/* ═══ Contract 1.2: cadeaubonnen ═════════════════════════════════════════ */

/*
 * BBQ Architect bezit de cadeaubon en het saldo; de Toonbank vraagt en meldt alleen. Inwisselen is
 * een betaalwijze (een meervoudige voucher: de btw staat op de verkoopregels) [onzeker, boekhouder].
 * Reserveren houdt het bedrag 15 minuten vast; pas als de bon binnenkomt (POST bonnen) wordt er
 * afgeschreven. Zie src/lib/toonbank/cadeaubonnen.ts en migratie 20261029120000.
 */

export const CadeaubonStatus = z.enum(['actief', 'leeg', 'verlopen', 'geblokkeerd']);
export type CadeaubonStatus = z.infer<typeof CadeaubonStatus>;

/** GET cadeaubonnen/{code}. Een onbekende code is 404 cadeaubon_onbekend. */
export const CadeaubonAntwoord = z.object({
    code: Cadeauboncode,
    status: CadeaubonStatus,
    /** Het saldo, zonder de lopende reserveringen eraf (nooit onder 0 in het antwoord). */
    saldo_cents: PositieveCents,
    gereserveerd_cents: PositieveCents,
    /** Saldo min gereserveerd, en 0 als de bon niet actief is. */
    beschikbaar_cents: PositieveCents,
    waarde_cents: PositieveCents.optional(),
    /** Tot en met deze dag; leeg als er geen einddatum is. */
    geldig_tot: Datum.nullable(),
});
export type CadeaubonAntwoord = z.infer<typeof CadeaubonAntwoord>;

/** POST cadeaubonnen/{code}/reserveren. Dezelfde reservering_id opnieuw reserveert niet nog een keer. */
export const CadeaubonReserveerVerzoek = z.object({
    reservering_id: Uuid,
    bon_id: Uuid,
    bedrag_cents: z.int().positive(),
});
export type CadeaubonReserveerVerzoek = z.infer<typeof CadeaubonReserveerVerzoek>;

export const CadeaubonReserveerAntwoord = z.object({
    reservering_id: Uuid,
    code: Cadeauboncode,
    bedrag_cents: z.int().positive(),
    beschikbaar_na_cents: PositieveCents,
    verloopt_at: Moment,
});
export type CadeaubonReserveerAntwoord = z.infer<typeof CadeaubonReserveerAntwoord>;

/** POST cadeaubonnen/{code}/vrijgeven: de verkoop gaat niet door. Twee keer kan geen kwaad. */
export const CadeaubonVrijgevenVerzoek = z.object({
    reservering_id: Uuid,
});
export type CadeaubonVrijgevenVerzoek = z.infer<typeof CadeaubonVrijgevenVerzoek>;

export const CadeaubonVrijgevenAntwoord = z.object({
    reservering_id: Uuid,
    /** Onwaar als de reservering al verlopen, al gebruikt of al vrijgegeven was. */
    vrijgegeven: z.boolean(),
    beschikbaar_cents: PositieveCents,
});
export type CadeaubonVrijgevenAntwoord = z.infer<typeof CadeaubonVrijgevenAntwoord>;

/* ═══ Contract 1.3: pinnen via de koppeling met de myPOS ═══════════════ */

export const PinbetalingStand = z.enum(['wacht', 'gelukt', 'mislukt', 'geannuleerd']);

/** POST pinbetalingen. Het poging_id is het gebeurtenis_id van de melding pinpoging. */
export const PinbetalingVerzoek = z.object({
    poging_id: Uuid,
    bon_id: Uuid,
    bonnummer: Bonnummer,
    bedrag_cents: z.int().positive(),
});
export type PinbetalingVerzoek = z.infer<typeof PinbetalingVerzoek>;

/** Het antwoord op POST pinbetalingen, GET pinbetalingen/{poging_id} en het annuleren. */
export const PinbetalingAntwoord = z.object({
    poging_id: Uuid,
    stand: PinbetalingStand,
    bedrag_cents: PositieveCents,
    melding: z.string().nullable(),
    mypos_referentie: z.string().min(1).nullable(),
    terminal: z.string().min(1).nullable(),
});
export type PinbetalingAntwoord = z.infer<typeof PinbetalingAntwoord>;

/* ═══ Partijen (contract 1.4) ═════════════════════════════════════════════ */

/** GET partijen: de open leveringen om bij het stickeren te kiezen (THT vandaag of later). */
export const PartijenAntwoord = z.object({
    partijen: z.array(z.object({
        partij_id: Uuid,
        product_id: Uuid,
        artikel_ids: z.array(Uuid),
        leverancier: z.string().min(1).nullable(),
        geleverd_op: Datum,
        productiedatum: Datum.nullable(),
        tht: Datum,
        gestickerd: z.int().nonnegative(),
    })),
});
export type PartijenAntwoord = z.infer<typeof PartijenAntwoord>;

/* ═══ Pakjes van de slager binnenmelden (contract 1.4, additief) ═════════ */

/*
 * POST pakjes en POST pakjes/{stuk_id}/weg: een pakje met de prijs in de code (21 PPPP K CCCCC E)
 * binnenmelden vanaf de Toonbank (scherm "Vlees binnen"), en een verkeerde scan weer weghalen.
 * Sleutel + medewerker, alleen online. Geen journaalregel: binnenmelden is ontvangst van
 * voorraad, geen verkoop. De logica staat in winkel_stuk_binnen_prijscode en winkel_stuk_weg
 * (migraties 20261119120000 en 20261119130000), zie src/lib/toonbank/pakjes.ts.
 */

/** De vier cijfers van het artikelnummer (PLU) van de slager. */
const Plu = z.string().regex(/^\d{4}$/, 'vier cijfers, zoals 0101');

/** POST pakjes. Hetzelfde pakje_id nog eens geeft hetzelfde antwoord en nooit een tweede pakje. */
export const PakjeBinnenVerzoek = z.object({
    /** Maakt de tablet per scan aan; wordt het id van het stuk op voorraad. */
    pakje_id: Uuid,
    code: z.string().regex(/^21\d{11}$/, 'een prijscode: 13 cijfers die met 21 beginnen'),
    tht: Datum,
    /** Alleen na "welk product is dit?" (een product met een prijscode uit GET catalogus). */
    product_id: Uuid.nullable().optional(),
});
export type PakjeBinnenVerzoek = z.infer<typeof PakjeBinnenVerzoek>;

/**
 * binnen: het pakje ligt op voorraad. onbekend: de PLU is nog niet gekoppeld (stuur het verzoek
 * opnieuw met product_id); ook altijd bij PLU 0000, die de slager voor meer producten gebruikt.
 * controlecijfer: het EAN- of het prijscontrolecijfer klopt niet. geen_prijscode: geen 21-code.
 * De PLU hoort al bij een ander product: 409 nummer_bezet.
 */
export const PakjeBinnenAntwoord = z.discriminatedUnion('uitkomst', [
    z.object({ uitkomst: z.literal('binnen'), stuk_id: Uuid, product_id: Uuid, naam: z.string().min(1), plu: Plu, prijs_cents: PositieveCents, tht: Datum }),
    z.object({ uitkomst: z.literal('onbekend'), plu: Plu, prijs_cents: PositieveCents }),
    z.object({ uitkomst: z.literal('controlecijfer') }),
    z.object({ uitkomst: z.literal('geen_prijscode') }),
]);
export type PakjeBinnenAntwoord = z.infer<typeof PakjeBinnenAntwoord>;

/** POST pakjes/{stuk_id}/weg. Onwaar als het pakje niet (meer) op voorraad ligt of niet van deze organisatie is. */
export const PakjeWegAntwoord = z.object({ weg: z.boolean() });
export type PakjeWegAntwoord = z.infer<typeof PakjeWegAntwoord>;

/* ═══ Streepjescodes koppelen vanaf de kassa (contract 1.4, additief) ════ */

/*
 * POST codes en POST codes/{artikel_id}/weghalen: de streepjescode (EAN) van een los product
 * vastleggen vanaf de Toonbank (scherm "Codes koppelen"). Sleutel + medewerker, alleen online.
 * Geen journaalregel: dit is stamdata, geen verkoop. BBQ Architect zet de code op het product
 * achter het artikel (winkel_producten.ean), met dezelfde controle en opslag als de pagina
 * Streepjescodes koppelen (src/lib/winkel/ean.ts, eanKoppelen.ts). De catalogusversie gaat
 * omhoog, zodat de kassa de code bij de volgende peiling ophaalt.
 */

/** POST codes. Dezelfde code die al bij dit product hoort, geeft gewoon "gekoppeld". */
export const CodeKoppelVerzoek = z.object({
    artikel_id: Uuid,
    code: z.string().regex(/^(\d{8}|\d{12}|\d{13})$/, 'een streepjescode van 8, 12 of 13 cijfers'),
});
export type CodeKoppelVerzoek = z.infer<typeof CodeKoppelVerzoek>;

/**
 * gekoppeld: de code staat op het product. ongeldig: lengte of controlecijfer klopt niet.
 * al_gekoppeld: de code hoort al bij een ander product van deze organisatie (naam = dat product);
 * er is niets gekoppeld. kan_niet: het artikel is een pakket, gaat op gewicht, heeft een
 * prijscode van de slager, of bestaat niet. De redenen zijn één zin in gewone taal.
 */
export const CodeKoppelAntwoord = z.discriminatedUnion('uitkomst', [
    z.object({ uitkomst: z.literal('gekoppeld'), artikel_id: Uuid, product_id: Uuid, code: z.string().regex(/^(\d{8}|\d{12}|\d{13})$/), catalogus_versie: z.int().nonnegative() }),
    z.object({ uitkomst: z.literal('ongeldig'), reden: z.string().min(1) }),
    z.object({ uitkomst: z.literal('al_gekoppeld'), naam: z.string().min(1) }),
    z.object({ uitkomst: z.literal('kan_niet'), reden: z.string().min(1) }),
]);
export type CodeKoppelAntwoord = z.infer<typeof CodeKoppelAntwoord>;

/** POST codes/{artikel_id}/weghalen: ongedaan maken na een verkeerde scan. Onwaar als er geen code was. */
export const CodeWeghalenAntwoord = z.object({ weg: z.boolean(), catalogus_versie: z.int().nonnegative() });
export type CodeWeghalenAntwoord = z.infer<typeof CodeWeghalenAntwoord>;

/* ═══ Kadopakketten en bestellingen (contract 1.4) ═════════════════════════ */

/** Een artikel in een pakket, met een aantal. Prijzen komen uit de catalogus. */
export const PakketInhoudRegel = z.object({ artikel_id: Uuid, aantal: z.int().min(1).max(99) });
const PakketNaam = z.string().trim().min(1).max(40);
const PakketPrijs = z.int().min(1).max(99_999);
const PakketInhoud = z.array(PakketInhoudRegel).min(1).max(30);

/** POST pakketten: een kant-en-klaar pakket als artikel, alleen met het goedkeuring_id van de eigenaar. */
export const PakketVerzoek = z.object({
    gebeurtenis_id: Uuid,
    moment: Moment,
    goedkeuring_id: Uuid,
    naam: PakketNaam,
    prijs_cents: PakketPrijs,
    inhoud: PakketInhoud,
});
export type PakketVerzoek = z.infer<typeof PakketVerzoek>;

export const PakketAntwoord = z.discriminatedUnion('uitkomst', [
    z.object({ uitkomst: z.literal('aangemaakt'), artikel: Artikel, catalogus_versie: Versie }),
    z.object({ uitkomst: z.literal('ongeldig'), reden: z.string().min(1) }),
]);
export type PakketAntwoord = z.infer<typeof PakketAntwoord>;

/** Een regel van een bestelling: een artikel uit de catalogus, of een ter plekke samengesteld pakket. */
export const BestellingRegelVerzoek = z.discriminatedUnion('soort', [
    z.object({ soort: z.literal('artikel'), artikel_id: Uuid, aantal: z.int().min(1).max(99) }),
    z.object({ soort: z.literal('pakket'), naam: PakketNaam, prijs_cents: PakketPrijs, inhoud: PakketInhoud }),
]);

/** POST bestellingen: betalen bij ophalen; ophaaldag vandaag of later. */
export const BestellingVerzoek = z.object({
    gebeurtenis_id: Uuid,
    moment: Moment,
    naam: z.string().trim().min(1).max(60),
    ophaaldag: Datum,
    regels: z.array(BestellingRegelVerzoek).min(1),
});
export type BestellingVerzoek = z.infer<typeof BestellingVerzoek>;

export const BestellingTekort = z.object({ product_id: Uuid, naam: z.string().min(1), vrij: z.number(), nodig: z.number() });

/** Elke uitkomst is een 200. Bij te_weinig_vrij is er niets vastgelegd. */
export const BestellingAntwoord = z.discriminatedUnion('uitkomst', [
    z.object({ uitkomst: z.literal('aangemaakt'), order_id: OrderId, nummer: Ordernummer, voorraad_versie: Versie }),
    z.object({ uitkomst: z.literal('te_weinig_vrij'), tekorten: z.array(BestellingTekort).min(1) }),
    z.object({ uitkomst: z.literal('ongeldig'), reden: z.string().min(1) }),
]);
export type BestellingAntwoord = z.infer<typeof BestellingAntwoord>;

export const BestellingVerlengVerzoek = z.object({ gebeurtenis_id: Uuid, moment: Moment, ophaaldag: Datum });
export type BestellingVerlengVerzoek = z.infer<typeof BestellingVerlengVerzoek>;
export const BestellingAnnuleerVerzoek = z.object({ gebeurtenis_id: Uuid, moment: Moment });
export type BestellingAnnuleerVerzoek = z.infer<typeof BestellingAnnuleerVerzoek>;

export const BestellingWijzigAntwoord = z.object({
    uitkomst: z.enum(['verlengd', 'geannuleerd', 'al_opgehaald', 'onbekend']),
    voorraad_versie: Versie,
});
export type BestellingWijzigAntwoord = z.infer<typeof BestellingWijzigAntwoord>;

export const SCHEMAS = {
    MeetregelsVerzoek, MeetregelsAntwoord,
    PakketVerzoek, PakketAntwoord, BestellingVerzoek, BestellingAntwoord, BestellingVerlengVerzoek, BestellingAnnuleerVerzoek, BestellingWijzigAntwoord,
    PakjeBinnenVerzoek, PakjeBinnenAntwoord, PakjeWegAntwoord,
    CodeKoppelVerzoek, CodeKoppelAntwoord, CodeWeghalenAntwoord,
    StickerMelding, PartijenAntwoord,
    PinbetalingVerzoek, PinbetalingAntwoord,
    CadeaubonAntwoord, CadeaubonReserveerVerzoek, CadeaubonReserveerAntwoord, CadeaubonVrijgevenVerzoek, CadeaubonVrijgevenAntwoord,
    StatusAntwoord, CatalogusAntwoord, VrijAntwoord, WegzettenAntwoord, WegzetAntwoord, OngedaanAntwoord,
    AfhaallijstAntwoord, ScanAntwoord, KoppelAntwoord, MedewerkersAntwoord, InlogAntwoord, EigenaarcodeAntwoord,
    BonMelding, TegenbonMelding, BonnenVerzoek, OrderOphalenVerzoek, DoosOphalenVerzoek, DagstaatMelding,
    FoutAntwoord, FoutTeWeinigVoorraad, FoutNietBetaald, FoutNietZelfdeDag, FoutAlOpgehaald, PilGevallen,
} as const;

/** Elk voorbeeldbestand en zijn schema (zoals VOORBEELDEN in packages/kern). */
export const VOORBEELDEN = {
    'status.json': 'StatusAntwoord',
    'catalogus.json': 'CatalogusAntwoord',
    'vrij-vier-naober.json': 'VrijAntwoord',
    'wegzetten.json': 'WegzettenAntwoord',
    'wegzetten-antwoord.json': 'WegzetAntwoord',
    'bon-los.json': 'BonMelding',
    'bon-pakket-statiegeld-alcohol.json': 'BonMelding',
    'tegenbon.json': 'TegenbonMelding',
    'bon-vrij-overschreden.json': 'BonnenVerzoek',
    'ophalen-rest.json': 'OrderOphalenVerzoek',
    'doos-ophalen.json': 'DoosOphalenVerzoek',
    'dagstaat.json': 'DagstaatMelding',
    'fout-te-weinig-voorraad.json': 'FoutTeWeinigVoorraad',
    'fout-niet-zelfde-dag.json': 'FoutNietZelfdeDag',
    'pil-gevallen.json': 'PilGevallen',
    'pinbetaling.json': 'PinbetalingAntwoord',
    'meetregels.json': 'MeetregelsVerzoek',
    // Contract 1.2: cadeaubonnen.
    'cadeaubon.json': 'CadeaubonAntwoord',
    'cadeaubon-reserveren.json': 'CadeaubonReserveerVerzoek',
    'bon-cadeaubon.json': 'BonMelding',
    // Contract 1.4: kadopakketten en bestellingen.
    'pakket-verzoek.json': 'PakketVerzoek',
    'bestelling-verzoek.json': 'BestellingVerzoek',
    'bestelling-te-weinig-vrij.json': 'BestellingAntwoord',
    'afhaallijst-bestelling.json': 'AfhaallijstAntwoord',
} as const satisfies Record<string, keyof typeof SCHEMAS>;

/* ═══ Versies vergelijken ════════════════════════════════════════════════ */

/** "1.1.0" → [1, 1, 0]; iets anders → null. Een achtervoegsel (-ontwerp) telt niet. */
export function leesVersie(v: string | null | undefined): [number, number, number] | null {
    const m = /^\s*(\d{1,4})\.(\d{1,4})\.(\d{1,4})/.exec(v ?? '');
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Is versie a minstens b? Een onleesbare of ontbrekende versie is nooit genoeg. */
export function versieMinstens(a: string | null | undefined, b: string): boolean {
    const x = leesVersie(a);
    const y = leesVersie(b);
    if (!x || !y) return false;
    for (let i = 0; i < 3; i++) {
        if (x[i]! !== y[i]!) return x[i]! > y[i]!;
    }
    return true;
}
