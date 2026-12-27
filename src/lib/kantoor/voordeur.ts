/**
 * De voordeur: wat er bij binnenkomst op je scherm staat. Puur; de gegevens en
 * de klok komen van buiten.
 *
 * De kern is de verdeling over de week. Dinsdag tot en met zaterdag staat er
 * alleen wat niet kan wachten; de rest is een randzaak en ligt klaar voor
 * zondag en maandag. Er verdwijnt nooit iets: het aantal bewaarde randzaken
 * staat er elke dag bij. Mail telt alleen op zijn eigen deur.
 */
import type { Bestellijst } from '@/lib/bestellingen/bestellijst';
import { bestelzin } from '@/lib/bestellingen/bestellijst';
import { formatEur } from '@/lib/format';
import { dagNaam, type PlanningDag, type PlanningRegel } from '@/lib/planning/planning';
import type { Taak } from '@/lib/today/taken-samenvoegen';
import { plusDagen, type OmzetOverzicht } from '@/lib/today/vandaagBlokken';
import type { MailTelling } from '@/lib/today/vandaagCijfers';
import { BESTELLINGEN_HREF } from '@/lib/winkel/bestellingLink';
import { eindeVanWeek, volgendeWerkdag, type Dagsoort } from './dagsoort';
import { vanKantoor, vanVandaag, type KantoorTaak, type LijstTaak } from './hotel/lijst';
import type { KamerStand } from './hotel/stand';
import { RUIMTES, ruimteHref, type Ruimte, type RuimteId } from './ruimtes';

/* ── Wat er op je wacht ────────────────────────────────────────────────── */

/** Waar een randzaak over gaat; de koppen op zondag. */
export type Randsoort = 'Aanvragen' | 'Facturen' | 'Btw' | 'Vragen van het kantoor';
export interface HalTaak extends LijstTaak {
    ruimte: RuimteId;
    /** null = kan niet wachten. */
    rand: Randsoort | null;
    /** "17:00" als er vandaag een tijd bij hoort, anders leeg. */
    tijd: string;
}

/** Een betalingsherinnering gaat voor alles en heeft op de voordeur zijn eigen plek bovenaan. */
export const isHerinnering = (t: Pick<HalTaak, 'id'>): boolean => t.id.startsWith('herinnering-');

const kamerVan = (slug: string): RuimteId => RUIMTES.find((r) => r.agents.includes(slug))?.id ?? 'penthouse';

export function halTaken(kantoor: readonly KantoorTaak[], vandaag: readonly Taak[]): { nu: HalTaak[]; rand: HalTaak[] } {
    const alle: HalTaak[] = [
        ...vandaag.filter((t) => t.href !== '/mailbox').map((t): HalTaak => ({
            ...vanVandaag(t),
            ruimte: t.bron === 'winkel' ? 'klant' : t.bron === 'notitie' ? 'planning' : 'cijfers',
            rand: t.bron === 'winkel' || t.bron === 'notitie' ? null : 'Facturen',
            tijd: /^\d{2}:\d{2}$/.test(t.tijd) ? t.tijd : '',
        })),
        /* Een levering die er staat moet uitgepakt worden; de rest van het kantoor kan wachten. */
        ...kantoor.map((t): HalTaak => ({
            ...vanKantoor(t),
            ruimte: kamerVan(t.kamer),
            rand: t.soort === 'tellen' || t.soort === 'levering' || t.soort === 'herinnering' ? null : t.soort === 'factuur' ? 'Facturen' : 'Vragen van het kantoor',
            tijd: '',
        })),
    ];
    return { nu: alle.filter((t) => !t.rand).sort((a, b) => Number(isHerinnering(b)) - Number(isHerinnering(a))), rand: alle.filter((t) => t.rand) };
}

const orderVan = (t: HalTaak) => /(?:bestelling|wegzet)-(\d+)$/.exec(t.id)?.[1] ?? null;
/** Zoveel bestellingen passen los op je tafel; daarna is het één regel. */
const LOSSE_BESTELLINGEN = 3;

/**
 * De bestellingen op tafel in de kamer Klant. Eén order geeft soms twee taken
 * (klaarmaken en apart zetten); dat is één regel. Zijn het er veel, dan één
 * regel voor alles, behalve waar iets bij staat om op te letten.
 */
export function bestellingenSamen(taken: readonly HalTaak[]): HalTaak[] {
    const per = new Map<string, HalTaak>();
    const rest: HalTaak[] = [];
    for (const t of taken) {
        const id = orderVan(t);
        if (!id) rest.push(t);
        else if (!per.has(id) || t.id.includes('bestelling-')) per.set(id, t);
    }
    const orders = [...per.values()];
    if (orders.length <= LOSSE_BESTELLINGEN) return [...orders, ...rest];
    const letOp = orders.filter((t) => /!|prijs volgt/.test(t.onder)), gewoon = orders.length - letOp.length;
    if (gewoon < 2) return [...orders, ...rest];
    return [...letOp, { id: 'bestellingen', titel: `${gewoon} ${letOp.length ? 'andere ' : ''}bestellingen klaarzetten`, onder: 'Ze staan per dag bij Webshop', waar: 'Klant', plaatje: orders[0].plaatje, actie: 'Bekijk', href: BESTELLINGEN_HREF, ruimte: 'klant', rand: null, tijd: '' }, ...rest];
}

/** Een bestelling die vandaag weg moet, kan niet wachten. Gedaan = besteld, of dit keer niets nodig. */
export function besteltaken(dag: PlanningDag | undefined, gedaan: (r: PlanningRegel) => void): HalTaak[] {
    return (dag?.regels ?? []).filter((r) => r.soort === 'bestellen' && !r.klaar).map((r) => ({
        id: r.id, titel: r.titel, onder: r.detail, waar: 'Bestellen', plaatje: 'steekwagen', actie: 'Gedaan', href: ruimteHref('bestellen'), opKlik: () => gedaan(r),
        ruimte: 'bestellen', rand: null, tijd: r.tijd,
    }));
}

/* ── De dag ────────────────────────────────────────────────────────────── */

export interface DagRij { id: string; tijd: string; titel: string; onder: string; klaar: boolean; href: string | null; actie?: string; opKlik?: () => void }
export interface DagLijn { eerder: DagRij[]; straks: DagRij[]; /** Geen tijd bekend: nooit een verzonnen tijd erbij. */ zonderTijd: DagRij[] }

/** Wat er vandaag moet, op volgorde van de klok. Bestellingen staan al in hun eigen lijst. */
export function dagLijn(planning: PlanningDag | undefined, nu: readonly HalTaak[], klok: string, klusKlaar?: (r: PlanningRegel) => void): DagLijn {
    const rijen: DagRij[] = [
        ...nu.map((t) => ({ id: t.id, tijd: t.tijd, titel: t.titel, onder: t.onder === t.tijd ? '' : t.onder.replace(`${t.tijd} · `, ''), klaar: false, href: t.href, actie: t.opKlik ? t.actie : undefined, opKlik: t.opKlik })),
        /* Notities en open bestelrondes komen hierboven al binnen, met hun knop. */
        ...(planning?.regels ?? []).filter((r) => r.soort !== 'afhalen' && r.soort !== 'notitie' && (r.soort !== 'bestellen' || r.klaar))
            .map((r) => ({ id: r.id, tijd: r.tijd, titel: r.titel, onder: r.detail, klaar: r.klaar, href: r.href, ...(klusKlaar && r.klusId && !r.klaar ? { actie: 'Klaar', opKlik: () => klusKlaar(r) } : {}) })),
    ];
    const metTijd = rijen.filter((r) => r.tijd).sort((a, b) => a.tijd.localeCompare(b.tijd));
    return {
        eerder: metTijd.filter((r) => r.tijd < klok), straks: metTijd.filter((r) => r.tijd >= klok),
        zonderTijd: rijen.filter((r) => !r.tijd).sort((a, b) => Number(a.klaar) - Number(b.klaar)),
    };
}

/* ── Deuren ────────────────────────────────────────────────────────────── */

export type DeurId = 'toonbank' | 'planning' | 'kassa' | 'mail';
const hoofdletter = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const DAGWOORD = new Intl.DateTimeFormat('nl-NL', { timeZone: 'UTC', weekday: 'long' });
const dagwoord = (dag: string) => hoofdletter(DAGWOORD.format(new Date(`${dag}T12:00:00Z`)));
const geld = (cents: number) => formatEur(cents / 100);
const telPlanning = (d: PlanningDag | undefined) => (d?.regels ?? []).filter((r) => r.soort !== 'afhalen' && !r.klaar).length;

export interface DeurBron { soort: Dagsoort; vandaag: string; omzet: OmzetOverzicht | null; planning: readonly PlanningDag[] | null; mail: MailTelling | null }

/** Eén kort feit per deur. Weten we het niet, dan staat er niets. */
export function deurFeiten({ soort, vandaag, omzet, planning, mail }: DeurBron): Record<DeurId, string> {
    /* Op zondag en maandag is de winkel dicht: dan telt de laatste dag met omzet. */
    const laatste = omzet?.dagen.filter((d) => d.dag < vandaag && d.cents !== 0).at(-1);
    const dag = volgendeWerkdag(vandaag);
    const die = planning?.find((d) => d.dag === dag);
    /* Bestellingen om af te halen staan niet in de teller; een dag met alleen bestellingen is toch niet leeg. */
    const n = telPlanning(die), alleen = n === 0 && (die?.afhalen ?? 0) > 0;
    const vraagt = mail?.mappen.filter((m) => m.map === 'aanvragen' || m.map === 'offertes').reduce((s, m) => s + m.aantal, 0) ?? 0;
    return {
        toonbank: !omzet ? '' : soort === 'werk' || omzet.vandaag.bonnen > 0 ? `Vandaag ${geld(omzet.vandaag.cents)}` : laatste ? `${laatste.dag === plusDagen(vandaag, -1) ? 'Gisteren' : dagwoord(laatste.dag)} ${geld(laatste.cents)}` : '',
        planning: !planning ? '' : soort === 'werk' ? (n ? `Nog ${n} vandaag` : alleen ? 'Alleen bestellingen' : 'Niets gepland') : n ? `${dagwoord(dag)} ${n} gepland` : alleen ? `${dagwoord(dag)} alleen bestellingen` : `${dagwoord(dag)} nog leeg`,
        kassa: !omzet ? '' : omzet.vandaag.bonnen > 0 ? `${omzet.vandaag.bonnen} ${omzet.vandaag.bonnen === 1 ? 'bon' : 'bonnen'} vandaag` : soort === 'werk' ? 'Nog geen bonnen' : 'Openen',
        mail: !mail ? '' : vraagt ? `${vraagt} ${vraagt === 1 ? 'aanvraag' : 'aanvragen'}` : mail.totaal ? `${mail.totaal} open` : 'Bijgewerkt',
    };
}

/* ── De zin bovenaan ───────────────────────────────────────────────────── */

export interface ZinBron {
    soort: Dagsoort; vandaag: string;
    /** null = nog aan het laden of niet te lezen. */
    lijst: Bestellijst | null;
    nu: number; rand: number;
    /** Er ontbreekt iets: dan zegt de zin nooit dat er niets is. */
    onzeker: boolean;
}

const bestellingen = (n: number) => `${n} ${n === 1 ? 'bestelling' : 'bestellingen'}`;
const randzaken = (n: number) => `${n} ${n === 1 ? 'randzaak' : 'randzaken'}`;

export function halzin({ soort, vandaag, lijst, nu, rand, onzeker }: ZinBron): string {
    const zinnen: string[] = [];
    if (soort === 'werk') {
        if (lijst) zinnen.push(bestelzin(lijst));
        if (nu) zinnen.push(nu === 1 ? '1 ding kan niet wachten.' : `${nu} dingen kunnen niet wachten.`);
        return zinnen.join(' ');
    }
    if (lijst && soort === 'zondag') {
        const eerste = lijst.dagen.find((d) => d.bestellingen.length > 0);
        zinnen.push(eerste ? `${hoofdletter(dagNaam(eerste.dag, vandaag))} ${bestellingen(eerste.bestellingen.length)}.` : 'Er staan geen bestellingen.');
    }
    if (lijst && soort === 'maandag') {
        const n = lijst.dagen.filter((d) => d.dag <= eindeVanWeek(vandaag)).reduce((s, d) => s + d.bestellingen.length, 0);
        zinnen.push(n ? `${bestellingen(n)} deze week.` : 'Nog geen bestellingen deze week.');
    }
    if (nu) zinnen.push(nu === 1 ? '1 ding kan niet wachten.' : `${nu} dingen kunnen niet wachten.`);
    if (rand) zinnen.push(`${randzaken(rand)} ${rand === 1 ? 'ligt' : 'liggen'} klaar${soort === 'zondag' ? '; wat je laat liggen, staat er morgen nog' : ''}.`);
    else if (!nu && !onzeker) zinnen.push('Verder ligt er niets.');
    return zinnen.join(' ');
}

/** "3 randzaken bewaard voor zondag" */
export const bewaard = (n: number) => (n ? `${randzaken(n)} bewaard voor zondag` : 'Geen randzaken bewaard');

/* ── De kamers ─────────────────────────────────────────────────────────── */

export type Lamp = 'wacht' | 'klaar' | 'bezig' | 'vast' | 'vrij';

export function kamerlamp(r: Ruimte, b: { soort: Dagsoort; vandaag: string; nu: readonly HalTaak[]; rand: readonly HalTaak[]; kamers: readonly KamerStand[] | null; planning: readonly PlanningDag[] | null }): { lamp: Lamp; zin: string } {
    const hier = (l: readonly HalTaak[]) => l.filter((t) => t.ruimte === r.id).length;
    const nu = hier(b.nu), rand = hier(b.rand);
    const jij = b.soort === 'werk' ? nu : nu + rand;
    if (jij) return { lamp: 'wacht', zin: b.soort === 'werk' ? (jij === 1 ? '1 ding voor vandaag' : `${jij} dingen voor vandaag`) : `${jij} voor jou` };
    if (rand) return { lamp: 'vrij', zin: `${rand} voor zondag` };
    if (r.id === 'planning') {
        const dag = volgendeWerkdag(b.vandaag);
        const n = telPlanning(b.planning?.find((d) => d.dag === dag));
        return { lamp: n ? 'bezig' : 'vrij', zin: !b.planning ? '' : n ? `${dag === b.vandaag ? 'Vandaag' : dagwoord(dag)} ${n} gepland` : 'Rustig' };
    }
    if (!b.kamers) return { lamp: 'vrij', zin: '' };
    const open = b.kamers.filter((k) => r.agents.includes(k.slug) && k.open);
    const heeft = (s: KamerStand['lampje']) => open.some((k) => k.lampje === s);
    if (!open.length) return { lamp: 'vrij', zin: 'Hier werk je zelf' };
    if (heeft('vast')) return { lamp: 'vast', zin: 'Loopt vast' };
    if (heeft('wacht_op_jou')) return b.soort === 'werk' ? { lamp: 'vrij', zin: 'Kan wachten tot zondag' } : { lamp: 'wacht', zin: 'Wacht op jou' };
    if (heeft('bezig')) return { lamp: 'bezig', zin: 'Aan het werk' };
    if (heeft('proef')) return { lamp: 'vrij', zin: 'Draait op proef' };
    /* Een fout van langer dan een dag geleden: het lampje brandt er niet om, maar alles klaar is het ook niet. */
    if (open.some((k) => k.oudeFout)) return { lamp: 'vrij', zin: 'Er ligt nog een oude fout' };
    return heeft('klaar') ? { lamp: 'klaar', zin: 'Alles klaar' } : { lamp: 'vrij', zin: 'Rustig' };
}

export const groet = (uur: number) => (uur < 6 ? 'Goedenacht' : uur < 12 ? 'Goedemorgen' : uur < 18 ? 'Goedemiddag' : 'Goedenavond');
