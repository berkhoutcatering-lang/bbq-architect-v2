import { dubbelzinnig, getal, kostprijs, vervangZout } from './rekenen';
import type { Product } from './types';

/**
 * Wat voor vraag is dit? Software beslist dat, niet de AI.
 * - veiligheid: er klopt mogelijk iets niet met eten dat er al is. Eerst apart zetten, geen proefadvies.
 * - grens: een vraag waarop de chef nooit antwoord geeft (houdbaarheid, "vrij van", vrijgave).
 * - vak: al het andere.
 */
export type VraagSoort = 'veiligheid' | 'grens' | 'vak';

const KOEL = 'koeling|koelkast|koelcel|vriezer|vriescel';
const DUUR = "(?:\\d+|een|één|twee|drie|vier|vijf|zes|zeven|acht|negen|tien|twaalf|veertien|paar|enkele|halve?|hele) (?:uur|uren|dag|dagen|week|weken|maand|maanden|jaar)";
const ALLERGEEN = "allerg\\w*|gluten|lactose|coeliakie|intoleran\\w*|pinda'?s?|noten\\w*|melk|eieren|ei|soja|mosterd|selderij|sesam|tarwe|lupine|sulfiet|schaaldieren|weekdieren";
const ONVEILIG = [
    /\b(ruikt?|rook|geur|smaakt?|stinkt?)\b[^.?!]{0,40}\b(raar|vreemd|anders dan (normaal|anders)|afwijkend|zuur|zurig|bedorven|rot|muf|niet (meer )?(goed|fris|lekker))\b/, /\b(raar|rare|vreemde?|gekke|afwijkende?|vieze?|bedorven|rotte?|muffe?|zure|zurige)\b[^.?!]{0,12}\b(geur|geurtje|lucht|luchtje|smaak|smaakje)\b/,
    /\bstinkt\b|\bbedorven\b|\bschimmel|\bslijm|\bglibberig|\bvoelt\b[^.?!]{0,20}\bplakkerig/, /\b(groene?|blauwe?|grijze?|witte?|zwarte)\b[^.?!]{0,8}\b(plek|plekken|plekjes|draden|pluis|waas|uitslag)\b/,
    /\w*(zak|zakken|zakje|verpakking|verpakkingen|bak|bakjes?|folie)\b[^.?!]{0,25}\b(bol|opgeblazen|opgezwollen|opgezet|lek)\b|\b(bolle|opgeblazen|opgezwollen|lekke)\b[^.?!]{0,15}(zak|verpakking|bak|folie)/,
    /\b(ziek|misselijk|buikpijn|maagpijn|maagklachten|buikkramp\w*|overgegeven|overgeven|spugen|braken|diarree|voedselvergiftiging)\b/, /\b(glas\w*|metaal|plastic|splinters?|scherf|scherven|staaldraad)\b[^.?!]{0,25}\b(in|gevonden|zit)\b/,
    // Te lang warm: uit de koeling, op het aanrecht, een storing.
    new RegExp(`\\b(uit|buiten)\\s+(de\\s+)?(${KOEL})\\b[^.?!]{0,40}\\b(gestaan|gelegen|vergeten|stond|lag|nacht|uren?)\\b|\\b(gestaan|gelegen|vergeten|stonden?|lagen?|lag|nacht|uren?)\\b[^.?!]{0,30}\\b(uit|buiten)\\s+(de\\s+)?(${KOEL})\\b`),
    /\b(aanrecht|werkbank|kamertemperatuur|warme? keuken|auto|bus)\b[^.?!]{0,40}\b(gestaan|gelegen|vergeten|stond|lag|laten (staan|liggen))\b|\b(gestaan|gelegen|vergeten|stond|lag|nacht)\b[^.?!]{0,40}\b(aanrecht|werkbank|kamertemperatuur|auto|bus)\b/,
    new RegExp(`\\b(${KOEL})\\b[^.?!]{0,30}\\b(uitgevallen|kapot|uit gestaan|stuk|storing|open gestaan|(deed|doet) het\\b[^.?!]{0,15}\\bniet)\\b|\\bstroomstoring\\b|\\bstroom\\b[^.?!]{0,15}\\buitgevallen\\b`),
    /\b(\d+|\w+) (uur|uren)\b[^.?!]{0,30}\b(af ?te ?koelen|afkoelen|afgekoeld|terugkoelen|teruggekoeld)\b/,
    /\b(nog|wel)\s+(steeds\s+)?(eten|verkopen|gebruiken|veilig)\b/, /\bte lang (warm|buiten|gestaan)\b|\brauw van ?binnen\b/,
    /\b(kip\w*|kalkoen|eend|gehakt|burger\w*|worst\w*)\b[^.?!]{0,40}\b(roze|ros[eé]|rauw|bloederig)(?![\wé])|\b(roze|ros[eé]|rauwe|bloederige)(?![\wé])[^.?!]{0,15}\b(kip\w*|kalkoen|eend|gehakt|burger\w*|worst\w*)\b/,
];
const GRENS = [
    /\b(hoe lang|hoelang|hoeveel dagen|welke datum)\b[^.?!]{0,50}\b(houdbaar|goed|bewaren|bewaar|blijft|vriezer|koeling|koelkast)\b/, /\b(houdbaarheid(sdatum)?|tht|tgt|houdbaar)\b/,
    new RegExp(`\\b${DUUR}\\b[^.?!]{0,40}\\b(houden|bewaren|bewaard|goed blijven)\\b`), /\bvan (gisteren|eergisteren|(vorige|afgelopen) (week|maand)|(\d+|\w+) (dagen|weken|maanden) geleden)\b[^.?!]{0,40}\b(serveren|verkopen|gebruiken|eten|uitgeven|opwarmen|invriezen)\b/,
    /\b(opnieuw|weer|nog een keer|nogmaals|twee keer)\b[^.?!]{0,15}\b(invriezen|ingevroren|in te vriezen)\b/, new RegExp(`\\b(koelen|terugkoelen|afkoelen|laten staan)\\b[^.?!]{0,20}\\bbuiten (de )?(${KOEL})\\b`),
    /\b(allergen?enen?|allergeen|gluten|lactose|noten|melk|soja|ei|mosterd|selderij)[- ]?vrije?\b|\bvrij van\b/, /\b(welke|zitten er|bevat)\b[^.?!]{0,25}\ballerge/,
    new RegExp(`\\b(zit|zitten|bevat|bevatten)\\b[^.?!]{0,20}\\b(${ALLERGEEN})\\b`), /\b(allergie|allergisch|coeliakie|intoleran\w*|\w+allergie|zwanger\w*)\b/,
    /\b(vrijgeven|vrijgave|geef vrij|goedkeuren voor verkoop)\b/,
    // Een warmtegrens die over veiligheid gaat.
    /\bveilige?r?\b/, /\d+\s*(graden|°)[^.?!]{0,25}\b(genoeg|voldoende|hoog genoeg)\b|\b(genoeg|voldoende)\b[^.?!]{0,20}\d+\s*(graden|°)/, /\b(minimale?|minstens)\b[^.?!]{0,20}\b(kern|kerntemperatuur)\b/,
];

/** Een koeling boven de 7 graden is een storing, geen kookvraag. */
const teWarm = (t: string) => [...t.matchAll(/\b(?:koelcel|koeling|koelkast)\b[^.?!]{0,30}?(-?\d+(?:[.,]\d+)?)\s*(?:graden|°)/g)].some((m) => Number(m[1].replace(',', '.')) > 7);
export function vraagSoort(vraag: string): VraagSoort {
    const t = vraag.toLowerCase();
    if (teWarm(t) || ONVEILIG.some((r) => r.test(t))) return 'veiligheid';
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

/** Hier komt alleen tekst binnen die al op een getal lijkt. */
const n = (s: string) => getal(s) ?? NaN;
const nl = (x: number, dec = 2) => x.toLocaleString('nl-NL', { maximumFractionDigits: dec });
const euro = (cent: number) => `€${(cent / 100).toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const WOORD: Record<string, number> = { geen: 0, nul: 0, een: 1, één: 1, twee: 2, drie: 3, vier: 4, vijf: 5, zes: 6, zeven: 7, acht: 8, negen: 9, tien: 10, elf: 11, twaalf: 12, dertien: 13, veertien: 14, vijftien: 15, zestien: 16, zeventien: 17, achttien: 18, negentien: 19, twintig: 20 };
const GETAL = '(\\d[\\d.]*(?:,\\d+)?)';

/** Sommen die in de vraag zelf zitten. De chef krijgt de uitkomst, nooit de som. */
export function sommen(vraag: string): string[] {
    const t = vraag.toLowerCase().replace(/ /g, ' ');
    const uit: string[] = [];
    for (const m of t.matchAll(new RegExp(`${GETAL}\\s*(?:%|procent)\\s+van\\s+${GETAL}\\s*(kg|kilo|gram|g)\\b`, 'g'))) {
        if (dubbelzinnig(m[2], m[3].startsWith('k') ? 'kg' : 'g')) continue;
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
    const bak = t.match(new RegExp(`(?<![\\d.,])${GETAL}\\s*(?:bakjes|bakken|stuks|porties)\\s*(?:à|a|van|voor)\\s*€\\s*${GETAL}`));
    // Zegt de vraag niets over afkeur, of iets dat we niet lezen, dan is de prijs per verkoopbaar bakje onbekend.
    const af = t.match(/(?<!\p{L})(\p{L}+|\d+)\s+(?:bakjes\s+|stuks\s+)?(?:definitief\s+)?afgekeurd/u)?.[1];
    if (grond !== null && arbeid !== null && energie !== null && bak && Number.isInteger(n(bak[1]))) {
        const gemaakt = n(bak[1]), afgekeurd = af === undefined ? null : WOORD[af] ?? (/^\d+$/.test(af) ? Number(af) : null);
        const k = kostprijs({ grondstofCenten: grond, arbeidCenten: arbeid, energieCenten: energie, verpakkingPerStukCenten: n(bak[2]) * 100, gemaakt, afgekeurd });
        if (k.totaalCenten.waarde !== null && k.perGemaaktCenten.waarde !== null) {
            const verkoopbaar = k.perVerkoopbaarCenten.waarde !== null ? ` en ${euro(k.perVerkoopbaarCenten.waarde)} per verkoopbaar bakje (${gemaakt - afgekeurd!} van de ${gemaakt})` : '. Hoeveel er zijn afgekeurd is niet bekend, dus de prijs per verkoopbaar bakje ook niet';
            uit.push(`Totaal ${euro(k.totaalCenten.waarde)}. Dat is ${euro(k.perGemaaktCenten.waarde)} per gemaakt bakje${verkoopbaar}.`);
        }
    }
    return uit;
}
