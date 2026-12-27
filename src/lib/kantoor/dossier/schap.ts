/**
 * Van getelde levering naar het schap (SCHAP-01): één voorstel voor de hele levering. Zuiver, geen database.
 *
 * Maak het voorstel VÓÓR het boeken, want boeken zet de nieuwe inkoopprijs over de oude heen.
 * Moet het na het boeken opnieuw, geef dan het vorige voorstel mee: alleen daar staat de oude inkoop nog.
 * Bekend product, zelfde verpakking, zelfde inkoop en al op de kassa: niets te vragen. De rest komt in het voorstel.
 * Rekenen doet ../ontvangst/prijsrekenaar.ts, de kleur komt uit ../ontvangst/margebewaker.ts.
 * Onbekend is nooit nul: wat we niet weten blijft leeg en staat in mist (houdt tegen) of open (houdt niet tegen).
 */
import { inhoudInNaam, verpakkingBotst } from '@/lib/voorraad/invoer';
import { ALCOHOLVRIJ_TOT } from '@/lib/winkel/kassaCatalogus';
import { sleutel } from '../drankketen';
import { bewaak, kleurVan, type Kleur } from '../ontvangst/margebewaker';
import { euro } from '../ontvangst/natelling';
import { margeVan, rekenPrijzen } from '../ontvangst/prijsrekenaar';
import { prijsBasis, rond, type Factuurregel } from './lees';
import { kortingsvraag, kostprijzenVanFactuur, statiegeld, vergelijkInkoop } from './prijs';
import { regelsoort } from './regel';
import { nietGeleverd } from './telling';

/* ---------- Het voorstel, zoals het in kantoor_keuzes.voorstel staat ---------- */

export interface Schapvoorstel { invoer_id: string; regels: Schapregel[] }
export interface Schapregel {
    /** voorraad_invoer_regels.volgorde */
    regel: number;
    soort: 'bekend' | 'nieuw';
    naam: string;
    /** winkel_producten.type */
    type: string;
    /** Null bij nieuw, tot het boeken het product maakt. In ronde 2 staat het er dus wel. */
    product_id: string | null;
    /** Per stuk, zonder btw en zonder vracht. */
    inkoop_cents: number | null;
    /**
     * Het product zoals het was toen dit voorstel werd gemaakt; de inkoop zoals die was vóór het boeken.
     * btw en statiegeld: wat er nu geldt, null als dat er nooit echt gezet is. De database leest die twee niet.
     */
    oud: { inkoop_cents: number | null; prijs_cents: number | null; actief: boolean; btw_pct?: number | null; statiegeld_cents?: number | null } | null;
    /** Winkelprijs met btw, zonder statiegeld. */
    prijs_cents: number | null;
    btw_pct: number | null;
    /** Null = onbekend, 0 = er zit geen statiegeld op. */
    statiegeld_cents: number | null;
    /** opslag_locaties.id, de plek in de winkel. */
    afdeling_id: string | null;
    alcohol_pct: number | null;
    /** kantoor_concepten.id van een goedgekeurde foto van dit product. */
    foto_id: string | null;
    /** Houdt tegen: deze regel gaat niet mee met het ja. */
    mist: string[];
    /** Blijft leeg en zichtbaar, houdt de kassa niet tegen. */
    open: string[];
    /** Waar de prijs vandaan komt. De database heeft dit niet nodig. */
    prijs_van?: 'blijft' | 'berekend' | 'zelf' | null;
    /** Vracht per stuk, afgerond. Telt mee in de marge. Null = onbekend. */
    vracht_cents?: number | null;
}

/* ---------- Wat de app aanlevert ---------- */

/** Een regel van de levering, uit voorraad_invoer_regels. Getallen als getal, niet als tekst. */
export interface Leverregel {
    /** volgorde: hetzelfde nummer als op de gelezen factuur. */
    regel: number;
    /** bron_naam */
    naam: string;
    concept: Record<string, unknown> | null;
    product_id: string | null;
    /** ontvangen_aantal: wat heel binnen is. */
    geteld: number | null;
    /** bron_prijs_cents, per eenheid op de factuur. */
    prijs_cents: number | null;
    /** omrekening: stuks in één eenheid. */
    factor: number | null;
    btw_pct: number | null;
    /** Er is bij het uitpakken een barcode gescand. */
    barcode: boolean;
    /** De eigenaar zei bij het koppelen: het is wel dezelfde verpakking. */
    verpakking_akkoord?: boolean;
}
/** Een eigen artikel van dit product met één vak en hoeveelheid 1, op kanaal toonbank. */
export interface Toonbankartikel { prijs_cents: number | null; btw_pct: number; actief: boolean }
/** De rij uit winkel_producten, met wat eromheen hangt. */
export interface Winkelproduct {
    id: string; naam: string; type: string;
    /** 'stuk' met prijs_per 1; al het andere is verkoop op gewicht. */
    eenheid: string; prijs_per: number;
    inkoop_cents: number | null; prijs_cents: number | null; btw_pct: number; statiegeld_cents: number | null; actief: boolean; alcohol_pct: number | null;
    heeft_barcode: boolean; heeft_foto: boolean;
    /** pagina_status is 'live': dan staat het ook op de site. */
    op_site: boolean;
    /** Waar het nu staat; null als het nog geen plek heeft. */
    afdeling_id: string | null;
    artikelen: Toonbankartikel[];
}
export interface Schapinvoer {
    invoer_id: string;
    regels: Leverregel[];
    /** De gelezen factuur (lezing.regels) en of die klopt (natelling.sluit). Null: er is geen gelezen factuur. */
    factuur: { regels: Factuurregel[]; sluit: boolean } | null;
    producten: Winkelproduct[];
    /** Per type product de afdeling waar die meestal staan. */
    plekken: Record<string, string | null>;
    /** De naam van elke plek in de winkel, op opslag_locaties.id. */
    pleknamen: Record<string, string>;
    /** Per product de goedgekeurde foto. */
    fotos: Record<string, string>;
    /** Null zolang de levering niet geboekt is. Daarna het voorstel dat opnieuw gevraagd wordt, of de vorige ronde. */
    vorig: Schapvoorstel | null;
}

export interface Overgeslagen { regel: number; naam: string; waarom: 'niets_te_vragen' | 'niets_binnen' | 'geen_product' | 'zelfde_product' | 'op_gewicht' }
/** voorstel en kaart zijn null als er niets te vragen is. meldingen: over de factuur zelf, niet over één vak. */
export interface Schapuitslag { voorstel: Schapvoorstel | null; kaart: Schapkaart | null; meldingen: string[]; overgeslagen: Overgeslagen[] }

/* ---------- Lege vakken ---------- */

const VAK: Record<string, string> = {
    prijs: 'de prijs', btw: 'het btw-tarief', statiegeld: 'het statiegeld', plek: 'de plek in de winkel',
    barcode: 'de barcode', foto: 'een foto', alcoholpercentage: 'het alcoholpercentage', inkoopprijs: 'de inkoopprijs',
    vracht: 'de vracht', korting: 'of de korting blijft', verpakking: 'of het dezelfde verpakking is',
    /* Deze zegt de database soms na het ja. */
    artikel: 'welk van de kassa-artikelen het is', gewicht: 'een prijs per stuk, want dit gaat op gewicht', slug: 'een eigen adres op de site', niet_geleverd: 'de levering zelf',
};
export const vaknaam = (vak: string): string => VAK[vak] ?? vak;

const DRANK = ['bier', 'wijn'];
/** Hier kan van alles in zitten. Wat geen van beide is, is eten: 9% btw. */
const VAN_ALLES = ['doos', 'verpakking', 'overig'];
const BTW = [9, 21];

const ZELF_NA_TE_REKENEN = ['prijs', 'btw', 'statiegeld', 'plek'];
/**
 * Wat er moet staan voor iets op de kassa kan. Leeg = de regel gaat mee met het ja. De database rekent dit zelf ook na.
 * Wat niet uit de regel zelf blijkt (artikel, alcoholpercentage) komt uit mist, zoals het bij het maken is vastgesteld.
 */
export function mistVoorKassa(r: Pick<Schapregel, 'prijs_cents' | 'btw_pct' | 'statiegeld_cents' | 'afdeling_id'> & { mist?: string[] }): string[] {
    return [
        ...(Number.isInteger(r.prijs_cents) && r.prijs_cents! > 0 ? [] : ['prijs']),
        ...(BTW.includes(r.btw_pct!) ? [] : ['btw']),
        ...(statiegeld(r.statiegeld_cents).naarKassa ? [] : ['statiegeld']),
        ...(r.afdeling_id ? [] : ['plek']),
        ...(r.mist ?? []).filter((vak) => !ZELF_NA_TE_REKENEN.includes(vak)),
    ];
}

/** weet: wat niet op de regel zelf staat. Zonder scan geen barcode, zonder goedgekeurde foto geen foto. */
export function openVakken(r: Pick<Schapregel, 'type' | 'alcohol_pct' | 'foto_id' | 'inkoop_cents' | 'vracht_cents'>, weet: { barcode: boolean; foto: boolean; korting?: boolean; andereVerpakking?: boolean }): string[] {
    return [
        ...(weet.barcode ? [] : ['barcode']),
        ...(r.foto_id || weet.foto ? [] : ['foto']),
        ...(DRANK.includes(r.type) && r.alcohol_pct === null ? ['alcoholpercentage'] : []),
        ...(r.inkoop_cents === null ? ['inkoopprijs'] : r.vracht_cents === null ? ['vracht'] : []),
        ...(weet.korting ? ['korting'] : []),
        ...(weet.andereVerpakking ? ['verpakking'] : []),
    ];
}

/* ---------- Statiegeld en vracht van de factuur ---------- */

/** "Testbier incl. statiegeld" is een product; "Testbier statiegeld blik" is statiegeld. */
const isStatiegeld = (r: Factuurregel) => !/\b(?:incl|inclusief|excl|exclusief|met|zonder)\b.*statiegeld/i.test(r.omschrijving)
    && (/\bstatiegeld\b/i.test(r.omschrijving) || soortVan(r) === 'emballage');
const soortVan = (r: Factuurregel) => regelsoort(r, new Map(), null).soort;
const isProduct = (r: Factuurregel) => !r.bijkomend && !nietGeleverd(r) && !isStatiegeld(r);

/** Een krat of fust heeft eigen statiegeld. Dat is niet het bedrag per fles. */
const EIGEN_STATIEGELD = /\b(?:krat|kratten|fust|fusten|vat|vaten|pallets?|containers?)\b/i;
const GEEN_NAAM = /^(?:statiegeld|emballage|leeggoed|op|van|voor|per|stuks?|st|x|cl|ml|l|blik\w*|fles\w*|trays?|doos|dozen|btw|eur|euro|\d+\w*)$/;
const woorden = (t: string) => sleutel(t).split(' ').filter((w) => w && !GEEN_NAAM.test(w));

/**
 * Statiegeld per stuk, per regelnummer van het product. Alleen als het niet anders kan: één statiegeldregel die op
 * precies één product past, en een aantal dat erbij hoort. Zonder naam past een regel alleen als er één product op de factuur staat.
 */
export function statiegeldVanFactuur(regels: Factuurregel[], factoren: Map<number, number | null>): Map<number, number> {
    const producten = regels.filter(isProduct);
    const treffers = regels.filter((r) => isStatiegeld(r) && (r.regeltotaalCents ?? 0) > 0).flatMap((s) => {
        const naam = woorden(s.omschrijving);
        const past = producten.filter((p) => naam.every((w) => woorden(p.omschrijving).includes(w)) && !verpakkingBotst(s.omschrijving, p.omschrijving));
        return past.length === 1 ? [{ s, p: past[0] }] : [];
    });
    const uit = new Map<number, number>();
    for (const { s, p } of treffers) {
        const cents = perStuk(s, p, factoren.get(p.nr) ?? null);
        if (cents !== null && treffers.filter((t) => t.p === p).length === 1) uit.set(p.nr, cents);
    }
    return uit;
}

function perStuk(s: Factuurregel, p: Factuurregel, factor: number | null): number | null {
    if (prijsBasis(s) !== 'eenheid' || EIGEN_STATIEGELD.test(s.omschrijving) || p.aantal === null || !factor) return null;
    const cents = s.aantal === p.aantal * factor ? s.prijsCents! : s.aantal === p.aantal ? s.prijsCents! / factor : null;
    return cents !== null && Number.isInteger(cents) && cents > 0 && cents <= 100 ? cents : null;
}

/** Null: onbekend. Klopt de factuur en staat er geen vracht op, dan is er geen vracht. */
function vrachtVan(f: Schapinvoer['factuur']): number | null {
    const vracht = f?.regels.filter((r) => soortVan(r) === 'transport') ?? [];
    if (!f || vracht.some((r) => r.regeltotaalCents === null) || (!vracht.length && !f.sluit)) return null;
    return vracht.reduce((s, r) => s + r.regeltotaalCents!, 0);
}

/* ---------- Het voorstel maken ---------- */

/** Gewone inkoop per stuk, niet afgerond. Zelfde som als de boekfunctie; telregels zorgt dat er altijd een prijs per eenheid staat. */
const stukprijs = (l: Leverregel): number | null => (l.prijs_cents === null || l.factor === null || l.factor <= 0 ? null : l.prijs_cents / l.factor);

const tekst = (w: unknown) => (typeof w === 'string' && w.trim() ? w.trim() : null);
const getal = (w: unknown) => (w !== null && w !== '' && Number.isFinite(Number(w)) ? Number(w) : null);
const btwOf = (w: number | null) => (w !== null && BTW.includes(w) ? w : null);

/** kost: inkoop plus vracht per stuk, niet afgerond. */
interface Rekenregel { r: Schapregel; kost: number | null; stuks: number; inhoudCl: number | null }
interface Werk extends Rekenregel { weet: Parameters<typeof openVakken>[1] }

export function maakSchapvoorstel(i: Schapinvoer): Schapuitslag {
    const producten = new Map(i.producten.map((p) => [p.id, p]));
    const lever = new Map(i.regels.map((l) => [l.regel, l]));
    const factuur = i.factuur?.regels ?? [];
    const opFactuur = new Map(factuur.map((f) => [f.nr, f]));
    const statiegelden = statiegeldVanFactuur(factuur, new Map(i.regels.map((l) => [l.regel, l.factor])));
    const kosten = kostprijzenVanFactuur(factuur.filter(isProduct).map((f) => {
        const l = lever.get(f.nr), stuks = prijsBasis(f) !== null && l?.factor ? f.aantal! * l.factor : null;
        return { nr: f.nr, stukCents: l ? stukprijs(l) : null, stuks, regelCents: f.regeltotaalCents };
    }), vrachtVan(i.factuur));

    const overgeslagen: Overgeslagen[] = [];
    const groepen = new Map<string, Leverregel[]>();
    for (const l of [...i.regels].sort((a, b) => a.regel - b.regel)) {
        const sla = (waarom: Overgeslagen['waarom']) => overgeslagen.push({ regel: l.regel, naam: l.naam, waarom });
        if (!l.geteld || l.geteld <= 0) sla('niets_binnen');
        else if (!l.product_id && l.concept?.nieuw !== true) sla('geen_product');
        else { const k = l.product_id ?? `nieuw:${l.regel}`; groepen.set(k, [...(groepen.get(k) ?? []), l]); }
    }

    const werk: Werk[] = [];
    for (const groep of groepen.values()) {
        /* Twee regels met hetzelfde product: bij het boeken blijft de laatste inkoopprijs staan. */
        const l = groep.findLast((x) => x.prijs_cents !== null) ?? groep[groep.length - 1];
        for (const x of groep) if (x !== l) overgeslagen.push({ regel: x.regel, naam: x.naam, waarom: 'zelfde_product' });
        const p = l.product_id ? producten.get(l.product_id) : undefined;
        if (l.product_id && !p) throw new Error(`schapvoorstel: product ${l.product_id} van regel ${l.regel} is niet meegegeven`);
        /* Per gram valt er niets te vergelijken met een prijs per doos, en de database zet deze ook niet. */
        if (p && (p.eenheid !== 'stuk' || p.prijs_per !== 1)) { overgeslagen.push({ regel: l.regel, naam: p.naam, waarom: 'op_gewicht' }); continue; }
        const w = maakRegel(l, groep, p);
        if (w) werk.push(w); else overgeslagen.push({ regel: l.regel, naam: p!.naam, waarom: 'niets_te_vragen' });
    }

    /** Null: niets te vragen. */
    function maakRegel(l: Leverregel, groep: Leverregel[], p: Winkelproduct | undefined): Werk | null {
        const isNieuw = l.concept?.nieuw === true;
        const exact = stukprijs(l);
        const inkoop = exact === null ? null : rond(exact);
        const vracht = kosten.get(l.regel)?.vrachtCents ?? null;
        const aan = p?.artikelen.filter((a) => a.actief && a.prijs_cents) ?? [];
        const kassaprijzen = new Set(aan.map((a) => a.prijs_cents));
        const kassaprijs = kassaprijzen.size === 1 ? aan[0].prijs_cents : null;
        /* btw en statiegeld hebben in de database een standaardwaarde. Die telt pas als de kassa er al mee verkoopt. */
        const verkoopt = aan.length > 0;
        const btw = btwOf(l.btw_pct) ?? (verkoopt ? btwOf(aan[0].btw_pct) : null);
        const oudStat = p && (verkoopt || p.statiegeld_cents) ? p.statiegeld_cents : null;
        const stat = statiegelden.get(l.regel) ?? oudStat;
        const eerder = i.vorig?.regels.find((v) => (v.product_id ? v.product_id === p?.id : isNieuw && v.regel === l.regel));
        const oudeInkoop = (eerder ? eerder.oud?.inkoop_cents : p?.inkoop_cents) ?? null;
        const andereVerpakking = p !== undefined && groep.some((x) => !x.verpakking_akkoord && verpakkingBotst(x.naam, p.naam) !== null);
        if (p?.actief && kassaprijs !== null && kassaprijs === p.prijs_cents && !andereVerpakking && stat !== null && stat === p.statiegeld_cents
            && [p.btw_pct, ...aan.map((a) => a.btw_pct)].every((b) => b === btw) && vergelijkInkoop(inkoop, oudeInkoop).soort === 'gelijk') return null;

        const naam = p?.naam ?? tekst(l.concept?.naam) ?? l.naam;
        /* Zonder type maakt de boekfunctie er bier van. */
        const type = p?.type ?? tekst(l.concept?.type) ?? 'bier';
        const prijs = kassaprijs ?? (p?.prijs_cents || null);
        const r: Schapregel = {
            /* Blijft nieuw als het boeken het product net maakte: de database bepaalt daarmee of het 18+ is. */
            regel: l.regel, soort: isNieuw ? 'nieuw' : 'bekend', naam, type, product_id: p?.id ?? null, inkoop_cents: inkoop,
            /* Zonder kassa-artikel telt de btw van het product, als iemand er al een prijs op zette (het kan op de webshop staan). */
            oud: p ? { inkoop_cents: oudeInkoop, prijs_cents: p.prijs_cents, actief: p.actief, btw_pct: aan[0]?.btw_pct ?? (p.prijs_cents ? p.btw_pct : null), statiegeld_cents: oudStat } : null,
            prijs_cents: prijs, btw_pct: btw, statiegeld_cents: stat, afdeling_id: p?.afdeling_id ?? i.plekken[type] ?? null,
            alcohol_pct: p ? p.alcohol_pct : getal(l.concept?.alcohol_pct), foto_id: p ? i.fotos[p.id] ?? null : null, open: [],
            mist: [
                /* Twee kassa-artikelen, en niet precies één aan: dan weet niemand welke de prijs krijgt. */
                ...(p && p.artikelen.length > 1 && p.artikelen.filter((a) => a.actief).length !== 1 ? ['artikel'] : []),
                ...(p?.op_site && p.alcohol_pct === null && DRANK.includes(type) ? ['alcoholpercentage'] : []),
            ],
            prijs_van: prijs === null ? null : 'blijft', vracht_cents: vracht === null ? null : rond(vracht),
        };
        return {
            r, kost: exact === null || exact <= 0 ? null : exact + (vracht ?? 0), stuks: groep.reduce((s, x) => s + x.geteld!, 0), inhoudCl: inhoudInNaam(l.naam) ?? inhoudInNaam(naam),
            weet: {
                barcode: groep.some((x) => x.barcode) || p?.heeft_barcode === true, foto: p?.heeft_foto === true, andereVerpakking,
                korting: groep.some((x) => korting(opFactuur.get(x.regel), x.naam) !== null) || kortingOpAlles(factuur) !== null,
            },
        };
    }

    zetPrijzen(werk);
    for (const w of werk) { w.r.mist = mistVoorKassa(w.r); w.r.open = openVakken(w.r, w.weet); }
    const regels = werk.map((w) => w.r).sort((a, b) => a.regel - b.regel);
    overgeslagen.sort((a, b) => a.regel - b.regel);
    if (!regels.length) return { voorstel: null, kaart: null, meldingen: [], overgeslagen };
    const voorstel = { invoer_id: i.invoer_id, regels };
    const los = factuur.filter((f) => f.bijkomend && !isStatiegeld(f) && !['transport', 'korting'].includes(soortVan(f) ?? '') && (f.regeltotaalCents ?? 0) > 0);
    const meldingen = [
        ...regels.map((r) => korting(opFactuur.get(r.regel), r.naam)), kortingOpAlles(factuur),
        los.length ? `Op de factuur staan ook andere kosten (${euro(los.reduce((s, f) => s + f.regeltotaalCents!, 0))}). Die zitten niet in de marge.` : null,
    ].filter((x): x is string => x !== null);
    return { voorstel, kaart: schapkaart(voorstel, i.pleknamen), meldingen, overgeslagen };
}

const korting = (f: Factuurregel | undefined, naam: string) => (f ? kortingsvraag({ naam, kortingCents: f.kortingCents, kortingPct: f.kortingPct }) : null);
const kortingOpAlles = (factuur: Factuurregel[]) => kortingsvraag({ naam: null, kortingCents: factuur.filter((f) => f.bijkomend && soortVan(f) === 'korting').reduce((s, f) => s + (f.regeltotaalCents ?? 0), 0) });

/**
 * 40% marge over alles wat hier een prijs nodig heeft: nieuw, zonder prijs, of rood met de nieuwe inkoop.
 * Alleen bier heeft een afgesproken marge en grens. Een prijs die al goed genoeg is blijft staan, en gaat nooit omlaag.
 */
function zetPrijzen(werk: Rekenregel[]): void {
    let nodig = werk.filter(({ r, kost }) => r.type === 'bier' && kost !== null && btwOf(r.btw_pct) !== null && (r.prijs_cents === null
        || bewaak([{ productId: r.product_id!, naam: r.naam, oudeInkoopExclCents: r.oud?.inkoop_cents ?? null, nieuweInkoopExclCents: kost, winkelprijsInclCents: r.prijs_cents, btwPct: r.btw_pct }])[0].keuze));
    const reken = () => new Map(rekenPrijzen(nodig.map(({ r, kost, stuks, inhoudCl }) => ({ sleutel: String(r.regel), stukprijsExclCents: kost!, btwPct: r.btw_pct!, aantalStuks: stuks, inhoudCl }))).prijzen.map((p) => [p.sleutel, p]));
    /* Blijft er onder de hoogste bierprijs niets over, dan is dat geen voorstel, en het mag de andere prijzen ook niet opdrijven. */
    const eerst = reken();
    nodig = nodig.filter(({ r }) => eerst.get(String(r.regel))!.marge > 0);
    const prijzen = reken();
    for (const { r } of nodig) {
        const p = prijzen.get(String(r.regel))!.prijsInclCents;
        if (r.prijs_cents === null || p > r.prijs_cents) { r.prijs_cents = p; r.prijs_van = 'berekend'; }
    }
}

/* ---------- Aanpassen ---------- */

/**
 * Wat Mathijs zelf kiest. Geeft een nieuw voorstel met dezelfde regels; de lijst met wat mist klopt dan weer.
 * Was er alleen geen prijs omdat de btw onbekend was, dan rekent het kantoor hem nu alsnog uit. Een prijs die er staat blijft staan.
 */
export function wijzigRegel(v: Schapvoorstel, regel: number, w: Partial<Pick<Schapregel, 'prijs_cents' | 'btw_pct' | 'statiegeld_cents' | 'afdeling_id' | 'alcohol_pct'>>): Schapvoorstel {
    if (!v.regels.some((r) => r.regel === regel)) throw new Error(`schapvoorstel: regel ${regel} staat er niet in`);
    return {
        ...v, regels: v.regels.map((r) => {
            if (r.regel !== regel) return r;
            const n = { ...r, ...w, mist: r.mist.filter((vak) => vak !== 'alcoholpercentage' || (w.alcohol_pct ?? r.alcohol_pct) === null), ...(w.prijs_cents !== undefined && w.prijs_cents !== r.prijs_cents ? { prijs_van: 'zelf' as const } : {}) };
            if (n.prijs_cents === null && n.inkoop_cents !== null && n.inkoop_cents > 0) zetPrijzen([{ r: n, kost: n.inkoop_cents + (n.vracht_cents ?? 0), stuks: 1, inhoudCl: inhoudInNaam(n.naam) }]);
            const heeft = (vak: string) => !r.open.includes(vak);
            return { ...n, mist: mistVoorKassa(n), open: openVakken(n, { barcode: heeft('barcode'), foto: heeft('foto'), korting: !heeft('korting'), andereVerpakking: !heeft('verpakking') }) };
        }),
    };
}

/* ---------- Wat Mathijs leest ---------- */

/** Marge op de prijs zonder btw, vracht meegeteld als die bekend is. Null: er valt niets te rekenen. */
export function margeBij(r: Schapregel, prijsCents: number | null = r.prijs_cents): number | null {
    if (!prijsCents || prijsCents <= 0 || r.btw_pct === null || r.inkoop_cents === null || r.inkoop_cents <= 0) return null;
    return margeVan(r.inkoop_cents + (r.vracht_cents ?? 0), prijsCents, r.btw_pct);
}
const pct = (m: number) => `${Math.round(m * 100)}%`;

/** Eén zin per regel: wat de prijs wordt en waar die vandaan komt. */
export function prijszin(r: Schapregel): string {
    if (r.prijs_cents === null) return `Nog geen prijs: ${geenPrijs(r)}.`;
    const m = margeBij(r), p = euro(r.prijs_cents), was = r.oud?.prijs_cents || null;
    const marge = m === null ? '' : `, marge ${pct(m)}`;
    if (r.prijs_van === 'zelf') return `${p}, door jou gekozen${marge}.`;
    if (r.prijs_van === 'berekend' && was) return `Van ${euro(was)} naar ${p}: met deze inkoop bleef er bij de oude prijs ${pct(margeBij(r, was) ?? 0)} marge over, met 40% over de levering wordt het ${pct(m ?? 0)}.`;
    if (r.prijs_van === 'berekend') return `${p}, gerekend op 40% marge over de levering${m === null ? '' : `; dit product zelf komt op ${pct(m)}`}.`;
    if (r.prijs_van !== 'blijft') return `${p}${marge}.`;
    if (was !== r.prijs_cents) return `${p} blijft staan, want dat vraagt de kassa nu${was ? `; bij het product stond ${euro(was)}` : ''}${marge}.`;
    const v = vergelijkInkoop(r.inkoop_cents, r.oud?.inkoop_cents ?? null);
    if (v.soort === 'onbekend') return `${p} blijft staan, maar de inkoopprijs is onbekend en de marge dus ook.`;
    if (v.soort === 'gelijk') return `${p} blijft staan${marge}.`;
    const inkoop = v.soort === 'eerste' ? `de inkoop is ${euro(r.inkoop_cents!)} per stuk` : `de inkoop ging van ${euro(r.oud!.inkoop_cents!)} naar ${euro(r.inkoop_cents!)} per stuk`;
    return `${p} blijft staan; ${inkoop}${m === null ? '' : ` en de marge is nu ${pct(m)}`}.`;
}

function geenPrijs(r: Schapregel): string {
    if (r.inkoop_cents === null) return 'de inkoopprijs is onbekend';
    if (r.inkoop_cents <= 0) return 'op de factuur kostte dit niets, dus kies hem zelf';
    if (r.type !== 'bier') return `voor ${r.type} is geen marge afgesproken, dus kies hem zelf`;
    if (r.btw_pct === null) return 'het btw-tarief is onbekend';
    return `bij onze hoogste bierprijs blijft er niets over op een inkoop van ${euro(r.inkoop_cents)}, dus kies hem zelf`;
}

export interface Kaartregel {
    regel: number; naam: string; soort: 'bekend' | 'nieuw';
    /** Nee: er mist nog iets, deze regel blijft wachten. */
    gaat_mee: boolean;
    prijs: string | null;
    /** 0 tot 1, niet afgerond. */
    marge: number | null; kleur: Kleur | null; prijszin: string;
    /** '21%' of 'onbekend'. was: wat er nu geldt, alleen als dat door dit ja verandert. */
    btw: string; btw_was: string | null;
    /** '€ 0,15', 'geen' of 'onbekend'. */
    statiegeld: string; statiegeld_was: string | null;
    /** De naam van de plek, 'nog geen', of 'onbekend' als die plek er niet meer is. */
    plek: string;
    /** In gewone woorden, klaar om te tonen. */
    mist: string[]; open: string[];
}
export interface Schapkaart { vraag: string; waarschuwing: string | null; regels: Kaartregel[] }

/** Wat er nu geldt, als dit ja daar iets anders van maakt. Null: het blijft gelijk, of er stond nog niets. */
const was = (nu: number | null, oud: number | null | undefined): number | null => (nu !== null && oud != null && nu !== oud ? oud : null);
const btwtekst = (b: number | null) => (b === null ? 'onbekend' : `${b}%`);
const stattekst = (c: number | null) => (c === null ? 'onbekend' : c === 0 ? 'geen' : euro(c));

/** Alles op de kaart komt uit het voorstel zelf, alleen de namen van de plekken niet. Na een wijziging dus gewoon opnieuw aanroepen. */
export function schapkaart(v: Schapvoorstel, pleknamen: Record<string, string>): Schapkaart {
    return {
        ...schapvraag(v), regels: v.regels.map((r) => {
            const marge = margeBij(r), mist = mistVoorKassa(r), btwWas = was(r.btw_pct, r.oud?.btw_pct), statWas = was(r.statiegeld_cents, r.oud?.statiegeld_cents);
            return {
                regel: r.regel, naam: r.naam, soort: r.soort, gaat_mee: mist.length === 0, prijs: r.prijs_cents === null ? null : euro(r.prijs_cents),
                marge, kleur: marge === null ? null : kleurVan(marge), prijszin: prijszin(r),
                btw: btwtekst(r.btw_pct), btw_was: btwWas === null ? null : btwtekst(btwWas),
                statiegeld: stattekst(statiegeld(r.statiegeld_cents).cents), statiegeld_was: statWas === null ? null : stattekst(statWas),
                plek: r.afdeling_id ? pleknamen[r.afdeling_id] ?? 'onbekend' : 'nog geen', mist: mist.map(vaknaam), open: r.open.map(vaknaam),
            };
        }),
    };
}

const opsomming = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} en ${xs.at(-1)}`);

/** De vraag boven de kaart. Een waarschuwing vraagt een eigen tik: dan gaat het niet mee met "Alles zoals voorgesteld". */
export function schapvraag(v: Schapvoorstel): { vraag: string; waarschuwing: string | null } {
    const mee = v.regels.filter((r) => !mistVoorKassa(r).length), wacht = v.regels.length - mee.length;
    if (!mee.length) return { vraag: `Naar het schap: ${opsomming(noem(v.regels, (r) => r.naam))}. Vul je aan wat er mist?`, waarschuwing: 'Er kan nog niets naar het schap: bij elk product mist nog iets.' };
    const rest = wacht ? ` Bij ${wacht === 1 ? '1 ander product' : `${wacht} andere producten`} mist nog iets; ${wacht === 1 ? 'dat blijft' : 'die blijven'} wachten.` : '';
    const w = waarschuwingen(mee);
    return { vraag: `Naar het schap: ${opsomming(noem(mee, (r) => `${r.naam} voor ${euro(r.prijs_cents!)}`))}. Goed zo?${rest}`, waarschuwing: w.length ? w.join(' ') : null };
}
/** Hooguit drie bij naam. */
const noem = (rs: Schapregel[], f: (r: Schapregel) => string) => (rs.length <= 3 ? rs.map(f) : [...rs.slice(0, 3).map(f), `nog ${rs.length - 3}`]);

function waarschuwingen(mee: Schapregel[]): string[] {
    const nieuw = mee.filter((r) => !r.product_id).map((r) => sleutel(r.naam));
    return [
        ...mee.flatMap((r) => {
            const m = margeBij(r), kaal = `${r.naam}: `;
            const alcohol = r.alcohol_pct === null ? DRANK.includes(r.type) : r.alcohol_pct > ALCOHOLVRIJ_TOT;
            const btwHoort = alcohol ? 21 : r.alcohol_pct === null && VAN_ALLES.includes(r.type) ? null : 9;
            const btwWas = was(r.btw_pct, r.oud?.btw_pct), statWas = was(r.statiegeld_cents, r.oud?.statiegeld_cents);
            return [
                ...(r.open.includes('verpakking') ? [`${kaal}op de factuur staat een andere verpakking of inhoud. Is dit wel hetzelfde product?`] : []),
                ...(m !== null && m <= 0 ? [`${kaal}bij ${euro(r.prijs_cents!)} verdien je er niets aan.`] : m !== null && kleurVan(m) === 'rood' ? [`${kaal}maar ${pct(m)} marge bij ${euro(r.prijs_cents!)}.`] : []),
                ...(r.type === 'bier' && r.prijs_van === 'berekend' && r.prijs_cents! > 500 ? [`${kaal}${euro(r.prijs_cents!)} is boven de € 5, omdat er 44 cl of meer in zit.`] : []),
                /* Bij dezelfde prijs merk je dit nergens aan, en de winkel draagt wel iets anders af. */
                ...(btwWas === null ? [] : [`${kaal}de btw gaat van ${btwtekst(btwWas)} naar ${btwtekst(r.btw_pct)}. Klopt dat?`]),
                ...(statWas === null ? [] : [`${kaal}het statiegeld gaat van ${euro(statWas)} naar ${euro(r.statiegeld_cents!)}. Klopt dat?`]),
                ...(btwHoort === null || r.btw_pct === btwHoort ? [] : [`${kaal}${r.btw_pct}% btw past niet bij ${r.alcohol_pct !== null ? `${String(r.alcohol_pct).replace('.', ',')}% alcohol` : alcohol ? 'een onbekend alcoholpercentage' : r.type}.`]),
            ];
        }),
        ...(new Set(nieuw).size < nieuw.length ? ['Hetzelfde nieuwe product staat er twee keer in. Dan komen er twee losse producten.'] : []),
    ];
}

/* ---------- KASSA-04 en ETIKET-04 ---------- */

type Prijsvakken = Pick<Schapregel, 'prijs_cents' | 'btw_pct' | 'statiegeld_cents'>;
export interface Kassacontrole { gelijk: boolean; /** Wat de klant voor één stuk betaalt, met statiegeld. */ bonCents: number | null; verschillen: string[] }

/** Teruglezen na het zetten: product, artikel op de kassa en het akkoord moeten op de cent gelijk zijn. */
export function controleerKassaprijs(goed: Prijsvakken, product: Prijsvakken, artikel: Pick<Prijsvakken, 'prijs_cents' | 'btw_pct'> | null): Kassacontrole {
    const s = statiegeld(goed.statiegeld_cents), bedrag = (c: number | null) => (c === null ? 'leeg' : euro(c)), tarief = (b: number | null) => (b === null ? 'leeg' : `${b}%`);
    const verschillen = [
        ...(goed.prijs_cents === null ? ['Er is geen goedgekeurde prijs.'] : []),
        ...(goed.btw_pct === null ? ['Er is geen goedgekeurd btw-tarief.'] : []),
        ...(s.naarKassa ? [] : ['Er is geen goedgekeurd statiegeld.']),
        ...(artikel ? [] : ['Het staat niet op de kassa.']),
        ...[['Bij het product', product] as const, ...(artikel ? [['Op de kassa', artikel] as const] : [])].flatMap(([waar, x]) => [
            ...(goed.prijs_cents !== null && x.prijs_cents !== goed.prijs_cents ? [`${waar} is de prijs ${bedrag(x.prijs_cents)}, goedgekeurd is ${bedrag(goed.prijs_cents)}.`] : []),
            ...(goed.btw_pct !== null && x.btw_pct !== goed.btw_pct ? [`${waar} is de btw ${tarief(x.btw_pct)}, goedgekeurd is ${tarief(goed.btw_pct)}.`] : []),
        ]),
        ...(s.naarKassa && product.statiegeld_cents !== s.cents ? [`Bij het product is het statiegeld ${bedrag(product.statiegeld_cents)}, goedgekeurd is ${bedrag(s.cents)}.`] : []),
    ];
    return { gelijk: verschillen.length === 0, bonCents: goed.prijs_cents === null || s.cents === null ? null : goed.prijs_cents + s.cents, verschillen };
}

export interface Herprint { regel: number; naam: string; prijs_cents: number; waarom: 'nieuw' | 'andere_prijs' | 'weer_in_het_schap' }

/** Welke schapkaartjes er na het ja geprint moeten worden. Wat nog wacht, krijgt nog geen kaartje. */
export function herprintlijst(v: Schapvoorstel): Herprint[] {
    return v.regels.filter((r) => !mistVoorKassa(r).length).flatMap((r) => {
        const waarom = !r.oud || r.oud.prijs_cents === null ? 'nieuw' : r.oud.prijs_cents !== r.prijs_cents ? 'andere_prijs' : r.oud.actief ? null : 'weer_in_het_schap';
        return waarom ? [{ regel: r.regel, naam: r.naam, prijs_cents: r.prijs_cents!, waarom }] : [];
    });
}
