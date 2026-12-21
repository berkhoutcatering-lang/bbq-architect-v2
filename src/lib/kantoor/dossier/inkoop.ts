/**
 * Bestellen (T09): INKOOP-01, 03 t/m 07 en 51. Zuiver.
 * Het kantoor rekent en schrijft een concept. Bestellen doet Mathijs zelf.
 */
import { leesJson, maakOpdracht, type AiOpdracht } from './aitaak';
import { dagenTussen, Meldgeheugen, som, type Persoon } from './basis';

/* ---------- INKOOP-01 Behoefteplanner ---------- */

export interface Behoefte { artikelId: string; datum: string; behoefte: number | null; openPunt: string | null }
export function rekenBehoefte(r: { artikelId: string; datum: string; vraag: number; minimum: number | null; voorraad: number | null; openOrders: number }): Behoefte {
    const nodig = r.vraag + (r.minimum ?? 0), b = { artikelId: r.artikelId, datum: r.datum };
    if (nodig === 0) return { ...b, behoefte: 0, openPunt: null };
    if (r.voorraad === null) return { ...b, behoefte: null, openPunt: 'de voorraad is niet bijgehouden' };
    return { ...b, behoefte: Math.max(0, nodig - r.voorraad - r.openOrders), openPunt: null };
}

/* ---------- INKOOP-04 Collirekenaar ---------- */

export type Collivoorstel = { colli: number; stuks: number; over: number } | { geenVoorstel: string };
export function rekenColli(behoefte: number | null, inhoud: number | null): Collivoorstel {
    if (behoefte === null) return { geenVoorstel: 'de behoefte is onbekend' };
    if (!inhoud || !Number.isInteger(inhoud) || inhoud < 1) return { geenVoorstel: 'de inhoud van de verpakking is onbekend' };
    const colli = Math.ceil(Math.max(0, behoefte) / inhoud);
    return { colli, stuks: colli * inhoud, over: colli * inhoud - Math.max(0, behoefte) };
}

/* ---------- INKOOP-03 Leveranciersvergelijker ---------- */

export interface Leveranciersaanbod { leverancier: string; colliPrijsCents: number | null; inhoud: number | null; vrachtCents: number | null; minimumCents: number | null; levertOp: string | null }
export interface Leverkeuze { leverancier: string; colli: number; goederenCents: number; vrachtCents: number | null; /** null zolang de vracht onbekend is. */ totaalCents: number | null; onbekend: string[]; opmerkingen: string[] }
export function vergelijkLeveranciers(behoefte: number, nodigOp: string, aanbod: Leveranciersaanbod[]): { keuzes: Leverkeuze[]; uitgesloten: { leverancier: string; reden: string }[] } {
    const keuzes: Leverkeuze[] = [], uitgesloten: { leverancier: string; reden: string }[] = [];
    for (const a of aanbod) {
        const weg = (reden: string) => uitgesloten.push({ leverancier: a.leverancier, reden });
        if (!a.levertOp) { weg('leverdatum onbekend'); continue; }
        if (a.levertOp > nodigOp) { weg(`levert te laat (${a.levertOp})`); continue; }
        if (a.colliPrijsCents === null) { weg('prijs onbekend'); continue; }
        const c = rekenColli(behoefte, a.inhoud);
        if ('geenVoorstel' in c) { weg(c.geenVoorstel); continue; }
        const goederenCents = c.colli * a.colliPrijsCents, onbekend: string[] = [], opmerkingen: string[] = [];
        if (a.vrachtCents === null) onbekend.push('vracht');
        if (a.minimumCents === null) onbekend.push('minimumbestelling');
        else if (goederenCents < a.minimumCents) opmerkingen.push(`onder het minimum, nog ${a.minimumCents - goederenCents} cent nodig`);
        keuzes.push({ leverancier: a.leverancier, colli: c.colli, goederenCents, vrachtCents: a.vrachtCents, totaalCents: a.vrachtCents === null ? null : goederenCents + a.vrachtCents, onbekend, opmerkingen });
    }
    return { keuzes: keuzes.sort((x, y) => (x.totaalCents ?? Infinity) - (y.totaalCents ?? Infinity)), uitgesloten };
}

/* ---------- INKOOP-05 Bestelschrijver ---------- */

export interface Bestelregel { artikelId: string; naam: string; leverancierscode: string | null; colli: number }
export interface Bestelling { id: string; versie: number; leverancier: string; leverdatum: string; plek: string; regels: Bestelregel[] }
export interface Conceptorder { bestellingId: string; versie: number; status: 'concept' | 'besteld'; tekst: string; vragen: string[]; verstuurd: { op: string; door: string; referentie: string | null } | null }
const regeltekst = (r: Bestelregel) => `${r.colli} x ${r.leverancierscode ?? '?'} ${r.naam}`;
export const opdrachtBestelling = (b: Bestelling): AiOpdracht => maakOpdracht({
    doel: 'schrijf een korte, vriendelijke inleiding en afsluiting bij deze bestelling', bronnen: [{ id: 'bestelling', soort: 'gekozen regels', tekst: [`leveren op ${b.leverdatum}`, `plek ${b.plek}`, ...b.regels.map(regeltekst)].join('\n') }], velden: ['inleiding', 'afsluiting'],
    vorm: '{"inleiding": string, "afsluiting": string}', extra: ['Noem zelf geen aantallen, codes, datums of prijzen: die zet de software erbij.'],
});
/**
 * De regels komen altijd uit de software, dus de AI kan geen aantal veranderen.
 * Zonder bruikbaar antwoord komt het vaste sjabloon.
 */
export function maakConceptorder(b: Bestelling, antwoord: string | null): Conceptorder {
    const j = antwoord ? leesJson(antwoord) : null, net = (v: unknown) => (typeof v === 'string' && v.trim() && !/\d|€|\beuro\b/i.test(v) ? v.trim() : null);
    const inleiding = net(j?.inleiding) ?? 'Hallo,\n\nGraag bestel ik het volgende.', afsluiting = net(j?.afsluiting) ?? 'Alvast bedankt.\n\nGroet,\nMathijs\nHop & Bites';
    return {
        bestellingId: b.id, versie: b.versie, status: 'concept', verstuurd: null, vragen: b.regels.filter((r) => !r.leverancierscode).map((r) => `welke code heeft ${r.naam} bij ${b.leverancier}?`),
        tekst: `${inleiding}\n\n${b.regels.map(regeltekst).join('\n')}\n\nLeveren op ${b.leverdatum}, ${b.plek}.\n\n${afsluiting}`,
    };
}

/* ---------- INKOOP-06 Bestelverzender ---------- */

/** Mathijs verstuurt zelf en tikt daarna Verstuurd. Dit legt alleen vast. */
export function tikVerstuurd(c: Conceptorder, t: { door: Persoon; op: string; versie: number; referentie?: string | null }): Conceptorder {
    if (t.door.rol !== 'mathijs') throw new Error('bestellen doet alleen Mathijs');
    if (c.status === 'besteld') return c;
    if (t.versie !== c.versie) throw new Error('het concept is intussen veranderd');
    return { ...c, status: 'besteld', verstuurd: { op: t.op, door: t.door.naam, referentie: t.referentie?.trim() || null } };
}
export const leveringVerwacht = (c: Conceptorder) => c.status === 'besteld';

/* ---------- INKOOP-07 Leveringsbewaker ---------- */

export interface Orderbevestiging { leverdatum: string | null; regels: { artikelId: string; colli: number; naam: string }[] }
export interface Verwachting { leverdatum: string; regels: { artikelId: string; colli: number }[]; bevestigd: boolean }
export function bewaakLevering(b: Bestelling, c: Conceptorder, bevestiging: Orderbevestiging | null, nu: { vandaag: string; wachtdagen: number | null }): { verwachting: Verwachting | null; meldingen: string[]; herinnering: string | null } {
    if (!leveringVerwacht(c)) return { verwachting: null, meldingen: [], herinnering: null };
    const regels = b.regels.map((r) => ({ artikelId: r.artikelId, colli: r.colli }));
    if (!bevestiging) {
        const dagen = dagenTussen(c.verstuurd!.op, nu.vandaag);
        const herinnering = nu.wachtdagen !== null && dagen > nu.wachtdagen ? `nog geen bevestiging van ${b.leverancier} na ${dagen} dagen` : null;
        return { verwachting: { leverdatum: b.leverdatum, regels, bevestigd: false }, meldingen: nu.wachtdagen === null ? ['er is geen wachttijd ingesteld'] : [], herinnering };
    }
    const meldingen: string[] = [], datum = bevestiging.leverdatum ?? b.leverdatum;
    if (!bevestiging.leverdatum) meldingen.push('de bevestiging noemt geen leverdatum');
    else if (datum !== b.leverdatum) meldingen.push(`levering ${datum} in plaats van ${b.leverdatum}`);
    for (const r of b.regels) { const x = som(bevestiging.regels.filter((y) => y.artikelId === r.artikelId).map((y) => y.colli)); if (x !== r.colli) meldingen.push(`${r.naam}: ${x} in plaats van ${r.colli}`); }
    for (const x of bevestiging.regels) if (!b.regels.some((r) => r.artikelId === x.artikelId)) meldingen.push(`${x.naam} is niet besteld: vervanging?`);
    return { verwachting: { leverdatum: datum, regels: bevestiging.regels.map((r) => ({ artikelId: r.artikelId, colli: r.colli })), bevestigd: true }, meldingen, herinnering: null };
}

/* ---------- INKOOP-51 Voorraadwachter ---------- */

export interface Wachtregel { artikelId: string; naam: string; vrij: number | null; minimum: number | null; partijen: { id: string; datum: string | null }[] }
/** Eén melding per keer dat iets eronder zakt. Komt het weer goed, dan mag hij later opnieuw. */
export class Voorraadwachter {
    private geheugen = new Meldgeheugen();
    constructor(/** Zoveel dagen voor de datum waarschuwen; Mathijs stelt dat in. */ private dichtbijDagen: number | null) {}
    kijk(regels: Wachtregel[], vandaag: string): { sleutel: string; tekst: string }[] {
        const nu = regels.flatMap((r) => [
            ...(r.vrij !== null && r.minimum !== null && r.vrij < r.minimum ? [{ sleutel: `laag:${r.artikelId}`, tekst: `${r.naam}: nog ${r.vrij}, minimum is ${r.minimum}` }] : []),
            ...(this.dichtbijDagen === null ? [] : r.partijen.filter((p) => p.datum && dagenTussen(vandaag, p.datum) <= this.dichtbijDagen!).map((p) => ({ sleutel: `datum:${p.id}`, tekst: `${r.naam}: partij ${p.id} heeft datum ${p.datum}` }))),
        ]);
        const nieuw = this.geheugen.bekijk(nu.map((m) => m.sleutel));
        return nu.filter((m) => nieuw.includes(m.sleutel));
    }
}
