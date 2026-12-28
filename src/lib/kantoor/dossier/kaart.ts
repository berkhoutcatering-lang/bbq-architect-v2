/**
 * Eén kaart per gelezen factuur voor de telefoon van Mathijs. Zuiver.
 * Leest wat levering.ts in de ketting bewaarde en hoe het dossier er nu voor staat.
 */
import { leesDatum, type Lezing, type Natelling } from './lees';
import type { Koppeling } from './plek';
import { MAX_VRAGEN, vraagjes, type Vraagje } from './navraag';
import { telregels } from './telling';

export interface Bewaard { leverancier_id: number; kvk: string | null; btw: string | null; iban: string | null }
export interface Terug { wat: 'dubbel' | 'al_ingevoerd' | 'leverancier'; was: unknown; door: string; op: string }
export interface KetenRij { id: string; titel: string; created_at: string; plan: { stap?: string; reden?: string; afzender?: string; dossier_id?: string; lezing?: Partial<Lezing>; natelling?: Natelling; koppeling?: Koppeling; toegevoegd?: number; /** De naam die op het papier staat. */ op_papier?: string | null; /** Mathijs zei: deze stond er al. */ dubbel?: { door: string; op: string }; /** Mathijs zei: deze levering voerde ik zelf al in. */ al_ingevoerd?: { door: string; op: string; invoer_id: string; /** invoer_id is iets wat hij zelf binnen boekte, geen ontvangst. */ bestelling?: true }; /** Teruggedraaide antwoorden, met wie en wanneer. */ teruggedraaid?: Terug[]; /** Wat er van deze factuur bij de leverancier bewaard is. Nodig om het weer weg te halen als die verkeerd was. */ nummers_bewaard?: Bewaard; /** Wat Mathijs zelf intikte. */ verbeterd?: unknown[] } }
export interface DossierRij { id: string; status: string; soort: string; vraag: string | null; leverancier_id: number | null; /** De levering waar deze factuur bij hoort. */ hoort_bij?: string | null }

export interface Factuurkaart {
    id: string;
    dossierId: string | null;
    afzender: string;
    factuurnummer: string | null;
    datum: string | null;
    /** Met btw. Leeg als het er niet op stond. */
    totaalCents: number | null;
    credit: boolean;
    stand: 'klopt' | 'klopt_niet' | 'niet_gelezen' | 'fout' | 'bezig' | 'dubbel';
    punten: string[];
    leverancier: string | null;
    /** Het kantoor zette deze leverancier zelf in de lijst. */
    zelfToegevoegd?: boolean;
    vraag: 'leverancier' | 'dubbel' | null;
    vraagtekst: string | null;
    /** Mathijs draaide de leverancier terug: hij kiest opnieuw, het kantoor stelt niets voor. */
    teruggedraaid?: boolean;
    /** Hangt aan een levering die er al is. Wordt niet nog eens geteld. */
    hoortBij?: boolean;
    /** De leverancier staat vast en er is nog niets op geboekt: verkeerd gekozen kan terug. */
    magTerug?: boolean;
    /** Mislukt: Mathijs mag hem nog één keer laten lezen. */
    magOpnieuw?: boolean;
    /** Wat Mathijs van het papier kan overnemen. Leeg als er niets mist, of juist te veel. */
    vraagjes: Vraagje[];
    /** Er is niets van te tellen: de levering moet met de hand ingevoerd worden. */
    zelfInvoeren: boolean;
    /** De levering die Mathijs zelf invoerde voor deze factuur er was. */
    alIngevoerd?: string;
    /** alIngevoerd is iets wat hij zelf binnen boekte. Daar is geen eigen scherm van. */
    alBesteld?: true;
    /** Dossier open en er is iets te tellen: mag naar het uitpakscherm, ook als de factuur nog niet klopt. */
    magKlaar: boolean;
    nummers: { kvk: string | null; btw: string | null; iban: string | null };
    regels: { omschrijving: string; aantal: number | null; eenheid: string | null; totaalCents: number | null }[];
}

function koppelpunt(k?: Koppeling): string | null {
    if (k?.soort === 'eigen_bedrijf') return 'Op deze factuur staat ons eigen nummer als leverancier.';
    if (k?.soort === 'iban_afwijkend') return `Het rekeningnummer is anders dan wat we van ${k.naam} kennen. Bel ze op een nummer dat je al had.`;
    if (k?.soort === 'botsing') return 'Deze nummers horen bij meer dan één leverancier.';
    return null;
}

function stand(p: KetenRij['plan']): Factuurkaart['stand'] {
    if (p.dubbel) return 'dubbel';
    if (p.stap === 'niet_gelezen' || p.stap === 'fout') return p.stap;
    if (p.stap !== 'geplaatst') return 'bezig';
    return p.natelling?.sluit ? 'klopt' : 'klopt_niet';
}

/** Welke vraag er bij het dossier openstaat. Een factuur zonder nummer krijgt eerst zijn leverancier; verder kan hij nog niet. */
function vraagBij(d: DossierRij | undefined): Factuurkaart['vraag'] {
    if (!d) return null;
    if (d.status === 'wacht_op_leverancier' || (d.status === 'voorlopig' && d.leverancier_id === null)) return 'leverancier';
    return d.vraag ? 'dubbel' : null;
}

/** Zo begint de vraag van kantoor_dossier_terug. Die is geen "staat er al". */
const TERUG = /^leverancier teruggedraaid/i;

/** De database noemt een dossier bij zijn lange code. Die zegt Mathijs niets. */
export const zonderCode = (t: string) => t.replace(/ ?\(dossier [0-9a-f-]{36}\)/gi, '').replace(/dossier [0-9a-f-]{36}/gi, 'een eerder dossier');

export function maakKaarten(ketens: KetenRij[], dossiers: DossierRij[], leveranciers: Map<number, string>): Factuurkaart[] {
    const op = new Map(dossiers.map((d) => [d.id, d]));
    /* Een pdf en een e-factuur van dezelfde factuur zitten in één dossier. Klopt er één, dan is de andere geen werk meer. */
    const klopt = new Set(ketens.filter((k) => stand(k.plan) === 'klopt').map((k) => k.plan.dossier_id));
    const tonen = ketens.filter((k) => k.plan.stap !== 'bij_efactuur' && !(stand(k.plan) === 'klopt_niet' && klopt.has(k.plan.dossier_id)));
    const kaarten = tonen.map((k): Factuurkaart & { sinds: string } => {
        const { plan } = k;
        const d = op.get(plan.dossier_id ?? '');
        const kop = plan.lezing?.kop;
        const s = stand(plan);
        const vraag = plan.dubbel || plan.al_ingevoerd ? null : vraagBij(d);
        const terug = vraag === 'leverancier' && TERUG.test(d?.vraag ?? '');
        const missen = s === 'klopt_niet' && plan.lezing ? vraagjes(plan.lezing as Lezing) : [];
        const telbaar = plan.lezing?.regels ? telregels(plan.lezing as Lezing).length > 0 : false;
        const punten = [
            ...(s === 'fout' || s === 'niet_gelezen' ? [plan.reden ?? 'onbekend'] : []),
            ...(s === 'klopt_niet' && plan.natelling?.sluit === false ? plan.natelling.waar : []),
            ...[koppelpunt(plan.koppeling)].filter((x): x is string => x !== null),
            ...(s !== 'dubbel' && d?.status === 'voorlopig' && !d.hoort_bij && !kop?.factuurnummer ? ['Er is geen factuurnummer gevonden. Daarom gaat deze factuur nog niet verder.'] : []),
            ...(s === 'klopt' && !plan.lezing?.credit ? (plan.lezing?.regels ?? []).filter((r) => !r.bijkomend && r.aantal !== null && r.aantal <= 0).map((r) => `Niet geleverd of retour, staat dus niet op de tellijst: ${r.omschrijving || `regel ${r.nr}`} (${r.aantal}).`) : []),
            ...(s === 'klopt' && !plan.lezing?.credit ? (plan.lezing?.regels ?? []).filter((r) => !r.bijkomend && r.aantal !== null && r.aantal > 0 && (r.regeltotaalCents ?? 0) < 0).map((r) => `Korting of retour, staat dus niet op de tellijst: ${r.omschrijving || `regel ${r.nr}`}.`) : []),
            ...(s === 'klopt' ? plan.lezing?.afgeleid ?? [] : []),
            ...(plan.lezing?.verdacht?.length ? ['In de tekst staat een opdracht. Die is genegeerd.'] : []),
        ];
        return {
            id: k.id, sinds: k.created_at, dossierId: d?.id ?? null, afzender: plan.afzender ?? k.titel,
            factuurnummer: kop?.factuurnummer ?? null, datum: leesDatum(kop?.datum ?? null), totaalCents: kop?.totaalInclCents ?? null, credit: plan.lezing?.credit === true,
            stand: s, punten, leverancier: d?.leverancier_id ? leveranciers.get(d.leverancier_id) ?? null : null,
            ...(plan.toegevoegd && plan.toegevoegd === d?.leverancier_id ? { zelfToegevoegd: true } : {}),
            vraag, /* Een factuur zonder nummer heeft ook een tekst, maar dat is geen "staat er al". */
            vraagtekst: vraag && !terug && d?.vraag && (vraag === 'dubbel' || d.status === 'wacht_op_leverancier') ? zonderCode(d.vraag) : null,
            ...(terug ? { teruggedraaid: true } : {}), ...(d?.hoort_bij ? { hoortBij: true } : {}),
            magTerug: vraag !== 'leverancier' && s !== 'dubbel' && Boolean(d?.leverancier_id), magOpnieuw: s === 'fout',
            vraagjes: missen.length <= MAX_VRAGEN ? missen : [],
            ...(plan.al_ingevoerd ? { alIngevoerd: plan.al_ingevoerd.invoer_id, ...(plan.al_ingevoerd.bestelling ? { alBesteld: true as const } : {}) } : {}),
            zelfInvoeren: !plan.al_ingevoerd && (s === 'niet_gelezen' || s === 'fout' || (s === 'klopt_niet' && !telbaar && plan.lezing?.credit !== true)),
            magKlaar: !plan.al_ingevoerd && (s === 'klopt' || s === 'klopt_niet') && telbaar && vraag === null && d?.status === 'open' && d.soort === 'inkoopfactuur' && !d.hoort_bij && plan.lezing?.credit !== true,
            nummers: { kvk: kop?.kvk ?? null, btw: kop?.btwNummer ?? null, iban: kop?.iban ?? null },
            regels: (plan.lezing?.regels ?? []).map((r) => ({ omschrijving: r.omschrijving, aantal: r.aantal, eenheid: r.eenheid, totaalCents: r.regeltotaalCents })),
        };
    });
    return kaarten.sort((a, b) => Number(b.vraag !== null) - Number(a.vraag !== null) || b.sinds.localeCompare(a.sinds)).map(({ sinds: _, ...k }) => k);
}
