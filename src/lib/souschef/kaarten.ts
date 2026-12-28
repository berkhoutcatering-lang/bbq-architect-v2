// Wat de souschef naar de telefoon stuurt: tekst en kaartjes. Gedeeld door server en browser.
import type { Keuze } from './keuzes';

export type VoorstelSoort = 'bestelling' | 'klus' | 'notitie' | 'scherm' | 'mailbon' | 'productfoto';

/** gerecht = gerechten, component = components, recept = de receptenlijst (tabel recepten). */
export type ReceptBron = 'gerecht' | 'component' | 'recept';

export interface ReceptKaart {
    soort: 'recept';
    id: string;
    bron: ReceptBron;
    naam: string;
    ondertitel: string | null;
    ingredienten: string[];
    stappen: { nr: number; tekst: string }[];
}

export interface VoorstelKaart {
    soort: 'voorstel';
    voorstelId: string;
    type: VoorstelSoort;
    titel: string;
    regels: { label: string; waarde: string }[];
    waarschuwingen: string[];
    kanBevestigen: boolean;
    /** Bij een bestelling: er staat geen ophaaldag. Ja kan pas als hij is ingevuld. */
    dagOntbreekt?: boolean;
    /** Bij een bestelling: regels die op een product uit het systeem lijken. Ja kan pas als er bij elk gekozen is. */
    keuzes?: Keuze[];
    velden: unknown;
}

/** Een bonnetje dat de souschef in het bonnenkistje zette (of dat er al in stond). */
export interface BonKaart {
    soort: 'bon';
    bonId: number | null;
    winkel: string | null;
    datum: string | null;
    totaal: number | null;
    staat: 'bewaard' | 'al_bewaard';
    nakijken: string[];
}

/** Zo staat een bonnetje in het gesprek; de weergave herkent het hieraan en Claude leest het mee. */
export const BON_VOORVOEGSEL = 'Bon in het bonnenkistje gezet (bedragen in euro): ';
/** Herkenning, ook voor regels van vóór "(bedragen in euro)". */
export const BON_HERKEN = 'Bon in het bonnenkistje gezet';

/** Gmail is (nog) niet gekoppeld: kaartje met de knop om te koppelen. */
export interface GmailKaart {
    soort: 'gmail';
    reden: 'niet_gekoppeld' | 'verlopen' | 'niet_ingesteld';
}

/** Zo begint de vraag die meegaat als Mathijs alleen een foto of pdf stuurt; de weergave laat hem weg. */
export const ZONDER_TEKST = 'Kijk wat dit is.';

export type Kaart = ReceptKaart | VoorstelKaart | GmailKaart;

export type SouschefGebeurtenis =
    | { type: 'tekst'; tekst: string }
    | { type: 'kaart'; kaart: Kaart }
    /** De foto of pdf van dit bericht is een bon: de telefoon stuurt het origineel naar de bonnenlezer. */
    | { type: 'bon' }
    /** Welk gereedschap hij nu gebruikt; het kantoor laat zien welke kamer dat is (kantoor/wieZoekt.ts). */
    | { type: 'zoekt'; naam: string }
    | { type: 'klaar'; gesprekId: string }
    | { type: 'fout'; bericht: string };
