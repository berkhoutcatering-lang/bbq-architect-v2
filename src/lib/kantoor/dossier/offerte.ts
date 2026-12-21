/**
 * Offerte (T12): OFFERTE-01 t/m 07. Zuiver. OFFERTE-06 verstuurt via verzend.ts.
 *
 * De bestaande offerte, het klantportaal en de vervolgstappen na akkoord
 * (acceptance-workflow.ts) blijven zoals ze zijn. Dit controleert ervoor.
 */
import { leesJson, maakOpdracht, type AiOpdracht } from './aitaak';
import { eisCenten, euro, som, type Persoon } from './basis';
import { concept, vreemdeDagen, type Conceptbericht } from './klant';
import { keurTekst, tekstUit } from './schrijf';

/* ---------- OFFERTE-01 Menuadviseur ---------- */

export interface Arrangement { id: string; naam: string; gerechten: string[] }
export const opdrachtMenu = (wensen: string[], kaart: Arrangement[]): AiOpdracht | { geenMenu: string } => (kaart.length ? maakOpdracht({
    doel: 'kies het arrangement dat het best past en geef per wens het gerecht van de kaart', bronnen: [{ id: 'wensen', soort: 'wensen van de klant, één per regel', tekst: wensen.join('\n') || '(geen)' }, { id: 'kaart', soort: 'eigen kaart', tekst: kaart.map((a) => `${a.id}: ${a.naam}: ${a.gerechten.join(', ')}`).join('\n') }],
    velden: ['arrangement', 'wensen'], vorm: '{"arrangement": string, "wensen": [{"r": regelnummer van de wens, "gerecht": naam van de kaart of null}]}', extra: ['Neem namen letterlijk over van de kaart. Past er niets bij een wens: null.', 'Noem geen prijs.'],
}) : { geenMenu: 'er is geen kaart' });
export interface Conceptmenu { status: 'concept'; arrangementId: string; gerechten: string[]; gekoppeld: { wens: string; gerecht: string }[]; openVragen: string[] }
export function keurMenu(wensen: string[], kaart: Arrangement[], antwoord: string): Conceptmenu | { geenMenu: string } {
    const j = leesJson(antwoord), a = kaart.find((x) => x.id === j?.arrangement);
    if (!a) return { geenMenu: 'dat arrangement staat niet op de kaart' };
    const alles = kaart.flatMap((x) => x.gerechten), rijen = (Array.isArray(j?.wensen) ? j.wensen : []) as { r?: unknown; gerecht?: unknown }[], gekoppeld: Conceptmenu['gekoppeld'] = [], openVragen: string[] = [];
    wensen.forEach((wens, i) => {
        const g = rijen.find((x) => x?.r === i + 1)?.gerecht, gerecht = alles.find((x) => x === g);
        if (gerecht) gekoppeld.push({ wens, gerecht }); else openVragen.push(wens);
    });
    return { status: 'concept', arrangementId: a.id, gerechten: [...new Set([...a.gerechten, ...gekoppeld.map((x) => x.gerecht)])], gekoppeld, openVragen };
}

/* ---------- OFFERTE-02 Dieetcoördinator ---------- */

export interface Dieetwens { id: string; /** Letterlijk zoals de klant het schreef. */ wens: string; aantal: number | null; afspraak: { kan: boolean; alternatief: string | null; door: string; op: string } | null }
/** Alleen Mathijs bevestigt. Geen zeker antwoord: dan blijft de vraag open en gaat de offerte niet weg. */
export class Dieetboek {
    readonly wensen: Dieetwens[] = [];
    meld(id: string, wens: string, aantal: number | null): void { if (!this.wensen.some((w) => w.id === id)) this.wensen.push({ id, wens, aantal, afspraak: null }); }
    bevestig(id: string, o: { kan: boolean | null; alternatief: string | null }, door: Persoon, op: string): Dieetwens {
        if (door.rol !== 'mathijs') throw new Error('een dieetafspraak bevestigt alleen Mathijs');
        const w = this.wensen.find((x) => x.id === id);
        if (!w) throw new Error('deze wens staat niet in het dossier');
        w.afspraak = o.kan === null ? null : { kan: o.kan, alternatief: o.alternatief?.trim() || null, door: door.naam, op };
        return w;
    }
    get open(): string[] { return this.wensen.filter((w) => !w.afspraak).map((w) => w.wens); }
}

/* ---------- OFFERTE-03 Offertecalculator ---------- */

export const KOSTENSOORTEN = ['porties', 'uren', 'ritten', 'huur'] as const;
export interface Kostenpost { soort: (typeof KOSTENSOORTEN)[number] | 'overig'; naam: string; aantal: number | null; perStukCents: number | null; aanname?: string }
export interface Calculatie { gasten: number; prijsPpCents: number; verkoopCents: number; /** null zolang niet alles bekend is. */ kostenCents: number | null; bijdrageCents: number | null; bijdragePpCents: number | null; onvolledig: string[]; aannamen: string[] }
/**
 * `verkoopExclCents` is de verkoop zonder btw. De bijdrage rekent daarmee, want
 * kosten zijn ook zonder btw. Is hij onbekend, dan is de bijdrage onvolledig.
 */
export function calculeer(o: { gasten: number; prijsPpCents: number; verkoopExclCents: number | null; posten: Kostenpost[]; aannamen?: string[] }): Calculatie {
    if (!Number.isSafeInteger(o.gasten) || o.gasten <= 0) throw new Error('hoeveel gasten?');
    const verkoopCents = o.gasten * eisCenten(o.prijsPpCents, 'prijs per gast');
    const onvolledig = [
        ...KOSTENSOORTEN.filter((s) => !o.posten.some((p) => p.soort === s)).map((s) => `${s}: niet ingevuld`),
        ...o.posten.filter((p) => p.aantal === null || p.perStukCents === null).map((p) => `${p.naam}: onbekend`), ...(o.verkoopExclCents === null ? ['verkoop zonder btw: onbekend'] : []),
    ];
    const kosten = onvolledig.length ? null : som(o.posten.map((p) => Math.round(p.aantal! * eisCenten(p.perStukCents!, p.naam)))), bijdrage = kosten === null ? null : eisCenten(o.verkoopExclCents!, 'verkoop zonder btw') - kosten;
    return { gasten: o.gasten, prijsPpCents: o.prijsPpCents, verkoopCents, kostenCents: kosten, bijdrageCents: bijdrage, bijdragePpCents: bijdrage === null ? null : Math.round(bijdrage / o.gasten), onvolledig, aannamen: [...(o.aannamen ?? []), ...o.posten.flatMap((p) => (p.aanname ? [`${p.naam}: ${p.aanname}`] : []))] };
}

/* ---------- OFFERTE-04 Versiebeheerder offerte ---------- */

export type Offerteinhoud = Record<string, string | number | null>;
export interface Offerteversie { versie: number; op: string; inhoud: Offerteinhoud; verschil: { veld: string; was: string | number | null; wordt: string | number | null }[] }
export class Offerteboek {
    readonly versies: Offerteversie[] = [];
    get geldig(): Offerteversie | null { return this.versies.at(-1) ?? null; }
    bewaar(inhoud: Offerteinhoud, op: string): Offerteversie {
        const was = this.geldig?.inhoud ?? null, velden = [...new Set([...Object.keys(was ?? {}), ...Object.keys(inhoud)])];
        const verschil = was ? velden.filter((v) => (was[v] ?? null) !== (inhoud[v] ?? null)).map((veld) => ({ veld, was: was[veld] ?? null, wordt: inhoud[veld] ?? null })) : [];
        if (was && !verschil.length) return this.geldig!;
        const v = { versie: this.versies.length + 1, op, inhoud: { ...inhoud }, verschil };
        this.versies.push(v);
        return v;
    }
    akkoordTelt(versie: number): boolean { return this.geldig !== null && this.geldig.versie === versie; }
}

/* ---------- OFFERTE-05 Offerteschrijver ---------- */

const INTERN = /\b(kostprijs|kostenprijs|marge\w*|inkoop\w*|bijdrage|winst|uurtarief|foodcost)\b/i;
/** De kosten gaan niet mee in de opdracht: wat de AI niet weet, kan hij ook niet opschrijven. */
export const offertefeiten = (c: Calculatie, afspraken: string[]) => [`${c.gasten} gasten`, `${euro(c.prijsPpCents)} per persoon`, `Totaal ${euro(c.verkoopCents)}`, ...afspraken];
export const opdrachtOfferte = (feiten: string[]): AiOpdracht => maakOpdracht({ doel: 'schrijf de klantversie van een offerte', bronnen: [{ id: 'offerte', soort: 'gecontroleerde bedragen en afspraken', tekst: feiten.join('\n') }], velden: ['tekst'], vorm: '{"tekst": string}', extra: ['Neem bedragen letterlijk over. Het totaal moet erin staan.', 'Noem geen kostprijs, inkoop of marge.', 'Hooguit 180 woorden, sluit af met "Groet, Mathijs".'] });
const bedragen = (t: string) => [...t.matchAll(/€\s*(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{2}|-))?/g)].map((m) => Number(m[1].replaceAll('.', '')) * 100 + (m[2] && m[2] !== '-' ? Number(m[2]) : 0));
export function maakOffertetekst(c: Calculatie, afspraken: string[], antwoord: string | null): Conceptbericht {
    const f = offertefeiten(c, afspraken), t = tekstUit(antwoord), r = keurTekst(t, { feiten: f, maxWoorden: 180, geenBelofte: true }), b = bedragen(t), mag = new Set(bedragen(f.join('\n')));
    if (t) {
        if (!b.includes(c.verkoopCents)) r.push(`het totaal ${euro(c.verkoopCents)} staat er niet in`);
        r.push(...b.filter((x) => !mag.has(x)).map((x) => `${euro(x)} staat niet in de calculatie`), ...vreemdeDagen(t, f));
        const m = t.match(INTERN); if (m) r.push(`noemt iets van binnen: "${m[0]}"`);
    }
    return concept(t, r, `Hallo,\n\nHierbij de offerte.\n\n${f.map((x) => `- ${x}`).join('\n')}\n\nGroet,\nMathijs\nHop & Bites`);
}

/* ---------- OFFERTE-06 Offerteverzender: poort voor verzend.ts ---------- */

export function magWeg(o: { boek: Offerteboek; versie: number; dieet: Dieetboek }): { mag: true } | { mag: false; redenen: string[] } {
    const r = [...(o.boek.akkoordTelt(o.versie) ? [] : ['dit is niet de geldige versie']), ...o.dieet.open.map((w) => `dieetwens nog open: ${w}`)];
    return r.length ? { mag: false, redenen: r } : { mag: true };
}

/* ---------- OFFERTE-07 Akkoordbewaker ---------- */

export interface Klantakkoord { versie: number; door: string; op: string }
/** Pas na 'bevestigd' lopen de bestaande vervolgstappen (runAcceptanceWorkflow). */
export function bewaakAkkoord(boek: Offerteboek, akkoord: Klantakkoord | null, voorwaarden: { naam: string; voldaan: boolean | null }[]): { stand: 'bevestigd'; versie: number } | { stand: 'open'; punten: string[] } {
    const p: string[] = [];
    if (!akkoord || !akkoord.door.trim()) p.push('er is nog geen akkoord van de klant');
    else if (!boek.akkoordTelt(akkoord.versie)) p.push(`akkoord op versie ${akkoord.versie}, maar versie ${boek.geldig?.versie ?? 'onbekend'} geldt`);
    p.push(...voorwaarden.filter((v) => v.voldaan !== true).map((v) => (v.voldaan === null ? `${v.naam}: onbekend` : `${v.naam}: nog niet`)));
    return p.length ? { stand: 'open', punten: p } : { stand: 'bevestigd', versie: akkoord!.versie };
}
