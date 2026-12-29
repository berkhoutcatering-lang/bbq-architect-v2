/**
 * De keuring van een bier: klopt alles, dan mag het kantoor het zelf op de site zetten (akkoord Mathijs 29-12-2026).
 * Zuiver: geen netwerk, geen AI. Elke controle zegt goed of fout, waarom, en wat hij tegenhoudt:
 *  - kassa: zo mag het niet verkocht worden (Mathijs krijgt het op zijn lijst; het kantoor haalt nooit zelf iets van de kassa);
 *  - site:  het blijft een concept;
 *  - niets: alleen een melding.
 * Weet de code iets niet, dan is de controle fout. Nooit gokken.
 */
import { fotoOpslagSchema, proefkaartSchema, soortVanType, KENMERKEN, INGREDIENTEN_VERPLICHT_TOT, ONLINE_ALCOHOL_TOT } from '@/lib/winkel/productsoorten';
import { ALCOHOLVRIJ_TOT } from '@/lib/winkel/kassaCatalogus';
import { sleutel } from '../drankketen';
import { margeVan } from '../ontvangst/prijsrekenaar';
import { tekstFouten } from '../paspoort/agents';
import { marktprijs } from './markt';

export type HoudtTegen = 'kassa' | 'site' | 'niets';
export interface Controle { controle: string; goed: boolean; houdt_tegen: HoudtTegen; reden: string }

export interface Keurproduct {
    id: string; naam: string; type: string; slug: string | null; kenmerken: Record<string, unknown> | null;
    alcohol: boolean; alcohol_pct: number | string | null; allergenen: string[] | null; ingredienten: string[] | null;
    lekker_bij: string | null; foto: unknown; btw_pct: number | string | null; statiegeld_cents: number | null;
    inkoop_excl_cents: number | null; winkelprijs_incl_cents: number | null; actief: boolean;
}
export interface Keurartikel { id: string; slug: string; prijs_cents: number | null; btw_pct: number | string | null; alcohol: boolean; actief: boolean; kanalen: string[] | null }
export interface Keurinvoer {
    product: Keurproduct;
    /** Het kassa-artikel met precies dit product. */
    artikel: Keurartikel | null;
    /** De andere bieren van de winkel, om dubbele te vinden. */
    anderen: { id: string; naam: string; actief: boolean }[];
    etiket: { stand: string; variant: string; inhoud_cl: number | string } | null;
    /** Wat andere winkels vragen, in centen. Mister Hop vooraan als hij erbij zit. */
    markt: { winkel: string; prijs_cents: number }[];
}

const getal = (x: number | string | null | undefined): number | null => (x === null || x === undefined || x === '' || !Number.isFinite(Number(x)) ? null : Number(x));
const euro = (c: number) => `€ ${(c / 100).toFixed(2).replace('.', ',')}`;

/** Maten die in Europa verkocht worden. 35,5 en 47,3 cl zijn Amerikaanse blikken. */
const US_MATEN = [35.5, 47.3, 56.8];
export const isUsMaat = (cl: number) => US_MATEN.some((m) => Math.abs(m - cl) < 0.35);

/** Statiegeld in Nederland: € 0,15 op elk drankblik tot 3 liter. Op een bierfles zit het nu niet vast. */
export const statiegeldHoort = (soort: string | null): number | null => (soort === 'blik' ? 15 : null);

export function keur(i: Keurinvoer): Controle[] {
    const { product: p, artikel: a } = i;
    const uit: Controle[] = [];
    const zet = (controle: string, houdt_tegen: HoudtTegen, fout: string | null | false) => { uit.push({ controle, goed: !fout, houdt_tegen, reden: fout || '' }); };
    const pct = getal(p.alcohol_pct), btw = getal(p.btw_pct);
    const k = (p.kenmerken ?? {}) as { verpakking?: { soort?: string; cl?: number } | null; proefkaart?: unknown };
    const verpakking = k.verpakking ?? null, cl = getal(verpakking?.cl);

    /* ── Wat de kassa nodig heeft ── */
    zet('soort', 'site', soortVanType(p.type) === 'bier' ? null : 'dit is geen bier');
    zet('kassa', 'kassa', !a ? 'staat nog niet op de kassa' : !a.actief ? 'staat uit op de kassa' : !(a.kanalen ?? []).includes('toonbank') ? 'staat niet bij de Toonbank' : null);
    zet('prijs', 'kassa', !p.winkelprijs_incl_cents ? 'nog geen prijs' : a && a.prijs_cents !== p.winkelprijs_incl_cents ? `de kassa rekent ${a.prijs_cents ? euro(a.prijs_cents) : 'niets'}, bij het product staat ${euro(p.winkelprijs_incl_cents)}` : null);
    zet('alcohol', 'kassa', pct === null ? 'het alcoholpercentage is niet bekend' : pct >= ONLINE_ALCOHOL_TOT ? `${String(pct).replace('.', ',')}% is te sterk voor de winkel` : null);
    const drank = pct !== null && pct > ALCOHOLVRIJ_TOT;
    zet('leeftijd', 'kassa', pct === null ? 'zonder percentage weten we niet of 18+ nodig is'
        : p.alcohol !== drank || (a && a.alcohol !== drank) ? (drank ? 'de kassa vraagt niet om de leeftijd' : 'dit is alcoholvrij, maar de kassa vraagt om 18+') : null);
    const btwHoort = drank ? 21 : 9;
    zet('btw', 'kassa', pct === null ? 'zonder percentage weten we de btw niet' : btw !== btwHoort || (a && getal(a.btw_pct) !== btwHoort) ? `de btw hoort ${btwHoort}% te zijn` : null);
    const stat = statiegeldHoort(verpakking?.soort ?? null);
    zet('statiegeld', 'kassa', p.statiegeld_cents === null ? 'we weten niet of er statiegeld op zit' : stat !== null && p.statiegeld_cents !== stat ? `op een blik hoort ${euro(stat)} statiegeld` : null);

    /* ── Geld ── */
    const m = p.inkoop_excl_cents !== null && p.winkelprijs_incl_cents && btw !== null ? margeVan(p.inkoop_excl_cents, p.winkelprijs_incl_cents, btw) : null;
    zet('verlies', 'site', m !== null && m <= 0 ? 'de prijs ligt onder de inkoop' : null);
    const markt = marktprijs(i.markt);
    zet('marktprijs', 'niets', markt !== null && p.winkelprijs_incl_cents && Math.abs(markt - p.winkelprijs_incl_cents) > 100 ? `andere winkels vragen ongeveer ${euro(markt)}, wij ${euro(p.winkelprijs_incl_cents)}` : null);
    zet('duur', 'niets', p.winkelprijs_incl_cents && p.winkelprijs_incl_cents > (cl !== null && cl >= 44 ? 650 : 500) ? `${euro(p.winkelprijs_incl_cents)} is meer dan je zelf afsprak` : null);

    /* ── Is het wel het goede bier ── */
    const mijn = sleutel(p.naam), dubbel = i.anderen.filter((x) => x.id !== p.id && x.actief && sleutel(x.naam) === mijn);
    zet('dubbel', 'site', dubbel.length ? 'dit bier staat er twee keer in' : null);
    zet('verpakking', 'site', !verpakking?.soort || cl === null ? 'fles of blik, of de inhoud, is niet bekend' : isUsMaat(cl) ? `${String(cl).replace('.', ',')} cl is een Amerikaanse maat` : null);
    const etiketCl = getal(i.etiket?.inhoud_cl);
    zet('variant', 'site', !i.etiket ? null : i.etiket.variant === 'US' ? 'het etiket op de foto is van de Amerikaanse versie' : etiketCl !== null && cl !== null && Math.abs(etiketCl - cl) > 0.6 ? `de foto is van ${String(etiketCl).replace('.', ',')} cl` : null);

    /* ── Wat de site nodig heeft ── */
    zet('adres', 'site', !p.slug ? 'nog geen adres op de site' : a && a.slug !== p.slug ? 'het adres is anders dan op de kassa' : null);
    zet('gegevens', 'site', KENMERKEN.bier.safeParse(p.kenmerken).success ? null : 'brouwerij, stijl of verpakking mist');
    zet('foto', 'site', !fotoOpslagSchema.safeParse(p.foto).success ? 'nog geen foto' : i.etiket && i.etiket.stand !== 'goedgekeurd' ? 'de foto is niet goedgekeurd' : null);
    const kaart = proefkaartSchema.safeParse(k.proefkaart);
    zet('proefkaart', 'site', kaart.success ? null : 'smaakpalet of tekst mist');
    const fouten = kaart.success ? tekstFouten([kaart.data.smaak, kaart.data.brouwerij, kaart.data.oorsprong, p.lekker_bij ?? ''].join(' ')) : [];
    zet('tekst', 'site', fouten.length ? `woorden die niet op de site mogen: ${fouten.join(', ')}` : null);
    zet('allergenen', 'site', p.allergenen?.length ? null : 'de allergenen missen: maak een foto van de achterkant');
    zet('ingredienten', 'site', pct !== null && pct <= INGREDIENTEN_VERPLICHT_TOT && !p.ingredienten?.length ? 'bij alcoholvrij horen ook de ingrediënten van het etiket' : null);
    return uit;
}

export const magOpSite = (c: Controle[]): boolean => c.every((x) => x.goed || x.houdt_tegen === 'niets');
export const magOpKassa = (c: Controle[]): boolean => c.every((x) => x.goed || x.houdt_tegen !== 'kassa');

/** Eén regel voor de ochtendlijst: wat er per bier mist. null = niets te doen. */
export function watWacht(bieren: { naam: string; controles: Controle[] }[]): { vraag: string; regels: { naam: string; mist: string[] }[] } | null {
    const regels = bieren.map((b) => ({ naam: b.naam, mist: b.controles.filter((c) => !c.goed && c.houdt_tegen !== 'niets').map((c) => c.reden) })).filter((r) => r.mist.length);
    if (!regels.length) return null;
    const alleen = regels.every((r) => r.mist.every((m) => /allergenen|ingrediënten/.test(m)));
    const namen = regels.slice(0, 3).map((r) => r.naam).join(', ') + (regels.length > 3 ? ` en nog ${regels.length - 3}` : '');
    return { vraag: `${regels.length === 1 ? '1 bier staat' : `${regels.length} bieren staan`} nog niet op de site${alleen ? '. Alleen de foto van de achterkant mist' : ''}: ${namen}.`, regels };
}
