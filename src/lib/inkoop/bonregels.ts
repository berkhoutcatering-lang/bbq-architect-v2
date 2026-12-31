/**
 * Van bonregel naar inkoopprijs per product. Alleen rekenen en vergelijken: geen AI, geen database.
 *
 * Een prijs is altijd een voorstel. Wat niet zeker te lezen is (met of zonder btw, hoeveel er in een doos zit,
 * liters of flessen) blijft leeg, met de reden erbij.
 */
import { leesRegel } from '@/lib/kantoor/drankketen';

export interface BonRegel { naam: string; unit: string | null; prijs: number | null; aantal: number | null; totaal: number | null; btw_pct: number | null }
export interface Bon { id: number; winkel: string | null; leverancier_id: number | null; datum: string | null; netto: number | null; totaal: number | null; regels: BonRegel[] }
export interface InkoopProduct {
    id: string; naam: string; type: string; eenheid: string; prijs_per: number;
    winkelprijs_incl_cents: number | null; inkoop_excl_cents: number | null; btw_pct: number | null; leverancier_id: number | null;
}

const euro = (c: number) => `€ ${(c / 100).toFixed(2).replace('.', ',')}`;

/* ── Met of zonder btw ── */

const bijna = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.05, Math.abs(b) * 0.01);

/** Staan de prijzen op deze regel zonder ('excl') of met btw ('incl')? Null = niet te zien. */
export function btwBasis(bon: Pick<Bon, 'netto' | 'totaal' | 'regels'>, r: BonRegel): 'excl' | 'incl' | null {
    if (r.prijs === null || r.aantal === null || !r.btw_pct) return null;
    const btw = 1 + r.btw_pct / 100;
    const regel = r.prijs * r.aantal;
    /* De regel zegt het zelf: prijs keer aantal plus btw is het regeltotaal. */
    if (r.totaal !== null && !bijna(regel, r.totaal) && bijna(regel * btw, r.totaal)) return 'excl';
    const { netto, totaal } = bon;
    if (netto === null || totaal === null || bijna(netto, totaal)) return null;
    const som = (f: (x: BonRegel) => number | null) => bon.regels.reduce<number | null>((s, x) => { const v = f(x); return s === null || v === null ? null : s + v; }, 0);
    const sommen = [som((x) => (x.prijs === null || x.aantal === null ? null : x.prijs * x.aantal))];
    /* Sommige regels hebben korting. Het regeltotaal telt dan, maar alleen als deze regel daar zelf mee klopt. */
    if (r.totaal !== null && bijna(regel, r.totaal)) sommen.push(som((x) => x.totaal));
    for (const s of sommen) {
        if (s === null) continue;
        if (bijna(s, netto)) return 'excl';
        if (bijna(s, totaal)) return 'incl';
    }
    return null;
}

/* ── Prijs per stuk of per kilo ── */

export type Prijs = { cents: number; per: 'stuk' | 'kg'; /** Gewicht van één stuk, als dat in de naam staat. */ gramPerStuk: number | null; stuksPerDoos: number }
    /** doos: er staat "12 x 44cl", maar niet of de prijs bij de doos of bij één blik hoort. Je verkoopprijs beslist (naarProduct). */
    | { reden: string; doos?: { cents: number; stuks: number } };

const KILO = /^(kg|kilo)$/i;
const ANDERE_MAAT = /^(l|liter|ltr|cl|ml|g|gr|gram|uur|m2|m)$/i;

/** Het gewicht in de naam: "400 gram", "1KG", "15 × 500 g". Twee verschillende gewichten: null. */
export function gramUit(naam: string): number | null {
    const gevonden = new Set([...naam.matchAll(/(\d+(?:[.,]\d+)?)\s*(kg|kilo|gram|gr|g)(?![a-z])/gi)].map((m) => Math.round(Number(m[1].replace(',', '.')) * (/^k/i.test(m[2]) ? 1000 : 1))));
    return gevonden.size === 1 ? [...gevonden][0] : null;
}

/** De inkoopprijs zonder btw, in centen en nog niet afgerond. */
export function prijsVan(bon: Pick<Bon, 'netto' | 'totaal' | 'regels'>, r: BonRegel): Prijs {
    if (r.prijs === null || r.prijs <= 0) return { reden: 'er staat geen prijs op de bon' };
    if (r.aantal === null || r.aantal <= 0) return { reden: 'er staat geen aantal op de bon' };
    const basis = btwBasis(bon, r);
    if (!basis) return { reden: 'niet te zien of de prijs met of zonder btw is' };
    const excl = (basis === 'excl' ? r.prijs : r.prijs / (1 + r.btw_pct! / 100)) * 100;
    const unit = (r.unit ?? '').trim();
    if (KILO.test(unit)) return { cents: excl, per: 'kg', gramPerStuk: null, stuksPerDoos: 1 };
    if (ANDERE_MAAT.test(unit)) return { reden: `de bon rekent in "${unit}", niet per stuk of kilo` };
    const d = leesRegel({ naam: r.naam, unit: r.unit, prijs: r.prijs, aantal: r.aantal, totaal: r.totaal, btw_pct: r.btw_pct });
    if (d.soort !== 'drank') return { reden: 'dit is geen product maar statiegeld, een correctie of een fust' };
    const per = /\bper\s+(\d{1,3})\s*(?:st|stuks)\b/i.exec(r.naam);
    if (per && Number(per[1]) > 1) return { cents: excl / Number(per[1]), per: 'stuk', gramPerStuk: gramUit(r.naam), stuksPerDoos: Number(per[1]) };
    if (d.stuksPerDoos === null) {
        const maal = /(?<![\d.,])(\d{1,2})\s*[x×]\s*\d+(?:[.,]\d+)?\s*(?:cl|ml)\b/i.exec(r.naam);
        return { reden: 'niet te zien hoeveel stuks er in de doos zitten', ...(maal && Number(maal[1]) > 1 ? { doos: { cents: excl, stuks: Number(maal[1]) } } : {}) };
    }
    if (d.stuksPerDoos === 1 && !Number.isInteger(r.aantal)) return { reden: 'het aantal lijkt een gewicht, maar de bon zegt stuks' };
    return { cents: excl / d.stuksPerDoos, per: 'stuk', gramPerStuk: gramUit(r.naam), stuksPerDoos: d.stuksPerDoos };
}

/** Omrekenen naar hoe het product geprijsd is: per stuk, of per 100 of 1000 gram. */
export function naarProduct(p: Prijs, product: Pick<InkoopProduct, 'eenheid' | 'prijs_per' | 'winkelprijs_incl_cents' | 'btw_pct'>): { cents: number; hoe: string } | { reden: string } {
    if ('reden' in p) {
        const netto = product.winkelprijs_incl_cents && product.btw_pct !== null ? product.winkelprijs_incl_cents / (1 + product.btw_pct / 100) : null;
        /* Eén blik kost nooit meer dan waar je het voor verkoopt. Dan is de prijs dus van de hele doos. */
        if (p.doos && product.eenheid === 'stuk' && product.prijs_per === 1 && netto && p.doos.cents > netto * 1.5 && p.doos.cents / p.doos.stuks < netto) {
            return { cents: Math.round(p.doos.cents / p.doos.stuks), hoe: `${euro(p.doos.cents)} voor ${p.doos.stuks} stuks` };
        }
        return { reden: p.reden };
    }
    if (product.eenheid === 'gram') {
        if (p.per === 'kg') return { cents: Math.round((p.cents * product.prijs_per) / 1000), hoe: `${euro(p.cents)} per kilo` };
        return p.gramPerStuk ? { cents: Math.round((p.cents * product.prijs_per) / p.gramPerStuk), hoe: `${euro(p.cents)} voor ${p.gramPerStuk} gram` } : { reden: 'de bon rekent per stuk en jij verkoopt per gewicht' };
    }
    if (p.per === 'kg') return { reden: 'de bon rekent per kilo en jij verkoopt per stuk' };
    return { cents: Math.round(p.cents * product.prijs_per), hoe: p.stuksPerDoos > 1 ? `${euro(p.cents * p.stuksPerDoos)} voor ${p.stuksPerDoos} stuks` : `${euro(p.cents)} per stuk` };
}

/* ── Naam vergelijken ── */

const kaal = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** Woorden die niets over het product zelf zeggen. */
const RUIS = new Set(['doos', 'krat', 'tray', 'fles', 'blik', 'stuk', 'van', 'vers', 'bevroren', 'brewing', 'brouwerij', 'co', 'bv', 'vof', 'per', 'met', 'en', 'de', 'het', 'the', 'x', 'st', 'ltr', 'liter']);
const stam = (w: string) => (w.length >= 6 ? w.replace(/(en|s)$/, '') : w.length === 5 ? w.replace(/s$/, '') : w);

function losse(naam: string): string[] {
    const t = kaal(naam)
        .replace(/\([^)]*\d+(?:[.,]\d+)?\s*%[^)]*\)/g, ' ')
        .replace(/\bsku:?\s*\S+/g, ' ')
        .replace(/\d+\s*[x×]\s*(?=\d)/g, ' ')
        .replace(/\d+(?:[.,]\d+)?\s*(?:%|cl|ml|kg|kilo|gram|gr|g|ltr|lt|l|liter|cm|mm|st|stuks)(?![a-z])/g, ' ')
        .replace(/\b(?:19|20)\d\d\b/g, ' ')
        .replace(/['’`]/g, '')
        .replace(/[^a-z0-9]+/g, ' ');
    return t.split(' ').filter((w) => w && !RUIS.has(w) && !RUIS.has(stam(w)));
}
/** De woorden van een naam, zonder verpakking, gewicht, percentage en jaartal. */
export const woorden = (naam: string): string[] => [...new Set(losse(naam).map(stam))];
const plak = (w: string[]) => [...w].sort().join('');
/** Voor "Houthakkers Steaks" en "Houthakkerssteak": dezelfde letters achter elkaar. */
const aaneen = (naam: string, zonder: Set<string>) => losse(naam).filter((w) => !zonder.has(stam(w))).join('').replace(/(en|s)$/, '').replace(/s/g, '');

export type Zekerheid = 'zeker' | 'waarschijnlijk';
export interface Treffer { product: InkoopProduct; zekerheid: Zekerheid }

/** Inhoud in cl of gewicht in gram, om "140 g" en "200 g" uit elkaar te houden. */
function maat(naam: string): string | null {
    const g = gramUit(naam);
    if (g) return `${g} g`;
    const m = /(\d+(?:[.,]\d+)?)\s*(cl|ml)\b/i.exec(naam);
    return m ? `${Number(m[1].replace(',', '.')) * (/ml/i.test(m[2]) ? 0.1 : 1)} cl` : null;
}

/** Zoekt het winkelproduct bij een regel. Twee even goede kandidaten: niets, dan kies jij. */
export function zoekTreffer(regel: string, leverancier: string | null, leverancierId: number | null, producten: InkoopProduct[], btwPct: number | null = null): Treffer | null {
    const context = new Set(woorden(leverancier ?? ''));
    const bon = woorden(regel).filter((w) => !context.has(w));
    if (!bon.length) return null;
    const bonSet = new Set(bon), bonPlak = plak(bon), bonAaneen = aaneen(regel, context), bonMaat = maat(regel);
    const gelijk: InkoopProduct[] = [], lijkt: { p: InkoopProduct; score: number }[] = [];
    for (const p of producten) {
        if (btwPct && p.btw_pct !== null && p.btw_pct !== btwPct) continue;
        const pm = maat(p.naam);
        if (bonMaat && pm && bonMaat !== pm) continue;
        const pw = woorden(p.naam).filter((w) => !context.has(w));
        if (!pw.length) continue;
        if (plak(pw) === bonPlak || (bonAaneen.length >= 6 && aaneen(p.naam, context) === bonAaneen)) { gelijk.push(p); continue; }
        const samen = pw.filter((w) => bonSet.has(w)).length;
        const alles = samen === pw.length;
        const score = samen / (pw.length + bon.length - samen);
        if ((alles && samen >= 2) || (samen >= 2 && score >= 0.6)) lijkt.push({ p, score: score + (alles ? 0.3 : 0) });
    }
    const kies = (rij: InkoopProduct[]) => {
        if (rij.length === 1) return rij[0];
        const eigen = leverancierId === null ? [] : rij.filter((p) => p.leverancier_id === leverancierId);
        return eigen.length === 1 ? eigen[0] : null;
    };
    if (gelijk.length) { const p = kies(gelijk); return p && { product: p, zekerheid: 'zeker' }; }
    if (!lijkt.length) return null;
    const top = Math.max(...lijkt.map((x) => x.score));
    const p = kies(lijkt.filter((x) => x.score >= top - 0.05).map((x) => x.p));
    return p && { product: p, zekerheid: 'waarschijnlijk' };
}

/* ── Artikelen: dezelfde regel over alle bonnen heen ── */

/** Dezelfde leverancier heet op bonnen soms net anders: het nummer telt, anders de naam. */
export const leverancierSleutel = (id: number | null, naam: string | null) => (id !== null ? `nr:${id}` : `naam:${kaal(naam ?? '').replace(/[^a-z0-9]+/g, ' ').trim() || 'onbekend'}`);
export const regelSleutel = (naam: string) => kaal(naam).replace(/[^a-z0-9]+/g, ' ').trim();

export interface Inkoopmoment { bonId: number; datum: string; prijs: Prijs; bonprijs: number | null; unit: string | null }
export interface Artikel { sleutel: string; leverancierSleutel: string; regelSleutel: string; leverancier: string | null; leverancierId: number | null; naam: string; btwPct: number | null; /** Nieuwste eerst. */ momenten: Inkoopmoment[] }

export function artikelenUit(bonnen: Bon[], leveranciers: Map<number, string>): Artikel[] {
    const uit = new Map<string, Artikel>();
    for (const b of [...bonnen].filter((x) => x.datum).sort((a, z) => z.datum!.localeCompare(a.datum!) || z.id - a.id)) {
        const naam = (b.leverancier_id !== null ? leveranciers.get(b.leverancier_id) : null) ?? b.winkel;
        for (const r of b.regels) {
            const rs = regelSleutel(r.naam ?? '');
            if (!rs || /statiegeld|emballage|verzend|korting/.test(rs)) continue;
            const ls = leverancierSleutel(b.leverancier_id, b.winkel), sleutel = `${ls}|${rs}`;
            const a = uit.get(sleutel) ?? { sleutel, leverancierSleutel: ls, regelSleutel: rs, leverancier: naam, leverancierId: b.leverancier_id, naam: r.naam.trim(), btwPct: r.btw_pct, momenten: [] };
            a.momenten.push({ bonId: b.id, datum: b.datum!, prijs: prijsVan(b, r), bonprijs: r.prijs, unit: r.unit });
            uit.set(sleutel, a);
        }
    }
    return [...uit.values()];
}

/* ── Voorstellen ── */

export interface Koppeling { leverancier_sleutel: string; regel_sleutel: string; /** Null: dit is geen winkelproduct. */ winkel_product_id: string | null }
export interface Voorstel {
    sleutel: string; productId: string; product: string; type: string; eenheid: string; prijsPer: number;
    leverancier: string | null; regel: string; bonId: number; datum: string;
    cents: number; huidigCents: number | null; verkoopCents: number | null; btwPct: number | null;
    zekerheid: Zekerheid | 'gekoppeld'; hoe: string; letOp: string[];
}
export interface Zonder { sleutel: string; leverancier: string | null; regel: string; bonId: number; datum: string; reden: string; productId: string | null; product: string | null; /** Om na jouw keuze meteen te kunnen rekenen. */ prijs: Prijs }

/** Wat jij moet weten voordat je een prijs overneemt. */
export function letOpBij(cents: number, p: InkoopProduct): string[] {
    const uit: string[] = [];
    if (p.winkelprijs_incl_cents && p.btw_pct !== null) {
        const netto = p.winkelprijs_incl_cents / (1 + p.btw_pct / 100);
        if (cents >= netto) uit.push('duurder dan je verkoopprijs');
        else if (cents < netto * 0.1) uit.push('wel erg goedkoop voor deze verkoopprijs');
    }
    if (p.inkoop_excl_cents && (cents > p.inkoop_excl_cents * 2 || cents < p.inkoop_excl_cents / 2)) uit.push('meer dan het dubbele of minder dan de helft van je huidige inkoopprijs');
    return uit;
}

/** Eén regel naast één product. Ook voor als jij zelf een product kiest. */
export function voorstelVan(los: Pick<Voorstel, 'sleutel' | 'leverancier' | 'regel' | 'bonId' | 'datum'>, p: InkoopProduct, uit: { cents: number; hoe: string }, zekerheid: Voorstel['zekerheid']): Voorstel {
    return {
        ...los, productId: p.id, product: p.naam, type: p.type, eenheid: p.eenheid, prijsPer: p.prijs_per, cents: uit.cents, huidigCents: p.inkoop_excl_cents,
        verkoopCents: p.winkelprijs_incl_cents, btwPct: p.btw_pct, zekerheid, hoe: uit.hoe,
        letOp: [...(los.leverancier ? [] : ['leverancier onbekend, kijk op de bon']), ...letOpBij(uit.cents, p)],
    };
}

/** Per product het nieuwste voorstel. Wat al klopt komt er niet in: dat is klaar. */
export function maakVoorstellen(artikelen: Artikel[], producten: InkoopProduct[], koppelingen: Koppeling[] = []): { voorstellen: Voorstel[]; zonder: Zonder[]; klopt: number } {
    const opId = new Map(producten.map((p) => [p.id, p]));
    const vast = new Map(koppelingen.map((k) => [`${k.leverancier_sleutel}|${k.regel_sleutel}`, k.winkel_product_id]));
    const perProduct = new Map<string, Voorstel>();
    const zonder: Zonder[] = [];
    for (const a of artikelen) {
        if (vast.has(a.sleutel) && vast.get(a.sleutel) === null) continue;
        const gekozen = vast.get(a.sleutel) ? opId.get(vast.get(a.sleutel)!) : undefined;
        const t = gekozen ? null : zoekTreffer(a.naam, a.leverancier, a.leverancierId, producten, a.btwPct);
        const product = gekozen ?? t?.product ?? null;
        const m = a.momenten[0];
        const los = { sleutel: a.sleutel, leverancier: a.leverancier, regel: a.naam, bonId: m.bonId, datum: m.datum };
        if (!product) { if (!('reden' in m.prijs)) zonder.push({ ...los, reden: 'geen winkelproduct gevonden', productId: null, product: null, prijs: m.prijs }); continue; }
        const uit = naarProduct(m.prijs, product);
        if ('reden' in uit) { zonder.push({ ...los, reden: uit.reden, productId: product.id, product: product.naam, prijs: m.prijs }); continue; }
        const v = voorstelVan(los, product, uit, gekozen ? 'gekoppeld' : t!.zekerheid);
        const er = perProduct.get(product.id);
        const rang = (x: Voorstel) => ({ gekoppeld: 2, zeker: 1, waarschijnlijk: 0 })[x.zekerheid];
        if (!er || rang(v) > rang(er) || (rang(v) === rang(er) && v.datum > er.datum)) perProduct.set(product.id, v);
    }
    const alle = [...perProduct.values()];
    const voorstellen = alle.filter((v) => v.huidigCents !== v.cents).sort((a, b) => a.product.localeCompare(b.product, 'nl'));
    return { voorstellen, zonder, klopt: alle.length - voorstellen.length };
}

/** Staat het vinkje vooraf aan? Alleen als de naam klopt, het vakje leeg is en er niets geks aan is. */
export const vooraf = (v: Voorstel) => v.zekerheid !== 'waarschijnlijk' && v.huidigCents === null && v.letOp.length === 0;
