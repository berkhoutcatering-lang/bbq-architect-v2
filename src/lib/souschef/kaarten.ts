// Wat de souschef naar de telefoon stuurt: tekst en kaartjes. Gedeeld door server en browser.

export type VoorstelSoort = 'bestelling' | 'klus' | 'notitie' | 'scherm';

export interface ReceptKaart {
    soort: 'recept';
    id: string;
    bron: 'gerecht' | 'component';
    naam: string;
    ondertitel: string | null;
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
