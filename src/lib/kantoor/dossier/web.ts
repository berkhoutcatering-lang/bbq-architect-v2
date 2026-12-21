/**
 * Site (T07): WEB-01, 02, 04, 05 en 06. Zuiver.
 *
 * Bestellen, reserveren en betalen blijven hier buiten. WEB-05 zet alleen het
 * kanaal webshop aan voor één artikelversie, na akkoord, en draait hier op een
 * bestemming in het geheugen.
 */
import { tekstFouten } from '../paspoort/agents';
import { aantalWoorden, getalVormen, leesJson, maakOpdracht, type AiOpdracht } from './aitaak';
import { SMAAKWOORDEN, type Feitenkaart, type Feitveld } from './bier';
import { heelWoord } from './plek';
import type { Prijsversie } from './prijs';
import type { Bestemming, Bewijs, Uitvoeropdracht } from './uitvoer';

/* ---------- WEB-01 Webredacteur ---------- */

export const MAX_WOORDEN = 60;
export interface Webfeiten { naam: string; feiten: Feitenkaart; smaak: string | null; eetadvies: string | null }

const regels = (f: Webfeiten) => [`naam: ${f.naam}`, ...Object.entries(f.feiten).filter(([, v]) => v.waarde !== null).map(([k, v]) => `${k}: ${v.waarde}`), ...(f.smaak ? [`smaak: ${f.smaak}`] : []), ...(f.eetadvies ? [`eetadvies: ${f.eetadvies}`] : [])];

/** Lege velden gaan niet mee: dan kan de AI er ook niets over schrijven. */
export const opdrachtWebtekst = (f: Webfeiten): AiOpdracht => maakOpdracht({
    doel: `schrijf een winkeltekst van hooguit ${MAX_WOORDEN} woorden`, bronnen: [{ id: 'feiten', soort: 'bevestigde feiten en eetadvies', tekst: regels(f).join('\n') }], velden: ['tekst'],
    vorm: '{"tekst": string | null}', extra: ['Geen claims over gezondheid, geen scores.', 'Noem geen prijs en geen voorraad.'],
});

const GEZOND = /\b(gezond\w*|vitamin\w*|goed voor (je|uw|de)|caloriearm|weinig calorie\w*|geneeskrachtig|verantwoord)\b/i;
const HANDEL = /€|\beuro\b|\bprijs\b|\bkost\b|\bvoorraad\b|\bop is op\b|\bnog \d+ (stuks|flessen|blikken)\b|\baanbieding\b|\bkorting\b/i;
const SCORE = /untappd|ratebeer|beeradvocate|medaille|award|sterren|\brating\b/i;
/** Woorden die verraden dat een veld genoemd wordt. */
const VERRAADT: Partial<Record<Feitveld, RegExp>> = {
    alcohol_pct: /%|\balcohol\w*|\bvol\.?\b/i, inhoud_cl: /\b(cl|ml|centiliter)\b/i, herkomst: /\b(belgisch\w*|nederlands\w*|duits\w*|drents\w*|engels\w*|amerikaans\w*|uit (België|Nederland|Duitsland|Drenthe|Schoonoord))\b/i,
    stijl: /\b(blond|tripel|dubbel|quadrupel|ipa|neipa|stout|porter|saison|pils\w*|witbier|weizen|lager|bock|sour)\b/i,
};

export function keurWebtekst(f: Webfeiten, antwoord: string): { status: 'concept'; tekst: string; woorden: number } | { tekst: null; redenen: string[] } {
    const t = leesJson(antwoord)?.tekst;
    const tekst = typeof t === 'string' ? t.trim().replace(/\s+/g, ' ') : '';
    if (!tekst) return { tekst: null, redenen: ['geen tekst gekregen'] };
    const bron = regels(f).join(' '), redenen: string[] = [], woorden = aantalWoorden(tekst);
    if (woorden > MAX_WOORDEN) redenen.push(`${woorden} woorden, hooguit ${MAX_WOORDEN}`);
    if (GEZOND.test(tekst)) redenen.push('claim over gezondheid');
    if (SCORE.test(tekst)) redenen.push('noemt een score');
    if (HANDEL.test(tekst)) redenen.push('noemt prijs of voorraad');
    const fout = tekstFouten(tekst);
    if (fout.length) redenen.push(`woorden die niet mogen: ${fout.join(', ')}`);
    const zonderNaam = tekst.replace(new RegExp(f.naam.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' ');
    for (const [veld, woord] of Object.entries(VERRAADT) as [Feitveld, RegExp][]) if (f.feiten[veld].waarde === null && woord.test(zonderNaam)) redenen.push(`noemt ${veld}, maar dat veld is leeg`);
    const bekend = new Set([...bron.matchAll(/\d+(?:[.,]\d+)?/g)].flatMap((m) => getalVormen(Number(m[0].replace(',', '.')))));
    for (const m of tekst.matchAll(/\d+(?:[.,]\d+)?/g)) if (!bekend.has(m[0])) redenen.push(`het getal ${m[0]} staat niet in de feiten`);
    for (const w of SMAAKWOORDEN) if ((heelWoord(tekst, w, false) || heelWoord(tekst, `${w}e`, false)) && !(heelWoord(bron, w, false) || heelWoord(bron, `${w}e`, false))) redenen.push(`"${w}" staat niet in de feiten`);
    return redenen.length ? { tekst: null, redenen } : { status: 'concept', tekst, woorden };
}

/* ---------- WEB-02 Beeldplaatser ---------- */

export interface Fotoversie { beeldId: string; versie: number; goedgekeurd: boolean; formaten: { web: string | null } }
export interface Paginabeeld { beeld: { beeldId: string; versie: number; pad: string } | null; openPunt: string | null }

export function plaatsBeeld(foto: Fotoversie | null): Paginabeeld {
    if (!foto || !foto.goedgekeurd) return { beeld: null, openPunt: 'foto ontbreekt' };
    if (!foto.formaten.web) return { beeld: null, openPunt: 'webformaat ontbreekt' };
    return { beeld: { beeldId: foto.beeldId, versie: foto.versie, pad: foto.formaten.web }, openPunt: null };
}

/* ---------- WEB-04 Publicatiecontroleur ---------- */

export interface Webpagina { artikelId: string; artikelversie: number; naam: string | null; prijs: Prijsversie | null; btwPct: number | null; beeld: Paginabeeld; tekst: string | null; groep: string | null; alcohol: boolean | null }
export type Publicatie = { soort: 'voorstel'; artikelId: string; artikelversie: number; prijsversie: number; beeldId: string } | { soort: 'open_punten'; punten: string[] };

/** Zeven verplichte velden, en de prijsversie moet de geldige zijn: akkoord, ingegaan, niet afgelopen en voor de webshop. */
export function controleerPublicatie(p: Webpagina, geldig: Prijsversie | null, vandaag: string): Publicatie {
    const punten: string[] = [];
    if (!p.naam?.trim()) punten.push('naam ontbreekt');
    if (!p.prijs) punten.push('prijs ontbreekt');
    else if (!geldig || p.prijs.versie !== geldig.versie || geldig.tot !== null || geldig.vanaf > vandaag) punten.push(`prijsversie ${p.prijs.versie} is niet de geldige`);
    else if (!geldig.kanalen.includes('webshop')) punten.push('deze prijs geldt niet voor de webshop');
    if (p.btwPct === null) punten.push('btw ontbreekt');
    if (p.beeld.openPunt) punten.push(p.beeld.openPunt);
    if (!p.tekst?.trim()) punten.push('tekst ontbreekt');
    if (!p.groep?.trim()) punten.push('groep ontbreekt');
    if (p.alcohol === null) punten.push('alcohol ja of nee ontbreekt');
    return punten.length ? { soort: 'open_punten', punten } : { soort: 'voorstel', artikelId: p.artikelId, artikelversie: p.artikelversie, prijsversie: p.prijs!.versie, beeldId: p.beeld.beeld!.beeldId };
}

/* ---------- WEB-05 Webbeheerder ---------- */

export type Sitestand = Record<string, { artikelversie: number; prijsversie: number; beeldId: string }>;

/** Een site in het geheugen, voor de tests en de proef. */
export class Proefsite implements Bestemming<Extract<Publicatie, { soort: 'voorstel' }>, Sitestand> {
    stand: Sitestand = {};
    private bewijzen = new Map<string, Bewijs<Sitestand>>();
    zoek(s: string) { return this.bewijzen.get(s) ?? null; }
    lees() { return this.stand; }
    schrijf(o: Uitvoeropdracht<Extract<Publicatie, { soort: 'voorstel' }>>, besluitId: string) {
        const voor = this.stand, w = o.wijziging;
        this.stand = { ...voor, [w.artikelId]: { artikelversie: w.artikelversie, prijsversie: w.prijsversie, beeldId: w.beeldId } };
        const b = { sleutel: o.sleutel, besluitId, versie: o.versie, voor, na: this.stand };
        this.bewijzen.set(o.sleutel, b);
        return b;
    }
}

/* ---------- WEB-06 Etalagecontroleur ---------- */

export interface Getoond { prijsCents: number | null; beeldId: string | null; bestelbaar: boolean | null }

/** De pagina zoals een klant hem ziet, tegenover de goedgekeurde kaart. Wat niet te lezen is, is een verschil. */
export function vergelijkSite(getoond: Getoond | null, kaart: { prijsCents: number; beeldId: string; bestelbaar: boolean }): { inOrde: boolean; verschillen: string[] } {
    if (!getoond) return { inOrde: false, verschillen: ['de pagina is niet te lezen'] };
    const verschillen = (['prijsCents', 'beeldId', 'bestelbaar'] as const).filter((v) => getoond[v] !== kaart[v]).map((v) => `${{ prijsCents: 'prijs', beeldId: 'foto', bestelbaar: 'bestelbaar' }[v]}: site ${getoond[v] ?? 'leeg'}, goedgekeurd ${kaart[v]}`);
    return { inOrde: !verschillen.length, verschillen };
}
