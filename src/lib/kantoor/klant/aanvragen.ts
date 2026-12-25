/**
 * De aanvragen van klanten, met wat er al klaarligt. Puur; de rijen en de dag
 * komen van buiten. Een aanvraag komt uit het formulier (leads) of uit de mail;
 * dezelfde klant met dezelfde datum is één aanvraag.
 *
 * Er wordt niets beloofd en niets verstuurd: het kantoor zet een antwoord klaar
 * en zegt wat er die dag al staat. Mathijs leest na, past aan en verstuurt.
 */
import { formatEur } from '@/lib/format';
import { ruimteHref } from '@/lib/kantoor/ruimtes';
import type { HalTaak } from '@/lib/kantoor/voordeur';
import { dagenTussen, langeDag } from '@/lib/kantoor/week/week';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';

export const LEAD_KOLOMMEN = 'id, naam, email, telefoon, event_datum, gasten, locatie, event_type, budget_indicatie, bericht, status, offerte_id, client_naam, menu_prijs_indicatie, created_at, updated_at';
export interface LeadRij {
    id: number; naam: string; email: string | null; telefoon: string | null; event_datum: string | null; gasten: number | null; locatie: string | null;
    event_type: string | null; budget_indicatie: string | null; bericht: string | null; status: string; offerte_id: number | null; client_naam: string | null;
    menu_prijs_indicatie: number | null; created_at: string; updated_at: string;
}
export const AANVRAAGMAIL_KOLOMMEN = 'id, lead_id, van_naam, van_email, onderwerp, stukje, ontvangen_at, status, afgehandeld_hoe';
export interface AanvraagMail {
    id: string; lead_id: number | null; van_naam: string | null; van_email: string; onderwerp: string | null; stukje: string | null; ontvangen_at: string;
    status: string; afgehandeld_hoe: string | null;
    /** Er ligt een geschreven antwoord klaar. */
    concept?: boolean;
}
/** Wat er op een dag al gepland staat. */
export interface DagDruk { events: string[]; bestellingen: number }

export interface Aanvraag {
    id: string; leadId: number | null; naam: string;
    /** "Bruiloft, 40 personen, zaterdag 13 februari, in Emmen" */
    wat: string;
    bericht: string | null; prijs: string | null;
    sinds: string;
    /** Wat er die dag al staat; null zonder datum. */
    dag: string | null; dagVol: boolean;
    /** Wat we nog niet weten, in woorden. */
    ontbreekt: string[];
    /** `antwoord` = geschreven, ligt in de mail. `vragen` = een kort bericht met wat we nog moeten weten. `bellen` = geen mailadres. */
    stand: 'antwoord' | 'mail' | 'vragen' | 'bellen' | 'niets' | 'beantwoord';
    href: string | null; telefoon: string | null;
}

const kaal = (t: string | null | undefined) => (t ?? '').trim();
const mailadres = (t: string | null) => kaal(t).toLowerCase();
const klein = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
const open = (l: Pick<LeadRij, 'status' | 'offerte_id'>) => (l.status === 'nieuw' || l.status === 'in_gesprek') && l.offerte_id === null;
/**
 * Wie op de website alleen zijn mailadres achterlaat voor nieuws, komt ook in `leads` terecht.
 * Dat is geen aanvraag: er hoeft geen antwoord en geen offerte naartoe.
 */
export const isAanmelding = (l: Pick<LeadRij, 'event_type' | 'bericht'>) => /^aanmelding/i.test(kaal(l.event_type)) || /^aanmelding\s*[—–-]+\s*geen aanvraag/i.test(kaal(l.bericht));
/** Hoeveel aanmeldingen er nog open staan; die tellen nergens als aanvraag. */
export const telAanmeldingen = (leads: readonly LeadRij[]) => leads.filter((l) => open(l) && isAanmelding(l)).length;

/** De datum staat er met het jaar bij als het niet dit jaar is. */
function dagWoord(dag: string, vandaag: string): string {
    const jaar = dag.slice(0, 4);
    return `${klein(langeDag(dag))}${jaar === vandaag.slice(0, 4) || dagenTussen(vandaag, dag) < 180 ? '' : ` ${jaar}`}`;
}

export function geleden(op: string, vandaag: string): string {
    /* De dag in Nederland: wat om half een 's nachts binnenkomt, is van vandaag en niet van gisteren. */
    const moment = new Date(op);
    const n = dagenTussen(Number.isNaN(moment.getTime()) ? op.slice(0, 10) : amsterdamDag(moment), vandaag);
    return n <= 0 ? 'Vandaag binnengekomen' : n === 1 ? 'Gisteren binnengekomen' : n < 21 ? `Wacht al ${n} dagen` : `Wacht al ${Math.floor(n / 7)} weken`;
}

function dagZin(dag: string, druk: DagDruk | undefined, vandaag: string): string {
    const wat = [...(druk?.events ?? []), ...(druk?.bestellingen ? [druk.bestellingen === 1 ? '1 bestelling om klaar te zetten' : `${druk.bestellingen} bestellingen om klaar te zetten`] : [])];
    return wat.length ? `Op ${dagWoord(dag, vandaag)} staat al: ${wat.join(', ')}.` : `Op ${dagWoord(dag, vandaag)} staat nog niets gepland.`;
}

/** `leads` zijn alle aanvragen, ook de afgesloten: anders komt een weggelegde aanvraag via zijn mail weer terug. */
export const LEADS_VANAF_DAGEN = 400;

/** Eén klant die het formulier twee keer invult voor dezelfde dag, is één aanvraag; de nieuwste telt. */
export function openLeads(leads: readonly LeadRij[], vandaag: string): { open: LeadRij[]; voorbij: number } {
    const per = new Map<string, LeadRij>();
    let voorbij = 0;
    for (const l of [...leads].filter((x) => open(x) && !isAanmelding(x)).sort((a, b) => b.created_at.localeCompare(a.created_at))) {
        if (l.event_datum && l.event_datum < vandaag) { voorbij++; continue; }
        const sleutel = `${mailadres(l.email) || `lead:${l.id}`}|${l.event_datum ?? ''}`;
        if (!per.has(sleutel)) per.set(sleutel, l);
    }
    return { open: [...per.values()], voorbij };
}

const zelfdeAdres = (m: AanvraagMail, l: LeadRij) => !!mailadres(l.email) && mailadres(m.van_email) === mailadres(l.email);
/**
 * Een mail hoort bij een aanvraag als hij eraan gekoppeld is, of van hetzelfde adres komt en van daarna is.
 * Is de aanvraag afgesloten, dan alleen de mail van vóór dat moment: wie later weer mailt, vraagt iets nieuws.
 */
const hoortBij = (m: AanvraagMail, l: LeadRij) => (m.lead_id === l.id || (zelfdeAdres(m, l) && m.ontvangen_at.slice(0, 10) >= l.created_at.slice(0, 10))) && (open(l) || Date.parse(m.ontvangen_at) <= Date.parse(l.updated_at));

/**
 * Bij een aanmelding stuurt de website zelf een melding, met het adres van de aanmelder als afzender.
 * Die komt binnen een paar minuten en vraagt niets. Schrijft dezelfde persoon later zelf, dan is dat wel een mail.
 */
const MELDING_MS = 15 * 60_000;
const eigenMelding = (m: AanvraagMail, l: LeadRij) => isAanmelding(l) && (m.lead_id === l.id || zelfdeAdres(m, l)) && Math.abs(Date.parse(m.ontvangen_at) - Date.parse(l.created_at)) <= MELDING_MS;

const GEDAAN = ['verstuurd', 'klaar', 'gmail'];
/** De nieuwste mail telt: heeft Mathijs daarop geantwoord, dan wachten de oudere mails ook niet meer. */
function eigenMail(l: LeadRij, mails: readonly AanvraagMail[]): { wacht: AanvraagMail | null; gedaan: 'beantwoord' | 'afgehandeld' | null } {
    const mijn = mails.filter((m) => hoortBij(m, l)).sort((a, b) => Date.parse(b.ontvangen_at) - Date.parse(a.ontvangen_at));
    const klaar = mijn.find((m) => m.status === 'afgehandeld' && GEDAAN.includes(m.afgehandeld_hoe ?? ''));
    const sinds = Math.max(klaar ? Date.parse(klaar.ontvangen_at) : 0, l.status === 'in_gesprek' ? Date.parse(l.updated_at) : 0);
    return {
        wacht: mijn.find((m) => m.status === 'open' && Date.parse(m.ontvangen_at) > sinds) ?? null,
        gedaan: l.status === 'in_gesprek' || klaar?.afgehandeld_hoe === 'verstuurd' ? 'beantwoord' : klaar ? 'afgehandeld' : null,
    };
}

const VOLGORDE: Record<Aanvraag['stand'], number> = { antwoord: 0, mail: 0, vragen: 0, bellen: 0, niets: 0, beantwoord: 1 };

export function aanvragen(leads: readonly LeadRij[], mails: readonly AanvraagMail[], druk: ReadonlyMap<string, DagDruk>, vandaag: string): { rijen: Aanvraag[]; voorbij: number } {
    const { open: lijst, voorbij } = openLeads(leads, vandaag);
    const metDatum: { dag: string; op: string; rij: Aanvraag }[] = lijst.map((l) => {
        const { wacht, gedaan } = eigenMail(l, mails);
        const email = mailadres(l.email), telefoon = kaal(l.telefoon) || null;
        const stand: Aanvraag['stand'] = wacht ? (wacht.concept ? 'antwoord' : 'mail') : gedaan ? 'beantwoord' : email ? 'vragen' : telefoon ? 'bellen' : 'niets';
        const op = l.event_datum ? druk.get(l.event_datum) : undefined;
        return {
            dag: l.event_datum ?? '9999', op: l.created_at,
            rij: {
                id: `lead-${l.id}`, leadId: l.id, naam: kaal(l.client_naam) || kaal(l.naam) || 'Zonder naam',
                wat: [kaal(l.event_type), l.gasten ? `${l.gasten} ${l.gasten === 1 ? 'persoon' : 'personen'}` : '', l.event_datum ? dagWoord(l.event_datum, vandaag) : '', kaal(l.locatie)].filter(Boolean).join(', '),
                bericht: kaal(l.bericht) || null, prijs: l.menu_prijs_indicatie ? `Stelde zelf een menu samen van ongeveer ${formatEur(l.menu_prijs_indicatie)}` : kaal(l.budget_indicatie) ? `Budget: ${kaal(l.budget_indicatie)}` : null,
                sinds: stand !== 'beantwoord' ? geleden(l.created_at, vandaag) : gedaan === 'afgehandeld' ? 'Door jou afgehandeld in de mail' : 'Beantwoord, wacht op de klant',
                dag: l.event_datum ? dagZin(l.event_datum, op, vandaag) : null, dagVol: !!op?.events.length,
                ontbreekt: [...(l.event_datum ? [] : ['de datum']), ...(l.gasten ? [] : ['het aantal personen']), ...(kaal(l.locatie) ? [] : ['de plek'])],
                stand, telefoon,
                href: wacht ? `/mailbox?mail=${wacht.id}` : stand === 'vragen' ? `/mailbox?aanvraag=${l.id}` : null,
            },
        };
    });
    /* Aanvragen die alleen in de mail staan. */
    const los = new Map<string, AanvraagMail>();
    for (const m of [...mails].sort((a, b) => Date.parse(b.ontvangen_at) - Date.parse(a.ontvangen_at))) {
        const van = mailadres(m.van_email) || m.id;
        /* Een aanmelding slokt alleen haar eigen melding op: schrijft die persoon later zelf, dan is dat een gewone mail. */
        if (los.has(van) || leads.some((l) => (isAanmelding(l) ? eigenMelding(m, l) : hoortBij(m, l)))) continue;
        los.set(van, m);
    }
    for (const m of [...los.values()].filter((x) => x.status === 'open')) metDatum.push({
        dag: '9999', op: m.ontvangen_at,
        rij: { id: `mail-${m.id}`, leadId: null, naam: kaal(m.van_naam) || m.van_email, wat: kaal(m.onderwerp) || 'Zonder onderwerp', bericht: kaal(m.stukje) || null, prijs: null, sinds: geleden(m.ontvangen_at, vandaag), dag: null, dagVol: false, ontbreekt: [], stand: m.concept ? 'antwoord' : 'mail', telefoon: null, href: `/mailbox?mail=${m.id}` },
    });
    return { rijen: metDatum.sort((a, b) => VOLGORDE[a.rij.stand] - VOLGORDE[b.rij.stand] || a.dag.localeCompare(b.dag) || b.op.localeCompare(a.op)).map((x) => x.rij), voorbij };
}

/** Een kort bericht met alleen de vragen die nog open staan. Geen prijs, geen belofte over de datum. */
export function aanvraagMail(l: LeadRij, afzender: string, vandaag: string): { onderwerp: string; tekst: string } {
    const naam = kaal(l.client_naam) || kaal(l.naam);
    const vragen = [
        ...(l.event_datum ? [] : ['Op welke datum is het?']), ...(l.gasten ? [] : ['Met hoeveel personen zijn jullie?']), ...(kaal(l.locatie) ? [] : ['Waar is het?']),
        'Hoe laat willen jullie eten?',
        /* Wie vegetariërs noemt, kan nog steeds een allergie hebben: de vraag blijft altijd staan. */
        /allerg|veg[ae]|gluten|lactose|noten|dieet|halal/i.test(kaal(l.bericht)) ? 'Is er naast wat je al schreef nog een allergie waar we aan moeten denken?' : 'Is er iemand met een allergie, of iets wat iemand niet eet?',
    ];
    const feest = kaal(l.event_type), over = [l.event_datum ? `op ${dagWoord(l.event_datum, vandaag)}` : '', l.gasten ? `met ${l.gasten} ${l.gasten === 1 ? 'persoon' : 'personen'}` : ''].filter(Boolean).join(' ');
    return {
        onderwerp: `Je aanvraag${feest && feest !== 'Anders' ? `: ${klein(feest)}` : ''}${l.event_datum ? ` op ${dagWoord(l.event_datum, vandaag)}` : ''}`,
        tekst: `Hoi${naam ? ` ${naam}` : ''},\n\nLeuk dat je aan ons denkt${over ? ` voor jullie eten ${over}` : ''}. Voor een goed voorstel wil ik nog een paar dingen weten:\n\n${vragen.map((v, i) => `${i + 1}. ${v}`).join('\n')}\n\nDan maak ik een voorstel voor je.\n\nGroet,\n${afzender}`,
    };
}

/** Invoer voor de offertemaker: precies wat de klant zelf opgaf. */
export function offerteVoorzet(l: LeadRij): Record<string, unknown> {
    return {
        clientName: kaal(l.client_naam) || kaal(l.naam), clientAddress: kaal(l.locatie), eventDate: l.event_datum ?? '', gasten: l.gasten ?? 0, vegaCount: 0, gangen: {},
        prompt: [kaal(l.event_type), kaal(l.budget_indicatie) ? `budget ${kaal(l.budget_indicatie)}` : '', kaal(l.bericht)].filter(Boolean).join(' · '),
    };
}

/* ── Offertes ──────────────────────────────────────────────────────────── */

export interface OfferteRij { id: number; nummer: string | null; client_naam: string | null; status: string | null; datum: string | null; geldig_tot: string | null }
export interface OfferteRegel { id: number; naam: string; zin: string; href: string; let: boolean }

export function offerteRegels(rijen: readonly OfferteRij[], vandaag: string): OfferteRegel[] {
    const isDag = (d: string | null): d is string => /^\d{4}-\d{2}-\d{2}/.test(d ?? '');
    return rijen.filter((o) => o.status === 'concept' || o.status === 'verzonden').map((o) => {
        const verlopen = o.status === 'verzonden' && isDag(o.geldig_tot) && o.geldig_tot.slice(0, 10) < vandaag;
        const van = isDag(o.datum) ? ` van ${dagWoord(o.datum.slice(0, 10), vandaag)}` : '';
        return {
            id: o.id, naam: kaal(o.client_naam) || o.nummer || 'Zonder naam', href: `/offertes/${o.id}/view`, let: verlopen,
            zin: o.status === 'concept' ? 'Concept, nog niet verstuurd' : verlopen ? `Offerte${van} is verlopen zonder antwoord` : `Offerte${van}, nog geen antwoord`,
        };
    });
}

/* ── Voordeur ──────────────────────────────────────────────────────────── */

/** Eén regel tussen de randzaken: zoveel aanvragen kregen nog geen antwoord. */
export function aanvraagTaak(leads: readonly LeadRij[], mails: readonly AanvraagMail[], vandaag: string): HalTaak | null {
    const wacht = aanvragen(leads, mails, new Map(), vandaag).rijen.filter((r) => r.stand !== 'beantwoord');
    if (!wacht.length) return null;
    return {
        id: 'aanvragen', titel: wacht.length === 1 ? '1 aanvraag wacht op antwoord' : `${wacht.length} aanvragen wachten op antwoord`,
        onder: wacht.length === 1 ? wacht[0].naam : `${wacht[0].naam} en ${wacht.length - 1} ${wacht.length === 2 ? 'ander' : 'anderen'}`,
        waar: 'Klant', plaatje: 'brief', actie: 'Bekijk', href: ruimteHref('klant'), ruimte: 'klant', rand: 'Aanvragen', tijd: '',
    };
}
