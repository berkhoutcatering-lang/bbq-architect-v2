// Wat de souschef naar de telefoon stuurt: tekst en kaartjes. Gedeeld door server en browser.

export type VoorstelSoort = 'bestelling' | 'klus' | 'notitie' | 'scherm';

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
    velden: unknown;
}

export type Kaart = ReceptKaart | VoorstelKaart;

export type SouschefGebeurtenis =
    | { type: 'tekst'; tekst: string }
    | { type: 'kaart'; kaart: Kaart }
    | { type: 'klaar'; gesprekId: string }
    | { type: 'fout'; bericht: string };
