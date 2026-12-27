import { z } from 'zod';

/** Kopie van hopbites-toonbank/packages/kern/src/contract/meten.ts: wijzig ze samen. */
const Uuid = z.uuid();
const Moment = z.iso.datetime({ offset: true });
const Cents = z.int();
const Versie = z.int().nonnegative();

/**
 * POST meetregels [contract 1.4, additief, stap K1, besluit Mathijs 27 december 2026]: de kassa schrijft
 * zelf mee waar hij de medewerker tegenwerkt (een scan die niets doet, zoeken zonder treffer, een open
 * ingave en wat er vlak voor gebeurde, uitval, pin, tijd). Niemand tikt er iets extra voor.
 *
 * Dit is geen journaal: geen volgnummer, geen geld, geen bon. BBQ Architect bewaart de regels 90 dagen.
 * De tablet stuurt ze pas als de verzendbak leeg is, en gooit ze weg als dat niet lukt; een verkoop
 * wacht er nooit op. Alleen als `instellingen.meten_aan` in GET status waar is.
 *
 * Nooit in een meetregel: een naam, een klant, een inlogcode, wie er achter de kassa staat, of een code
 * die geen streepjescode is (een doos-QR en een cadeaubon verwijzen naar een klant).
 */

export const MAX_MEETREGELS_PER_VERZOEK = 100;

/** Alleen de cijfers van een streepjescode; al het andere blijft op de tablet. */
export const MeetCode = z.string().regex(/^\d{1,30}$/);

export const ScanUitslag = z.enum([
    /** Het product kwam op de bon. */
    'op_bon',
    /** De code is bekend, maar de kassa hield hem tegen of vroeg eerst iets (zie `reden`). */
    'tegengehouden',
    /** Geen artikel bij deze code. */
    'onbekend',
    /** De kassa deed niets en zei niets. */
    'niets',
    /** Er stond een venster open: niet verwerkt. */
    'venster_open',
    /** Snelle cijfers zonder einde: een halve scan, of een scanner die geen Enter stuurt. */
    'afgebroken',
    /** Een doos-QR, of de proefsticker. */
    'anders',
]);
export type ScanUitslag = z.infer<typeof ScanUitslag>;

const Ms = z.int().nonnegative();
const Kort = z.string().max(80);

const ScanGegevens = z.object({
    uitslag: ScanUitslag,
    bron: z.enum(['scanner', 'zoekveld']),
    code: MeetCode.nullable(),
    /** Hoeveel tekens er binnenkwamen. */
    lengte: z.int().nonnegative(),
    /** Van het eerste tot het laatste teken, en de langste pauze daartussen. */
    duur_ms: Ms.nullable(),
    langste_pauze_ms: Ms.nullable(),
    /** Van de scan tot de uitslag op het scherm. */
    verwerk_ms: Ms.nullable(),
    /** De titel van de melding, of het venster dat openstond. */
    reden: Kort.nullable(),
    /** Er stond nog getypte tekst in het zoekveld, en de scan kwam erachter. */
    rest_in_zoekveld: z.boolean(),
    artikel_id: Uuid.nullable(),
});

const ZoekGegevens = z.object({
    /** Leeg als het geen gewoon zoekwoord is (een nummer of een adres). */
    woord: Kort.nullable(),
    treffers: z.int().nonnegative(),
    uitslag: z.enum(['gekozen', 'open_ingave', 'gestopt']),
    artikel_id: Uuid.nullable(),
    duur_ms: Ms,
});

/** Een gebeurtenis van vlak voor een open ingave. */
export const Ervoor = z.object({
    soort: z.enum(['scan', 'zoek', 'melding', 'verbinding', 'pin']),
    seconden_ervoor: z.int().min(0).max(60),
    uitslag: Kort,
    /** De code of het zoekwoord, met dezelfde regels als hierboven. */
    wat: Kort.nullable(),
});
export type Ervoor = z.infer<typeof Ervoor>;

const OpenIngaveGegevens = z.object({
    stuk_cents: Cents,
    aantal: z.int().positive(),
    /** Van het openen van het venster tot op de bon. */
    duur_ms: Ms.nullable(),
    catalogus_versie: Versie.nullable(),
    /** De laatste 60 seconden, oudste eerst. */
    ervoor: z.array(Ervoor).max(20),
});

export const Meetgegevens = z.discriminatedUnion('soort', [
    z.object({ soort: z.literal('scan'), gegevens: ScanGegevens }),
    z.object({ soort: z.literal('zoek'), gegevens: ZoekGegevens }),
    z.object({ soort: z.literal('open_ingave'), gegevens: OpenIngaveGegevens }),
    /** Een melding op het scherm: alleen de titel. */
    z.object({ soort: z.literal('melding'), gegevens: z.object({ titel: Kort, ernst: z.enum(['info', 'warn']) }) }),
    /** Iets van de bon gehaald, of minder gemaakt. */
    z.object({ soort: z.literal('correctie'), gegevens: z.object({ wat: z.enum(['regel_weg', 'minder', 'leeggemaakt']) }) }),
    /** BBQ Architect niet te bereiken, of weer wel (met hoe lang het duurde). */
    z.object({ soort: z.literal('verbinding'), gegevens: z.object({ stand: z.enum(['weg', 'terug']), duur_ms: Ms.nullable(), reden: Kort.nullable() }) }),
    z.object({
        soort: z.literal('pin'),
        gegevens: z.object({ uitslag: z.enum(['gelukt', 'mislukt', 'met_de_hand']), via: z.enum(['koppeling', 'hand', 'andere_pin']), duur_ms: Ms.nullable(), reden: z.string().max(200).nullable() }),
    }),
    /** Een afgerekende bon: alleen tellingen en tijden. */
    z.object({
        soort: z.literal('bon'),
        gegevens: z.object({
            regels: z.int().nonnegative(),
            gescand: z.int().nonnegative(),
            open_ingave: z.int().nonnegative(),
            /** Van het eerste product tot Afrekenen, en van Afrekenen tot Betaald. */
            aanslaan_ms: Ms.nullable(),
            betalen_ms: Ms.nullable(),
        }),
    }),
    /** De kassa startte: van openen tot het verkoopscherm. */
    z.object({ soort: z.literal('start'), gegevens: z.object({ laad_ms: Ms }) }),
]);
export type Meetgegevens = z.infer<typeof Meetgegevens>;

export const Meetregel = z.intersection(
    z.object({
        /** Van de tablet: dezelfde regel twee keer sturen telt een keer. */
        meet_id: Uuid,
        moment: Moment,
        /** Het echte versienummer van de kassa, bijvoorbeeld 0.1.0+38d723e. */
        app_versie: z.string().min(1).max(40),
        online: z.boolean(),
        /** De bon waar dit bij hoorde, of leeg. */
        bon_id: Uuid.nullable(),
    }),
    Meetgegevens,
);
export type Meetregel = z.infer<typeof Meetregel>;

export const MeetregelsVerzoek = z.object({ regels: z.array(Meetregel).min(1).max(MAX_MEETREGELS_PER_VERZOEK) });
export type MeetregelsVerzoek = z.infer<typeof MeetregelsVerzoek>;

/** `aan`: onwaar als de eigenaar het meten intussen uitzette; dan wist de tablet wat er nog ligt. */
export const MeetregelsAntwoord = z.object({ aan: z.boolean(), bewaard: z.int().nonnegative() });
export type MeetregelsAntwoord = z.infer<typeof MeetregelsAntwoord>;
