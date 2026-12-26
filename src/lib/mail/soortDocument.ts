// Is dit bestand een factuur? Bepaald uit de tekst van de pdf zelf, zonder AI en dus gratis.
// Bij twijfel "onbekend": dan gaat het niet vanzelf het bonnenkistje in en beslist Mathijs.

export type DocSoort = 'factuur' | 'credit' | 'misschien_credit' | 'herinnering' | 'bestelling' | 'pakbon' | 'offerte' | 'voorwaarden' | 'onbekend';

/** Geld terug. Een gemiste creditfactuur zou als uitgave meetellen, dus dit telt overal bovenin, niet alleen vooraan een regel. */
const CREDITWOORD = String.raw`(?:(?:credit|krediet)[\s-]*(?:verkoop)?(?:factu(?:ur|ren)|nota|note|memo|invoice)|(?:factuur|invoice|type|soort)\s*[:(-]+\s*credit(?:\)|$)|\bcreditering\b|\bretourfactuur\b|\bgutschrift\b)`;
/** Alleen "geen creditnota" telt niet. Verder liever een klik te veel dan geld terug als uitgave. */
const CREDIT = new RegExp(String.raw`(?<!\b(?:geen|no)\s)${CREDITWOORD}`, 'i');
/** Zo noemt een papier zichzelf. Midden in een zin ("wacht op uw creditnota") kan het over een ander papier gaan. */
const CREDITKOP = new RegExp(String.raw`(?<!\b(?:geen|no)\s|\S\s+(?:een|de|deze|uw|je|onze|the|your)\s)${CREDITWOORD}`, 'i');
/** Woorden waarmee een ander document zichzelf noemt: in de bestandsnaam, of vooraan een regel bovenin. */
const ANDERS: [DocSoort, RegExp][] = [
    ['herinnering', /(?:betalings)?herinnering|aanmaning|(?:payment\s+)?reminder/i],
    ['bestelling', /(?:order|bestel|opdracht)(?:bevestiging|overzicht)|order\s+confirmation/i],
    ['pakbon', /pakbon|vrachtbrief|afleverbon|packing\s+slip/i],
    ['offerte', /offerte|prijsopgave/i],
    ['voorwaarden', /(?:\w+\s?)?voorwaarden|terms\s+(?:of|and)/i],
];
const FACTUUR = /(?<![a-z])(?:verkoop)?factuur(?:nummer|datum|nr)?(?![a-z])|\binvoice\b|\breceipt\b/i;
/** Noemt het papier zichzelf bovenin een factuur, dan is "Pakbon: 12" of "Betaalvoorwaarden: 14 dagen" gewoon een regel op die factuur. */
const FACTUURKOP = /^(?:verkoop)?factuur(?:nummer|datum|nr)?(?![a-z])|^(?:tax\s+)?invoice\b/i;
const REGEL_OP_FACTUUR = new Set<DocSoort>(['pakbon', 'offerte', 'voorwaarden']);
/** Zover kijken we voor de kop. Verderop noemt een gewone factuur ook wel eens een herinnering of de voorwaarden. */
const BOVENIN = 30;

/** In een bestandsnaam staan streepjes en liggende streepjes tussen de woorden. */
const kaleNaam = (naam: string) => naam.replace(/[_-]+/g, ' ');
const bovenste = (tekst: string | null) => (tekst ?? '').split('\n').map((r) => r.trim()).filter(Boolean).slice(0, BOVENIN);

/** Het onderwerp gaat over de hele mail. Bij "factuur 12 en creditnota 3" telt wat het bestand zelf zegt; "creditnota bij factuur 12" is er maar één. */
function onderwerpIsCredit(onderwerp: string, bestandZegtFactuur: boolean): boolean {
    const credit = onderwerp.search(CREDIT);
    const factuur = onderwerp.search(FACTUUR);
    return credit >= 0 && !(bestandZegtFactuur && factuur >= 0 && factuur < credit);
}

export function soortDocument(d: { tekst: string | null; naam: string; onderwerp: string }): DocSoort {
    const naam = kaleNaam(d.naam);
    if (CREDIT.test(naam)) return 'credit';
    for (const [soort, woord] of ANDERS) if (woord.test(naam)) return soort;

    const boven = bovenste(d.tekst);
    const kop = boven.some((r) => FACTUURKOP.test(r));
    /* Wat het eerst komt is de kop: onder "Creditnota" staan ook een factuurnummer en betaalvoorwaarden, en op een gewone factuur kan een creditnota verrekend zijn. */
    const credit = boven.findIndex((r) => CREDITKOP.test(r));
    const factuur = boven.findIndex((r) => FACTUUR.test(r));
    let anders: { soort: DocSoort; op: number } | null = null;
    for (const [soort, woord] of ANDERS) {
        if (anders) break;
        const op = boven.findIndex((r) => new RegExp(`^(?:betreft\\s*:\\s*)?(?:${woord.source})`, 'i').test(r));
        const opFactuur = REGEL_OP_FACTUUR.has(soort) && (kop || (factuur >= 0 && factuur <= op));
        if (op >= 0 && !opFactuur) anders = { soort, op };
    }
    if (credit >= 0 && (factuur < 0 || credit <= factuur) && (!anders || credit < anders.op)) return 'credit';
    if (anders) return anders.soort;
    const zegtFactuur = FACTUUR.test(naam) || FACTUUR.test(d.tekst ?? '');
    if (boven.some((r) => CREDIT.test(r)) || onderwerpIsCredit(d.onderwerp, zegtFactuur)) return 'misschien_credit';
    if (zegtFactuur) return 'factuur';
    /* Zegt het bestand zelf niets, dan het onderwerp van de mail. */
    if (ANDERS.some(([, woord]) => woord.test(d.onderwerp))) return 'onbekend';
    return FACTUUR.test(d.onderwerp) ? 'factuur' : 'onbekend';
}

/** Een regel waarmee een papier zichzelf factuur noemt: als kop, met een nummer erachter, of als vakje met nummer of datum. */
const NOEMT_ZICH_FACTUUR = [
    /\b\w*factuur(?:nummer|datum|nr)\b|\binvoice\s+(?:number|date|no)\b/i,
    /^(?:betreft\s*:?\s*|uw\s+|je\s+)?(?:\w*factuur|(?:tax\s+)?invoice)\b\s*(?:$|[:#.(]|n(?:r|o|ummer)\b|[a-z]{0,4}[-/ ]?\d|(?:van\s+)?[a-z]+(?:\s+\d{4})?$)/i,
    /^(?:betreft\s*:?\s*)?(?:\w*nota|rekening|receipt)\b\s*(?:$|n(?:r|o|ummer)\b|[a-z]{0,4}[-/ ]?\d)/i,
    /(?<!\b(?:de|een|uw|onze|deze|per|op|van|na|elke|je|jouw|the|your|an|this)\s)\b(?:\w*factuur|invoice)$/i,
];
/**
 * Strenger dan soortDocument: voor mail waarvan we niet verwachten dat er een factuur in zit. Een contract of voorstel
 * praat ook over facturen, en lezen kost geld.
 */
export function isDuidelijkFactuur(d: { tekst: string | null; naam: string }): boolean {
    if (/factuur|\binvoice\b/i.test(kaleNaam(d.naam))) return true;
    return bovenste(d.tekst).some((r) => CREDITKOP.test(r) || NOEMT_ZICH_FACTUUR.some((woord) => woord.test(r)));
}

/** Vraagt dit papier om geld? Zo niet (een folder, een recept), dan hoeft Mathijs er niet naar te kijken. "Excl. btw" en een IBAN staan ook op een prijslijst of een brief. */
export function vraagtOmGeld(tekst: string): boolean {
    return /\b(?:sub)?totaal(?:bedrag)?\b|\bte (?:betalen|voldoen)\b|\btotal\b|\bamount due\b/i.test(tekst);
}

export const WAAROM_NIET: Record<Exclude<DocSoort, 'factuur'>, string> = {
    credit: 'Er staat creditfactuur of creditnota op. Dan krijg je geld en btw terug, en het bonnenkistje zou er een gewone uitgave van maken. Kijk hem zelf na. Is het toch een gewone factuur? Zet de pdf dan zelf in het bonnenkistje.',
    misschien_credit: 'Er staat iets op over een creditnota. Is dit een gewone factuur? Zet hem er dan zelf bij. Een creditfactuur niet, want daar krijg je geld van terug.',
    herinnering: 'Dit is een herinnering, niet de factuur zelf.',
    bestelling: 'Dit is een bestelling, nog geen factuur.',
    pakbon: 'Dit is een pakbon, geen factuur.',
    offerte: 'Dit is een offerte, geen factuur.',
    voorwaarden: 'Dit zijn voorwaarden, geen factuur.',
    onbekend: 'Ik kan niet zien of dit een factuur is.',
};
