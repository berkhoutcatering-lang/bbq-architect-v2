/**
 * Ideeën (T13): IDEE-51 t/m 54. Zuiver. Alleen logica: er wordt niets
 * opgezocht, ingekocht of geplaatst. Bouwt voort op kamers/ideeen.ts.
 */
import { keurTrends, komendeMomenten, type Trend } from '../kamers/ideeen';
import { aantalZinnen, keurPlekwaarde, leesJson, maakOpdracht, type AiBron, type AiOpdracht } from './aitaak';
import { Eenmalig, euro, som, type Persoon } from './basis';
import { keurTekst, tekstUit } from './schrijf';

/* ---------- IDEE-51 Dagpitcher ---------- */

export interface Idee { dag: string; tekst: string; bron: string; passage: string; uitgevoerd: false }
/** Eigen cijfers die nieuw zijn, en de kalender. Is er niets nieuws, dan is er geen opdracht en dus geen idee. */
export const ideebronnen = (cijfers: { tekst: string; nieuw: boolean }[], kalender: string[]): AiBron[] => [{ id: 'cijfers', soort: 'eigen cijfers van de week', tekst: cijfers.filter((c) => c.nieuw).map((c) => c.tekst).join('\n') }, { id: 'kalender', soort: 'kalender', tekst: kalender.join('\n') }].filter((b) => b.tekst.trim());
export const opdrachtIdee = (b: AiBron[]): AiOpdracht | { geenIdee: string } => (b.some((x) => x.id === 'cijfers') ? maakOpdracht({ doel: 'geef één idee of tip voor de winkel', bronnen: b, velden: ['tekst', 'feit'], vorm: '{"tekst": string, "feit": {"w": string of getal, "bron": string, "p": getal, "r": getal}} of {"tekst": null}', extra: ['Hooguit 2 zinnen. Noem geen prijs of korting.', 'Wijs in "feit" de regel aan waarop het idee steunt.'] }) : { geenIdee: 'er zijn geen nieuwe cijfers' });
export class Ideeboek {
    private dagen = new Eenmalig<Idee>();
    /** Eén idee per dag. Een tweede aanvraag geeft hetzelfde idee terug. */
    keur(dag: string, b: AiBron[], antwoord: string): Idee | { geenIdee: string } {
        if (!b.some((x) => x.id === 'cijfers')) return { geenIdee: 'er zijn geen nieuwe cijfers' };
        const t = tekstUit(antwoord), f = keurPlekwaarde(b, leesJson(antwoord)?.feit);
        if (!t) return { geenIdee: 'geen goed idee vandaag' };
        if ('reden' in f) return { geenIdee: `geen bron: ${f.reden}` };
        const p = [...(aantalZinnen(t) > 2 ? ['meer dan 2 zinnen'] : []), ...keurTekst(t, { feiten: b.map((x) => x.tekst), maxWoorden: 50, geenPrijs: true, huisstijl: true })];
        return p.length ? { geenIdee: p[0] } : this.dagen.doe(dag, () => ({ dag, tekst: t, bron: `${f.bron} p${f.p} r${f.r}`, passage: f.passage, uitgevoerd: false })).uit;
    }
}

/* ---------- IDEE-52 Trendscout ---------- */

export interface Kostenakkoord { door: Persoon; maxCents: number; voorVraag: string }
/** Zoeken mag alleen op vraag van Mathijs, met zijn akkoord op dit bedrag voor deze vraag. */
export function magZoeken(v: { vraag: string; door: Persoon } | null, kostenCents: number | null, a: Kostenakkoord | null): { mag: true } | { mag: false; reden: string } {
    if (!v?.vraag.trim() || v.door.rol !== 'mathijs') return { mag: false, reden: 'zoeken gebeurt alleen op vraag van Mathijs' };
    if (kostenCents === null) return { mag: false, reden: 'wat kost deze opvraag?' };
    if (kostenCents === 0) return { mag: true };
    if (!a || a.door.rol !== 'mathijs' || a.voorVraag !== v.vraag) return { mag: false, reden: `er is geen akkoord op ${euro(kostenCents)}` };
    return kostenCents <= a.maxCents ? { mag: true } : { mag: false, reden: `het kost ${euro(kostenCents)}, akkoord was ${euro(a.maxCents)}` };
}
export const trendsMetBron = (antwoord: string, gevonden: { link: string }[]): Trend[] => keurTrends(leesJson(antwoord), gevonden.map((g) => g.link)).filter((t) => t.wat.trim());

/* ---------- IDEE-53 Receptbedenker ---------- */

export interface Voorradig { naam: string; aantal: number; eenheid: 'g' | 'ml' | 'st'; /** Per kg, liter of stuk. null = geen prijs. */ prijsCents: number | null }
export const opdrachtReceptidee = (v: Voorradig[]): AiOpdracht | { geenIdee: string } => (v.length ? maakOpdracht({ doel: 'bedenk één recept met alleen deze ingrediënten', bronnen: [{ id: 'voorraad', soort: 'ingrediënten die er zijn', tekst: v.map((x) => `${x.naam}: ${x.aantal} ${x.eenheid}`).join('\n') }], velden: ['naam', 'ingredienten', 'stappen'], vorm: '{"naam": string, "ingredienten": [{"naam": string, "aantal": getal}], "stappen": [string]}', extra: ['Neem namen letterlijk over en houd de eenheid aan. Gebruik niet meer dan er is.', 'Noem geen prijs.', 'Hooguit acht stappen.'] }) : { geenIdee: 'er zijn geen ingrediënten opgegeven' });
export interface Receptvoorstel { status: 'idee'; naam: string; ingredienten: { naam: string; aantal: number; eenheid: string }[]; stappen: string[]; kostprijsCents: number | null; onvolledig: string[]; /** Vult Mathijs in. */ allergenen: null; houdbaarheid: null }
const VERBODEN = /allerg|houdbaar|\btht\b|\btgt\b|vrij van|glutenvrij|lactosevrij|dagen goed|dagen bewaren/i;
export function keurReceptidee(v: Voorradig[], antwoord: string): Receptvoorstel | { geenIdee: string } {
    const j = leesJson(antwoord), naam = typeof j?.naam === 'string' ? j.naam.trim() : '', rij = (Array.isArray(j?.ingredienten) ? j.ingredienten : []) as { naam?: unknown; aantal?: unknown }[], stappen = (Array.isArray(j?.stappen) ? j.stappen : []).filter((s): s is string => typeof s === 'string' && !!s.trim());
    if (!naam || !rij.length || !stappen.length) return { geenIdee: 'naam, ingrediënten of stappen ontbreken' };
    if (stappen.length > 8) return { geenIdee: 'meer dan acht stappen' };
    if (VERBODEN.test([naam, ...stappen].join(' '))) return { geenIdee: 'schrijft over allergenen of houdbaarheid; dat vult Mathijs in' };
    const regels: { x: Voorradig; aantal: number }[] = [];
    for (const r of rij) {
        const x = v.find((y) => y.naam === r?.naam), al = som(regels.filter((y) => y.x === x).map((y) => y.aantal));
        if (!x) return { geenIdee: `${String(r?.naam)} is er niet` };
        if (typeof r.aantal !== 'number' || !(r.aantal > 0)) return { geenIdee: `${x.naam}: hoeveel?` };
        if (al + r.aantal > x.aantal) return { geenIdee: `${x.naam}: er is ${x.aantal} ${x.eenheid}` };
        regels.push({ x, aantal: r.aantal });
    }
    const onvolledig = [...new Set(regels.filter((r) => r.x.prijsCents === null).map((r) => `${r.x.naam}: geen prijs`))];
    return { status: 'idee', naam, ingredienten: regels.map((r) => ({ naam: r.x.naam, aantal: r.aantal, eenheid: r.x.eenheid })), stappen, kostprijsCents: onvolledig.length ? null : Math.round(som(regels.map((r) => r.x.prijsCents! * (r.x.eenheid === 'st' ? r.aantal : r.aantal / 1000)))), onvolledig, allergenen: null, houdbaarheid: null };
}

/* ---------- IDEE-54 Cadeaumomentwachter ---------- */

export interface Moment { moment: string; datum: string; startKettingOp: string }
/** Eén herinnering per moment. Viel de taak een dag uit, dan komt hij alsnog; na het moment niet meer. */
export class Cadeauwacht {
    private gemeld = new Set<string>();
    bekijk(vandaag: string, momenten: Moment[] = komendeMomenten(vandaag)): { moment: string; datum: string; tekst: string }[] {
        const nu = momenten.filter((m) => m.startKettingOp <= vandaag && m.datum > vandaag && !this.gemeld.has(`${m.moment}:${m.datum}`));
        for (const m of nu) this.gemeld.add(`${m.moment}:${m.datum}`);
        return nu.map((m) => ({ moment: m.moment, datum: m.datum, tekst: `${m.moment} is op ${m.datum}. Wil je er iets mee doen?` }));
    }
}
