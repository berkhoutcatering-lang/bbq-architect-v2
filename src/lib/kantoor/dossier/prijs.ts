/**
 * Prijs (T03): PRIJS-01 t/m 07, 51 en 52. Zuiver, geen AI-aanroep.
 *
 * Bedragen in centen. Tussendoor wordt niet afgerond, alleen bij het tonen.
 * Leeg is nooit nul. Mooie prijzen, bierkleuren en de vrachtverdeling (B9)
 * komen uit de code die er al is; hier staat alleen wat de kaarten extra vragen.
 */
import { dichtstbijMooi, hoogsteMooiTot } from '../ontvangst/prijsrekenaar';
import { kleurVan, type Kleur } from '../ontvangst/margebewaker';
import { keurMarkt, mediaan, type MarktVraag } from '../ontvangst/marktprijszoeker';
import { verdeelVracht } from './regel';
import type { Bestemming, Bewijs, Uitvoeropdracht } from './uitvoer';

export type Wacht = { wacht: string };
const halfOmhoog = (n: number) => Math.floor(n + 0.5 + 1e-9);

/* ---------- PRIJS-01 Prijsnormalisator ---------- */

export interface Eenheidsprijs { exact: number; cents: number; per: 'stuk' | 'kilo' }

/** Per stuk: delen door de factor als de prijs per eenheid is. Per kilo: factor is het gewicht in gram. */
export function normaliseer(r: { nettoCents: number | null; basis: 'stuk' | 'eenheid'; per: 'stuk' | 'kilo'; factor: number | null }): Eenheidsprijs | Wacht {
    if (r.nettoCents === null) return { wacht: 'de inkoopprijs ontbreekt' };
    if (r.basis === 'stuk') return { exact: r.nettoCents, cents: halfOmhoog(r.nettoCents), per: r.per };
    if (!r.factor || r.factor <= 0) return { wacht: r.per === 'kilo' ? 'het gewicht per eenheid is onbekend' : 'hoeveel stuks er in één eenheid zitten is onbekend' };
    const exact = r.per === 'kilo' ? (r.nettoCents * 1000) / r.factor : r.nettoCents / r.factor;
    return { exact, cents: halfOmhoog(exact), per: r.per };
}

/* ---------- PRIJS-02 Kortingsrekenaar ---------- */

export interface Kortingsuitslag { regulierCents: number; actieCents: number | null; tot: string | null; tijdelijk: boolean; vraag: string | null }

/** De reguliere prijs blijft de basis. Zonder periode telt een korting als tijdelijk, tot een mens zegt dat hij blijft. */
export function splitsKorting(r: { regulierCents: number; pct?: number | null; cents?: number | null; tot?: string | null; blijvendVolgensMens?: boolean }): Kortingsuitslag {
    const heeft = (r.pct ?? 0) > 0 || (r.cents ?? 0) > 0;
    if (!heeft) return { regulierCents: r.regulierCents, actieCents: null, tot: null, tijdelijk: false, vraag: null };
    const actie = halfOmhoog(r.regulierCents * (1 - (r.pct ?? 0) / 100) - (r.cents ?? 0));
    if (r.blijvendVolgensMens) return { regulierCents: actie, actieCents: null, tot: null, tijdelijk: false, vraag: null };
    return { regulierCents: r.regulierCents, actieCents: actie, tot: r.tot ?? null, tijdelijk: true, vraag: r.tot ? null : 'tot wanneer geldt deze korting?' };
}

/* ---------- PRIJS-52 Statiegeld ---------- */

export interface Statiegeld { cents: number | null; bonregel: { naam: 'Statiegeld'; cents: number } | null; naarKassa: boolean; openPunt: string | null }

/** Een eigen bedrag, buiten kostprijs, marge en mooie prijs. Onbekend blijft leeg: dan gaat de kaart niet naar de kassa. */
export function statiegeld(cents: number | null | undefined): Statiegeld {
    if (cents === null || cents === undefined) return { cents: null, bonregel: null, naarKassa: false, openPunt: 'statiegeld onbekend' };
    if (!Number.isInteger(cents) || cents < 0) return { cents: null, bonregel: null, naarKassa: false, openPunt: 'statiegeld klopt niet' };
    return { cents, bonregel: cents > 0 ? { naam: 'Statiegeld', cents } : null, naarKassa: true, openPunt: null };
}

/* ---------- PRIJS-03 Kostprijsrekenaar ---------- */

export interface Kostenpost { naam: string; /** null = onbekend, dus niet nul. */ cents: number | null }
export interface Kostprijs { exact: number; cents: number; opbouw: Kostenpost[]; onbekend: string[] }

/** Netto regel plus toegerekende posten, gedeeld door de stuks. Statiegeld hoort hier niet in. */
export function kostprijs(r: { regelCents: number | null; stuks: number | null; posten: Kostenpost[] }): Kostprijs | Wacht {
    if (r.regelCents === null) return { wacht: 'het regelbedrag ontbreekt' };
    if (!r.stuks || r.stuks <= 0) return { wacht: 'het aantal stuks is onbekend' };
    if (r.posten.some((p) => /statiegeld|emballage/i.test(p.naam))) throw new Error('statiegeld hoort niet in de kostprijs (PRIJS-52)');
    const opbouw: Kostenpost[] = [{ naam: 'inkoop', cents: r.regelCents }, ...r.posten];
    const exact = opbouw.reduce((s, p) => s + (p.cents ?? 0), 0) / r.stuks;
    return { exact, cents: halfOmhoog(exact), opbouw, onbekend: opbouw.filter((p) => p.cents === null).map((p) => p.naam) };
}

/** Een hele factuur: vracht naar het bedrag van de regel (B9). Onbekende vracht blijft bij elke regel zichtbaar onbekend. */
export function kostprijzenVanFactuur(regels: { nr: number; cents: number; stuks: number | null }[], vrachtCents: number | null): Map<number, Kostprijs | Wacht> {
    const deel = vrachtCents === null ? null : verdeelVracht(vrachtCents, regels.map((r) => ({ nr: r.nr, cents: r.cents })));
    return new Map(regels.map((r) => {
        const vracht = deel === null || deel.onverdeeld > 0 ? null : deel.verdeling.find((v) => v.nr === r.nr)!.cents;
        return [r.nr, kostprijs({ regelCents: r.cents, stuks: r.stuks, posten: vracht === 0 ? [] : [{ naam: 'vracht', cents: vracht }] })];
    }));
}

/* ---------- PRIJS-04 Prijsvergelijker ---------- */

export type Prijsverschil = { soort: 'eerste_inkoop' } | { soort: 'verschil'; cents: number; pct: number | null; vorigeBron: string };

export function vergelijkPrijs(nieuwCents: number, vorige: { cents: number; bron: string } | null): Prijsverschil {
    if (!vorige) return { soort: 'eerste_inkoop' };
    const cents = nieuwCents - vorige.cents;
    return { soort: 'verschil', cents, pct: vorige.cents > 0 ? Math.round((cents / vorige.cents) * 1000) / 10 : null, vorigeBron: vorige.bron };
}

/* ---------- PRIJS-05 Margerekenaar ---------- */

export interface Marge { verkoopExCents: number; margeCents: number; /** 0–1, niet afgerond. */ marge: number; pct: number; kleur: Kleur | null }

/** Brutomarge op de prijs zonder btw. Kleur alleen voor bier: andere groepen hebben hier geen vastgezette schaal. */
export function margeVan(r: { prijsInclCents: number | null; kostprijsCents: number | null; btwPct: number | null; groep: string }): Marge | null {
    if (r.prijsInclCents === null || r.kostprijsCents === null || r.btwPct === null || r.prijsInclCents <= 0) return null;
    const ex = r.prijsInclCents / (1 + r.btwPct / 100);
    const marge = (ex - r.kostprijsCents) / ex;
    return { verkoopExCents: halfOmhoog(ex), margeCents: halfOmhoog(ex - r.kostprijsCents), marge, pct: Math.round(marge * 100), kleur: r.groep === 'bier' ? kleurVan(marge) : null };
}

/* ---------- PRIJS-06 Prijsadviseur ---------- */

export const DOELMARGE_BIER = 0.4;
export const BIERGRENS_CENTS = 500;
/** Onder deze marge een waarschuwing (H4, PRIJS-06). */
export const MARGE_WAARSCHUWING = 0.33;

export interface Optie { soort: 'voorstel' | 'alternatief' | 'behouden' | 'tijdelijk'; prijsCents: number; margePct: number; tot?: string }
export interface Prijsadvies { prijsCents: number; margePct: number; rekenprijsCents: number; richtprijs: { cents: number; bron: 'online' | 'rekenprijs' }; opties: Optie[]; waarschuwingen: string[] }

/**
 * Eerst de online prijs, anders de rekenprijs; dan de dichtstbijzijnde mooie
 * prijs. Bier boven € 5: het voorstel blijft staan met een waarschuwing en een
 * alternatief onder de grens. Zonder kostprijs geen voorstel.
 */
export function adviseer(r: {
    kostprijs: { exact: number; onbekend?: string[] } | null; btwPct: number | null; groep: string; doelmarge?: number | null;
    onlineCents?: number | null; huidigeCents?: number | null; actie?: { kostprijsCents: number; tot: string } | null;
}): Prijsadvies | Wacht {
    if (!r.kostprijs || r.kostprijs.exact <= 0) return { wacht: 'geen inkoopprijs: er komt geen voorstel' };
    if (r.btwPct === null) return { wacht: 'btw-tarief onbekend' };
    const doel = r.doelmarge ?? (r.groep === 'bier' ? DOELMARGE_BIER : null);
    if (doel === null) return { wacht: `geen doelmarge vastgezet voor ${r.groep}` };
    const btw = 1 + r.btwPct / 100, kost = r.kostprijs.exact;
    const marge = (p: number, k = kost) => margeVan({ prijsInclCents: p, kostprijsCents: k, btwPct: r.btwPct, groep: r.groep })!;
    const reken = (k: number) => (k / (1 - doel)) * btw;
    const online = r.onlineCents && r.onlineCents > 0 ? r.onlineCents : null;
    const prijs = dichtstbijMooi(online ?? reken(kost));
    const m = marge(prijs);
    const opties: Optie[] = [{ soort: 'voorstel', prijsCents: prijs, margePct: m.pct }];
    const waarschuwingen: string[] = [];
    if (r.groep === 'bier' && prijs > BIERGRENS_CENTS) {
        waarschuwingen.push('boven jouw grens van € 5');
        const alt = hoogsteMooiTot(BIERGRENS_CENTS - 1);
        opties.push({ soort: 'alternatief', prijsCents: alt, margePct: marge(alt).pct });
    }
    if (m.marge < MARGE_WAARSCHUWING) waarschuwingen.push(`marge ${m.pct}%, onder 33%`);
    if (r.kostprijs.onbekend?.length) waarschuwingen.push(`onbekende kosten: ${r.kostprijs.onbekend.join(', ')}`);
    if (r.huidigeCents && r.huidigeCents !== prijs) opties.push({ soort: 'behouden', prijsCents: r.huidigeCents, margePct: marge(r.huidigeCents).pct });
    if (r.actie && r.actie.kostprijsCents > 0) {
        const p = dichtstbijMooi(reken(r.actie.kostprijsCents));
        if (p < prijs) opties.push({ soort: 'tijdelijk', prijsCents: p, margePct: marge(p, r.actie.kostprijsCents).pct, tot: r.actie.tot });
    }
    return { prijsCents: prijs, margePct: m.pct, rekenprijsCents: halfOmhoog(reken(kost)), richtprijs: { cents: halfOmhoog(online ?? reken(kost)), bron: online ? 'online' : 'rekenprijs' }, opties, waarschuwingen };
}

/* ---------- PRIJS-07 Prijsbeheerder ---------- */

export type Kanaal = 'toonbank' | 'webshop' | 'event';
export interface Prijsversie { versie: number; prijsCents: number; kanalen: Kanaal[]; vanaf: string; tot: string | null; besluitId: string }

/** Het prijsboek van één product. Een oude prijs krijgt een einddatum en blijft in de historie. */
export class Prijsboek implements Bestemming<{ prijsCents: number; kanalen: Kanaal[]; vanaf: string }, Prijsversie | null> {
    private bewijzen = new Map<string, Bewijs<Prijsversie | null>>();
    versies: Prijsversie[] = [];
    /** De teller waar de tablet naar kijkt. */
    catalogusversie = 0;
    /** Alleen voor tests: het antwoord valt weg nadat de wijziging wél of niet is gedaan. */
    storing: 'geen' | 'na_schrijven' | 'voor_schrijven' = 'geen';

    zoek(s: string) { return this.bewijzen.get(s) ?? null; }
    lees() { return this.versies.find((v) => v.tot === null) ?? null; }
    get historie() { return this.versies.filter((v) => v.tot !== null); }
    schrijf(o: Uitvoeropdracht<{ prijsCents: number; kanalen: Kanaal[]; vanaf: string }>, besluitId: string) {
        if (this.storing === 'voor_schrijven') return null;
        const voor = this.lees();
        this.versies = this.versies.map((v) => (v.tot === null ? { ...v, tot: o.wijziging.vanaf } : v));
        const na: Prijsversie = { versie: this.versies.length + 1, ...o.wijziging, tot: null, besluitId };
        this.versies.push(na);
        this.catalogusversie += 1;
        const bewijs = { sleutel: o.sleutel, besluitId, versie: o.versie, voor, na };
        this.bewijzen.set(o.sleutel, bewijs);
        return this.storing === 'na_schrijven' ? null : bewijs;
    }
}

/* ---------- PRIJS-51 Marktprijszoeker: alleen de keuring ---------- */

export type Marktuitslag = { soort: 'geen_verzoek' } | { soort: 'akkoord_nodig'; reden: string } | { soort: 'niet_gevonden'; weg: string[] }
    | { soort: 'gevonden'; prijzen: { winkel: string; url: string; cents: number; datum: string }[]; mediaanCents: number | null };

/** Alleen op verzoek, hooguit drie winkels, elk met link en datum. Een pagina die de zoeker niet echt opende telt niet. */
export function keurMarktprijzen(o: { verzoekVanMathijs: boolean; betaald: boolean; akkoordKosten: boolean; vraag: MarktVraag; ruw: unknown; gezien: string[]; datum: string }): Marktuitslag {
    if (!o.verzoekVanMathijs) return { soort: 'geen_verzoek' };
    if (o.betaald && !o.akkoordKosten) return { soort: 'akkoord_nodig', reden: 'deze opvraag kost geld' };
    const u = o.gezien.length ? keurMarkt(o.ruw, o.vraag, o.gezien) : { prijzen: [], weg: [{ url: '', reden: 'geen enkele pagina geopend' }] };
    if (!u.prijzen.length) return { soort: 'niet_gevonden', weg: u.weg.map((w) => w.reden) };
    const prijzen = u.prijzen.slice(0, 3).map((p) => ({ winkel: p.winkel, url: p.url, cents: p.prijsInclCents, datum: o.datum }));
    return { soort: 'gevonden', prijzen, mediaanCents: prijzen.length >= 2 ? mediaan(prijzen.map((p) => p.cents)) : null };
}
