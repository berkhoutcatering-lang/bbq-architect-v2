/** Rijen uit de chef_-tabellen (supabase/migrations/20270103090000_chef.sql) en de woorden die erbij horen. */

export interface Product { id: string; naam: string; belofte: string | null; kanaal: string | null; gerecht_id: string | null; component_id: number | null; status: 'actief' | 'later' | 'gestopt'; volgorde: number }
export interface Stap { tekst: string; apparaat?: string | null; stand?: string | null; klaar_als?: string | null }
export interface Versie {
    id: string; product_id: string; nummer: number; status: 'concept' | 'vastgelegd'; vorige_id: string | null; reden: string | null; basis_gram: number | null;
    stappen: Stap[]; verpakking: string | null; route: string | null; kanaal: string | null; thuis: string | null; vastgelegd_at: string | null; created_at: string;
}
export type OntbreekReden = 'niet_vermeld' | 'nog_te_meten' | 'onbekend_na_controle' | 'niet_van_toepassing' | 'ongeldig' | 'geweigerd';
export interface Versieregel {
    id: string; versie_id: string; volgorde: number; naam: string; component_id: number | null; ruw: string | null; eenheid: string; gram: number | null;
    basis: string; fase: string | null; functie: string | null; schaalregel: string; zout_per_100g: number | null; etiket_gelezen: boolean; ontbreekt: OntbreekReden | null;
}
export interface Run {
    id: string; versie_id: string; nummer: string; is_fictief: boolean; dag: string; materieel_id: number | null; apparaat: string | null; stand: string | null; positie: string | null;
    belading: string | null; grondstof_partij: string | null; productie_partij_id: string | null; status: 'bezig' | 'klaar' | 'ingetrokken'; ingetrokken_reden: string | null; created_at: string;
}
export interface Portie { id: string; run_id: string; proef_id: string | null; volgnummer: number; code: string; bestemming: string | null; bestemming_at: string | null }
export type Moment = 'ingekocht' | 'rauw_in' | 'gaar' | 'jus' | 'jus_terug' | 'saus_erbij' | 'snijrest' | 'kern' | 'vullen' | 'voor_opwarmen' | 'na_opwarmen' | 'uitgelekt' | 'gemaakt' | 'afgekeurd' | 'grondstof' | 'arbeid' | 'energie' | 'verpakking_stuk';
export interface Meting {
    id: string; run_id: string; portie_id: string | null; moment: Moment; grootheid: 'gewicht' | 'temperatuur' | 'aantal' | 'bedrag'; ruw: string; getal: number; eenheid: string;
    bruto_netto: 'bruto' | 'netto' | null; tarra_gram: number | null; waarde: number; netto_gram: number | null; methode: string | null; notitie: string | null; gemeten_at: string;
    is_fictief: boolean; herstelt_id: string | null; reden: string | null; invoer_seconden: number | null; created_at: string;
}
export interface Afstamming { id: string; van_run_id: string | null; van_portie_id: string | null; naar_run_id: string; gram: number }
export type ProefStatus = 'concept' | 'bezig' | 'onthuld' | 'besloten' | 'gestopt';
export interface Proef {
    id: string; product_id: string; titel: string; vraag: string; beslissing: string | null; hoofdmaat: string; gelijk_houden: string | null; stopregel: string | null;
    schaal: Schaal; is_fictief: boolean; status: ProefStatus; status_reden: string | null; gestart_at: string | null; onthuld_at: string | null; created_at: string;
}
export interface Variant { id: string; proef_id: string; letter: string; naam: string; is_referentie: boolean }
export interface Sleutel { portie_id: string; code: string; variant_id: string; letter: string }
export interface Voorspelling { id: string; proef_id: string; variant_id: string | null; wie: 'mathijs' | 'chef'; verwachting: string; waarom: string | null; weerlegging: string | null; zeker_procent: number | null; created_at: string }
export interface Beoordeling {
    id: string; proef_id: string; portie_id: string; proever: string; volgorde: number; schaal: string; score: number | null; defect: string | null; tweede_hap: 'ja' | 'nee' | 'twijfel' | null;
    herkend: boolean; profiel: Record<string, number> | null; geen_oordeel: string | null; created_at: string;
}
export type Uitslag = 'door' | 'aanpassen' | 'alleen_vers' | 'stoppen';
export interface Besluit { id: string; product_id: string; proef_id: string | null; uitkomst: Uitslag; reden: string; volgende: string | null; created_at: string }
export type Onderdeel = 'grondstof' | 'bereiding' | 'verpakking' | 'eindgebruik' | 'foutcorrectie';
export interface Stand { id: string; product_id: string; onderdeel: Onderdeel; stand: number; reden: string; created_at: string }
export type ControleSoort = 'proces' | 'houdbaarheid' | 'allergenen' | 'etiket' | 'verpakking';
export interface Controle { id: string; versie_id: string; soort: ControleSoort; status: 'goed' | 'afgekeurd' | 'ingetrokken'; onderbouwing: string; beoordeeld_door: string; created_at: string }
export interface Oorzaak { oorzaak: string; voor?: string; tegen?: string }
export interface Afwijking {
    id: string; run_id: string; portie_id: string | null; fase: string; wat: string; verwacht: string | null; ernst: 'klein' | 'groot'; veiligheid: boolean; blokkeert: boolean;
    oorzaken: Oorzaak[]; maatregel: string | null; sluiting: string | null; afgesloten_at: string | null; created_at: string;
}
export type KennisSoort = 'B' | 'H' | 'M' | 'S';
export type Sterkte = 'groen' | 'oranje' | 'geen' | 'officieel' | 'eigen';
export interface Bron { id: string; code: string; versie: number; soort: string; titel: string; auteur: string | null; url: string | null; geraadpleegd_op: string | null; familie: string | null }
export interface Passage { id: string; bron_id: string; nr: number; vindplaats: string; tekst: string; soort: KennisSoort; sterkte: Sterkte; bevestigd: boolean; dier: string | null; bereiding: string | null; beperking: string | null }
export interface PassageMetBron extends Passage { bron: Bron }
export interface Bewering { id: string; product_id: string; passage_id: string; verhouding: 'steunt' | 'beperkt' | 'spreekt_tegen'; tekst: string; created_at: string }

/* ── Woorden ─────────────────────────────────────────────────────────────── */

export const MOMENTEN: Record<Moment, { naam: string; grootheid: Meting['grootheid']; portie?: true; uitleg?: string }> = {
    ingekocht: { naam: 'Ingekocht', grootheid: 'gewicht' },
    rauw_in: { naam: 'Rauw, klaar voor de oven', grootheid: 'gewicht', uitleg: 'Na het bijsnijden, zonder bak.' },
    gaar: { naam: 'Gaar, uitgelekt', grootheid: 'gewicht', uitleg: 'Alleen het vlees.' },
    jus: { naam: 'Jus, apart opgevangen', grootheid: 'gewicht' },
    jus_terug: { naam: 'Jus er weer door', grootheid: 'gewicht' },
    saus_erbij: { naam: 'Saus erbij', grootheid: 'gewicht' },
    snijrest: { naam: 'Snijrest', grootheid: 'gewicht' },
    kern: { naam: 'Kern', grootheid: 'temperatuur' },
    vullen: { naam: 'Bij het vullen', grootheid: 'gewicht', portie: true },
    voor_opwarmen: { naam: 'Vóór opwarmen', grootheid: 'gewicht', portie: true },
    na_opwarmen: { naam: 'Na opwarmen', grootheid: 'gewicht', portie: true, uitleg: 'Alles in de bak, met vocht.' },
    uitgelekt: { naam: 'Na uitlekken', grootheid: 'gewicht', portie: true, uitleg: 'Zonder het losse vocht.' },
    gemaakt: { naam: 'Bakjes gemaakt', grootheid: 'aantal' },
    afgekeurd: { naam: 'Bakjes afgekeurd', grootheid: 'aantal' },
    grondstof: { naam: 'Grondstof', grootheid: 'bedrag', uitleg: 'Zonder btw, voor de hele partij.' },
    arbeid: { naam: 'Arbeid', grootheid: 'bedrag', uitleg: 'Zonder btw, voor de hele partij.' },
    energie: { naam: 'Energie', grootheid: 'bedrag', uitleg: 'Zonder btw, voor de hele partij.' },
    verpakking_stuk: { naam: 'Verpakking per bakje', grootheid: 'bedrag', uitleg: 'Zonder btw.' },
};
export const ONDERDELEN: { id: Onderdeel; naam: string }[] = [
    { id: 'grondstof', naam: 'Grondstof' }, { id: 'bereiding', naam: 'Bereiding' }, { id: 'verpakking', naam: 'Verpakking' }, { id: 'eindgebruik', naam: 'Thuis gebruiken' }, { id: 'foutcorrectie', naam: 'Fouten herstellen' },
];
export const STANDEN = ['Onbekend', 'Aanwijzing van buiten', 'Zelf vergeleken', 'Herhaald'] as const;
export const CONTROLES: { id: ControleSoort; naam: string; nodig: string }[] = [
    { id: 'proces', naam: 'Werkwijze', nodig: 'Verwijzing naar je hygiënecode of voedselveiligheidsplan.' },
    { id: 'houdbaarheid', naam: 'Houdbaarheid', nodig: 'Onderbouwing van een deskundige of een houdbaarheidstest.' },
    { id: 'allergenen', naam: 'Allergenen', nodig: 'Elk etiket gelezen door jou, ook van kant-en-klare mengsels.' },
    { id: 'etiket', naam: 'Etiket', nodig: 'Het etiket nagekeken voor deze verkoopvorm.' },
    { id: 'verpakking', naam: 'Verpakking geschikt', nodig: 'Document van de leverancier voor deze bak, folie en temperatuur.' },
];
export const UITSLAGEN: { id: Uitslag; naam: string }[] = [{ id: 'door', naam: 'Zo doorgaan' }, { id: 'aanpassen', naam: 'Aanpassen' }, { id: 'alleen_vers', naam: 'Alleen vers verkopen' }, { id: 'stoppen', naam: 'Stoppen' }];
export const SCHALEN = { 'nul-zes@1': { laag: 0, hoog: 6 }, 'nul-vijf@1': { laag: 0, hoog: 5 }, 'een-vijf@1': { laag: 1, hoog: 5 } } as const;
export type Schaal = keyof typeof SCHALEN;
export const KENNIS: Record<KennisSoort, string> = { B: 'Uit een bron', H: 'Verwachting', M: 'Zelf gemeten', S: 'Afgesproken' };
export const STERKTES: Record<Sterkte, string> = { groen: 'drie losse bronnen', oranje: 'een of twee bronnen', geen: 'geen bron', officieel: 'overheid', eigen: 'eigen keuken' };
export const ONTBREEKT: Record<OntbreekReden, string> = { niet_vermeld: 'Niet vermeld', nog_te_meten: 'Nog te meten', onbekend_na_controle: 'Onbekend na controle', niet_van_toepassing: 'Niet van toepassing', ongeldig: 'Ongeldig', geweigerd: 'Geweigerd' };
export const PROEFSTATUS: Record<ProefStatus, string> = { concept: 'Voorbereiden', bezig: 'Wordt geproefd', onthuld: 'Onthuld, wacht op besluit', besloten: 'Besloten', gestopt: 'Gestopt' };
