/**
 * Bonnen nakijken: wat ontbreekt er aan een bon, en mag hij zo bevestigd worden?
 * Puur. Het scherm en de server action gebruiken dezelfde regels, dus wat het scherm goedkeurt weigert de server niet.
 */
import { formatEur } from '@/lib/format';
import { RGS_BY_CODE } from '@/lib/rgsCategories';
import type { BtwVerlegd } from '@/lib/financeAnalytics';

/** Een bedrag dat niet gelezen is blijft `null`. Dat is iets anders dan nul. */
export interface NakijkBon {
    id: number;
    datum: string | null;
    naam: string | null;
    totaal: number | null;
    netto: number | null;
    btw9: number | null;
    btw21: number | null;
    verlegd: BtwVerlegd | null;
    zakelijkPct: number;
    rgs: string | null;
    /** De kostensoort is door de computer bedacht en nog door niemand bekeken. */
    rgsVoorstel: boolean;
    /** Zo houdt de kostensoort het boekhouderspakket tegen. */
    rgsOpen: boolean;
    gekoppeld: boolean;
    heeftBestand: boolean;
    opSlot: boolean;
    bevestigd: boolean;
    /** `updated_at` zoals het scherm hem zag; is hij intussen veranderd, dan telt het ja niet. */
    versie: string | null;
}

export interface BonRijRuw {
    id: number; datum: string | null; winkel: string | null;
    totaal_bedrag: number | string | null; netto_bedrag: number | string | null; btw_laag_bedrag: number | string | null; btw_hoog_bedrag: number | string | null;
    btw_verlegd?: string | null; zakelijk_pct: number | null; rgs_code: string | null; ai_classify_status: string | null; leverancier_id: number | null;
    file_path: string | null; image_url?: string | null; locked_at: string | null; voorbelasting_bevestigd: boolean | null; updated_at: string | null;
    leveranciers?: { naam?: string | null } | { naam?: string | null }[] | null;
}

export const NAKIJK_KOLOMMEN = 'id, datum, winkel, totaal_bedrag, netto_bedrag, btw_laag_bedrag, btw_hoog_bedrag, btw_verlegd, zakelijk_pct, rgs_code, ai_classify_status, leverancier_id, file_path, locked_at, voorbelasting_bevestigd, updated_at, leveranciers(naam)';

/** Geen kostensoort, of een waar nog twijfel over is. Dezelfde regel houdt het boekhouderspakket tegen. */
export const kostensoortOpen = (b: { rgs_code: string | null; ai_classify_status?: string | null }) => !b.rgs_code || ['pending', 'twijfel'].includes(b.ai_classify_status || 'pending');

const getal = (v: number | string | null | undefined) => v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v);

/** Oude bonnen hebben hun foto in de rij zelf. Die is te groot om voor de hele lijst op te halen; vraag alleen welke er een hebben. */
export function nakijkBon(r: BonRijRuw, metOudeFoto: ReadonlySet<number> = new Set()): NakijkBon {
    const lev = Array.isArray(r.leveranciers) ? r.leveranciers[0] : r.leveranciers;
    return {
        id: r.id, datum: r.datum, naam: lev?.naam || r.winkel || null,
        totaal: getal(r.totaal_bedrag), netto: getal(r.netto_bedrag), btw9: getal(r.btw_laag_bedrag), btw21: getal(r.btw_hoog_bedrag),
        verlegd: r.btw_verlegd === 'buiten_eu' || r.btw_verlegd === 'binnen_eu' ? r.btw_verlegd : null,
        zakelijkPct: r.zakelijk_pct ?? 100, rgs: r.rgs_code,
        rgsVoorstel: Boolean(r.rgs_code) && r.ai_classify_status !== 'manual' && r.ai_classify_status !== 'verified',
        rgsOpen: kostensoortOpen(r),
        gekoppeld: r.leverancier_id !== null, heeftBestand: Boolean(r.file_path || r.image_url) || metOudeFoto.has(r.id),
        opSlot: Boolean(r.locked_at), bevestigd: r.voorbelasting_bevestigd === true, versie: r.updated_at,
    };
}

/** Ook een bevestigde bon zonder datum of kostensoort is nog niet klaar: die mist het pakket. */
export const isOpen = (b: NakijkBon) => !b.bevestigd || !b.datum || b.rgsOpen;

export interface Mist {
    id: string; tekst: string;
    /** Moet eerst ingevuld of verbeterd worden; anders is het alleen een waarschuwing. */
    nodig: boolean;
    /** Hier moet hij zelf ja op zeggen: anders telt de btw misschien twee keer, of van een verkoopfactuur. */
    vraagt?: boolean;
}

/** Privé kost de zaak niets: de btw komt niet terug. */
export const PRIVE = 'WPriv';

/** Welke maanden zijn afgesloten ('2026-09') en welke kwartalen al vastgezet voor de aangifte ('2026-3'). */
export interface Dicht { maanden: readonly string[]; kwartalen: readonly string[] }
export const NIETS_DICHT: Dicht = { maanden: [], kwartalen: [] };

const MAANDEN = ['Januari', 'Februari', 'Maart', 'April', 'Mei', 'Juni', 'Juli', 'Augustus', 'September', 'Oktober', 'November', 'December'];

/** Een bon in een vastgezet kwartaal telt nergens meer mee. Waarom deze datum niet kan, of `null`. */
export function periodeDicht(datum: string, dicht: Dicht): string | null {
    const k = kwartaalVan(datum);
    if (dicht.kwartalen.includes(k)) return `${kwartaalNaam(k)} is al vastgezet voor de aangifte. Deze bon telt daar niet meer in mee. Vraag je boekhouder hoe je hem alsnog meeneemt.`;
    if (dicht.maanden.includes(datum.slice(0, 7))) return `${MAANDEN[Number(datum.slice(5, 7)) - 1]} ${datum.slice(0, 4)} is afgesloten. Open die maand eerst weer bij Btw en afsluiten.`;
    return null;
}

/** Met de versie erbij: veranderde de bon ergens anders, dan begint zijn kaart opnieuw en gaan ook de vinkjes uit. */
export const kaartSleutel = (b: NakijkBon) => `${b.id} ${b.versie}`;

/** Een bevestigde bon telt al mee. Is zijn periode dicht, dan blijft hij zoals hij is. Waarom, of `null` als hij nog mag veranderen. */
export function blijftStaan(datum: string | null, dicht: Dicht): string | null {
    const nee = datum ? periodeDicht(datum, dicht) : null, k = kwartaalVan(datum);
    return nee && dicht.kwartalen.includes(k) ? `${kwartaalNaam(k)} is al vastgezet voor de aangifte. Deze bon telt daar al in mee en blijft zoals hij is.` : nee;
}

const cent = (n: number | null) => Math.round((n ?? 0) * 100);
/** Afronden per regel geeft een paar cent verschil; meer is een leesfout. */
const SPELING = 5;

function bedragenFout(b: Pick<NakijkBon, 'totaal' | 'netto' | 'btw9' | 'btw21' | 'verlegd'>): Mist[] {
    if (b.totaal === null || (b.totaal === 0 && cent(b.netto) === 0 && cent(b.btw9) + cent(b.btw21) === 0)) return [{ id: 'totaal', tekst: 'Het totaal is niet gelezen.', nodig: true }];
    const btw = cent(b.btw9) + cent(b.btw21);
    if (b.netto === null || (b.netto === 0 && b.totaal !== 0)) return [{ id: 'netto', tekst: 'Het bedrag zonder btw is niet gelezen.', nodig: true }];
    if (cent(b.netto) * btw < 0) return [{ id: 'teken', tekst: 'De btw en het bedrag zonder btw horen allebei plus of allebei min te zijn. Bij een creditbon staat er overal een min voor.', nodig: true }];
    const uit: Mist[] = [];
    const verschil = cent(b.netto) + btw - cent(b.totaal);
    if (Math.abs(verschil) > SPELING) uit.push({ id: 'telt', tekst: `Zonder btw plus btw is ${formatEur((cent(b.netto) + btw) / 100)}, maar het totaal is ${formatEur(b.totaal)}.`, nodig: true });
    else if (Math.abs(btw) > Math.abs(cent(b.netto)) * 0.21 + SPELING) uit.push({ id: 'hoog', tekst: 'Er staat meer btw dan 21% van het bedrag.', nodig: true });
    if (b.verlegd && btw !== 0) uit.push({ id: 'verlegd', tekst: 'Bij verlegde btw staat er geen Nederlandse btw op de factuur. Eén van de twee klopt niet.', nodig: true });
    if (b.btw9 === null && b.btw21 === null && !b.verlegd) uit.push({ id: 'btw', tekst: 'De btw is niet gelezen.', nodig: true });
    else if (btw === 0 && !b.verlegd) uit.push({ id: 'geenbtw', tekst: 'Er staat geen btw op. Klopt dat, of is hij verlegd?', nodig: false });
    return uit;
}

/** Eerder dan dit kan de aangifte niet eens getoond worden: dan is het jaar verkeerd gelezen. */
const EERSTE_DAG = '2020-01-01';
const OUD = 'De datum is van voor 2020. Kijk het jaar na.';
const naamSleutel = (n: string | null) => (n ?? '').toLowerCase().replace(/\b(b\.?v\.?|vof|n\.?v\.?)\b/g, '').replace(/[^a-z0-9]/g, '');
const dagen = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/** Alles wat er aan deze bon ontbreekt of niet klopt, het belangrijkste eerst. */
export function watMist(b: NakijkBon, vandaag: string, { eigenNaam = null, andere = [], dicht = NIETS_DICHT }: { eigenNaam?: string | null; andere?: readonly NakijkBon[]; dicht?: Dicht } = {}): Mist[] {
    const uit: Mist[] = [];
    if (!b.datum) uit.push({ id: 'datum', tekst: 'Er staat geen datum bij. Zonder datum telt hij in geen enkel kwartaal mee.', nodig: true });
    else if (b.datum > vandaag) uit.push({ id: 'toekomst', tekst: 'De datum ligt in de toekomst.', nodig: true });
    else if (b.datum < EERSTE_DAG) uit.push({ id: 'oud', tekst: OUD, nodig: true });
    else {
        const nee = b.bevestigd ? blijftStaan(b.datum, dicht) : periodeDicht(b.datum, dicht);
        /* Een bevestigde bon staat hier alleen nog omdat zijn kostensoort open is. Die mag ook dan nog: dat raakt de btw niet. */
        if (nee) uit.push({ id: 'dicht', tekst: b.bevestigd && dicht.kwartalen.includes(kwartaalVan(b.datum)) ? `${nee} Alleen de kostensoort kun je nog kiezen, bij Boekhouder onder Inkoopbonnen.` : nee, nodig: true });
        if (Number(vandaag.slice(0, 4)) - Number(b.datum.slice(0, 4)) > 1) uit.push({ id: 'jaar', tekst: `Deze bon is uit ${b.datum.slice(0, 4)}. Klopt dat jaar?`, nodig: false });
    }
    uit.push(...bedragenFout(b));
    if (!b.rgs || !RGS_BY_CODE[b.rgs]) uit.push({ id: 'rgs', tekst: 'De kostensoort ontbreekt.', nodig: true });
    else if (b.rgsVoorstel) uit.push({ id: 'voorstel', tekst: 'De kostensoort is een voorstel van de computer.', nodig: false });
    if (!b.heeftBestand) uit.push({ id: 'bestand', tekst: 'Er zit geen foto of pdf bij.', nodig: false });
    if (!b.naam) uit.push({ id: 'naam', tekst: 'De leverancier is niet gelezen.', nodig: false });
    else if (eigenNaam && naamSleutel(b.naam) === naamSleutel(eigenNaam)) uit.push({ id: 'eigen', tekst: 'Je eigen bedrijf staat als leverancier. Kijk of dit wel een inkoopbon is.', nodig: false, vraagt: true });
    else if (!b.gekoppeld) uit.push({ id: 'koppel', tekst: 'Nog niet aan een vaste leverancier gekoppeld. Voor de btw hoeft dat niet.', nodig: false });
    const dubbel = b.datum && b.totaal ? andere.find((x) => x.id !== b.id && x.datum && x.totaal === b.totaal && naamSleutel(x.naam) === naamSleutel(b.naam) && dagen(x.datum, b.datum!) <= 5) : null;
    if (dubbel) uit.push({ id: 'dubbel', tekst: `Lijkt dubbel: er is nog een bon van ${formatEur(dubbel.totaal)} met dezelfde naam.`, nodig: false, vraagt: true });
    return uit.sort((x, y) => Number(y.nodig) - Number(x.nodig));
}

export interface NakijkInvoer { datum: string; totaal: number; netto: number; btw9: number; btw21: number; verlegd: BtwVerlegd | null; rgs: string; zakelijkPct: number }

/** Waarom deze bon nog niet bevestigd kan worden, of `null` als het goed is. */
export function keurInvoer(i: NakijkInvoer, vandaag: string, dicht: Dicht = NIETS_DICHT): string | null {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(i.datum) || Number.isNaN(Date.parse(i.datum)) || new Date(i.datum).toISOString().slice(0, 10) !== i.datum) return 'Vul de datum in die op de bon staat.';
    if (i.datum > vandaag) return 'De datum ligt in de toekomst.';
    if (i.datum < EERSTE_DAG) return OUD;
    const nee = periodeDicht(i.datum, dicht);
    if (nee) return nee;
    if (!RGS_BY_CODE[i.rgs]) return 'Kies een kostensoort.';
    if (!Number.isInteger(i.zakelijkPct) || i.zakelijkPct < 0 || i.zakelijkPct > 100) return 'Zakelijk is een heel getal van 0 tot en met 100.';
    if (i.rgs === PRIVE && i.zakelijkPct !== 0) return 'Bij privé hoort 0 procent zakelijk. Je krijgt die btw niet terug.';
    return bedragenFout(i).find((m) => m.nodig)?.tekst ?? null;
}

export interface NakijkGroep { sleutel: string; naam: string; open: NakijkBon[]; opSlot: number }

const RANG = ['', 'Eerste', 'Tweede', 'Derde', 'Vierde'];
export const kwartaalVan = (datum: string | null) => datum ? `${datum.slice(0, 4)}-${Math.floor((Number(datum.slice(5, 7)) - 1) / 3) + 1}` : 'geen';
export const kwartaalNaam = (sleutel: string) => sleutel === 'geen' ? 'Zonder datum' : `${RANG[Number(sleutel.slice(5))]} kwartaal ${sleutel.slice(0, 4)}`;

/** Per kwartaal, het nieuwste eerst; bonnen zonder datum bovenaan, want die tellen nergens mee. */
export function perKwartaal(bonnen: readonly NakijkBon[]): NakijkGroep[] {
    const groepen = new Map<string, NakijkGroep>();
    for (const b of bonnen.filter(isOpen)) {
        const sleutel = kwartaalVan(b.datum);
        const g = groepen.get(sleutel) ?? { sleutel, naam: kwartaalNaam(sleutel), open: [], opSlot: 0 };
        if (b.opSlot) g.opSlot++; else g.open.push(b);
        groepen.set(sleutel, g);
    }
    for (const g of groepen.values()) g.open.sort((a, b) => (a.datum ?? '').localeCompare(b.datum ?? '') || a.id - b.id);
    return [...groepen.values()].sort((a, b) => a.sleutel === 'geen' ? -1 : b.sleutel === 'geen' ? 1 : b.sleutel.localeCompare(a.sleutel));
}
