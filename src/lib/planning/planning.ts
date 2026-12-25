/**
 * De kamer Planning: wat er staat voor één dag, twee dagen, een week of een
 * periode. Puur: de rijen en de dag van vandaag komen van buiten. Klussen en
 * afhalen worden op dezelfde manier gebundeld als op Vandaag (planDagen).
 */
import { leesBesteltijd } from '@/lib/kantoor/bestellen/besteltijd';
import { verwachteDag } from '@/lib/kantoor/bestellen/blad';
import { keukenklussen, langeDag, rondeSleutel, type KlusRij as KeukenklusRij } from '@/lib/kantoor/week/week';
import { amsterdamDag, planDagen, plusDagen, type AfhaalRij, type KlusRij } from '@/lib/today/vandaagBlokken';
import { bestellingHref } from '@/lib/winkel/bestellingLink';

export type PlanningKeuze = 'dag' | 'twee' | 'week' | 'periode';
export const PLANNING_KEUZES: { id: PlanningKeuze; naam: string }[] = [
    { id: 'dag', naam: 'Vandaag' }, { id: 'twee', naam: '2 dagen' }, { id: 'week', naam: 'Week' }, { id: 'periode', naam: 'Periode' },
];
/** Langer dan een kwartaal vooruit kijken doe je in de agenda. */
const MAX_DAGEN = 92;

export interface Bereik { van: string; tot: string }

const isDag = (d: string | undefined): d is string => {
    if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
    /* Een jaartal dat je nog aan het typen bent (0002) is geen dag. */
    if (d < '2020' || d >= '2100') return false;
    const t = Date.parse(`${d}T12:00:00Z`);
    return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d;
};

/** Is de gekozen periode ingekort? Dan zegt het scherm tot welke dag het kijkt. */
export function ingekort(gekozen: Partial<Bereik>, b: Bereik): boolean {
    return [gekozen.van, gekozen.tot].some((d) => isDag(d) && d > b.tot);
}

export function bereik(keuze: PlanningKeuze, vandaag: string, gekozen?: Partial<Bereik>): Bereik {
    if (keuze === 'dag') return { van: vandaag, tot: vandaag };
    if (keuze === 'twee') return { van: vandaag, tot: plusDagen(vandaag, 1) };
    if (keuze === 'week') return { van: vandaag, tot: plusDagen(vandaag, 6) };
    const van = isDag(gekozen?.van) ? gekozen.van : vandaag;
    const tot = isDag(gekozen?.tot) ? gekozen.tot : plusDagen(van, 27);
    const [a, b] = van <= tot ? [van, tot] : [tot, van];
    const uiterlijk = plusDagen(a, MAX_DAGEN - 1);
    return { van: a, tot: b > uiterlijk ? uiterlijk : b };
}

export interface PlanningRijen {
    afhaal: AfhaalRij[];
    klussen: KlusRij[];
    afspraken: { id: string; title: string; date: string; start_time: string | null }[];
    notities: { id: string; tekst: string; herinner_at: string | null }[];
    vlees: { datum: string; stuks: number; gemaakt: number }[];
    /** De taken van het kantoor: verdeelde keukenklussen en afgevinkte bestelrondes. */
    keuken?: KeukenklusRij[];
    /** Bij wie besteld wordt. Vaste besteldagen staan er een week vooruit in, vanaf `vanaf`. */
    bestellen?: { vanaf: string; leveranciers: { id: number; naam: string; order_cutoff: string | null; lead_time_days: number | null }[]; verstuurd: { id: string; leverancier_id: number | null; sent_at: string | null }[] };
}
export type PlanningSoort = 'bestellen' | 'klus' | 'afspraak' | 'notitie' | 'keuken' | 'maken' | 'levering' | 'afhalen';
export interface PlanningRegel { id: string; soort: PlanningSoort; tijd: string; titel: string; detail: string; klaar: boolean; /** null = er is geen scherm met alleen dit. */ href: string | null; /** Een keukenklus of een bestelronde kun je hier afvinken. */ klusId?: number; ronde?: { leverancierId: number; dag: string } }
/** afhalen = bestellingen die nog opgehaald moeten worden. */
export interface PlanningDag { dag: string; regels: PlanningRegel[]; afhalen: number }

export const SOORT_NAAM: Record<PlanningSoort, string> = { bestellen: 'Bestellen', klus: 'Klus', afspraak: 'Afspraak', notitie: 'Notitie', keuken: 'Keuken', maken: 'Maken', levering: 'Levering', afhalen: 'Afhalen' };

const VOLGORDE: PlanningSoort[] = ['bestellen', 'klus', 'afspraak', 'notitie', 'keuken', 'maken', 'levering', 'afhalen'];
/** Zo ver vooruit staan vaste besteldagen in de planning; verder is het alleen herhaling. */
const BESTELDAGEN_VOORUIT = 7;
/** Zelf afgevinkt, zonder dat er via BBQ Architect besteld is; dat is terug te draaien. */
export const AFGEVINKT = 'gedaan';
const weekdag = (dag: string) => new Date(`${dag}T12:00:00Z`).getUTCDay() || 7;
const klok = new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit', hour12: false });

function volgorde(a: PlanningRegel, b: PlanningRegel): number {
    if (a.klaar !== b.klaar) return a.klaar ? 1 : -1;
    if (Boolean(a.tijd) !== Boolean(b.tijd)) return a.tijd ? -1 : 1;
    return a.tijd.localeCompare(b.tijd) || VOLGORDE.indexOf(a.soort) - VOLGORDE.indexOf(b.soort);
}

export function bouwPlanning(rijen: PlanningRijen, { van, tot }: Bereik, legeDagen: boolean): PlanningDag[] {
    const dagen = new Map<string, PlanningRegel[]>();
    if (legeDagen) for (let d = van; d <= tot; d = plusDagen(d, 1)) dagen.set(d, []);
    const zet = (dag: string, regel: PlanningRegel) => {
        if (dag < van || dag > tot) return;
        dagen.set(dag, [...(dagen.get(dag) ?? []), regel]);
    };

    for (const d of planDagen(rijen.afhaal, rijen.klussen, van)) {
        for (const k of d.klussen) {
            zet(d.dag, {
                id: `klus-${k.id}`, soort: 'klus', tijd: k.start_time?.slice(0, 5) ?? '', titel: k.name || 'Klus', klaar: false, href: `/events/${k.id}`,
                detail: [k.guests ? `${k.guests} gasten` : null, k.location].filter(Boolean).join(' · '),
            });
        }
        for (const a of d.afhalen) zet(d.dag, { id: `afhalen-${a.orderId}`, soort: 'afhalen', tijd: '', titel: a.naam, detail: a.wat, klaar: a.opgehaald, href: bestellingHref(a.nummer) });
    }
    for (const a of rijen.afspraken) zet(a.date.slice(0, 10), { id: `afspraak-${a.id}`, soort: 'afspraak', tijd: a.start_time?.slice(0, 5) ?? '', titel: a.title, detail: '', klaar: false, href: '/agenda' });
    for (const n of rijen.notities) {
        if (!n.herinner_at) continue;
        const moment = new Date(n.herinner_at);
        zet(amsterdamDag(moment), { id: `notitie-${n.id}`, soort: 'notitie', tijd: klok.format(moment), titel: n.tekst, detail: '', klaar: false, href: null });
    }
    const vlees = new Map<string, { stuks: number; gemaakt: number }>();
    for (const v of rijen.vlees) {
        const s = vlees.get(v.datum) ?? { stuks: 0, gemaakt: 0 };
        vlees.set(v.datum, { stuks: s.stuks + v.stuks, gemaakt: s.gemaakt + Math.min(v.gemaakt, v.stuks) });
    }
    for (const [dag, v] of vlees) {
        const nog = v.stuks - v.gemaakt;
        zet(dag, { id: `maken-${dag}`, soort: 'maken', tijd: '', titel: 'Vlees maken', detail: nog > 0 ? `nog ${nog} van ${v.stuks} stuks` : `alle ${v.stuks} klaar`, klaar: nog <= 0, href: '/winkel/speedy?tab=plan' });
    }
    /* Is de bestelling geannuleerd of verzet, dan vervalt de klus. Voorbij `tot` weten we dat niet; dan blijft hij staan. */
    const komt = new Set(rijen.afhaal.map((r) => `${r.winkel_orders.id}|${r.klaar_op.slice(0, 10)}`));
    for (const k of keukenklussen(rijen.keuken ?? [])) {
        if (k.ophaaldag >= van && k.ophaaldag <= tot && !komt.has(`${k.orderId}|${k.ophaaldag}`)) continue;
        zet(k.dag, { id: `keuken-${k.id}`, soort: 'keuken', tijd: '', titel: k.tekst, detail: k.dag === k.ophaaldag ? 'wordt vandaag opgehaald' : `voor ${langeDag(k.ophaaldag).toLowerCase()}`, klaar: k.klaar, href: null, klusId: k.id });
    }
    const b = rijen.bestellen;
    if (b) {
        const levs = new Map(b.leveranciers.map((l) => [l.id, l]));
        const afgevinkt = new Set((rijen.keuken ?? []).filter((k) => k.status === 'done').map((k) => k.batch_key));
        const op = new Set(b.verstuurd.flatMap((v) => (v.sent_at ? [`${v.leverancier_id}|${amsterdamDag(new Date(v.sent_at))}`] : [])));
        for (const l of b.leveranciers) {
            const t = leesBesteltijd(l.order_cutoff);
            for (let n = 0; t && n < BESTELDAGEN_VOORUIT; n++) {
                const dag = plusDagen(b.vanaf, n);
                if (!t.dagen.includes(weekdag(dag))) continue;
                const besteld = op.has(`${l.id}|${dag}`), klaar = besteld || afgevinkt.has(rondeSleutel(l.id, dag));
                zet(dag, { id: `bestellen-${l.id}-${dag}`, soort: 'bestellen', tijd: t.tijd ?? '', titel: `Bestellen bij ${l.naam}`, detail: besteld ? 'besteld' : klaar ? AFGEVINKT : t.tijd ? `moet voor ${t.tijd} weg` : '', klaar, href: '/kantoor/ruimte/bestellen', ronde: { leverancierId: l.id, dag } });
            }
        }
        /* Een groothandel komt niet op een vaste tijd: alleen de dag, en alleen als de levertijd bekend is. */
        for (const v of b.verstuurd) {
            const l = v.leverancier_id === null ? undefined : levs.get(v.leverancier_id);
            const dag = v.sent_at && l ? verwachteDag(v.sent_at, l.lead_time_days) : null;
            if (dag) zet(dag, { id: `levering-${v.id}`, soort: 'levering', tijd: '', titel: `Levering van ${l!.naam}`, detail: 'in de loop van de dag', klaar: false, href: '/kantoor/ruimte/ontvangst' });
        }
    }
    return [...dagen].sort(([a], [b]) => a.localeCompare(b)).map(([dag, regels]) => ({
        dag, regels: regels.sort(volgorde), afhalen: regels.filter((r) => r.soort === 'afhalen' && !r.klaar).length,
    }));
}

const NAAM = new Intl.DateTimeFormat('nl-NL', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
/** "Vandaag", "Morgen" of "donderdag 24 december". */
export function dagNaam(dag: string, vandaag: string): string {
    if (dag === vandaag) return 'Vandaag';
    if (dag === plusDagen(vandaag, 1)) return 'Morgen';
    return NAAM.format(new Date(`${dag}T12:00:00Z`));
}
