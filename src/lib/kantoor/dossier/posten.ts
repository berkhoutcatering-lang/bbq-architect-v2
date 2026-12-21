/**
 * Open posten, credit en kadobonnen (T10, T03): GELD-01 t/m 05, CREDIT-01 t/m
 * 05 en KADO-51 t/m 53. Zuiver. Betalen doet Mathijs altijd zelf.
 *
 * VERSCHIL-03, 04 en 05 staan al in claim.ts (onderdeel 2) en worden hier gebruikt.
 */
import { heelBedrag, isDag, MATHIJS, plusDagen, som, type Persoon, type Wacht } from './basis';
import type { Bankregel } from './bank';
import { verwerkBewijs, type Claim } from './claim';
import type { Verplaatsing } from './dag';
import { normId, zoekId } from './plek';

/* ---------- GELD-01 Verplichtingenbeheerder ---------- */

export interface Inkoopfactuur { id: string; nummer: string; leverancierId: string; datum: string; totaalInclCents: number; iban: string | null; gecontroleerd: boolean }
export interface Post { id: string; factuur: Inkoopfactuur; vervaldatum: string | null; vraag: string | null; status: 'concept' | 'gesloten'; gesloten: { door: string; op: string } | null; blokkade: string | null }

export class Postenboek {
    readonly posten: Post[] = [];
    voegToe(f: Inkoopfactuur, termijnDagen: number | null): Post | Wacht {
        if (!f.gecontroleerd) return { wacht: 'gecontroleerde factuur' };
        if (!isDag(f.datum)) return { wacht: 'factuurdatum' };
        if (!heelBedrag(f.totaalInclCents)) return { wacht: 'factuurbedrag' };
        const er = this.posten.find((p) => p.factuur.leverancierId === f.leverancierId && normId(p.factuur.nummer) === normId(f.nummer));
        if (er) return er;
        const p: Post = { id: `P-${String(this.posten.length + 1).padStart(4, '0')}`, factuur: f, vervaldatum: termijnDagen === null ? null : plusDagen(f.datum, termijnDagen), vraag: termijnDagen === null ? 'welke betaaltermijn heeft deze leverancier?' : null, status: 'concept', gesloten: null, blokkade: null };
        this.posten.push(p);
        return p;
    }
}

/* ---------- GELD-02 Betaalbewijszoeker ---------- */

export type Betaalbewijs = { soort: 'bon' | 'bankregel' | 'geldboek'; id: string; tekst: string };
/** Alleen een nummer of de bon zelf is bewijs. Een gelijk bedrag wordt genoemd, maar koppelt niets. */
export function zoekBetaling(p: Post, o: { bon?: { id: string; betaalregel: string | null }; bankregels: Bankregel[]; verplaatsingen?: Verplaatsing[] }): { status: 'mogelijk_betaald' | 'geen_bewijs'; bewijs: Betaalbewijs[]; alleenBedrag: string[] } {
    const bewijs: Betaalbewijs[] = [];
    if (o.bon?.betaalregel && /\b(pin|pinnen|maestro|v ?pay|debit|contant|betaald)\b/i.test(o.bon.betaalregel) && !/\b(niet|nog te|onbetaald)\b/i.test(o.bon.betaalregel)) bewijs.push({ soort: 'bon', id: o.bon.id, tekst: o.bon.betaalregel });
    const af = o.bankregels.filter((r) => r.cents < 0);
    const metNr = af.filter((r) => zoekId(r.omschrijving, p.factuur.nummer) !== null);
    for (const r of metNr) bewijs.push({ soort: 'bankregel', id: r.id, tekst: r.omschrijving });
    for (const v of o.verplaatsingen ?? []) if (v.reden === 'uitgave met bon' && v.bonId === p.factuur.id && !v.draaitTerug && !o.verplaatsingen!.some((x) => x.draaitTerug === v.nr)) bewijs.push({ soort: 'geldboek', id: v.nr, tekst: 'contant betaald uit de lade' });
    return { status: bewijs.length ? 'mogelijk_betaald' : 'geen_bewijs', bewijs, alleenBedrag: af.filter((r) => !metNr.includes(r) && -r.cents === p.factuur.totaalInclCents).map((r) => r.id) };
}

/* ---------- GELD-03 Geschilbewaker ---------- */

/** Bedragen zonder btw. Is de stukprijs niet bekend, dan is het betwiste bedrag onbekend en niet nul. */
export function geschil(o: { totaalExclCents: number; claims: { claim: Claim; stukprijsCents: number | null }[] }): { status: 'betwist' | null; betwistExclCents: number | null; onbetwistExclCents: number | null } {
    const open = o.claims.filter((c) => c.claim.open > 0);
    if (!open.length) return { status: null, betwistExclCents: 0, onbetwistExclCents: o.totaalExclCents };
    if (open.some((c) => c.stukprijsCents === null)) return { status: 'betwist', betwistExclCents: null, onbetwistExclCents: null };
    const b = Math.round(som(open.map((c) => c.claim.open * c.stukprijsCents!)));
    return { status: 'betwist', betwistExclCents: b, onbetwistExclCents: o.totaalExclCents - b };
}

/* ---------- GELD-04 Termijnbewaker ---------- */

export interface Vervalkalender { teLaat: Post[]; dezeWeek: Post[]; later: Post[]; apart: Post[]; datumOnbekend: Post[] }
/** Deze week = tot en met zondag. */
export function vervalkalender(posten: Post[], vandaag: string): Vervalkalender {
    const k: Vervalkalender = { teLaat: [], dezeWeek: [], later: [], apart: [], datumOnbekend: [] };
    const zondag = plusDagen(vandaag, (7 - new Date(`${vandaag}T00:00:00Z`).getUTCDay()) % 7);
    for (const p of posten.filter((x) => x.status !== 'gesloten').sort((a, b) => (a.vervaldatum ?? '9').localeCompare(b.vervaldatum ?? '9'))) {
        if (p.blokkade) k.apart.push(p);
        else if (!p.vervaldatum) k.datumOnbekend.push(p);
        else (p.vervaldatum < vandaag ? k.teLaat : p.vervaldatum <= zondag ? k.dezeWeek : k.later).push(p);
    }
    return k;
}

/* ---------- GELD-05 Betaalcontroleur ---------- */

/** Een ander of nog onbekend rekeningnummer vraagt een eigen controle, buiten het systeem om. */
export function ibanWaarschuwing(p: Post, bekendIban: string | null): string | null {
    if (!p.factuur.iban) return null;
    if (!bekendIban) return 'van deze leverancier is nog geen rekeningnummer bevestigd';
    return normId(p.factuur.iban) === normId(bekendIban) ? null : 'het rekeningnummer is anders dan bekend';
}
export type Beoordeling = 'betaald' | 'nog niet' | 'uitzoeken';
export function beoordeelPost(p: Post, b: { keuze: Beoordeling; door: Persoon; datum: string | null; bekendIban: string | null; ibanNagevraagd?: { hoe: string; op: string } | null }): Post | { nietDicht: string } {
    if (b.door.rol !== 'mathijs') return { nietDicht: 'dit beoordeelt alleen Mathijs' };
    if (p.status === 'gesloten') return p;
    if (b.keuze === 'uitzoeken') return { ...p, blokkade: 'uitzoeken' };
    if (b.keuze === 'nog niet') return p;
    if (!isDag(b.datum)) return { nietDicht: 'vul de datum van de betaling in' };
    const let_op = ibanWaarschuwing(p, b.bekendIban);
    if (let_op && !b.ibanNagevraagd?.hoe.trim()) return { nietDicht: `${let_op}: vraag het eerst na bij de leverancier` };
    return { ...p, status: 'gesloten', gesloten: { door: b.door.naam, op: b.datum }, blokkade: null };
}

/* ---------- CREDIT-01 Creditzoeker ---------- */

export interface Creditnota { nummer: string; leverancierId: string; verwijstNaar: string | null; regels: { product: string; aantal: number; eenheid: string; cents: number }[] }
export interface Bronfactuur { id: string; nummer: string; leverancierId: string; regels: { nr: number; product: string; eenheid: string; cents: number }[] }
export function koppelCredit(c: Creditnota, facturen: Bronfactuur[], claims: { factuurId: string; product: string; claim: Claim }[]): { factuurId: string; regels: { creditregel: number; factuurregel: number | null; claimId: string | null }[]; vragen: string[] } | { vraag: string } {
    if (!c.verwijstNaar?.trim()) return { vraag: 'bij welke factuur hoort deze creditnota?' };
    const f = facturen.filter((x) => x.leverancierId === c.leverancierId && normId(x.nummer) === normId(c.verwijstNaar));
    if (f.length !== 1) return { vraag: `factuur ${c.verwijstNaar} is niet gevonden bij deze leverancier` };
    const vragen: string[] = [];
    const regels = c.regels.map((r, i) => {
        const fr = f[0].regels.filter((x) => normId(x.product) === normId(r.product));
        if (fr.length !== 1) vragen.push(`"${r.product}" staat ${fr.length ? 'vaker' : 'niet'} op de factuur`);
        return { creditregel: i + 1, factuurregel: fr.length === 1 ? fr[0].nr : null, claimId: claims.find((x) => x.factuurId === f[0].id && normId(x.product) === normId(r.product) && x.claim.open > 0)?.claim.id ?? null };
    });
    return { factuurId: f[0].id, regels, vragen };
}

/* ---------- CREDIT-02 Creditrekenaar ---------- */

export function rekenCredit(r: { origineelCents: number; eerderCents: number[]; creditCents: number; eenheidFactuur: string; eenheidCredit: string }): { correctieCents: number; restCents: number } | { afwijking: string } {
    if (!(r.creditCents < 0)) return { afwijking: 'een credit hoort een min-bedrag te zijn' };
    if (r.eenheidFactuur.trim().toLowerCase() !== r.eenheidCredit.trim().toLowerCase()) return { afwijking: `eenheid is ${r.eenheidCredit}, op de factuur ${r.eenheidFactuur}` };
    const open = r.origineelCents - som(r.eerderCents.map(Math.abs)), correctieCents = -r.creditCents;
    return correctieCents > open ? { afwijking: `de credit is ${correctieCents - open} cent meer dan er nog openstaat` } : { correctieCents, restCents: open - correctieCents };
}

/* ---------- CREDIT-03 Retourcontroleur ---------- */

export type Retourantwoord = { terug: 'ja'; aantal: number | null; partij: string | null; door: string } | { terug: 'nee'; door: string } | { terug: 'weet ik niet'; door: string };
export type Retour = { soort: 'retour'; aantal: number; partij: string; door: string } | { soort: 'alleen_prijs'; aantal: 0 } | { soort: 'open'; melding: string };
export function controleerRetour(a: Retourantwoord): Retour {
    if (a.terug === 'nee') return { soort: 'alleen_prijs', aantal: 0 };
    if (a.terug === 'weet ik niet') return { soort: 'open', melding: `${a.door} weet niet of er goederen teruggaan` };
    if (!a.aantal || !Number.isInteger(a.aantal) || a.aantal < 0 || !a.partij?.trim()) return { soort: 'open', melding: 'aantal of partij ontbreekt' };
    return { soort: 'retour', aantal: a.aantal, partij: a.partij, door: a.door };
}
/* CREDIT-04 Retourboeker boekt via het Voorraadlogboek (voorraad.ts), vanaf de aparte plek. */

/* ---------- CREDIT-05 Claimcontroleur ---------- */

export function sluitClaim(c: Claim, bewijzen: { id: string; aantal: number; soort: 'credit' | 'nalevering' }[]): { claim: Claim; dicht: boolean; rest: number; meldingen: string[] } {
    const meldingen: string[] = [];
    let claim = c;
    for (const b of bewijzen) { const u = verwerkBewijs(claim, { id: `${b.soort}:${b.id}`, aantal: b.aantal }); claim = u.claim; if (u.melding) meldingen.push(u.melding); }
    return { claim, dicht: claim.open === 0, rest: claim.open, meldingen };
}

/* ---------- KADO-51, 52 en 53 ---------- */

export type Kadomutatie = { soort: 'uitgifte' | 'gebruik' | 'terug'; cents: number; op: string; bonId: string | null };
export interface Kadobon { code: string; status: 'actief' | 'geblokkeerd'; verlooptOp: string | null; mutaties: Kadomutatie[]; vast: Map<string, number> }
const codeVan = (c: string) => normId(c);
export const kadosaldo = (b: Kadobon, peildatum = '9999-12-31') => som(b.mutaties.filter((m) => m.op <= peildatum).map((m) => (m.soort === 'gebruik' ? -m.cents : m.cents)));

/**
 * Het model achter de bestaande tabellen cadeaubonnen en cadeaubon_mutaties.
 * De kassa reserveert en int; het kantoor leest. Btw en geldigheid bepaalt een
 * deskundige, hier staat er niets over ingevuld.
 */
export class Kadoboek {
    readonly bonnen = new Map<string, Kadobon>();
    maak(code: string, cents: number, op: string, door: Persoon = MATHIJS, verlooptOp: string | null = null): Kadobon {
        if (door.rol !== 'mathijs') throw new Error('een kadobon maakt alleen Mathijs');
        const c = codeVan(code);
        if (!c || !heelBedrag(cents) || cents <= 0) throw new Error('code of bedrag ontbreekt');
        if (this.bonnen.has(c)) throw new Error('deze code bestaat al');
        const b: Kadobon = { code: c, status: 'actief', verlooptOp, mutaties: [{ soort: 'uitgifte', cents, op, bonId: null }], vast: new Map() };
        this.bonnen.set(c, b);
        return b;
    }
    zoek(code: string) { return this.bonnen.get(codeVan(code)) ?? null; }
    /** Zet het bedrag vast voor deze kassabon. Er gaat nog niets af. */
    reserveer(code: string, cents: number, bonId: string, online: boolean): { ok: true; cents: number } | { ok: false; reden: string } {
        if (!online) return { ok: false, reden: 'geen internet: betalen met een kadobon kan nu niet' };
        const b = this.zoek(code);
        if (!b || b.status !== 'actief') return { ok: false, reden: 'deze kadobon is niet geldig' };
        if (!heelBedrag(cents) || cents <= 0) return { ok: false, reden: 'geen geldig bedrag' };
        if (b.mutaties.some((m) => m.soort === 'gebruik' && m.bonId === bonId)) return { ok: false, reden: 'deze kassabon is al verwerkt' };
        const vrij = kadosaldo(b) - som([...b.vast].filter(([id]) => id !== bonId).map(([, c]) => c));
        if (cents > vrij) return { ok: false, reden: `er staat nog ${vrij} cent op` };
        b.vast.set(bonId, cents);
        return { ok: true, cents };
    }
    /** De kassabon is binnen: nu gaat het eraf, één keer. */
    schrijfAf(code: string, bonId: string, op: string): number {
        const b = this.zoek(code)!, cents = b.vast.get(bonId);
        if (cents !== undefined) { b.vast.delete(bonId); b.mutaties.push({ soort: 'gebruik', cents, op, bonId }); }
        return kadosaldo(b);
    }
}
/** Wat klanten nog tegoed hebben: een verplichting, geen omzet. Verlopen bonnen staan apart; Mathijs beslist. */
export function kadoverplichting(bonnen: Kadobon[], peildatum: string): { verplichtingCents: number; omzetCents: 0; verlopen: { code: string; cents: number; vraag: string }[] } {
    const met = bonnen.map((b) => ({ b, cents: kadosaldo(b, peildatum) })).filter((x) => x.cents !== 0), oud = (b: Kadobon) => b.verlooptOp !== null && b.verlooptOp < peildatum;
    return { verplichtingCents: som(met.filter((x) => !oud(x.b)).map((x) => x.cents)), omzetCents: 0, verlopen: met.filter((x) => oud(x.b)).map((x) => ({ code: x.b.code, cents: x.cents, vraag: 'verlopen: wat gebeurt er met dit bedrag?' })) };
}
