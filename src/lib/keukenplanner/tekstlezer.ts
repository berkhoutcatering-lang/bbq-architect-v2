/**
 * Van de bereiding die al bij een gerecht staat naar een voorstel voor stappen. Zonder AI en zonder database: alleen lezen wat er staat.
 *
 * De zin blijft letterlijk. Een tijd of temperatuur komt er alleen in als die in díe zin staat en maar één ding kan betekenen; bij twijfel
 * blijft het veld leeg en zegt `let` waarom. Allergenen, houdbaarheid, partij en meetgrenzen (ook de kern) worden hier nooit gevuld:
 * die blijven gewoon in de zin staan.
 */
import { minutenZin } from './duur';
import { controleer, duurUitKeuze, herhalingUitKeuze, toezichtUitKeuze, HITTE_OF_WACHTEN, type Voorstel, type VoorstelStap } from './ontleder';
import { stappenUitTekst, zonderNummer } from './stappenUitTekst';

export interface ReceptTekst {
    naam: string;
    porties?: number | null;
    bereidingswijze?: string | null;
    /** `gerechten.battle_plan_steps` */
    battlePlan?: unknown;
    /** De bouwstenen van het gerecht met hun eigen `preparation_steps`. */
    bouwstenen?: { naam: string; stappen: unknown }[];
}

export interface GelezenStap {
    nr: number;
    tekst: string;
    /** Van welke bouwsteen deze stap komt; leeg = van het gerecht zelf. */
    bouwsteen: string | null;
    bewerking: string | null;
    actiefMin: number | null;
    passiefMin: number | null;
    tempC: number | null;
    toezicht: boolean;
    /** Nummer van de stap die eerst klaar moet zijn. */
    na: number | null;
    /** Waarom de tijd leeg bleef terwijl er wel iets over tijd staat. */
    let: string | null;
}

/** Wat er in een lijst met stappen staat, los van hoe hij bewaard is. */
function losseStappen(v: unknown): string[] {
    if (typeof v === 'string') {
        try { const lijst = JSON.parse(v); if (Array.isArray(lijst)) return losseStappen(lijst); } catch { /* gewone tekst */ }
        return stappenUitTekst(v);
    }
    if (!Array.isArray(v)) return [];
    return v.flatMap((s) => {
        const o = (s ?? {}) as { tekst?: unknown; text?: unknown };
        const t = typeof s === 'string' ? s : typeof o.tekst === 'string' ? o.tekst : typeof o.text === 'string' ? o.text : '';
        return zonderNummer(t) ? [zonderNummer(t)] : [];
    });
}

/* Vorm in de zin → één woord per bewerking. Bewust kort: wat hier niet in staat blijft leeg. */
const BEWERKING: Record<string, string> = Object.fromEntries(Object.entries({
    snijden: 'snijd snij snijden', snipperen: 'snipper snipperen', hakken: 'hak hakken', raspen: 'rasp raspen', schillen: 'schillen', pellen: 'pel pellen',
    wassen: 'was wassen', mengen: 'meng mengen', roeren: 'roer roeren', kneden: 'kneed kneden', pureren: 'pureer pureren', mixen: 'mix mixen',
    inwrijven: 'inwrijven', insmeren: 'insmeren', pullen: 'pull pullen', vormen: 'vormen', oprollen: 'oprollen', portioneren: 'portioneer portioneren',
    proeven: 'proef proeven', afsmaken: 'afsmaken', garneren: 'garneer garneren', serveren: 'serveer serveren', verpakken: 'verpakken',
    roken: 'rook roken smoken', garen: 'gaar garen', sudderen: 'sudder sudderen', koken: 'kook koken', inkoken: 'inkoken', reduceren: 'reduceer reduceren',
    bakken: 'bak bakken', fruiten: 'fruit fruiten', grillen: 'grill grillen', smoren: 'smoor smoren', stoven: 'stoof stoven', braden: 'braad braden',
    verhitten: 'verhit verhitten', opwarmen: 'opwarmen', frituren: 'frituur frituren', pocheren: 'pocheer pocheren', blancheren: 'blancheer blancheren',
    roosteren: 'rooster roosteren', karamelliseren: 'karamelliseer karamelliseren', rusten: 'rusten', marineren: 'marineer marineren', pekelen: 'pekel pekelen',
    koelen: 'koelen afkoelen', terugkoelen: 'terugkoelen', rijzen: 'rijzen', uitlekken: 'uitlekken', weken: 'week weken',
}).flatMap(([soort, vormen]) => vormen.split(' ').map((v) => [v, soort])));
/* Dit zijn in een recept bijna altijd dingen: de rook, een pekel, het fruit. Alleen vooraan met iets erachter is het een opdracht: "Rook het vlees", "Rook 8 uur". */
const OOK_EEN_DING = new Set(['rook', 'pekel', 'fruit', 'bak', 'was', 'grill', 'rooster', 'mix', 'hak', 'gaar', 'week', 'weken', 'proef']);
const MAAKT_OPDRACHT = new Set(['de', 'het', 'een', 'alle', 'alles', 'dit', 'deze', 'hem', 'ze', 'uur', 'minuten', 'min']);

/** De ene bewerking die de zin noemt. Noemt hij er twee verschillende of geen, dan leeg. */
export function bewerkingVan(zin: string): string | null {
    const klein = zin.toLowerCase(), woorden = [...klein.matchAll(/[a-zà-ÿ]+/g)];
    const gevonden = new Set(woorden.flatMap(({ 0: w, index }, i) => {
        if (!BEWERKING[w]) return [];
        if (!OOK_EEN_DING.has(w)) return [BEWERKING[w]];
        if (i === 0) return MAAKT_OPDRACHT.has(woorden[1]?.[0] ?? '') ? [BEWERKING[w]] : [];
        /* "Snijd in plakken en bak 10 minuten": er komt een tweede bewerking bij, of het is een ding. Dan weten we het niet. */
        return /(?:[,;]|\ben|\bdan|\bdaarna)\s*$/.test(klein.slice(0, index)) ? ['?'] : [];
    }));
    return gevonden.size === 1 && !gevonden.has('?') ? [...gevonden][0] : null;
}

const EENHEID = '(?:minuten|minuut|min|uren|uur|seconden|sec|dagen|dag|weken)';
const GETAL_TIJD = new RegExp(`\\d+(?:[.,]\\d+)?\\s*${EENHEID}\\b`, 'gi');
const BEREIK = new RegExp(`\\d\\s*${EENHEID}?\\s*(?:-|–|—|à|a|tot|of|/)\\s*\\d+(?:[.,]\\d+)?\\s*${EENHEID}\\b`, 'i');
const TIJD_IN_WOORDEN = /\b(half|halve|halfuur|anderhalf|anderhalve|kwartier|nacht|etmaal|dag|dagen|(?:een|de|\d+) week|uur|uren|uurtjes?|minuut|minuten|kwartiertje)\b|\d\s*(?:u\d*|h|m)\b|\d\s*['′]/i;
const HERHALING = /\b(?:elke|elk|iedere|ieder|om de)\s+(?:\d|half|halve|kwartier|uur|paar|minuut)/i;
/* Een klok, een grens of een deel van het geheel is geen duur van deze stap. */
const GEEN_DUUR = new RegExp([
    '\\d{1,2}[:.,]\\d{2}\\s*(?:uur|uren)', '\\b(?:om|vanaf|tegen|voor|rond|tot|binnen|na|laatste|eerste|min|minimaal|minstens|max|maximaal|hooguit|hoogstens|tenminste|korter dan|langer dan|meer dan)\\.?\\s+(?:de\\s+)?\\d',
    '\\bper\\s+(?:kilo|kg|stuk|portie|\\d)', '\\b(?:kant|kanten|zijde|zijden|weerszijden)\\b', '\\d\\s*(?:x|×|keer|maal)\\s*\\d', '\\b(?:vooraf|tevoren|van te voren|voor het serveren|voor gebruik)\\b', '\\b(?:houdbaar|houdbaarheid|bewaar|bewaren|bewaart)\\b',
].join('|'), 'i');
/* Dan gaat de tijd over iets anders dan deze stap, of hij is er maar een deel van. */
const TWIJFEL = new RegExp(`\\b(?:${[
    'voor', 'voordat', 'alvorens', 'na', 'nadat', 'per', 'of', 'tot', 'totdat', 'om', 'eerder', 'later', 'langer', 'korter', 'extra', 'eventueel', 'zeker', 'ruim', 'bijna', 'volgende', 'halverwege',
    'nog eens', 'nogmaals', 'opnieuw', 'weer', 'herhaal', 'herhalen', 'keer', 'maal', '\\w+maal', 'beide', 'start', 'begin', 'beginnen', 'totaal', 'tht', 'tgt', '\\w*bewaar\\w*', 'bewaren', '\\w*houdba\\w*', 'vacu[uü]m\\w*', 'bereidingstijd',
    'nooit', 'niet', 'geen', 'aangegeven', 'verpakking',
    'twee', 'drie', 'vier', 'vijf', 'zes', 'zeven', 'acht', 'negen', 'tien', 'elf', 'twaalf', 'vijftien', 'twintig', 'dertig', 'veertig',
].join('|')})\\b|[+?<>≤≥]`, 'i');
/* Meteen achter de tijd mag alleen staan wat hem de duur van de stap laat: het eind, een leesteken, de bewerking of een gewoon woordje. */
const ERNA = new Set(['op', 'in', 'met', 'bij', 'onder', 'zonder', 'aan', 'door', 'en', 'laten', 'lang', 'staan', 'weg', 'wegzetten', 'trekken', 'drogen', 'afgedekt', 'ingepakt', 'zachtjes', 'rustig', 'langzaam', 'goed', 'gaar', 'de', 'het', 'een', 'dan', 'daarna']);
/* Een getal dat geen tijd is: graden of een gewicht mag, de rest maakt de tijd onzeker ("1 uur 30", "in 3 stukken"). */
const GRADEN_OF_GEWICHT = /\d+(?:[.,]\d+)?\s*(?:°\s*C?\b|°|graden\b|%|(?:g|gr|gram|kg|kilo|ml|cl|dl|l|liter)\b)/gi;
function isDuurVanStap(zin: string, tijd: string): boolean {
    const plek = zin.indexOf(tijd), erna = zin.slice(plek + tijd.length), rest = `${zin.slice(0, plek)} ${erna}`;
    if (TWIJFEL.test(rest) || /\d/.test(rest.replace(GRADEN_OF_GEWICHT, ' '))) return false;
    const woord = /^\s*([a-zà-ÿ]+)/i.exec(erna)?.[1].toLowerCase();
    return woord ? ERNA.has(woord) || woord in BEWERKING : /^\s*(?:$|[.,;:()!–—-])/.test(erna);
}

/** De tijd die in de zin staat, in minuten; anders leeg met de reden erbij. */
export function leesTijd(zin: string): { min: number | null; let: string | null } {
    const tijden = zin.match(GETAL_TIJD) ?? [];
    if (herhalingUitKeuze(zin) != null || HERHALING.test(zin)) return { min: null, let: 'Dit moet je steeds herhalen; hoe lang het per keer duurt staat er niet.' };
    if (!tijden.length) return { min: null, let: TIJD_IN_WOORDEN.test(zin) ? 'Er staat wel iets over tijd, maar geen getal.' : null };
    if (BEREIK.test(zin)) return { min: null, let: 'Er staat een tijd van-tot.' };
    if (tijden.length > 1) return { min: null, let: 'Er staan meer tijden in deze stap.' };
    if (TIJD_IN_WOORDEN.test(zin.replace(GETAL_TIJD, ' '))) return { min: null, let: 'Er staan meer tijden in deze stap.' };
    if (GEEN_DUUR.test(zin) || !isDuurVanStap(zin, tijden[0])) return { min: null, let: 'Er staat een tijd, maar het is niet zeker dat de stap zo lang duurt.' };
    const [, getal, eenheid] = /^(\d+(?:[.,]\d+)?)\s*(\D+)$/.exec(tijden[0])!;
    const maal = /^min/i.test(eenheid) ? null : /^u/i.test(eenheid) ? 60 : /^dag/i.test(eenheid) ? 1440 : /^weken/i.test(eenheid) ? 10080 : 0;
    /* Hele minuten en uren leest dezelfde regel als de receptlezer; kommagetallen en dagen kent die niet. */
    const min = maal === null || (maal === 60 && !/[.,]/.test(getal)) ? (/[.,]/.test(getal) ? null : duurUitKeuze(tijden[0])) : Number(getal.replace(',', '.')) * maal;
    return min && Number.isInteger(min) ? { min, let: null } : { min: null, let: 'De tijd die er staat is niet in hele minuten te lezen.' };
}

const TOESTEL = '(?:(?:hetelucht|stoom|rook)?oven|bbq|barbecue|smoker|kamado|grill|grillplaat|bakplaat|frituur|frituurpan|friteuse|vet|frituurvet|olie|steamer|waterbad)';
const VERHIT = '(?:rook|roken|smoken|garen|bak|bakken|grill|grillen|braad|braden|rooster|roosteren|frituur|frituren|stoof|stoven|pocheer|pocheren|konfijten|voorverwarmen)';
/* De stand staat achter het toestel ("Oven 180 graden") of achter "op" of "bij", in hetzelfde stukje zin als het toestel of de bewerking. */
const STAND = new RegExp(`\\b(?:${TOESTEL}\\s*[:(]?\\s*|(?:${TOESTEL}|${VERHIT})\\b(?:(?!\\ben\\b)[^,;.])*?\\b(?:op|bij)\\s+(?:ca\\.?\\s*|circa\\s+|ongeveer\\s+)?)\\d{2,3}\\s*(?:°|graden\\b)`, 'i');
/* Dan gaat het over het vlees, over afkoelen of warmhouden, of over draaien. */
const GEEN_STAND = /\b(?:kern\w*|gaar|klaar|haal|halen|eraf|eruit|af|uit|inpakken|pak|verpak\w*|als|zodra|wanneer|totdat|moet|bereik\w*|draai\w*|hoek|schuin|bewaar|bewaren|warmhouden|warm houden|houd|houden|koel\w*|afkoel\w*|terugkoel\w*|van de|van het|binnenin|binnenste|van binnen|vlees\s*temperatuur|ros[eé]|medium|rare|doorbakken|(?:vlees)?thermometer|gemeten)(?![a-zà-ÿ])/i;
/* Fahrenheit is een andere schaal; omrekenen doen we niet, dus blijft het leeg. */
const FAHRENHEIT = /fahrenheit|\d\s*(?:°|graden\b)?\s*F\b/i;

/** De stand van oven of BBQ: ook "180 graden" en "180°". Alleen als er staat dat iets op die stand gaat; een kern, een hoek of twee getallen: leeg. */
export function leesTemperatuur(zin: string): number | null {
    const graden = [...zin.matchAll(/(\d{2,3})\s*(?:°\s*C?\b|°|graden\b)/gi)].map((m) => Number(m[1]));
    if (graden.length !== 1 || FAHRENHEIT.test(zin) || GEEN_STAND.test(zin) || !STAND.test(zin) || /\d\s*°?\s*(?:-|–|à|a|of|en|tot|\/)\s*\d{2,3}\s*(?:°|graden)/i.test(zin)) return null;
    return graden[0] >= 40 && graden[0] <= 300 ? graden[0] : null;
}

/** De bereiding als voorstel, in de vorm die de receptlezer ook gebruikt. Eerst de bouwstenen, dan het gerecht zelf: zijn stappenplan of anders de tekst. */
export function leesStappen(r: ReceptTekst): Voorstel {
    const bouwstenen = (r.bouwstenen ?? []).map((b) => ({ naam: b.naam.trim(), stappen: losseStappen(b.stappen) })).filter((b) => b.naam && b.stappen.length);
    const plan = losseStappen(r.battlePlan);
    const eigen = plan.length ? plan : stappenUitTekst(r.bereidingswijze);
    const zinnen = [...bouwstenen.flatMap((b) => b.stappen.map((tekst) => ({ tekst, van: b.naam as string | null }))), ...eigen.map((tekst) => ({ tekst, van: null }))];
    const stappen = zinnen.map(({ tekst, van }, i): VoorstelStap => {
        const bewerking = bewerkingVan(tekst), { min } = leesTijd(tekst), wachten = bewerking != null && HITTE_OF_WACHTEN.test(bewerking);
        return {
            volgnummer: i + 1, tekst, bewerking, voorComponent: van,
            /* Zonder bekende bewerking weten we niet of het werk of wachten is; dan blijft het leeg. */
            actiefMin: bewerking && !wachten ? min : null, passiefMin: wachten ? min : null,
            tempC: leesTemperatuur(tekst), toezichtNodig: toezichtUitKeuze(tekst),
        };
    });
    return { gerechtNaam: r.naam, porties: r.porties ?? null, componenten: bouwstenen.map((b) => ({ naam: b.naam })), stappen };
}

/** Het voorstel zoals het op het nakijkscherm komt. */
export function stappenVoorstel(r: ReceptTekst): GelezenStap[] {
    const voorstel = leesStappen(r);
    const gelezen = new Map(voorstel.stappen.map((s) => [s.volgnummer, s]));
    return controleer(voorstel, { apparaten: [], bekendeComponenten: (voorstel.componenten ?? []).map((c) => c.naam) }).stappen.map((s): GelezenStap => {
        /* De controle legt de volgorde; tijden en graden blijven wat hier gelezen is, anders vult hij twijfel alsnog in. */
        const eigen = gelezen.get(s.volgnummer)!, tijd = leesTijd(s.tekst), leeg = eigen.actiefMin == null && eigen.passiefMin == null;
        return {
            nr: s.volgnummer, tekst: s.tekst, bouwsteen: eigen.voorComponent ?? null, bewerking: s.bewerking ?? null,
            actiefMin: eigen.actiefMin ?? null, passiefMin: eigen.passiefMin ?? null, tempC: eigen.tempC ?? null, toezicht: s.toezichtNodig === true, na: s.hangtAfVanVolgnummer ?? null,
            let: tijd.let ?? (tijd.min != null && leeg ? `Er staat ${minutenZin(tijd.min)}; is dat werk of wachten?` : null),
        };
    });
}
