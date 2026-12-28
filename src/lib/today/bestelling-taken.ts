/**
 * Zelf ingevoerde bestellingen op Vandaag — het weekseintje.
 * Ontwerp: docs/superpowers/specs/2026-11-09-bestelling-invoeren-design.md
 *
 * Een bestelling die per mail of telefoon binnenkwam staat er soms maanden
 * voor hij opgehaald wordt. Wat vandaag of morgen opgehaald wordt krijgt een eigen
 * regel; de rest van de week staat in de planning. Alleen een bestelling met
 * een let-op-punt (!, zoals een allergie) staat er de hele week, zodat niets
 * verrast. Wat nog geen prijs heeft komt samen in één regel.
 *
 * Urgentie volgt de afhaaldag: vandaag of morgen = nu, anders vandaag. Nooit
 * 'deze-week': die regels laat Mijn lijstje weg (prioTaken). Puur: de klok komt van buiten.
 */
import { BRON_LABEL, isZelfIngevoerd, letOpPunten } from '@/lib/winkel/handmatig';
import { bestellingHref, PRIJS_HREF } from '@/lib/winkel/bestellingLink';
import type { Wensen } from '@/lib/winkel/store';
import type { Taak, TaakUrgentie } from './taken-samenvoegen';

/**
 * Een allergie die alleen in vrije tekst staat; liever een keer te veel dan te weinig. Ei, melk, vis en mosterd staan
 * ook in namen van gerechten (eiersalade, mosterdsoep): die tellen alleen met geen, zonder, niet tegen of vrij erbij.
 */
export const TEKST_LETOP = new RegExp([
    'allerg|intoler|anafyla|gluten|lactose|noten|noot|pinda|co[eë]liak',
    '\\b(?:sesam|soja|lupine|sulfiet|schaaldier|schelpdier|weekdier)|selderij\\b',
    '\\b(?:geen|zonder|niet tegen)\\s+(?:ei|eieren|(?:koe)?melk|vis|mosterd)\\b',
    '\\b(?:ei|(?:koe)?melk|vis|mosterd)-?vrij\\b',
].join('|'), 'i');

/** Hoeveel dagen vooruit het seintje komt. */
export const SEINTJE_DAGEN = 7;

export interface ZelfIngevoerdeRij {
    id: number;
    nummer: string;
    contact_naam: string;
    bron: string | null;
    wensen: Wensen | null;
    opmerking?: string | null;
    /** Afgerekend in de kassa: de prijs ligt vast. */
    rest_betaald_at?: string | null;
    winkel_order_regels: { naam: string; aantal: number; klaar_op: string; prijs_volgt?: boolean | null; opgehaald_at?: string | null; toelichting?: string | null }[];
}

function dagISO(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Hele dagen van vandaag tot een datum (jjjj-mm-dd), op de kalender, niet op uren. */
export function dagenTot(datum: string, nu: Date): number {
    const [j, m, d] = datum.split('-').map(Number);
    const doel = Date.UTC(j!, (m ?? 1) - 1, d ?? 1);
    const van = Date.UTC(nu.getFullYear(), nu.getMonth(), nu.getDate());
    return Math.round((doel - van) / 86_400_000);
}

export function seintjeUrgentie(dagen: number): TaakUrgentie {
    return dagen <= 1 ? 'nu' : 'vandaag';
}

function wanneer(dagen: number): string {
    if (dagen <= 0) return 'Vandaag';
    if (dagen === 1) return 'Morgen';
    return `Over ${dagen} dagen`;
}

/** Het venster voor de query: van vandaag tot en met een week vooruit. */
export function seintjeVenster(nu: Date): { van: string; tot: string } {
    const tot = new Date(nu);
    tot.setDate(tot.getDate() + SEINTJE_DAGEN);
    return { van: dagISO(nu), tot: dagISO(tot) };
}

const DAG = new Intl.DateTimeFormat('nl-NL', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });

/** Orders → taken, de vroegste afhaaldag eerst, de regel over prijzen als laatste. Zelf ingevoerd, of van de website zonder prijs; binnen de week. */
export function bestellingTaken(rijen: readonly ZelfIngevoerdeRij[], nu: Date): Taak[] {
    const uit: { dagen: number; taak: Taak }[] = [];
    const prijsloos: string[] = [];
    for (const o of rijen) {
        const volgt = o.winkel_order_regels.filter((r) => r.prijs_volgt).length;
        /* Van de website alleen als er nog een prijs moet komen; de rest loopt vanzelf. */
        if ((!isZelfIngevoerd(o.bron) && !volgt) || !o.winkel_order_regels.length) continue;
        const dag = o.winkel_order_regels.map((r) => r.klaar_op).sort()[0]!;
        const dagen = dagenTot(dag, nu);
        if (dagen < 0 || dagen > SEINTJE_DAGEN) continue;
        if (volgt && !o.rest_betaald_at) prijsloos.push(dag);
        /* Al meegegeven: niets meer aan te doen, behalve misschien de prijs. */
        if (o.winkel_order_regels.every((r) => r.opgehaald_at)) continue;
        const letOp = letOpPunten(o.wensen);
        if (!o.wensen?.allergenen.length && [o.opmerking, ...(isZelfIngevoerd(o.bron) ? o.winkel_order_regels.map((r) => r.toelichting) : [])].some((t) => t && TEKST_LETOP.test(t))) letOp.push('! lees de opmerking');
        if (dagen > 1 && !letOp.length) continue;
        const wat = o.winkel_order_regels.map((r) => `${r.aantal}× ${r.naam}`).join(', ');
        const detail = [
            ...letOp,
            volgt ? `prijs volgt (${volgt})` : null,
            `${BRON_LABEL[isZelfIngevoerd(o.bron) ? o.bron : 'website']} · ${o.nummer}`,
        ].filter(Boolean).join(' · ');
        uit.push({
            dagen,
            taak: {
                id: `bestelling-${o.id}`,
                urgentie: seintjeUrgentie(dagen),
                tijd: '',
                titel: `${wanneer(dagen)}: ${o.contact_naam} — ${wat}`,
                detail,
                actie: 'Bekijk',
                href: bestellingHref(o.nummer),
                bron: 'winkel',
                onderwerp: `bestelling:${o.id}`,
            },
        });
    }
    const taken = uit.sort((a, b) => a.dagen - b.dagen).map((x) => x.taak);
    if (prijsloos.length) {
        const laatste = [...prijsloos].sort().at(-1)!;
        /* Nooit 'nu': wat morgen weggaat staat hierboven al apart, met "prijs volgt" erbij. */
        taken.push({
            id: 'bestellingen-zonder-prijs', urgentie: 'vandaag', tijd: '',
            titel: prijsloos.length === 1 ? '1 bestelling heeft nog geen prijs' : `${prijsloos.length} bestellingen hebben nog geen prijs`,
            detail: `Ophalen tot en met ${DAG.format(new Date(`${laatste}T12:00:00Z`))}`,
            actie: 'Prijzen invullen', href: PRIJS_HREF, bron: 'winkel', onderwerp: 'bestellingen:prijs',
        });
    }
    return taken;
}
