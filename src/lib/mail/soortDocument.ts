// Is dit bestand een factuur? Bepaald uit de tekst van de pdf zelf, zonder AI en dus gratis.
// Bij twijfel "onbekend": dan gaat het niet vanzelf het bonnenkistje in en beslist Mathijs.

export type DocSoort = 'factuur' | 'herinnering' | 'bestelling' | 'pakbon' | 'offerte' | 'voorwaarden' | 'onbekend';

/** Woorden waarmee een ander document zichzelf noemt: in de bestandsnaam, of vooraan een regel bovenin. */
const ANDERS: [DocSoort, RegExp][] = [
    ['herinnering', /(?:betalings)?herinnering|aanmaning|(?:payment\s+)?reminder/i],
    ['bestelling', /(?:order|bestel|opdracht)(?:bevestiging|overzicht)|order\s+confirmation/i],
    ['pakbon', /pakbon|vrachtbrief|afleverbon|packing\s+slip/i],
    ['offerte', /offerte|prijsopgave/i],
    ['voorwaarden', /(?:\w+)?voorwaarden|terms\s+(?:of|and)/i],
];
const FACTUUR = /(?<![a-z])(?:verkoop)?factuur(?:nummer|datum|nr)?(?![a-z])|\binvoice\b|\breceipt\b/i;
/** Noemt het papier zichzelf bovenin een factuur, dan is "Pakbon: 12" of "Betaalvoorwaarden: 14 dagen" gewoon een regel op die factuur. */
const FACTUURKOP = /^(?:verkoop)?factuur(?:nummer|datum|nr)?(?![a-z])|^(?:tax\s+)?invoice\b/i;
const REGEL_OP_FACTUUR = new Set<DocSoort>(['pakbon', 'offerte', 'voorwaarden']);
/** Zover kijken we voor de kop. Verderop noemt een gewone factuur ook wel eens een herinnering of de voorwaarden. */
const BOVENIN = 30;

export function soortDocument(d: { tekst: string | null; naam: string; onderwerp: string }): DocSoort {
    /* In een bestandsnaam staan streepjes en liggende streepjes tussen de woorden. */
    const naam = d.naam.replace(/[_-]+/g, ' ');
    for (const [soort, woord] of ANDERS) if (woord.test(naam)) return soort;
    const boven = (d.tekst ?? '').split('\n').map((r) => r.trim()).filter(Boolean).slice(0, BOVENIN);
    const kop = boven.some((r) => FACTUURKOP.test(r));
    for (const [soort, woord] of ANDERS) if (!(kop && REGEL_OP_FACTUUR.has(soort)) && boven.some((r) => new RegExp(`^(?:betreft\\s*:\\s*)?(?:${woord.source})`, 'i').test(r))) return soort;
    if (FACTUUR.test(naam) || FACTUUR.test(d.tekst ?? '')) return 'factuur';
    /* Zegt het bestand zelf niets, dan het onderwerp van de mail. */
    if (ANDERS.some(([, woord]) => woord.test(d.onderwerp))) return 'onbekend';
    return FACTUUR.test(d.onderwerp) ? 'factuur' : 'onbekend';
}

export const WAAROM_NIET: Record<Exclude<DocSoort, 'factuur'>, string> = {
    herinnering: 'Dit is een herinnering, niet de factuur zelf.',
    bestelling: 'Dit is een bestelling, nog geen factuur.',
    pakbon: 'Dit is een pakbon, geen factuur.',
    offerte: 'Dit is een offerte, geen factuur.',
    voorwaarden: 'Dit zijn voorwaarden, geen factuur.',
    onbekend: 'Ik kan niet zien of dit een factuur is.',
};
