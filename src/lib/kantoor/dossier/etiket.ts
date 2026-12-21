/**
 * Etiket en stickers (T08): ETIKET-01, 02, 03, 05, 06 en wat het kantoor leest
 * van STICKER-01 t/m 05. Zuiver.
 *
 * De datum typt een mens, elke keer. AI komt hier niet aan te pas. Stickeren
 * doet de Toonbank (winkel_stuks); het kantoor leest en rekent na.
 */
import { controleerEtiket, prijsUitGewicht } from '../../winkel/opGewicht';
import { isDag } from './basis';
import type { Bestemming, Bewijs, Uitvoeropdracht } from './uitvoer';

/* ---------- ETIKET-01 Sjabloonkeuze ---------- */

export interface Sjabloon { id: string; versie: number; productgroep: string; verpakking: string; printer: string; breedteMm: number; hoogteMm: number }
export function kiesSjabloon(o: { productgroep: string; verpakking: string; printer: string }, sjablonen: Sjabloon[]): Sjabloon | { geenEtiket: string } {
    const past = sjablonen.filter((s) => s.productgroep === o.productgroep && s.verpakking === o.verpakking && s.printer === o.printer).sort((a, b) => b.versie - a.versie);
    if (!past.length) return { geenEtiket: `geen sjabloon voor ${o.verpakking} op ${o.printer}` };
    return new Set(past.map((s) => s.id)).size > 1 ? { geenEtiket: 'er passen twee sjablonen: kies er één' } : past[0];
}

/* ---------- ETIKET-02 Datumcontroleur ---------- */

/** Neemt de getypte datum precies over. Rekent er nooit zelf een uit. */
export function controleerDatum(getypt: string | null, door: string | null): { datum: string; grondslag: string } | { stop: string } {
    if (!getypt?.trim()) return { stop: 'er is geen datum gekozen' };
    if (!isDag(getypt)) return { stop: 'deze datum bestaat niet' };
    return door?.trim() ? { datum: getypt, grondslag: `gekozen door ${door.trim()}` } : { stop: 'wie koos de datum?' };
}

/* ---------- ETIKET-03 Etiketteringsmedewerker ---------- */

export interface Etiketbron { naam: string | null; inhoud: string | null; partij: string | null; datum: ReturnType<typeof controleerDatum>; /** Goedgekeurd door een mens. Allergenen tussen *sterretjes*. */ ingredienten: { lijst: string[]; allergenen: string[]; goedgekeurdDoor: string | null } | null; bewaren: string | null }
export interface Proefetiket { sjabloon: string; sjabloonversie: number; velden: { naam: string; inhoud: string; partij: string; datum: string; ingredienten: string; bewaren: string }; status: 'proef' }
/** `past` meet of de tekst op het sjabloon past; het scherm of de printer levert die maat. */
export function maakProefetiket(s: Sjabloon | { geenEtiket: string }, b: Etiketbron, past: (velden: Proefetiket['velden'], s: Sjabloon) => string | null): Proefetiket | { geenEtiket: string[] } {
    if ('geenEtiket' in s) return { geenEtiket: [s.geenEtiket] };
    const mist: string[] = [], i = b.ingredienten;
    for (const v of ['naam', 'inhoud', 'partij', 'bewaren'] as const) if (!b[v]?.trim()) mist.push(`${v} ontbreekt`);
    if ('stop' in b.datum) mist.push(b.datum.stop);
    if (!i?.lijst.length) mist.push('ingrediënten ontbreken');
    else if (!i.goedgekeurdDoor?.trim()) mist.push('de ingrediënten zijn nog niet goedgekeurd');
    else { const fout = controleerEtiket({ ingredienten: i.lijst, allergenen: i.allergenen }); if (fout) mist.push(fout); }
    if (mist.length) return { geenEtiket: mist };
    const velden = { naam: b.naam!, inhoud: b.inhoud!, partij: b.partij!, datum: (b.datum as { datum: string }).datum, ingredienten: i!.lijst.join(', '), bewaren: b.bewaren! };
    const teLang = past(velden, s);
    return teLang ? { geenEtiket: [teLang] } : { sjabloon: s.id, sjabloonversie: s.versie, velden, status: 'proef' };
}

/* ---------- ETIKET-05 Printcontroleur ---------- */

export interface Goedkeuring { sjabloon: string; sjabloonversie: number; partij: string; door: string; op: string }
export function keurProef(p: Proefetiket, i: { gescand: string | null; gekeken: boolean; door: string; op: string }): Goedkeuring | { geenAkkoord: string } {
    if (!i.gescand?.trim()) return { geenAkkoord: 'de code is niet te scannen' };
    if (i.gescand.trim() !== p.velden.partij) return { geenAkkoord: `de scan leest ${i.gescand.trim()}, verwacht ${p.velden.partij}` };
    if (!i.gekeken || !i.door.trim()) return { geenAkkoord: 'kijk eerst of de proef leesbaar is' };
    return { sjabloon: p.sjabloon, sjabloonversie: p.sjabloonversie, partij: p.velden.partij, door: i.door, op: i.op };
}

/* ---------- ETIKET-06 Afdrukbeheerder ---------- */

export interface Printregel { nr: number; partij: string; aantal: number; soort: 'oplage' | 'herprint'; reden: string | null; printer: string }
type Printwijziging = Omit<Printregel, 'nr'>;
/** Bestemming voor V-G. Een printlog kent geen voorraad, dus een herprint kan die ook niet veranderen. */
export class Printlog implements Bestemming<Printwijziging, Printregel | null> {
    readonly regels: Printregel[] = [];
    private bewijzen = new Map<string, Bewijs<Printregel | null>>();
    zoek(s: string) { return this.bewijzen.get(s) ?? null; }
    lees() { return this.regels.at(-1) ?? null; }
    schrijf(o: Uitvoeropdracht<Printwijziging>, besluitId: string) {
        const voor = this.lees(), na = { nr: this.regels.length + 1, ...o.wijziging };
        this.regels.push(na);
        const bewijs = { sleutel: o.sleutel, besluitId, versie: o.versie, voor, na };
        this.bewijzen.set(o.sleutel, bewijs);
        return bewijs;
    }
}
/** Het aantal komt uit de productie, niet uit de hand. */
export function oplageopdracht(o: { partij: string; verpakt: number | null; goedkeuring: Goedkeuring | null; sjabloon: Sjabloon }): Uitvoeropdracht<Printwijziging> | { wacht: string } {
    if (!o.goedkeuring || o.goedkeuring.partij !== o.partij || o.goedkeuring.sjabloon !== o.sjabloon.id || o.goedkeuring.sjabloonversie !== o.sjabloon.versie) return { wacht: 'een goedgekeurde proef van dit etiket' };
    if (!o.verpakt) return { wacht: 'het aantal uit de productie' };
    return { sleutel: `print:${o.partij}`, actie: 'print', bestemming: o.sjabloon.printer, versie: 1, wijziging: { partij: o.partij, aantal: o.verpakt, soort: 'oplage', reden: null, printer: o.sjabloon.printer } };
}
export function herprintopdracht(o: { id: string; partij: string; aantal: number; reden: string; printer: string }): Uitvoeropdracht<Printwijziging> {
    if (!o.reden.trim()) throw new Error('geef een reden voor de herprint');
    if (!Number.isInteger(o.aantal) || o.aantal < 1) throw new Error('hoeveel etiketten?');
    return { sleutel: `herprint:${o.id}`, actie: 'print', bestemming: o.printer, versie: 1, wijziging: { partij: o.partij, aantal: o.aantal, soort: 'herprint', reden: o.reden.trim(), printer: o.printer } };
}

/* ---------- STICKER-01 t/m 05: lezen en narekenen ---------- */

export interface Stuk { code: string; productId: string; gewichtG: number | null; kiloprijsCents: number | null; prijsCents: number; datum: string | null; status: 'op_voorraad' | 'verkocht' | 'afgeschreven' | 'naar_keuken'; proef: boolean }
export type Stukuitslag = { code: string; punten: string[] };
/** STICKER-01, 02 en 03: gewicht, prijs, datum en code van wat de kassa vastlegde. Verandert niets. */
export function leesStuk(s: Stuk): Stukuitslag {
    const punten: string[] = [];
    if (!s.gewichtG || s.gewichtG <= 0) punten.push('geen bevestigd gewicht');
    if (s.kiloprijsCents === null) punten.push('geen kiloprijs');
    if (s.gewichtG && s.gewichtG > 0 && s.kiloprijsCents !== null && prijsUitGewicht(s.gewichtG, s.kiloprijsCents) !== s.prijsCents) punten.push(`prijs is ${s.prijsCents}, uit gewicht en kiloprijs komt ${prijsUitGewicht(s.gewichtG, s.kiloprijsCents)}`);
    if (!isDag(s.datum)) punten.push('geen datum');
    if (!s.code.trim()) punten.push('geen code');
    return { code: s.code, punten };
}
/** STICKER-04: een kopie heeft dezelfde code en is geen tweede stuk. */
export function telStukken(stukken: Stuk[], kopieen: { code: string }[]): { stuks: number; kopieen: number; onbekendeKopie: string[] } {
    const codes = new Set(stukken.filter((s) => s.status === 'op_voorraad' && !s.proef).map((s) => s.code)), alle = new Set(stukken.map((s) => s.code));
    return { stuks: codes.size, kopieen: kopieen.filter((k) => alle.has(k.code)).length, onbekendeKopie: kopieen.filter((k) => !alle.has(k.code)).map((k) => k.code) };
}
/** STICKER-05: wat de kassa bij een scan hoort te doen. Voor de controle achteraf op de bonnen. */
export function stukTeVerkopen(s: Stuk | null, vandaag: string): { ok: true; prijsCents: number } | { ok: false; reden: string } {
    if (!s) return { ok: false, reden: 'onbekende sticker' };
    if (s.proef) return { ok: false, reden: 'dit is een proefsticker' };
    if (s.status === 'verkocht') return { ok: false, reden: 'het is hetzelfde stuk: al verkocht' };
    if (s.status !== 'op_voorraad') return { ok: false, reden: 'dit stuk is al afgeboekt' };
    if (!isDag(s.datum)) return { ok: false, reden: 'geen datum' };
    return s.datum < vandaag ? { ok: false, reden: 'over de datum' } : { ok: true, prijsCents: s.prijsCents };
}
