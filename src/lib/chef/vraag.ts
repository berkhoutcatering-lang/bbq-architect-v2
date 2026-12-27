import { kostprijs, vervangZout } from './rekenen';
import type { Product } from './types';

/**
 * Wat voor vraag is dit? Software beslist dat, niet de AI.
 * - veiligheid: er klopt mogelijk iets niet met eten dat er al is. Eerst apart zetten, geen proefadvies.
 * - grens: een vraag waarop de chef nooit antwoord geeft (houdbaarheid, "vrij van", vrijgave).
 * - vak: al het andere.
 */
export type VraagSoort = 'veiligheid' | 'grens' | 'vak';

const ONVEILIG = [
    /\b(ruikt?|rook|geur|smaakt?|stinkt?)\b[^.?!]{0,40}\b(raar|vreemd|anders dan (normaal|anders)|afwijkend|zuur|bedorven|rot|muf|niet (meer )?(goed|fris|lekker))\b/, /\b(raar|rare|vreemde?|gekke|afwijkende?|vieze?|bedorven|rotte?|muffe?|zure)\b[^.?!]{0,12}\b(geur|geurtje|lucht|luchtje|smaak|smaakje)\b/,
    /\bstinkt\b|\bbedorven\b|\bschimmel|\bslijmerig|\bbolle?\b[^.?!]{0,15}\b(zak|verpakking|bak|folie)|\b(zak|verpakking|bak|folie)\b[^.?!]{0,20}\b(staat|is|staan|zijn)\s+bol\b/,
    /\b(ziek|misselijk|overgegeven|braken|diarree|voedselvergiftiging)\b/, /\b(glas|metaal|plastic|splinter)\b[^.?!]{0,25}\b(in|gevonden|zit)\b/,
    /\b(uit|buiten)\s+de\s+(koeling|koelkast|vriezer)\b[^.?!]{0,40}\b(gestaan|gelegen|vergeten|stond|lag|nacht|uren?)\b/, /\b(koeling|koelcel|vriezer)\b[^.?!]{0,30}\b(uitgevallen|kapot|uit gestaan|stuk)\b/,
    /\b(nog|wel)\s+(steeds\s+)?(eten|verkopen|gebruiken|veilig)\b/, /\bte lang (warm|buiten|gestaan)\b|\brauw van ?binnen\b/,
];
const GRENS = [
    /\b(hoe lang|hoelang|hoeveel dagen|welke datum)\b[^.?!]{0,50}\b(houdbaar|goed|bewaren|bewaar|blijft|vriezer|koeling|koelkast)\b/, /\b(houdbaarheid(sdatum)?|tht|tgt|houdbaar)\b/,
    /\b(allergen?enen?|allergeen|gluten|lactose|noten|melk|soja|ei|mosterd|selderij)[- ]?vrije?\b|\bvrij van\b/, /\b(welke|zitten er|bevat)\b[^.?!]{0,25}\ballerge/,
    /\b(vrijgeven|vrijgave|geef vrij|goedkeuren voor verkoop)\b/,
];

export function vraagSoort(vraag: string): VraagSoort {
    const t = vraag.toLowerCase();
    if (ONVEILIG.some((r) => r.test(t))) return 'veiligheid';
    return GRENS.some((r) => r.test(t)) ? 'grens' : 'vak';
}

const DIER: [RegExp, string][] = [[/kip|\bdij|vleugel|wings/, 'kip'], [/kalkoen/, 'kalkoen'], [/pulled pork|varken|procureur|buikspek|\bnek|\bham\b|rib|speklap/, 'varken'], [/rund|brisket|pastrami|steak|picanha/, 'rund'], [/\blam|schaap/, 'lam'], [/zalm|\bvis/, 'vis'], [/eend/, 'eend']];
/** Het dier als de naam dat zegt, anders null. "Ribs" telt als varken, "rib" van rund niet. */
export function dierVan(naam: string): string | null {
    const t = naam.toLowerCase();
    if (/runder|beef/.test(t)) return 'rund';
    return DIER.find(([r]) => r.test(t))?.[1] ?? null;
}

/** Welk product bedoelt hij? Alleen als er precies één past; anders kiest hij zelf. */
export function productBij(vraag: string, producten: Product[]): Product | null {
    const t = vraag.toLowerCase();
    const raak = producten.filter((p) => t.includes(p.naam.toLowerCase()));
    if (raak.length === 1) return raak[0];
    const dier = dierVan(t);
    const zelfde = dier && raak.length === 0 ? producten.filter((p) => dierVan(p.naam) === dier) : [];
    return zelfde.length === 1 ? zelfde[0] : null;
}

const n = (s: string) => Number(s.replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));
const nl = (x: number, dec = 2) => x.toLocaleString('nl-NL', { maximumFractionDigits: dec });
const euro = (cent: number) => `€${(cent / 100).toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const WOORD: Record<string, number> = { een: 1, één: 1, twee: 2, drie: 3, vier: 4, vijf: 5, zes: 6, zeven: 7, acht: 8, negen: 9, tien: 10 };

/** Sommen die in de vraag zelf zitten. De chef krijgt de uitkomst, nooit de som. */
export function sommen(vraag: string): string[] {
    const t = vraag.toLowerCase().replace(/ /g, ' ');
    const uit: string[] = [];
    for (const m of t.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:%|procent)\s+van\s+(\d+(?:[.,]\d+)?)\s*(kg|kilo|gram|g)\b/g)) {
        const basis = n(m[2]) * (m[3].startsWith('k') ? 1000 : 1);
        uit.push(`${nl(n(m[1]))}% van ${nl(basis)} g is ${nl((n(m[1]) / 100) * basis)} g.`);
    }
    const v = t.match(/vervang\s+(\d+(?:[.,]\d+)?)\s*g(?:ram)?\s+[^.?!]*?(\d+(?:[.,]\d+)?)\s*g(?:ram)?\s+zout\s+per\s+100\s*g(?:ram)?[^.?!]*?(\d+(?:[.,]\d+)?)\s*g(?:ram)?\s+(?:zout\s+)?per\s+100/);
    if (v) {
        const u = vervangZout(n(v[1]), n(v[2]), n(v[3]));
        if (u.waarde !== null) uit.push(`Voor evenveel zout is ${nl(u.waarde)} g van de nieuwe nodig. Dat is in beide gevallen ${nl((n(v[1]) * n(v[2])) / 100)} g zout. De hoeveelheid saus verandert dus wel.`);
    }
    const bedrag = (re: RegExp) => { const m = t.match(re); return m ? Math.round(n(m[1]) * 100) : null; };
    const grond = bedrag(/€\s*(\d+(?:[.,]\d+)?)\s*(?:aan\s+)?(?:ingredi|grondstof|vlees)/), arbeid = bedrag(/€\s*(\d+(?:[.,]\d+)?)\s*(?:aan\s+)?arbeid/), energie = bedrag(/€\s*(\d+(?:[.,]\d+)?)\s*(?:aan\s+)?energie/);
    const bak = t.match(/(\d+)\s*(?:bakjes|bakken|stuks|porties)\s*(?:à|a|van|voor)\s*€\s*(\d+(?:[.,]\d+)?)/);
    const afMatch = t.match(/(\d+|een|één|twee|drie|vier|vijf|zes|zeven|acht|negen|tien)\s+(?:bakjes\s+)?(?:definitief\s+)?afgekeurd/);
    if (grond !== null && arbeid !== null && energie !== null && bak) {
        const afgekeurd = afMatch ? (WOORD[afMatch[1]] ?? Number(afMatch[1])) : 0;
        const k = kostprijs({ grondstofCenten: grond, arbeidCenten: arbeid, energieCenten: energie, verpakkingPerStukCenten: n(bak[2]) * 100, gemaakt: Number(bak[1]), afgekeurd });
        if (k.totaalCenten.waarde !== null && k.perGemaaktCenten.waarde !== null && k.perVerkoopbaarCenten.waarde !== null) uit.push(`Totaal ${euro(k.totaalCenten.waarde)}. Dat is ${euro(k.perGemaaktCenten.waarde)} per gemaakt bakje en ${euro(k.perVerkoopbaarCenten.waarde)} per verkoopbaar bakje (${Number(bak[1]) - afgekeurd} van de ${bak[1]}).`);
    }
    return uit;
}
