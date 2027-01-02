/**
 * Een oude afhaalbestelling afsluiten met de kassabon waarop hij al is afgerekend.
 * De controles en het boeken staan in de database (winkel_bon_koppelen); hier
 * alleen de vormen en wat we erover zeggen.
 */
import { euro } from './ophalen';

export interface Kandidaat {
    bon_id: string; bonnummer: string; bedrijfsdag: string; gebeurd_at: string; betaald: string;
    omzet_cents: number;
    /** Omzet op deze bon die nog niet bij een andere bestelling hoort. */
    ruimte_cents: number;
    /** De bon of één regel heeft precies het open bedrag. Een aanwijzing, geen bewijs. */
    zelfde: boolean;
    regels: { naam: string; aantal: number | null; bedrag_cents: number }[];
}

export interface BonUitkomst {
    uitkomst: string; nummer?: string; bonnummer?: string; zelfde_bon?: boolean;
    rest_cents?: number; ruimte_cents?: number; na_te_tellen?: string[];
}

export const BON_FOUT = {
    recht: 'Alleen de beheerder kan een kassabon koppelen.',
    nietAan: 'Koppelen staat nog niet aan in de database.',
    laden: 'De kassabonnen zijn niet te laden. Probeer het opnieuw.',
    onzeker: 'Geen bevestiging ontvangen. Ververs en kijk of de bestelling al gekoppeld is.',
};

export function bonUitkomst(u: BonUitkomst): { ok: boolean; tekst: string } {
    const wie = u.nummer ?? 'Deze bestelling', bon = u.bonnummer ?? '';
    const tel = u.na_te_tellen?.length ? ` Tel nog na: ${u.na_te_tellen.join(', ')}. De voorraad is niet aangepast.` : '';
    switch (u.uitkomst) {
        case 'gekoppeld': return { ok: true, tekst: `${wie} is afgesloten met kassabon ${bon}. Er is geen omzet bijgekomen.${tel}` };
        case 'al_gekoppeld': return u.zelfde_bon
            ? { ok: true, tekst: `${wie} was al gekoppeld aan kassabon ${bon}. Er is niets dubbel gedaan.` }
            : { ok: false, tekst: `${wie} hangt al aan kassabon ${bon}. Maak die eerst los.` };
        case 'ontkoppeld': return { ok: true, tekst: `${wie} staat weer open, zoals daarvoor.` };
        case 'niet_gekoppeld': return { ok: false, tekst: `${wie} is niet aan een kassabon gekoppeld.` };
        case 'bon_te_klein': return { ok: false, tekst: `Op kassabon ${bon} is nog ${euro(u.ruimte_cents ?? 0)} vrij en de bestelling is ${euro(u.rest_cents ?? 0)}. Dat past niet.` };
        case 'dag_telt_niet': return { ok: false, tekst: `De dag van kassabon ${bon} telt niet mee in de btw-aangifte. Dan zou deze omzet nergens staan.` };
        case 'prijs_volgt': return { ok: false, tekst: `Bij ${wie} ontbreekt nog een prijs. Vul die eerst in.` };
        case 'deels_betaald': return { ok: false, tekst: `Van ${wie} is al een deel apart betaald. Dat kan nog niet met een kassabon worden afgesloten.` };
        case 'nog_niet_geweest': return { ok: false, tekst: `${wie} heeft nog een afhaaldag die moet komen.` };
        case 'niets_open': return { ok: false, tekst: `Bij ${wie} staat niets meer open.` };
        case 'gewijzigd': return { ok: false, tekst: `${wie} is na het koppelen gewijzigd. Losmaken kan niet meer vanzelf.` };
        case 'bon_onbekend': return { ok: false, tekst: 'Deze kassabon is niet gevonden of geannuleerd.' };
        default: return { ok: false, tekst: `${wie} kan niet met een kassabon worden afgesloten.` };
    }
}
