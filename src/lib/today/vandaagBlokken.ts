/**
 * De rekenregels achter Vandaag: omzet, planning en prio.
 *
 * Vandaag toont alleen wat er nu toe doet, in getallen en korte regels. Alles
 * hier is puur: de klok en de rijen komen van buiten, dagen zijn JJJJ-MM-DD in
 * Europe/Amsterdam.
 */
import { formatEurInt } from '@/lib/format';
import { dagVanBon } from '@/lib/toonbank/verkoopdag';
import { voegTakenSamen, type Taak } from './taken-samenvoegen';
import type { MailTelling } from './vandaagCijfers';

const DAG_MS = 86_400_000;
const amsterdam = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Amsterdam', year: 'numeric', month: '2-digit', day: '2-digit' });

/** De kalenderdag in Nederland (JJJJ-MM-DD). */
export function amsterdamDag(d: Date): string {
    return amsterdam.format(d);
}

const klok = new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** De klok in Nederland, "09:05". */
export function amsterdamKlok(d: Date): string {
    return klok.format(d);
}

export function plusDagen(dag: string, n: number): string {
    return new Date(Date.parse(`${dag}T12:00:00Z`) + n * DAG_MS).toISOString().slice(0, 10);
}

/** De maandag van de week waarin deze dag valt. */
export function maandagVan(dag: string): string {
    const weekdag = new Date(`${dag}T12:00:00Z`).getUTCDay();
    return plusDagen(dag, -((weekdag + 6) % 7));
}

/* ── Omzet ─────────────────────────────────────────────────────────────── */

/** Een kassabon van de Toonbank. `bedrijfsdag` = de kassadag; `gebeurd_at` = wanneer er echt is afgerekend. */
export interface KassaBon { bedrijfsdag: string; status: string; soort: string | null; omzet_incl_cents: number | null; gebeurd_at?: string | null }
export const KASSABON_KOLOMMEN = 'bedrijfsdag, status, soort, omzet_incl_cents, gebeurd_at';
/** PostgREST-filter: op of na deze dag geboekt of verkocht. Een oude kassadag kan nog openstaan. */
export const kassabonVanaf = (dag: string) => `bedrijfsdag.gte.${dag},gebeurd_at.gte."${dag}T00:00:00Z"`;
/**
 * Een webshop-bestelling. Wat online vooraf betaald is, telt op die dag. Wat bij het
 * ophalen is afgerekend, telt op de dag van afrekenen: de kassabon zet dat bedrag
 * bewust niet bij de omzet, dus het moet hier vandaan komen.
 */
export interface OnlineBetaling { status?: string | null; betaald_cents: number | null; betaald_at: string | null; totaal_cents?: number | null; rest_betaald_at?: string | null }
export const ONLINE_KOLOMMEN = 'status, betaald_cents, betaald_at, totaal_cents, rest_betaald_at';
/** PostgREST-filter: online betaald of bij het ophalen afgerekend, vanaf dit moment. */
export const onlineVanaf = (iso: string) => `betaald_at.gte."${iso}",rest_betaald_at.gte."${iso}"`;

export interface OmzetDeel { cents: number; bonnen: number; onlineCents: number }
export interface OmzetOverzicht {
    vandaag: OmzetDeel; gisteren: OmzetDeel; week: OmzetDeel; maand: OmzetDeel;
    /** De laatste zeven dagen, de oudste eerst, vandaag als laatste; op de dag dat er echt verkocht is. */
    dagen: { dag: string; cents: number }[];
}

/** De vroegste dag die het overzicht nodig heeft: begin van de maand, van de week of zes dagen terug. */
export function omzetStart(vandaag: string): string {
    return [`${vandaag.slice(0, 7)}-01`, maandagVan(vandaag), plusDagen(vandaag, -6)].sort()[0];
}

/** Wat er van webshop-bestellingen betaald is, op de dag dat het geld binnenkwam: vooraf online, of de rest bij het ophalen. Geannuleerd telt niet, net als in de btw-aangifte. */
export function onlinePerDag(online: readonly OnlineBetaling[]): { dag: string; cents: number; vooraf: boolean }[] {
    const uit: { dag: string; cents: number; vooraf: boolean }[] = [];
    const erbij = (iso: string | null | undefined, cents: number, vooraf: boolean) => {
        const t = iso ? Date.parse(iso) : NaN;
        if (cents > 0 && Number.isFinite(t)) uit.push({ dag: amsterdamDag(new Date(t)), cents, vooraf });
    };
    for (const o of online) {
        if (o.status === 'geannuleerd') continue;
        const totaal = o.totaal_cents == null ? null : Number(o.totaal_cents);
        const vooraf = Math.max(0, totaal === null ? Number(o.betaald_cents ?? 0) : Math.min(Number(o.betaald_cents ?? 0), totaal));
        erbij(o.betaald_at, vooraf, true);
        erbij(o.rest_betaald_at, totaal === null ? 0 : totaal - vooraf, false);
    }
    return uit;
}

/**
 * Omzet incl. btw: de kassabonnen van de Toonbank, zoals Verkoop → Toonbank ze
 * telt (geannuleerd telt niet, een tegenbon gaat eraf), plus wat er in de
 * webshop vooraf online betaald is en wat er van een bestelling bij het
 * ophalen is afgerekend (zelfde regel als de btw-aangifte).
 *
 * Vandaag, gisteren en de losse dagen tellen op de echte verkoopdag. Week en maand
 * tellen op de kassadag, net als de btw; die kunnen dus iets verschillen als een
 * kassadag te lang openstond.
 */
export function omzetOverzicht(bonnen: readonly KassaBon[], online: readonly OnlineBetaling[], vandaag: string): OmzetOverzicht {
    type PerDag = Map<string, OmzetDeel>;
    const perKassadag: PerDag = new Map(), perVerkoopdag: PerDag = new Map();
    const dagVan = (in_: PerDag, dag: string) => {
        let d = in_.get(dag);
        if (!d) { d = { cents: 0, bonnen: 0, onlineCents: 0 }; in_.set(dag, d); }
        return d;
    };
    for (const b of bonnen) {
        if (b.status === 'geannuleerd') continue;
        for (const d of [dagVan(perKassadag, b.bedrijfsdag), dagVan(perVerkoopdag, dagVanBon(b))]) {
            d.cents += Number(b.omzet_incl_cents ?? 0);
            if (b.soort !== 'tegenbon') d.bonnen += 1;
        }
    }
    for (const o of onlinePerDag(online)) {
        for (const d of [dagVan(perKassadag, o.dag), dagVan(perVerkoopdag, o.dag)]) {
            d.cents += o.cents;
            if (o.vooraf) d.onlineCents += o.cents;
        }
    }
    const som = (perDag: PerDag, van: string, tot: string): OmzetDeel => {
        const uit: OmzetDeel = { cents: 0, bonnen: 0, onlineCents: 0 };
        for (const [dag, d] of perDag) {
            if (dag < van || dag > tot) continue;
            uit.cents += d.cents; uit.bonnen += d.bonnen; uit.onlineCents += d.onlineCents;
        }
        return uit;
    };
    const gisteren = plusDagen(vandaag, -1);
    return {
        vandaag: som(perVerkoopdag, vandaag, vandaag),
        gisteren: som(perVerkoopdag, gisteren, gisteren),
        week: som(perKassadag, maandagVan(vandaag), vandaag),
        maand: som(perKassadag, `${vandaag.slice(0, 7)}-01`, vandaag),
        dagen: [-6, -5, -4, -3, -2, -1, 0].map((n) => {
            const dag = plusDagen(vandaag, n);
            return { dag, cents: perVerkoopdag.get(dag)?.cents ?? 0 };
        }),
    };
}

/* ── Planning ──────────────────────────────────────────────────────────── */

/** Een regel van een bestelling die op een dag klaar moet staan. */
export interface AfhaalRij {
    naam: string; aantal: number; klaar_op: string; opgehaald_at: string | null;
    winkel_orders: { id: number; nummer: string; contact_naam: string | null };
}
/** Een klus buiten de winkel (catering). Afhaalmomenten uit de webshop horen hier niet bij. */
export interface KlusRij { id: number; name: string | null; date: string; guests: number | null; location: string | null; start_time: string | null; client_naam: string | null }

export interface PlanAfhaal { orderId: number; nummer: string; naam: string; wat: string; opgehaald: boolean }
export interface PlanDag { dag: string; afhalen: PlanAfhaal[]; klussen: KlusRij[] }

/** Wat er per dag afgehaald wordt en welke klussen er staan; vandaag altijd bovenaan, daarna alleen dagen waarop iets staat. */
export function planDagen(afhaal: readonly AfhaalRij[], klussen: readonly KlusRij[], vandaag: string): PlanDag[] {
    const dagen = new Map<string, PlanDag>([[vandaag, { dag: vandaag, afhalen: [], klussen: [] }]]);
    const dagVan = (dag: string) => {
        let d = dagen.get(dag);
        if (!d) { d = { dag, afhalen: [], klussen: [] }; dagen.set(dag, d); }
        return d;
    };
    const perOrder = new Map<string, { afhaal: PlanAfhaal; delen: string[] }>();
    for (const r of afhaal) {
        const dag = r.klaar_op.slice(0, 10);
        if (dag < vandaag) continue;
        const sleutel = `${dag}:${r.winkel_orders.id}`;
        let o = perOrder.get(sleutel);
        if (!o) {
            o = { afhaal: { orderId: r.winkel_orders.id, nummer: r.winkel_orders.nummer, naam: r.winkel_orders.contact_naam?.trim() || r.winkel_orders.nummer, wat: '', opgehaald: true }, delen: [] };
            perOrder.set(sleutel, o);
            dagVan(dag).afhalen.push(o.afhaal);
        }
        if (!r.opgehaald_at) o.afhaal.opgehaald = false;
        o.delen.push(`${r.aantal}× ${r.naam}`);
    }
    for (const o of perOrder.values()) o.afhaal.wat = o.delen.join(', ');
    for (const k of klussen) {
        const dag = k.date.slice(0, 10);
        if (dag >= vandaag) dagVan(dag).klussen.push(k);
    }
    const uit = [...dagen.values()].sort((a, b) => a.dag.localeCompare(b.dag));
    for (const d of uit) d.afhalen.sort((a, b) => Number(a.opgehaald) - Number(b.opgehaald));
    return uit;
}

/** De planning naast de bestellijst: alleen klussen, anders staat elke bestelling er twee keer. */
export function zonderAfhalen(dagen: readonly PlanDag[], vandaag: string): PlanDag[] {
    return dagen.map((d) => ({ ...d, afhalen: [] })).filter((d) => d.dag === vandaag || d.klussen.length > 0);
}

/* ── Prio ──────────────────────────────────────────────────────────────── */

/**
 * Wat nu of vandaag moet, het dringendste eerst. Alles wat later kan staat
 * niet op Vandaag: dat komt in de briefing of op zijn eigen scherm.
 */
export function prioTaken(stromen: { winkel: Taak[]; notitie: Taak[]; overig: Taak[] }, max = 5): { taken: Taak[]; meer: number } {
    const alles = voegTakenSamen({ dagbriefing: [], shift: [], aandacht: stromen.overig, winkel: stromen.winkel, notitie: stromen.notitie })
        .filter((t) => t.urgentie === 'nu' || t.urgentie === 'vandaag');
    return { taken: alles.slice(0, max), meer: Math.max(0, alles.length - max) };
}

/** Gaat deze taak over één bestelling die al open op de bestellijst staat? Verzameltaken (prijzen invullen) blijven. */
export function staatErAl(t: Pick<Taak, 'onderwerp'>, inBeeld: ReadonlySet<number> | undefined): boolean {
    const id = /^(?:bestelling|wegzet):(\d+)$/.exec(t.onderwerp ?? '')?.[1];
    return Boolean(id && inBeeld?.has(Number(id)));
}

const telwoord = (n: number, een: string, veel: string) => `${n} ${n === 1 ? een : veel}`;

/** Aanvragen en offertes in de mail: daar zit werk in dat geld oplevert. */
export function mailTaak(mail: MailTelling | null): Taak | null {
    if (!mail) return null;
    const aantal = (map: string) => mail.mappen.find((m) => m.map === map)?.aantal ?? 0;
    const delen = [
        aantal('aanvragen') > 0 ? telwoord(aantal('aanvragen'), 'aanvraag', 'aanvragen') : '',
        aantal('offertes') > 0 ? telwoord(aantal('offertes'), 'offerte', 'offertes') : '',
    ].filter(Boolean);
    if (delen.length === 0) return null;
    return { id: 'mail-aanvragen', urgentie: 'vandaag', tijd: '', titel: `${delen.join(' en ')} in de mail`, detail: '', actie: 'Open mail', href: '/mailbox', bron: 'aandacht', onderwerp: 'mail:aanvragen' };
}

/** Verstuurde facturen waarvan de vervaldatum voorbij is. */
export function factuurTaak(teLaat: { aantal: number; cents: number }): Taak | null {
    if (teLaat.aantal <= 0) return null;
    const bedrag = formatEurInt(teLaat.cents / 100).replace(/\s/g, ' ');
    return { id: 'facturen-te-laat', urgentie: 'nu', tijd: '', titel: `${telwoord(teLaat.aantal, 'factuur', 'facturen')} te laat · ${bedrag}`, detail: '', actie: 'Herinner', href: '/facturen', bron: 'aandacht', onderwerp: 'factuur:te-laat' };
}
