/**
 * Kassa (T07): KASSA-01 t/m 08 en 51. Zuiver; de Toonbank wordt alleen gelezen.
 *
 * Alles blijft concept. KASSA-07 beschrijft het aanbieden van een nieuwe
 * catalogusversie en draait hier alleen op een bestemming in het geheugen.
 */
import { eanVarianten } from '@/lib/winkel/ean';
import { ALCOHOLVRIJ_TOT } from '@/lib/winkel/kassaCatalogus';
import type { Prijsversie, Statiegeld } from './prijs';
import type { Bestemming, Bewijs, Uitvoeropdracht } from './uitvoer';

/* ---------- KASSA-01 Kassakaartmaker ---------- */

/** Zo lang mag een eigen naam op de Toonbank zijn (contract 1.4, pakketnaam). */
export const NAAM_MAX = 40;

export interface Stamkaart { artikelId: string; versie: number; bevestigd: boolean; merk: string | null; naam: string; groep: string | null; zoekwoorden: string[]; verpakking: string | null }
export interface Kassakaart { artikelId: string; artikelversie: number; status: 'concept'; naam: string; groep: string | null; zoekwoorden: string[]; openPunten: string[] }

export function maakKassakaart(s: Stamkaart): Kassakaart | { wacht: string } {
    if (!s.bevestigd) return { wacht: 'de stamkaart is nog niet bevestigd' };
    const merk = s.merk?.trim() ?? '', kort = s.naam.trim();
    const vol = merk && !kort.toLowerCase().startsWith(merk.toLowerCase()) ? `${merk} ${kort}` : kort;
    const openPunten: string[] = [];
    const naam = vol.length <= NAAM_MAX ? vol : kort;
    if (naam.length > NAAM_MAX) openPunten.push(`naam is ${naam.length} tekens, er passen er ${NAAM_MAX}`);
    if (!s.groep?.trim()) openPunten.push('groep ontbreekt');
    const zoekwoorden = [...new Set([...s.zoekwoorden, s.verpakking ?? ''].map((w) => w.trim().toLowerCase()).filter(Boolean))];
    return { artikelId: s.artikelId, artikelversie: s.versie, status: 'concept', naam, groep: s.groep?.trim() || null, zoekwoorden, openPunten };
}

/* ---------- KASSA-02 Scancodebeheerder ---------- */

export interface Codehouder { variantId: string; naam: string; codes: string[] }
export type Codeuitslag = { soort: 'uniek'; variantId: string } | { soort: 'geblokkeerd'; varianten: string[] } | { soort: 'onbekend' } | { soort: 'leeg' };

/** Een scan wijst precies één uitvoering aan, anders blokkeren. UPC-A en EAN-13 met een nul ervoor zijn dezelfde code. */
export function controleerCode(code: string | null, houders: Codehouder[]): Codeuitslag {
    const c = code?.trim();
    if (!c) return { soort: 'leeg' };
    const zoek = new Set(eanVarianten(c));
    const hit = houders.filter((h) => h.codes.some((x) => eanVarianten(x.trim()).some((v) => zoek.has(v))));
    if (hit.length === 0) return { soort: 'onbekend' };
    return hit.length === 1 ? { soort: 'uniek', variantId: hit[0].variantId } : { soort: 'geblokkeerd', varianten: hit.map((h) => h.naam) };
}

/* ---------- KASSA-03 Eenheidscontroleur ---------- */

export type Verkoopmodus = 'stuk' | 'sticker' | 'pakket';
/** Gewicht vraagt altijd een sticker (kaart). Zonder eenheid geen modus. */
export function verkoopmodus(eenheid: string | null): Verkoopmodus | { wacht: string } {
    switch (eenheid) {
        case 'stuk': return 'stuk';
        case 'gewicht': case 'eigen_sticker': return 'sticker';
        case 'pakket': return 'pakket';
        default: return { wacht: eenheid ? `onbekende eenheid "${eenheid}"` : 'eenheid ontbreekt' };
    }
}

/* ---------- KASSA-04 Kassaprijscontroleur ---------- */

export interface Kaartprijs { prijsCents: number | null; btwPct: number | null; statiegeldCents: number | null }
export interface Prijscontrole { gelijk: boolean; bonregels: { naam: string; cents: number }[]; bonbedragCents: number | null; verschillen: string[] }

/** Het verwachte bonbedrag, met statiegeld als eigen regel, tegenover de conceptkaart. */
export function controleerKassaprijs(goedgekeurd: Pick<Prijsversie, 'prijsCents' | 'versie'> | null, btwPct: number | null, s: Statiegeld, kaart: Kaartprijs): Prijscontrole {
    const verschillen: string[] = [];
    if (!goedgekeurd) return { gelijk: false, bonregels: [], bonbedragCents: null, verschillen: ['er is geen goedgekeurde prijs'] };
    if (kaart.prijsCents !== goedgekeurd.prijsCents) verschillen.push(`prijs: kaart ${kaart.prijsCents ?? 'leeg'}, goedgekeurd ${goedgekeurd.prijsCents}`);
    if (btwPct === null || kaart.btwPct !== btwPct) verschillen.push(`btw: kaart ${kaart.btwPct ?? 'leeg'}, hoort ${btwPct ?? 'onbekend'}`);
    if (!s.naarKassa) verschillen.push(s.openPunt!);
    else if (kaart.statiegeldCents !== s.cents) verschillen.push(`statiegeld: kaart ${kaart.statiegeldCents ?? 'leeg'}, hoort ${s.cents}`);
    const bonregels = [{ naam: 'artikel', cents: goedgekeurd.prijsCents }, ...(s.bonregel ? [s.bonregel] : [])];
    return { gelijk: verschillen.length === 0, bonregels, bonbedragCents: s.naarKassa ? bonregels.reduce((t, r) => t + r.cents, 0) : null, verschillen };
}

/* ---------- KASSA-05 Verkoopvoorwaardenbeheerder ---------- */

const ALCOHOLGROEPEN = ['bier', 'wijn'];
export interface Voorwaarden { alcohol: boolean; btwPct: 9 | 21; leeftijdsvraag: boolean; maxKortingPct: number | null; voorraadregel: string | null; openPunten: string[] }

/**
 * Bier en wijn: alcohol, 21% btw en de leeftijdsvraag. Staat vast dat er
 * hooguit 0,5% in zit, dan is het alcoholvrij (bestaande regel van de kassa).
 * Onbekend telt als alcohol. De kortingsgrens is een instelling.
 */
export function voorwaarden(r: { groep: string | null; alcoholPct: number | null; maxKortingAlcoholPct: number | null; voorraadregel: string | null }): Voorwaarden | { wacht: string } {
    if (!r.groep?.trim()) return { wacht: 'artikel zonder groep: geen voorwaarden' };
    const alcohol = r.alcoholPct !== null ? r.alcoholPct > ALCOHOLVRIJ_TOT : ALCOHOLGROEPEN.includes(r.groep.trim().toLowerCase());
    const openPunten = [...(alcohol && r.maxKortingAlcoholPct === null ? ['de kortingsgrens voor alcohol is niet ingesteld'] : []), ...(r.voorraadregel ? [] : ['de voorraadregel ontbreekt'])];
    return { alcohol, btwPct: alcohol ? 21 : 9, leeftijdsvraag: alcohol, maxKortingPct: alcohol ? r.maxKortingAlcoholPct : null, voorraadregel: r.voorraadregel, openPunten };
}

/* ---------- KASSA-06 Proefscanner ---------- */

export interface Proefbon { kenmerk: 'test'; regels: { wat: string; cents: number | null; melding: string | null }[]; omzetCents: 0; voorraadmutaties: 0; geslaagd: boolean; blokkades: string[] }

/** Eén stuk, drie, zes en een onbekende code. Boekt nooit omzet of voorraad. Wijkt de kaart af, dan houdt de proef hem tegen. */
export function proefscan(r: { kaart: Kassakaart & Kaartprijs; goedgekeurd: { naam: string; prijsCents: number; btwPct: number } | null; houders: Codehouder[]; onbekendeCode: string }): Proefbon {
    const k = r.kaart, g = r.goedgekeurd, blokkades: string[] = [];
    if (!g) blokkades.push('prijs: nog niet goedgekeurd');
    else {
        if (k.naam !== g.naam) blokkades.push(`naam: ${k.naam} in plaats van ${g.naam}`);
        if (k.prijsCents !== g.prijsCents) blokkades.push(`prijs: ${k.prijsCents ?? 'leeg'} in plaats van ${g.prijsCents}`);
        if (k.btwPct !== g.btwPct) blokkades.push(`btw: ${k.btwPct ?? 'leeg'} in plaats van ${g.btwPct}`);
    }
    const regels: Proefbon['regels'] = [1, 3, 6].map((n) => ({ wat: `${n} ${n === 1 ? 'stuk' : 'stuks'}`, cents: k.prijsCents === null ? null : n * k.prijsCents, melding: null }));
    if (controleerCode(r.onbekendeCode, r.houders).soort === 'onbekend') regels.push({ wat: 'onbekende code', cents: null, melding: 'Onbekende code' });
    else blokkades.push('code: de proefcode hoort toch bij een artikel');
    return { kenmerk: 'test', regels, omzetCents: 0, voorraadmutaties: 0, geslaagd: blokkades.length === 0, blokkades };
}

/* ---------- KASSA-07 Catalogusbeheerder (alleen logica) ---------- */

export interface Catalogusregel { artikelId: string; artikelversie: number; prijsversie: number; prijsCents: number; naam: string; vanaf: string }
export interface Catalogusstand { versie: number; regels: Catalogusregel[] }

/** Mag deze kaart aangeboden worden? Het akkoord zelf controleert voerUit. */
export function magNaarCatalogus(r: { proefbon: Proefbon | null; prijsversie: Prijsversie | null; ontvangen: number; statiegeld: Statiegeld; openPunten: string[] }): string[] {
    return [
        ...(r.prijsversie ? [] : ['geen prijsakkoord']),
        ...(r.proefbon?.geslaagd ? [] : ['de proefbon is niet geslaagd']),
        ...(r.ontvangen > 0 ? [] : ['het product is nog niet ontvangen']),
        ...(r.statiegeld.naarKassa ? [] : [r.statiegeld.openPunt!]),
        ...r.openPunten,
    ];
}

/** Een catalogus in het geheugen, voor de tests en de proef. De echte teller is winkel_catalogus_versie. */
export class Proefcatalogus implements Bestemming<Catalogusregel, Catalogusstand> {
    stand: Catalogusstand = { versie: 0, regels: [] };
    private bewijzen = new Map<string, Bewijs<Catalogusstand>>();
    zoek(s: string) { return this.bewijzen.get(s) ?? null; }
    lees() { return this.stand; }
    schrijf(o: Uitvoeropdracht<Catalogusregel>, besluitId: string) {
        const voor = this.stand;
        this.stand = { versie: voor.versie + 1, regels: [...voor.regels.filter((r) => r.artikelId !== o.wijziging.artikelId), o.wijziging] };
        const b = { sleutel: o.sleutel, besluitId, versie: o.versie, voor, na: this.stand };
        this.bewijzen.set(o.sleutel, b);
        return b;
    }
}

/* ---------- KASSA-08 Tabletcontroleur ---------- */

export type Tabletuitslag = { soort: 'bijgewerkt' } | { soort: 'wacht'; reden: string } | { soort: 'synchronisatie_nodig'; reden: string };

/** De wachttijd stelt Mathijs in. Is hij leeg, dan meldt de controle meteen in plaats van een tijd te bedenken. */
export function controleerTablet(r: { centraal: number; gemeld: number | null; aangebodenOp: string; nu: string; wachttijdSec: number | null }): Tabletuitslag {
    if (r.gemeld === r.centraal) return { soort: 'bijgewerkt' };
    const wat = r.gemeld === null ? 'de tablet heeft zich nog niet gemeld' : `de tablet heeft versie ${r.gemeld}, centraal is ${r.centraal}`;
    if (r.wachttijdSec === null) return { soort: 'synchronisatie_nodig', reden: `${wat}; er is geen wachttijd ingesteld` };
    const sec = (Date.parse(r.nu) - Date.parse(r.aangebodenOp)) / 1000;
    return sec < r.wachttijdSec ? { soort: 'wacht', reden: wat } : { soort: 'synchronisatie_nodig', reden: wat };
}

/* ---------- KASSA-51 Leeftijdscontrole ---------- */

/** Officiële bron, gelezen op 21-12-2026: online de leeftijd twee keer controleren, vóór de aankoop en bij de bezorging. */
export const BRON_LEEFTIJD = 'https://ondernemersplein.overheid.nl/doe-een-leeftijdscontrole-bij-alcohol-verkopen-op-afstand/';

export interface Bonregel { nr: number; naam: string; cents: number; alcohol: boolean; /** Statiegeld wijst naar zijn artikel. */ hoortBij?: number }
export type Leeftijdantwoord = 'gezien' | 'geweigerd' | null;
export interface Leeftijdsuitslag { magAfrekenen: boolean; regels: Bonregel[]; vastgelegd: { antwoord: 'gezien' | 'geweigerd'; door: string; op: string } | null; vraag: string | null }

/** Kassa en afhalen: zonder antwoord niet afrekenen; bij Geweigerd gaan de alcoholregels eraf, met hun statiegeld. */
export function leeftijdscontrole(regels: Bonregel[], antwoord: Leeftijdantwoord, wie: { door: string; op: string }): Leeftijdsuitslag {
    const alcohol = new Set(regels.filter((r) => r.alcohol).map((r) => r.nr));
    if (!alcohol.size) return { magAfrekenen: regels.length > 0, regels, vastgelegd: null, vraag: null };
    if (!antwoord) return { magAfrekenen: false, regels, vastgelegd: null, vraag: 'ID gezien of Geweigerd?' };
    const over = antwoord === 'gezien' ? regels : regels.filter((r) => !alcohol.has(r.nr) && !(r.hoortBij !== undefined && alcohol.has(r.hoortBij)));
    return { magAfrekenen: over.length > 0, regels: over, vastgelegd: { antwoord, ...wie }, vraag: null };
}

/** Webshop: vóór de aankoop én bij het meegeven. Ontbreekt er één, dan staat dat er als open punt. */
export function webshopLeeftijd(r: { alcohol: boolean; voorAankoop: boolean; bijMeegeven: boolean }): { inOrde: boolean; openPunten: string[] } {
    if (!r.alcohol) return { inOrde: true, openPunten: [] };
    const openPunten = [...(r.voorAankoop ? [] : ['leeftijd niet gecontroleerd vóór de aankoop']), ...(r.bijMeegeven ? [] : ['leeftijd niet gecontroleerd bij het meegeven'])];
    return { inOrde: !openPunten.length, openPunten };
}
