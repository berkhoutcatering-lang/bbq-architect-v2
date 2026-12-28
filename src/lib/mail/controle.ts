// Kloppen de bedragen in een conceptmail? Puur: geen netwerk, geen database, geen AI. Draait ook in het scherm.
// Elk bedrag tegen zijn eigen bron: de bestelling, en anders het mailgesprek. Een los getal in het gesprek (12 mei,
// 25 gasten) telt nooit als bedrag. De controle waarschuwt alleen; hij houdt nooit een mail tegen.
import { formatEur } from '@/lib/format';

export interface BestellingBedragen { totaal: number; rest: number | null; /** Stukprijzen en regelbedragen. */ regels: number[]; /** Hangt aan deze mail zelf, niet alleen aan de klant. */ gekoppeld: boolean }
/** Alle bedragen in centen. */
export interface ControleBron { bestellingen: BestellingBedragen[]; gesprek: { tekst: string; vanMij: boolean }[] }

export const KEURSTANDEN = ['niets_te_controleren', 'klopt', 'uit_gesprek', 'let_op'] as const;
export type Keurstand = (typeof KEURSTANDEN)[number];
export interface Keuring { stand: Keurstand; letOp: string[]; /** Bedragen die alleen in het gesprek staan. */ gesprek: string | null }

const OVER_BESTELLING = /\bbestel|\bafhal|\bafgehaald|\bophal|\bopgehaald|\bhaalt?\b/i;
/** Een plek die de AI openliet. Zo'n mail kan nog niet weg, dus wat erin staat telt niet mee. */
export const OPEN_PLEK = /\[\s*(?:nog\s+)?(?:in\s+te\s+vullen|invullen)[^\]]*\]?/gi;

const GETAL = String.raw`\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:[.,]\d{1,2})?`;
const PER_PERSOON = String.raw`(?:p\.?\s?p\b|per\s+(?:persoon|gast|couvert|stuk)\b)`;
const MAAT = String.raw`(?!\s*(?:%|(?:kg|kilo|gram|gr|g|l|liter|cl|ml|m|cm|mm|procent|uur)\b))`;
const BEDRAG = new RegExp([
    String.raw`(?:€|\bEUR\b|(?<!\d\s?)\beuro\b)\s*(${GETAL})(?!\d)`,
    String.raw`\b(${GETAL})(?:,-)?\s*(?:euro\b|eur\b|€(?!\s*\d))`,
    String.raw`\b(\d{1,3}(?:\.\d{3})+|\d+),-`,
    String.raw`\b(\d+,\d{2})(?=\s*${PER_PERSOON})`,
    String.raw`(?<=\btotaal\w*[^\d\n€]{0,20})(\d{1,3}(?:\.\d{3})+,\d{2}|\d+,\d{2})(?!\d)${MAAT}`,
].join('|'), 'gi');
/** "20 tot 25 euro" en "€ 20-25" zijn twee bedragen. */
const TELWOORD = String.raw`(?!\d|\s*(?:personen|gasten|man|mensen|stuks|kinderen)\b)`;
const VAN_TOT = [new RegExp(String.raw`€\s*(${GETAL})\s*(?:-|–|tot|à|of)\s*(${GETAL})${TELWOORD}`, 'gi'), new RegExp(String.raw`\b(${GETAL})\s*(?:-|–|tot|à|of|en)\s*(${GETAL})\s*euro\b`, 'gi')];
const metBeide = (t: string) => VAN_TOT.reduce((x, re) => x.replace(re, '€ $1 € $2'), t);
/** In een gesprek ook zonder euroteken, zoals in een besteloverzicht: "Totaal 33,00". Geen kilo's of liters. */
const KOMMAGETAL = new RegExp(String.raw`(?<![\d.,])(\d{1,3}(?:\.\d{3})+,\d{2}|\d+,\d{2})(?!\d)${MAAT}`, 'gi');
/** Ook alleen in een gesprek: "15 p.p." en "budget 500". In het concept kan "3 p.p." net zo goed drie stuks zijn. */
const ZONDER_TEKEN = new RegExp(String.raw`\b(\d+)(?=\s*(?:p\.?\s?p\b|per\s+(?:persoon|gast)\b))|\b(?:budget|bedrag|prijs)\b[^\d\n]{0,15}(${GETAL})(?!\d|\s*(?:personen|gasten|man|mensen|stuks|kinderen|jan|feb|maart|mrt|apr|mei|jun|jul|aug|sep|okt|nov|dec|uur|dagen|%))`, 'gi');
const IN_WOORDEN = /\b(?!geen\b)[a-zë]*(?:een|twee|drie|vier|vijf|zes|zeven|acht|negen|tien|elf|twaalf|tig|honderd|duizend)\s+euro\b/gi;
/** Alleen een toezegging: een percentage, of een woord als geven of krijgen. "Je vroeg naar korting" belooft niets. */
const KORTING_GENOEMD = /\bkorting|\bgoedkoper\b/i;
const PERCENTAGE = /\d\s?(?:%|procent)/i;
const TOEZEGGEN = /\b(?:geef|geven|krijg\w*|reken\w*|bied\w*|doe|doen|maak|maken|trek\w*|pas|passen|kan|kunnen|met|inclusief)\b/i;
const PRIJS_AF = /\bvan de prijs af\b|\d\s?(?:%|procent)\s+(?:af|eraf|minder|lager)\b/i;
const OVER_KORTING = /\b(?:over|naar|om|vanwege)\s+(?:(?:de|een|die|eventuele|extra|wat|je|jullie)\s+){0,2}\S*korting|\bvro?eg|\bvraag/i;
/* Alleen ontkend als het bij het woord korting zelf hoort: "korting, maar niet op drank" is wel een belofte. */
const GEEN_KORTING = /\b(?:geen|zonder|nooit|niet)\s+(?:\S+\s+){0,3}\S*(?:korting|goedkoper)|\bkorting\s+(?:[^\s,;]+\s+){0,4}(?:niet|geen)\b/i;

function centen(s: string): number {
    const deel = s.match(/^(.*?)(?:[.,](\d{1,2}))?$/)!;
    return Number(deel[1].replace(/\D/g, '')) * 100 + Number((deel[2] ?? '').padEnd(2, '0') || 0);
}

interface Gevonden { bedrag: number; /** De tekst op dezelfde regel, vlak ervoor en erna. */ voor: string; na: string }
function vindBedragen(tekst: string): Gevonden[] {
    const t = metBeide(tekst.replace(OPEN_PLEK, ' '));
    return [...t.matchAll(BEDRAG)].map((m) => ({
        bedrag: centen(m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5]),
        voor: t.slice(Math.max(0, m.index - 40), m.index).split('\n').pop()!, na: t.slice(m.index + m[0].length, m.index + m[0].length + 20).split('\n')[0],
    })).filter((g) => g.bedrag > 0);
}
/** Alle bedragen in een tekst, in centen. Wat tussen [haken] nog open staat telt niet mee. */
export const bedragenIn = (tekst: string): number[] => [...new Set(vindBedragen(tekst).map((g) => g.bedrag))];

/* Staat er een aantal tussen ("in totaal 2 pakketten van"), dan is het geen totaalbedrag. */
const isTotaal = (g: Gevonden) => /\btotaal\w*[^€.!?\d]{0,20}$/i.test(g.voor) && !/\bexcl|\bbtw\b/i.test(g.voor) && !/^\s*\(?\s*excl/i.test(g.na);
const zinnen = (t: string): string[] => t.match(/[^.!?\n]+[.!?]*/g) ?? [];
export const belooftKorting = (tekst: string): boolean => zinnen(tekst.replace(OPEN_PLEK, '▢')).some((z) => {
    if (GEEN_KORTING.test(z)) return false;
    if (PRIJS_AF.test(z)) return true;
    return KORTING_GENOEMD.test(z) && !OVER_KORTING.test(z) && (PERCENTAGE.test(z) || (TOEZEGGEN.test(z) && !z.includes('▢')));
});

const lijst = (x: string[]) => (x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')} en ${x[x.length - 1]}`);
const eur = (c: number) => formatEur(c / 100);

/**
 * `tekst` is wat er nu in het vak staat, `concept` wat de AI schreef. Een bedrag of korting die hij er zelf bij typt
 * krijgt geen waarschuwing: hij gaat over zijn prijzen, de controle let op de AI.
 */
export function keurConcept(tekst: string, concept: string, bron: ControleBron): Keuring {
    const vanAi = new Set(bedragenIn(concept));
    const inGesprek = new Set(bron.gesprek.flatMap((g) => [...bedragenIn(g.tekst), ...[...g.tekst.matchAll(KOMMAGETAL)].map((m) => centen(m[1])), ...[...g.tekst.matchAll(ZONDER_TEKEN)].map((m) => centen(m[1] ?? m[2]))]));
    /* Een mail hangt aan de nieuwste bestelling van dat adres, ook als hij over iets anders gaat. Dus alleen als het concept zelf over de bestelling gaat. */
    const eigen = OVER_BESTELLING.test(concept) ? bron.bestellingen.find((o) => o.gekoppeld) : undefined;
    const zelfGenoemd = new Set(bron.gesprek.filter((g) => g.vanMij).flatMap((g) => bedragenIn(g.tekst)));
    const letOp = new Set<string>();
    const uitGesprek = new Set<string>();
    const nagekeken = vindBedragen(tekst).filter((g) => vanAi.has(g.bedrag));
    for (const g of nagekeken) {
        const b = g.bedrag;
        /* "Totaal" moet dat van de bestelling zijn, ook als de klant een ander bedrag noemt. Noemde hij het zelf al, dan is het zijn prijs. */
        if (eigen && isTotaal(g) && b !== eigen.totaal && b !== eigen.rest && !zelfGenoemd.has(b)) letOp.add(`de bestelling zegt ${eur(eigen.totaal)}, deze mail zegt ${eur(b)}.`);
        else if (bron.bestellingen.some((o) => b === o.totaal || b === o.rest || o.regels.includes(b))) continue;
        else if (inGesprek.has(b)) uitGesprek.add(eur(b));
        else letOp.add(`${eur(b)} staat niet in ${bron.bestellingen.length ? 'de bestelling' : 'een bestelling'} en niet in het gesprek.`);
    }
    const woorden = (t: string) => (t.replace(OPEN_PLEK, ' ').match(IN_WOORDEN) ?? []).map((w) => w.toLowerCase());
    const bekend = new Set(bron.gesprek.flatMap((g) => woorden(g.tekst)));
    const aiWoorden = new Set(woorden(concept));
    for (const w of woorden(tekst)) if (aiWoorden.has(w) && !bekend.has(w)) letOp.add(`er staat "${w}" in woorden. Dat kan ik niet nakijken.`);
    if (belooftKorting(concept) && belooftKorting(tekst) && !bron.gesprek.some((g) => g.vanMij && belooftKorting(g.tekst))) letOp.add('dit concept belooft korting. Wil je dat?');

    return {
        stand: letOp.size ? 'let_op' : uitGesprek.size ? 'uit_gesprek' : nagekeken.length ? 'klopt' : 'niets_te_controleren',
        letOp: [...letOp],
        gesprek: uitGesprek.size ? `${lijst([...uitGesprek])} ${uitGesprek.size > 1 ? 'komen' : 'komt'} uit het mailgesprek, niet uit BBQ Architect.` : null,
    };
}

export type Oordeel = 'terecht' | 'onterecht';
/** Was de waarschuwing bij het concept terecht? Alleen als hij het zegt of het zelf aanpast; anders weten we het niet. */
export function oordeelVan(o: { tekst: string; concept: string; bron: ControleBron; kloptWel: boolean }): Oordeel | null {
    if (keurConcept(o.concept, o.concept, o.bron).stand !== 'let_op') return null;
    if (o.kloptWel) return 'onterecht';
    return keurConcept(o.tekst, o.concept, o.bron).stand === 'let_op' ? null : 'terecht';
}
