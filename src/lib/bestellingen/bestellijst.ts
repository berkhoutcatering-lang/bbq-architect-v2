/**
 * De bestellijst vooraan: wat klanten besteld hebben en wanneer ze het komen
 * halen. Puur: de rijen en de dag van vandaag komen van buiten.
 *
 * Alles wat een klant bestelt staat in winkel_orders: van de website, zelf
 * ingevoerd na een mail of telefoontje, en van de kassa. Een bestelling is
 * iets dat echt doorgaat ('betaald' of een kassabestelling); een afgebroken
 * betaling is dat niet. Wat onbekend is blijft leeg: geen verzonnen tijd en
 * geen verzonnen bedrag.
 */
import { formatEur } from '@/lib/format';
import { eindeVanWeek, type Dagsoort } from '@/lib/kantoor/dagsoort';
import { TEKST_LETOP } from '@/lib/today/bestelling-taken';
import { plusDagen } from '@/lib/today/vandaagBlokken';
import { bestellingHref } from '@/lib/winkel/bestellingLink';
import { letOpPunten, OP_MAAT_GROEP } from '@/lib/winkel/handmatig';
import { restOpen, type OphaalOrder } from '@/lib/winkel/ophalen';
import type { Wensen } from '@/lib/winkel/store';
import type { Betaalwijze } from '@/lib/winkel/types';

export interface BestelRegelRij {
    id: number; naam: string; aantal: number; toelichting: string | null; klaar_op: string; prijs_volgt: boolean | null;
    klaargezet_at: string | null; opgehaald_at: string | null; alcohol: boolean | null;
    winkel_momenten: { van: string | null; tot: string | null; groep: string } | null;
}
export interface BestelOrderRij {
    id: number; nummer: string; status: string; contact_naam: string | null; contact_telefoon: string | null; opmerking: string | null;
    wensen: Wensen | null; betaalwijze: Betaalwijze; betaalmethode: string | null; leverwijze: string; bron: string | null;
    totaal_cents: number; rest_cents: number; rest_betaald_at: string | null; leeftijd_geweigerd_at: string | null;
    winkel_order_regels: BestelRegelRij[];
}

/** De kolommen die bouwBestellijst nodig heeft; de regels worden op klaar_op gefilterd. */
export const BESTELLIJST_KOLOMMEN = 'id, nummer, status, contact_naam, contact_telefoon, opmerking, wensen, betaalwijze, betaalmethode, leverwijze, bron, totaal_cents, rest_cents, rest_betaald_at, leeftijd_geweigerd_at, '
    + 'winkel_order_regels!inner(id, naam, aantal, toelichting, klaar_op, prijs_volgt, klaargezet_at, opgehaald_at, alcohol, winkel_momenten(van, tot, groep))';

/** Alleen dit gaat door: online of zelf vastgelegd ('betaald'), of besteld aan de kassa ('bestelling'). */
export const BESTELLING_STATUSSEN = ['betaald', 'bestelling'] as const;

export interface Bestelling {
    /** Uniek per bestelling per dag: een order kan regels op twee dagen hebben. */
    sleutel: string;
    orderId: number; nummer: string; dag: string; naam: string; telefoon: string | null;
    /** "16:00", "10:00 tot 16:00" of '' als er geen tijd bekend is. */
    tijd: string;
    /** De tijd is hier in te vullen; een vaste afhaaldag van de website niet. */
    tijdZelf: boolean;
    regels: { id: number; tekst: string; klaar: boolean }[];
    geld: string;
    /** Er moet nog iets betaald worden of er ontbreekt nog een prijs. */
    geldOpen: boolean;
    /** Allergieën, glutenvrij en harde regels. */
    letOp: string[];
    wensen: string[];
    /** Wat de klant erbij schreef, of wat er per product bij staat. */
    opmerking: string | null;
    /** In de opmerking staat iets over een allergie dat nergens anders staat. */
    leesOpmerking: boolean;
    klaar: number; staatKlaar: boolean; opgehaald: boolean;
    versturen: boolean;
    /** Besteld aan de kassa: klaarzetten, betalen en meegeven gaat daar. */
    viaKassa: boolean;
    /** Er staat nog "prijs volgt" op, terwijl er bij het ophalen betaald wordt: eerst de prijs, dan pas meegeven. */
    prijsNodig: boolean;
    /** Er horen ook regels van een andere dag bij deze bestelling. */
    meerDagen: boolean;
    /** Voor de stappen bij het meegeven (18+, contant of pin). */
    ophaal: OphaalOrder;
    href: string;
}
export interface BestelDag { dag: string; bestellingen: Bestelling[]; /** Hoeveel bestellingen klaarstaan of al weg zijn. */ klaar: number; open: boolean }
export interface Bestellijst { eerder: Bestelling[]; dagen: BestelDag[]; /** Bestellingen op dagen die niet openstaan. */ later: number }

/** Zo lang blijft een bestelling die niemand afvinkte nog in beeld. */
const DAGEN_TERUG = 7;
export const venster = (vandaag: string) => ({ van: plusDagen(vandaag, -DAGEN_TERUG) });

const klok = (t: string | null | undefined) => t?.slice(0, 5) ?? '';

function tijdVan(regels: readonly BestelRegelRij[]): string {
    const momenten = regels.map((r) => r.winkel_momenten).filter((m): m is NonNullable<typeof m> => Boolean(m?.van))
        .sort((a, b) => a.van!.localeCompare(b.van!));
    const m = momenten[0];
    if (!m) return '';
    return m.tot && klok(m.tot) !== klok(m.van) ? `${klok(m.van)} tot ${klok(m.tot)}` : klok(m.van);
}

const heeftPrijsVolgt = (o: BestelOrderRij) => o.winkel_order_regels.some((r) => r.prijs_volgt);
const naarOphaal = (o: BestelOrderRij): OphaalOrder => ({ status: o.status, betaalwijze: o.betaalwijze, rest_cents: o.rest_cents, rest_betaald_at: o.rest_betaald_at, regels: o.winkel_order_regels });

/** Wat er met het geld is, in een paar woorden. */
export function geldTekst(o: BestelOrderRij): string {
    if (heeftPrijsVolgt(o) && o.totaal_cents === 0) return 'prijs volgt';
    const totaal = formatEur(o.totaal_cents / 100);
    const nog = restOpen(naarOphaal(o));
    const basis = o.status === 'bestelling' ? `${totaal} bij ophalen`
        : nog ? (o.rest_cents < o.totaal_cents ? `nog ${formatEur(o.rest_cents / 100)} van ${totaal}` : `${totaal} bij ophalen`)
        : o.betaalmethode === 'buiten_kassa' ? `${totaal} op factuur of al betaald`
        : `${totaal} betaald`;
    return heeftPrijsVolgt(o) ? `${basis}, rest van de prijs volgt` : basis;
}

function wensenVan(w: Wensen | null): string[] {
    if (!w) return [];
    return [w.vegetarisch > 0 ? `${w.vegetarisch} vegetarisch` : '', w.veganistisch > 0 ? `${w.veganistisch} veganistisch` : ''].filter(Boolean);
}

function naarBestelling(o: BestelOrderRij, dag: string, regels: BestelRegelRij[], meerDagen: boolean): Bestelling {
    const viaKassa = o.status === 'bestelling';
    /* Bij een zelf ingevoerde bestelling staan de toelichtingen al in de opmerking. */
    const opmerking = o.opmerking?.trim() || regels.map((r) => r.toelichting?.trim()).filter(Boolean).join('\n') || null;
    const opgehaald = regels.every((r) => r.opgehaald_at);
    const klaar = regels.filter((r) => r.klaargezet_at || r.opgehaald_at).length;
    return {
        sleutel: `${o.id}-${dag}`, orderId: o.id, nummer: o.nummer, dag, naam: o.contact_naam?.trim() || o.nummer, telefoon: o.contact_telefoon?.trim() || null,
        tijd: tijdVan(regels),
        tijdZelf: !viaKassa && !opgehaald && regels.every((r) => r.winkel_momenten?.groep === OP_MAAT_GROEP),
        regels: regels.map((r) => ({ id: r.id, tekst: r.aantal === 1 ? r.naam : `${r.aantal}× ${r.naam}`, klaar: Boolean(r.klaargezet_at || r.opgehaald_at) })),
        geld: geldTekst(o), geldOpen: viaKassa || heeftPrijsVolgt(o) || restOpen(naarOphaal(o)),
        letOp: letOpPunten(o.wensen).map((p) => p.replace(/^! /, '')), wensen: wensenVan(o.wensen), opmerking,
        leesOpmerking: !o.wensen?.allergenen.length && TEKST_LETOP.test(opmerking ?? ''),
        klaar, staatKlaar: klaar === regels.length, opgehaald, versturen: o.leverwijze === 'verzenden', viaKassa, meerDagen,
        prijsNodig: heeftPrijsVolgt(o) && o.betaalmethode !== 'buiten_kassa',
        ophaal: naarOphaal(o), href: bestellingHref(o.nummer),
    };
}

/** Wat weg is onderaan, dan op tijd, zonder tijd erna, dan op naam. */
function volgorde(a: Bestelling, b: Bestelling): number {
    if (a.opgehaald !== b.opgehaald) return a.opgehaald ? 1 : -1;
    if (Boolean(a.tijd) !== Boolean(b.tijd)) return a.tijd ? -1 : 1;
    return a.tijd.localeCompare(b.tijd) || a.naam.localeCompare(b.naam, 'nl') || a.orderId - b.orderId;
}

/**
 * Op een winkeldag staan vandaag en morgen open. Op zondag alleen de eerste dag
 * waarop iets opgehaald wordt, op maandag de hele week; lege dagen vallen dan weg.
 */
export function bouwBestellijst(orders: readonly BestelOrderRij[], vandaag: string, soort: Dagsoort = 'werk'): Bestellijst {
    const perDag = new Map<string, Bestelling[]>([[vandaag, []], [plusDagen(vandaag, 1), []]]);
    for (const o of orders) {
        if (!(BESTELLING_STATUSSEN as readonly string[]).includes(o.status)) continue;
        const dagen = new Map<string, BestelRegelRij[]>();
        for (const r of o.winkel_order_regels) {
            const dag = r.klaar_op.slice(0, 10);
            dagen.set(dag, [...(dagen.get(dag) ?? []), r]);
        }
        for (const [dag, regels] of dagen) perDag.set(dag, [...(perDag.get(dag) ?? []), naarBestelling(o, dag, regels, dagen.size > 1)]);
    }
    const eerder: Bestelling[] = [];
    const dagen: BestelDag[] = [];
    for (const [dag, bestellingen] of [...perDag].sort(([a], [b]) => a.localeCompare(b))) {
        if (dag < vandaag) { eerder.unshift(...bestellingen.filter((b) => !b.opgehaald).sort(volgorde)); continue; }
        dagen.push({ dag, bestellingen: bestellingen.sort(volgorde), klaar: bestellingen.filter((b) => b.staatKlaar).length, open: dagen.length < 2 });
    }
    /* Vandaag en morgen niets: dan is de eerste dag waarop wel iets staat het nieuws. */
    if (dagen.slice(0, 2).every((d) => d.bestellingen.length === 0) && dagen[2]) dagen[2].open = true;
    const tot = eindeVanWeek(vandaag);
    const vol = dagen.filter((d) => d.bestellingen.length > 0).map((d) => (soort === 'maandag' ? { ...d, open: d.dag <= tot } : d));
    const zichtbaar = soort === 'werk' || vol.length === 0 ? dagen : vol;
    return { eerder, dagen: zichtbaar, later: zichtbaar.filter((d) => !d.open).reduce((n, d) => n + d.bestellingen.length, 0) };
}

/** Vanaf vier producten staan de eerste twee er; de rest zit achter "en nog 3". Een product met een dieet of allergie in de naam verdwijnt daar nooit achter. */
export function kort(regels: readonly { tekst: string }[]): { tekst: string; rest: number } {
    const toon = regels.length > 3 ? regels.filter((r, i) => i < 2 || TEKST_LETOP.test(r.tekst)) : regels;
    return { tekst: toon.map((r) => r.tekst).join(', '), rest: regels.length - toon.length };
}

/** Wat er in één zin aan de hand is: "5 bestellingen vandaag, 3 nog klaarzetten". */
export function bestelzin(l: Bestellijst): string {
    const v = l.dagen[0]?.bestellingen ?? [];
    if (v.length === 0) return 'Geen bestellingen vandaag.';
    const nog = v.filter((b) => !b.staatKlaar && !b.viaKassa).length;
    const kop = `${v.length} ${v.length === 1 ? 'bestelling' : 'bestellingen'} vandaag`;
    return nog === 0 ? `${kop}, alles staat klaar.` : `${kop}, ${nog} nog klaarzetten.`;
}

/** De orders die open op het scherm staan: die hoeven niet nog een keer als taak in Mijn lijstje. */
export function inBeeld(l: Bestellijst | null): ReadonlySet<number> {
    return new Set((l?.dagen ?? []).filter((d) => d.open).flatMap((d) => d.bestellingen.map((b) => b.orderId)));
}
