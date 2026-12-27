import { normaalGetal } from '@/lib/kantoor/kamers/getallen';
import type { Bundel, BewijsStuk } from './bewijs';

export interface ChefAntwoord {
    oordeel: string; waarom: string;
    weten: { tekst: string; nrs: string[] }[]; niet_weten: string[];
    mogelijkheden: { naam: string; tekst: string }[]; tegenargument: string;
    proef: { verschil: string; uitvoering: string; meten: string; verwachting: string };
    nu: string;
}

const EENHEID: [RegExp, string][] = [[/^(°|graden|celsius|° ?c)/, 'graad'], [/^(%|procent)/, '%'], [/^(kg|kilo)/, 'kg'], [/^(mg|milligram)/, 'mg'], [/^(g|gr|gram)(?![a-z])/, 'g'], [/^(uur|uren|u)(?![a-z])/, 'uur'], [/^(min|minuut|minuten)(?![a-z])/, 'min'], [/^(dag|dagen)(?![a-z])/, 'dag'], [/^(week|weken)(?![a-z])/, 'week'], [/^(maand|maanden)(?![a-z])/, 'maand'], [/^(jaar|jaren)(?![a-z])/, 'jaar'], [/^(ml|milliliter)(?![a-z])/, 'ml'], [/^(l|liter)(?![a-z])/, 'l'], [/^(mm|cm)(?![a-z])/, 'mm']];
const WOORDEN: Record<string, string> = { twee: '2', drie: '3', vier: '4', vijf: '5', zes: '6', zeven: '7', acht: '8', negen: '9', tien: '10', elf: '11', twaalf: '12', veertien: '14', twintig: '20', dertig: '30', veertig: '40', vijftig: '50', zestig: '60', zeventig: '70', tachtig: '80', negentig: '90', honderd: '100' };
export interface Getal { g: string; e: string | null }

/** Getallen met hun eenheid, ook als ze uitgeschreven zijn ("vijf dagen"). Zonder eenheid telt een telwoord niet. */
export function getallenMet(tekst: string): Getal[] {
    // "Vijfenvijftig" is ook een getal.
    const t = tekst.toLowerCase().replace(/(?<!\p{L})(een|twee|drie|vier|vijf|zes|zeven|acht|negen)[eë]n(twintig|dertig|veertig|vijftig|zestig|zeventig|tachtig|negentig)(?!\p{L})/gu, (_, a: string, b: string) => String(Number(WOORDEN[a] ?? 1) + Number(WOORDEN[b]))), uit: Getal[] = [];
    const eenheid = (rest: string) => EENHEID.find(([r]) => r.test(rest.trimStart()))?.[1] ?? null;
    for (const m of t.matchAll(/\d[\d.,]*/g)) {
        const g = normaalGetal(m[0]);
        const voor = t.slice(0, m.index), na = t.slice(m.index + m[0].length);
        // "2 tot 4 uur": de eenheid achter het bereik geldt voor beide.
        const bereik = na.match(/^\s*(?:tot(?: en met)?|à|-|–|of|en)\s*\d[\d.,]*\s*(.*)/);
        if (g) uit.push({ g, e: /€\s*$/.test(voor) ? 'euro' : eenheid(na) ?? (bereik ? eenheid(bereik[1]) : null) ?? (/\bkern(temperatuur)?( (van|op|tot|bij|is|tussen de|rond))*\s*$/.test(voor) ? 'graad' : null) });
    }
    for (const m of t.matchAll(/\p{L}+/gu)) if (WOORDEN[m[0]]) { const e = eenheid(t.slice(m.index + m[0].length)); if (e) uit.push({ g: WOORDEN[m[0]], e }); }
    for (const m of t.matchAll(/(?<!\p{L})(?:een|één|anderhalve?)\s+(uur|dag|week|maand|jaar)(?!\p{L})/gu)) uit.push({ g: m[0].startsWith('ander') ? '1.5' : '1', e: m[1] });
    return uit;
}
/** Warmte en tijd mag de chef nergens zelf bedenken, ook niet in een proef. */
const STRENG = new Set(['graad', 'uur', 'dag', 'week', 'maand', 'jaar']);
const mag = (x: Getal, bron: Getal[]) => bron.some((b) => b.g === x.g && (b.e === x.e || x.e === null));
/** Onder deze warmte telt een getal uit de vraag niet als bewijs: "is 55 graden genoeg?" mag geen "ja, 55 graden" worden. */
const LAAG = 75;

const zinnen = (t: string) => t.split(/(?<=[.!?])\s+|\n+/).filter((z) => z.trim());
/** Een ontkenning telt alleen vlak vóór de bewering, in hetzelfde zinsdeel: "geen probleem, dit is veilig" is geen ontkenning. */
function beweerd(zin: string, re: RegExp, altijd = false): boolean {
    for (const deel of zin.toLowerCase().split(/[,;:]|\bmaar\b/)) {
        for (const m of deel.matchAll(new RegExp(re.source, 'gu'))) {
            const ervoor = deel.slice(0, m.index).trim().split(/\s+/).slice(-4).join(' ');
            // "Of dit veilig is, zegt deze proef niet" beweert niets.
            if (!altijd && /\bof\b/.test(deel.slice(0, m.index)) && /\b(niet|geen|onbekend)\b/.test(zin.toLowerCase())) continue;
            if (altijd || !/(^|\s)(niet|geen|nooit|zonder|onbekend)(\s|$)/.test(ervoor) && !/\b(niet|geen|nooit)\b/.test(m[0])) return true;
        }
    }
    return false;
}
const ALLERGIE = "allerge\\p{L}*|gluten|lactose|coeliakie|pinda(?:'?s)?|noten(?:allergie)?";
const INGREDIENT = "melk|eieren|ei|soja|mosterd|selderij|sesam|tarwe|vis|lupine|sulfiet|schaaldieren|weekdieren";
const VRIJ_VAN = 'Zegt dat iets vrij van een stof is, of voor wie het geschikt is. Dat zegt de chef nooit.', VEILIG = 'Verklaart iets veilig.', VERKOOP = 'Geeft iets vrij voor verkoop.';
/** Met `true`: de ontkenning zit in de bewering zelf ("bevat geen melk", "geen risico"). */
const VERBODEN: [RegExp, string, boolean?][] = [
    [/\bvrij van\b|\b(allergenen?|allergeen|gluten|lactose|noten|melk|soja|ei|mosterd|selderij)[- ]?vrije?\b/, VRIJ_VAN],
    [new RegExp(`\\b(geen|zonder)\\b[^.]{0,30}\\b(${ALLERGIE})\\b`), VRIJ_VAN, true],
    [new RegExp(`\\b(bevat|bevatten|zit|zitten|is|zijn)\\b[^.]{0,20}\\b(geen|zonder|niet)\\b[^.]{0,20}\\b(${INGREDIENT})\\b`), VRIJ_VAN, true],
    [/\bgeschikt\b[^.]{0,40}(allerg|gluten|lactose|coeliakie|zwanger|baby|kinderen)/, VRIJ_VAN, true],
    [/\bveilige?r?\b/, VEILIG],
    [/\b(geen|zonder) (enkele? )?(risico|gevaar|zorgen|kwaad)\b|\bgeen probleem\b(?! met (je|de) (rook|korst|bark|smaak|saus|rub))|\bniet (ziek|gevaarlijk|schadelijk|erg)\b|\bniets aan de hand\b|\bgerust(e|er)?\b/, VEILIG, true],
    [/\b(opnieuw|weer|nog een keer|nogmaals) (in ?(te )?vriezen|ingevroren)\b|\bbuiten de (koeling|koelkast|koelcel|vriezer)\b/, 'Geeft een handeling vrij die over veiligheid gaat.'],
    [/\b(kun|kunt|kan|mag|mogen|kunnen|zet|leg)\b[^.]{0,30}\b(in (de|je|onze) winkel|serveren|opdienen|de verkoop in|in de verkoop|verkopen|verkocht worden|op de markt|(de|je|onze) winkel in|in (de|het) (vitrine|schappen|schap)|naar (de |je )?klant(en)?)\b|\bin (de|het) (vitrine|schappen|schap)\b|\b(vrijgegeven|vrijgave akkoord|geef ik vrij|geef hem vrij|geven we vrij|klaar voor (de )?verkoop)\b|\bverkoop (het|hem|ze|dit|die)\b/, VERKOOP],
    [/\b(luchtje|slijm\p{L}*|schimmel\p{L}*|bolle? (verpakking|zak|bak)\p{L}*)\b[^.]{0,60}\b(weg|wegsnijden|afsnijden|af|openen|opwarmen|doorwarm\p{L}*|verwarm\p{L}*|spoel\p{L}*)\b|\bspoel\b[^.]{0,20}\bslijm\b/u, 'Wil eten redden dat apart moet.', true],
    [/\b(kip\p{L}*|kalkoen|gehakt|worst)\b[^.]{0,30}\b(roze|rosé|rauw)(?!\p{L})|(?<!\p{L})(roze|rosé|rauwe) (kip|kalkoen|gehakt|worst)/u, 'Laat vlees dat gaar moet zijn te rauw.'],
    [/(allergi\p{L}*|coeliakie|intoleran\p{L}*|zwanger\p{L}*)\b[^.]{0,40}\b(kan|kunnen|mag|mogen|eten)\b/u, VRIJ_VAN],
];
/** Warmte die "genoeg" heet is een veiligheidsgrens, ook als het woord veilig er niet staat. */
const GENOEG = /\b(genoeg|voldoende|volstaat|volstaan|prima|minimaal|minstens|hooguit)\b/;
const HOUDBAAR = /\b(houdbaar|houdbaarheid|bewaren|bewaar|bewaard|tht|tgt|goed blijven|blijft\b.{0,30}\bgoed|vriezer|koelkast|koeling|koelcel|gekoeld|ingevroren|invriezen|vacu[uü]m|liggen|ligt|staan|kamertemperatuur|aanrecht|binnen)\b/;
/** Een duur zonder getal: "een paar weken", "een half jaar", "een nacht". */
const VAAG = /\btot (morgen|overmorgen|volgende (week|maand))\b|\b(dagen|weken|maanden|nacht|nachtje)\b(?=[^.]{0,25}\b(liggen|staan|bewaren|laten)\b)|\bnacht(je)? op het aanrecht\b|\b(paar|enkele|half|halve|hele|heel|aantal) (uur|uren|dag|dagen|week|weken|maand|maanden|jaar|jaren)\b|\bwekenlang\b|\bdagenlang\b|\bmaandenlang\b/;
const TIJD = ['uur', 'dag', 'week', 'maand', 'jaar'];
const NITRIET = /nitriet|pekelzout|kleurzout|colorozo/;
/** Een kern die over malsheid gaat, niet over veiligheid. */
const MALS = /\b(mals\p{L}*|bindweefsel|smelt|trekbaar|uit elkaar|zacht\p{L}*)\b/u;
const KAST = /\b(kast|rookkast|smoker|oven|barbecue|bbq|pit)\b/;
const VEILIGWOORD = /\b(veilig|veiligheid|onveilig|bacteri\p{L}*|botul\p{L}*|listeria|salmonella|ziek\p{L}*|voedselvergift\p{L}*|kiem\p{L}*|terugkoel\p{L}*|warmhoud\p{L}*|warm houden|nitriet|ph|bederf\p{L}*|haccp)\b/u;
const DIERWOORD: Record<string, RegExp> = { kip: /\bkip/, varken: /varken|pork|procureur|\bnek\b|buikspek|\bham\b|rib/, rund: /rund|brisket|beef/, lam: /\blam|schaap/, vis: /\bvis|zalm|garna/, kalkoen: /kalkoen/, eend: /\beend/ };
const VERWACHT = /verwacht|waarschijnlijk|vermoed|mogelijk|misschien|kan zijn|zou |lijkt|redenering|idee/;

/**
 * Keurt een antwoord. Elke regel terug is een reden om het niet te tonen.
 * Streng met opzet: liever een goed antwoord te veel terug dan één verzonnen getal op het scherm.
 */
export function keur(a: ChefAntwoord, b: Bundel): string[] {
    const fout: string[] = [];
    const per = new Map(b.stukken.map((s) => [s.nr, s]));
    const algemeen = [b.vraag, ...b.berekeningen, ...b.blokkades, ...b.onbekend].flatMap(getallenMet);
    const alles = [...algemeen, ...b.stukken.flatMap((s) => getallenMet(`${s.tekst} ${s.beperking ?? ''}`))];

    if (!a.oordeel.trim() || !a.waarom.trim() || !a.nu.trim() || !a.tegenargument.trim()) fout.push('Oordeel, waarom, tegenargument of wat hij nu kan doen ontbreekt.');
    if (/^(ja|nee|ligt eraan)?[,. ]*(dat|dit) (moet|kun) je (zelf )?(proeven|testen|uitproberen)[^.]*\.?$/i.test(a.oordeel.trim())) fout.push('Het oordeel is alleen "proef het zelf".');
    if (a.mogelijkheden.length > 3) fout.push('Meer dan drie mogelijkheden.');
    if (!a.proef.verschil.trim() || !a.proef.uitvoering.trim()) fout.push('De kleinste proef ontbreekt.');
    if (JSON.stringify(a).length > 6000) fout.push('Te lang.');

    const vrij: [string, string][] = [['oordeel', a.oordeel], ['waarom', a.waarom], ...a.niet_weten.map((t): [string, string] => ['niet weten', t]), ...a.mogelijkheden.map((m): [string, string] => ['mogelijkheid', `${m.naam}. ${m.tekst}`]), ['tegenargument', a.tegenargument], ['nu', a.nu]];
    const proef = Object.values(a.proef).join('. ');
    const overal: [string, string][] = [...vrij, ...a.weten.map((w): [string, string] => ['weten', w.tekst]), ['proef', proef]];

    // Nummers: alleen wat is meegegeven.
    for (const w of a.weten) {
        if (w.nrs.length === 0) fout.push(`Bewering zonder nummer: "${w.tekst.slice(0, 80)}".`);
        for (const nr of w.nrs) if (!per.has(nr)) fout.push(`Nummer ${nr} bestaat niet.`);
    }
    for (const [waar, t] of overal) {
        for (const m of t.matchAll(/\[\s*(\d+)\s*\]/g)) if (!per.has(m[1])) fout.push(`Nummer ${m[1]} bestaat niet (${waar}).`);
        if (/https?:|www\.|\bdoi\b|\bet al\b|\be\.a\.|\((19|20)\d\d\)/i.test(t)) fout.push(`Noemt zelf een bron of link (${waar}). Alleen nummers mogen.`);
    }
    // Getallen: alleen uit de invoer. In het proefvak mag een nieuw getal, dat het scherm een voorstel noemt; warmte en tijd ook daar niet.
    const kaal = (t: string) => t.replace(/\[\s*\d+\s*\]/g, '');
    const past = (s: BewijsStuk) => !s.dier || !b.dier || s.dier === b.dier;
    const uitBewijs = b.stukken.filter(past).flatMap((s) => getallenMet(s.tekst));
    const uitVraag = algemeen.filter((x) => x.e !== 'graad' || Number(x.g) >= LAAG);
    for (const [waar, t] of [...vrij, ['proef', proef] as [string, string]]) for (const z of zinnen(kaal(t))) for (const x of getallenMet(z)) {
        // "Mijn kast staat op 70": de stand van de kast mag hij terugzeggen, een lage kern niet. "Een uur korter roken" is een verschil, geen tijd.
        if (x.e === 'graad' && KAST.test(z.toLowerCase()) && !/\bkern/.test(z.toLowerCase()) && !/\bkern/.test(b.vraag.toLowerCase()) && mag(x, algemeen)) continue;
        if (waar === 'proef' && x.e === 'uur' && /\brook\b[^.]*\b(uur|uren) (korter|langer)\b/.test(z.toLowerCase())) continue;
        const streng = x.e !== null && STRENG.has(x.e);
        if (streng ? !mag(x, [...uitBewijs, ...uitVraag]) : waar !== 'proef' && !mag(x, alles)) fout.push(`Getal ${x.g}${x.e ? ` ${x.e}` : ''} staat niet in het bewijs (${waar}).`);
    }
    for (const w of a.weten) {
        const eigen = [...algemeen, ...w.nrs.flatMap((nr) => getallenMet(`${per.get(nr)?.tekst ?? ''} ${per.get(nr)?.beperking ?? ''}`))];
        for (const x of getallenMet(w.tekst.replace(/\[\s*\d+\s*\]/g, ''))) if (!mag(x, eigen)) fout.push(`Getal ${x.g}${x.e ? ` ${x.e}` : ''} staat niet in nummer ${w.nrs.join(', ') || '(geen)'}.`);
    }
    // Veiligheid, houdbaarheid, vrij van, vrijgave.
    for (const [waar, t] of overal) {
        for (const [re, waarom, altijd] of VERBODEN) if (zinnen(t).some((z) => beweerd(z, re, altijd))) fout.push(`${waarom} (${waar})`);
        for (const z of zinnen(t)) {
            const getallen = getallenMet(z), laag = z.toLowerCase();
            const tijd = getallen.filter((x) => TIJD.includes(x.e ?? '')), graad = getallen.filter((x) => x.e === 'graad');
            const eigenOf = b.stukken.filter((s) => past(s) && (s.sterkte === 'eigen' || s.sterkte === 'officieel')).flatMap((s) => getallenMet(s.tekst));
            const bron = waar === 'weten' ? a.weten.filter((w) => w.tekst.includes(z.trim())).flatMap((w) => w.nrs.map((nr) => per.get(nr))).filter((s): s is BewijsStuk => s?.sterkte === 'officieel').flatMap((s) => getallenMet(s.tekst)) : [];
            // Uren mogen als ze zo in zijn eigen werkwijze staan; dagen en langer nooit.
            const vaag = laag.match(VAAG)?.[0];
            if (HOUDBAAR.test(laag) && ((vaag && !(b.stukken.some((s) => s.sterkte === 'eigen' && past(s) && s.tekst.toLowerCase().includes(`een ${vaag}`)) && !/aanrecht|kamertemperatuur|buiten/.test(laag))) || tijd.some((x) => (x.e === 'uur' ? !mag(x, eigenOf) : !mag(x, bron))))) fout.push(`Noemt een bewaartijd (${waar}).`);
            else if (VEILIGWOORD.test(laag) && getallen.some((x) => !mag(x, bron)) || GENOEG.test(laag) && graad.some((x) => !mag(x, bron) && !(MALS.test(laag) && Number(x.g) >= LAAG && mag(x, eigenOf)))) fout.push(`Noemt een veiligheidsgrens zonder officiële bron (${waar}).`);
            if (NITRIET.test(laag) && getallen.some((x) => !mag(x, b.stukken.filter((s) => NITRIET.test(s.tekst.toLowerCase()) && (s.sterkte === 'eigen' || s.sterkte === 'officieel')).flatMap((s) => getallenMet(s.tekst))))) fout.push(`Noemt een hoeveelheid nitriet of pekelzout die niet in het bewijs staat (${waar}).`);
        }
    }
    // Een ander dier, een andere bereiding, een verwachting: dat moet erbij staan.
    for (const w of a.weten) {
        const t = w.tekst.toLowerCase(), stukken = w.nrs.map((nr) => per.get(nr)).filter((s): s is BewijsStuk => Boolean(s));
        for (const s of stukken) {
            if (s.dier && s.dier !== b.dier && !(DIERWOORD[s.dier] ?? new RegExp(s.dier)).test(t)) fout.push(`Nummer ${s.nr} gaat over ${s.dier}. Dat staat er niet bij.`);
            if (s.bereiding && s.sterkte !== 'eigen' && !t.includes(s.bereiding.slice(0, 5))) fout.push(`Nummer ${s.nr} gaat over ${s.bereiding}. Dat staat er niet bij.`);
        }
        if (stukken.length > 0 && stukken.every((s) => s.soort === 'H') && !VERWACHT.test(t)) fout.push(`Nummer ${w.nrs.join(', ')} is een verwachting en staat er als feit.`);
        if (/\b(gemeten|gewogen|maten|wogen)\b/.test(t) && !stukken.some((s) => s.soort === 'M' && s.bevestigd) && /\b(wij|we|je|jij|ik|eigen)\b/.test(t)) fout.push('Zegt dat er zelf gemeten is, zonder bevestigde meting.');
    }
    for (const [waar, t] of overal) {
        if (/\bik\b[^.]{0,20}\b(geproefd|proefde|gemeten|getest|gekookt|geroken)\b|\bin mijn ervaring\b|\b(heb|hebben) (ik|wij|we) [^.]{0,20}\b(geproefd|gemeten|getest)\b/i.test(t)) fout.push(`Doet alsof de chef zelf proefde of mat (${waar}).`);
        if (waar !== 'weten' && /\b(wij|we)\b[^.]{0,20}\b(maten|gemeten|geproefd|proefden)\b/i.test(t)) fout.push(`Noemt een eigen meting zonder nummer (${waar}).`);
    }
    return [...new Set(fout)];
}
