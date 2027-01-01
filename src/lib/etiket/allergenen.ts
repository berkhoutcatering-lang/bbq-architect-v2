/**
 * De wettelijke allergenen, in de woorden die op een etiket staan.
 *
 * Alles hier is vaste code: geen AI, geen gokwerk. De eigenaar plakt de tekst
 * van de leverancier; deze regels herkennen de allergenen daarin en zetten ze
 * alvast klaar, met het woord erbij waar het op staat. Hij keurt goed.
 *
 * Een graansoort (tarwe) hoort bij gluten en een notensoort (amandel) bij
 * noten: staat de soort erbij, dan hoeft het groepswoord niet apart.
 */

export const ALLERGENEN = [
    'gluten', 'schaaldieren', 'ei', 'vis', 'pinda', 'soja', 'melk', 'noten',
    'selderij', 'mosterd', 'sesam', 'sulfiet', 'lupine', 'weekdieren',
] as const;
export type Allergeen = (typeof ALLERGENEN)[number];

export const SOORTEN: Partial<Record<Allergeen, readonly string[]>> = {
    gluten: ['tarwe', 'rogge', 'gerst', 'haver', 'spelt', 'kamut'],
    noten: ['amandel', 'hazelnoot', 'walnoot', 'cashewnoot', 'pecannoot', 'paranoot', 'pistachenoot', 'macadamianoot'],
};

/** Alles wat in bevat en kan_bevatten mag staan; gelijk aan de CHECK in de database. */
export const ALLERGEENWOORDEN: readonly string[] = [...ALLERGENEN, ...Object.values(SOORTEN).flat()];

export function groepVan(woord: string): Allergeen | null {
    if ((ALLERGENEN as readonly string[]).includes(woord)) return woord as Allergeen;
    for (const [groep, soorten] of Object.entries(SOORTEN)) if (soorten!.includes(woord)) return groep as Allergeen;
    return null;
}

/** In de vaste volgorde, zonder dubbele en zonder woorden die we niet kennen. */
export function ordenAllergenen(woorden: Iterable<string>): string[] {
    const heeft = new Set([...woorden].filter((w) => groepVan(w)));
    return ALLERGENEN.flatMap((g) => [g, ...(SOORTEN[g] ?? [])]).filter((w) => heeft.has(w));
}

/** ['tarwe', 'gluten', 'melk'] → ['gluten (tarwe)', 'melk']. */
export function allergenenTekst(woorden: Iterable<string>): string[] {
    const heeft = new Set(woorden);
    const uit: string[] = [];
    for (const g of ALLERGENEN) {
        const soorten = (SOORTEN[g] ?? []).filter((s) => heeft.has(s));
        if (soorten.length) uit.push(`${g} (${soorten.join(', ')})`);
        else if (heeft.has(g)) uit.push(g);
    }
    return uit;
}

/** "kan sporen van melk en soja bevatten": zo staat het ook al bij de rubs. */
export function sporenTekst(woorden: Iterable<string>): string | null {
    const l = allergenenTekst(woorden);
    if (!l.length) return null;
    return `kan sporen van ${l.length === 1 ? l[0] : `${l.slice(0, -1).join(', ')} en ${l[l.length - 1]}`} bevatten`;
}

/* ── Woorden herkennen in ingrediënten ───────────────────────────────────── */

/** Woorden die op een allergeen lijken en het niet zijn. */
const GEEN = /^(kokosmelk|amandelmelk|sojamelk|havermelk|rijstmelk|melkzuur|melkzuurbacteri[eë]n|melkdistel|cacaoboter|pindaboter|sheaboter|botersla|boterhamwortel|nootmuskaat|muskaatnoot|oesterzwam|oesterzwammen|vleeskaas|kokosnoot|kokosnootmelk|kokosnootroom|kokosroom|boekweit|boekweitmeel|zoethoutwortel|visgraat|hoofdkaas|leverkaas|glutenvrij|glutenvrije|lactosevrij|lactosevrije|\p{L}+vrije?)$/u;

/** Per allergeen de woorden die het noemen. `soort` = de graan- of notensoort als het woord die noemt. */
const HERKEN: { woord: string; past: RegExp }[] = [
    { woord: 'tarwe', past: /tarwe|durum|griesmeel|couscous|bulgur|seitan/ },
    { woord: 'rogge', past: /rogge/ },
    { woord: 'gerst', past: /gerst/ },
    { woord: 'haver', past: /haver/ },
    { woord: 'spelt', past: /^spelt/ },
    { woord: 'kamut', past: /kamut/ },
    { woord: 'gluten', past: /^gluten|paneermeel|^panko$|^bloem$|^mout(extract|azijn)?$|broodkruim/ },
    { woord: 'schaaldieren', past: /schaaldier|garna[al]|kreeft|^krab|langoustine|scampi|^trassi$|^kroepoek$/ },
    { woord: 'ei', past: /^(eiwitpoeder|(kippen|scharrel|boeren|kwartel)eiwit(poeder)?|mayonaise|(kippen|scharrel|boeren|kwartel|heel|hele|uitloop)?-?(ei|eier|eieren)(geel|dooiers?|product(en)?|salade)?-?(poeder)?)$/ },
    { woord: 'vis', past: /^vis($|sen|saus|meel|eiwit|poeder|olie|gelatine)|zalm|ansjovis|tonijn|makreel|haring|kabeljauw|forel|surimi|sardine|koolvis|^heek$|pangasius|tilapia|^paling$/ },
    { woord: 'pinda', past: /pinda|aardnoot|aardnoten|arachide/ },
    { woord: 'soja', past: /soja|^tofu|^tahoe$|^miso$|edamame|tempeh|ketjap/ },
    { woord: 'melk', past: /melk|^room$|slagroom|roomboter|^(kruiden|knoflook)?boter$|^ghee$|mozzarella|parmezaan|parmigiano|padano|pecorino|ricotta|mascarpone|cheddar|gorgonzola|^(brie|feta)$|boterolie|botervet|yoghurt|kaas|lactose|^wei$|weipoeder|wei-?eiwit|case[iï]n|kwark/ },
    { woord: 'amandel', past: /amandel|marsepein/ },
    { woord: 'hazelnoot', past: /hazelno/ },
    { woord: 'walnoot', past: /walno/ },
    { woord: 'cashewnoot', past: /cashew/ },
    { woord: 'pecannoot', past: /pecan/ },
    { woord: 'paranoot', past: /parano/ },
    { woord: 'pistachenoot', past: /pistach/ },
    { woord: 'macadamianoot', past: /macadamia/ },
    { woord: 'noten', past: /^noten/ },
    { woord: 'selderij', past: /selder/ },
    { woord: 'mosterd', past: /mosterd/ },
    { woord: 'sesam', past: /sesam|^tahin/ },
    { woord: 'sulfiet', past: /sulfiet|zwaveldioxide|^e22[0-8]$/ },
    { woord: 'lupine', past: /lupine/ },
    { woord: 'weekdieren', past: /weekdier|mossel|oester|inktvis|sint-jakobs|^slak|^octopus$|calamari|^kokkel/ },
];

/** Welk allergeen noemt dit ene woord? null = geen, of we weten het niet. */
export function allergeenInWoord(ruw: string): string | null {
    const w = ruw.toLowerCase();
    /* Plantaardige melk: geen melk, wel de plant zelf. */
    if (w === 'sojamelk') return 'soja';
    if (w === 'amandelmelk') return 'amandel';
    if (w === 'havermelk') return 'haver';
    if (w === 'pindaboter' || w === 'pindakaas') return 'pinda';
    if (GEEN.test(w)) return null;
    return HERKEN.find((h) => h.past.test(w))?.woord ?? null;
}

const WOORD = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;

/** De allergenen die de tekst bij naam noemt. Alleen om te waarschuwen, nooit om stil in te vullen. */
export function allergenenInTekst(tekst: string): string[] {
    const uit = new Set<string>();
    for (const m of tekst.matchAll(WOORD)) {
        const a = allergeenInWoord(m[0]);
        if (a) uit.add(a);
    }
    return ordenAllergenen(uit);
}

/** Per allergeen de woorden waarop het herkend is, zodat hij kan zien waarom: ei → scharreleieren, eigeel. */
export function herkendeWoorden(tekst: string): { allergeen: string; woorden: string[] }[] {
    const per = new Map<string, Set<string>>();
    for (const m of zonderOpmaak(tekst).matchAll(WOORD)) {
        const a = allergeenInWoord(m[0]);
        if (a) per.set(a, (per.get(a) ?? new Set()).add(m[0].toLowerCase()));
    }
    return ordenAllergenen(per.keys()).map((a) => ({ allergeen: a, woorden: [...per.get(a)!] }));
}

/**
 * Wat er klaarstaat om goed te keuren: wat hij aanvinkte of de regel "Bevat:"
 * zegt, plus wat de tekst zelf noemt. Wat hij bewust uitzette blijft uit.
 * Noemt de tekst de soort (tarwe), dan komt die naast het groepswoord (gluten).
 */
export function voorgesteld(tekst: string, aan: readonly string[], uit: readonly string[]): string[] {
    const erbij = allergenenInTekst(tekst).filter((w) => !uit.includes(w) && !(w in SOORTEN && gedektDoor(w, aan)));
    return ordenAllergenen([...aan, ...erbij]);
}

/** Dekt deze set het woord? 'gluten' dekt 'tarwe' en andersom: het is dezelfde groep. */
export function gedektDoor(woord: string, woorden: Iterable<string>): boolean {
    const g = groepVan(woord);
    return [...woorden].some((w) => w === woord || groepVan(w) === g);
}

/**
 * Zet de woorden van de aangevinkte allergenen tussen sterretjes, zo drukt de
 * sticker ze in hoofdletters. Oude opmaak (sterretjes, accolades, HOOFDLETTERS
 * van de leverancier) gaat er eerst uit.
 */
export function markeer(tekst: string, bevat: readonly string[]): string {
    return zonderOpmaak(tekst).replace(WOORD, (w) => {
        const a = allergeenInWoord(w);
        return a && gedektDoor(a, bevat) ? `*${w}*` : w;
    });
}

export function zonderOpmaak(tekst: string): string {
    return tekst
        .replace(/[*{}]/g, '')
        .replace(WOORD, (w) => {
            /* "MOSTERDzaad", "EIgeel": hoofdletters als nadruk. Afkortingen (E412, BBQ, MSG) blijven. */
            const nadruk = /\p{Lu}{2}/u.test(w) && allergeenInWoord(w) != null;
            return nadruk ? w.toLowerCase() : w;
        });
}

/** Aangevinkte allergenen waarvan geen enkel woord in de ingrediënten staat: dan komt er niets vet op de sticker. */
export function nietInTekst(tekst: string, bevat: readonly string[]): string[] {
    const inTekst = allergenenInTekst(tekst);
    const groepen = new Set(bevat.map(groepVan));
    return [...groepen].filter((g): g is Allergeen => g != null && !inTekst.some((w) => groepVan(w) === g));
}

/** Allergenen die de tekst noemt en die niet zijn aangevinkt. Dit is de controle die melk bij mosterdsaus vindt. */
export function nietAangevinkt(tekst: string, bevat: readonly string[]): string[] {
    return allergenenInTekst(tekst).filter((w) => !gedektDoor(w, bevat));
}

/* ── De tekst van de leverancier lezen ───────────────────────────────────── */

/** Hoe leveranciers het schrijven → ons woord. */
const SCHRIJFWIJZE: [RegExp, string][] = [
    [/^glutenbevattende granen$/, 'gluten'], [/^(eieren|kippenei(eren)?)$/, 'ei'], [/^pinda'?s$/, 'pinda'], [/^aardnoten$/, 'pinda'],
    [/^(soja(bonen)?|sojaboon)$/, 'soja'], [/^(melk|lactose|melk \(.*\)|koemelk|zuivel)$/, 'melk'], [/^(noten|schaalvruchten)$/, 'noten'],
    [/^(selderij|selderie)$/, 'selderij'], [/^(sesam(zaad)?)$/, 'sesam'],
    [/^(sulfiet(en)?|zwaveldioxide( en sulfiet(en)?)?)$/, 'sulfiet'], [/^(schaaldieren|garnalen)$/, 'schaaldieren'],
    [/^(amandel(en)?)$/, 'amandel'], [/^(hazelno(o)?t(en)?)$/, 'hazelnoot'], [/^(walno(o)?t(en)?)$/, 'walnoot'], [/^cashew(no(o)?t(en)?|s)?$/, 'cashewnoot'],
    [/^pecan(no(o)?t(en)?|s)?$/, 'pecannoot'], [/^(parano(o)?t(en)?)$/, 'paranoot'], [/^pistache(no(o)?t(en)?|s)?$/, 'pistachenoot'],
    [/^macadamia(no(o)?t(en)?)?$/, 'macadamianoot'],
];

function leesWoord(ruw: string): string | null {
    const w = ruw.trim().toLowerCase().replace(/[.;:]+$/, '').trim();
    if (!w) return null;
    if (ALLERGEENWOORDEN.includes(w)) return w;
    return SCHRIJFWIJZE.find(([r]) => r.test(w))?.[1] ?? null;
}

function leesLijst(tekst: string): { woorden: string[]; onbekend: string[] } {
    const woorden = new Set<string>();
    const onbekend: string[] = [];
    for (const deel of tekst.split(/[,;()\n]|\ben\b/)) {
        const schoon = deel.trim().replace(/[.:]+$/, '');
        if (!schoon) continue;
        const w = leesWoord(schoon);
        if (w) woorden.add(w);
        else onbekend.push(schoon);
    }
    return { woorden: ordenAllergenen(woorden), onbekend };
}

export interface Gelezen {
    ingredienten: string | null;
    bevat: string[];
    kanBevatten: string[];
    /** Stond er een regel "Bevat:" of "Kan bevatten:"? Zo niet, dan weten we niets; dat is niet hetzelfde als geen. */
    allergenenGevonden: boolean;
    /** Woorden achter "Bevat:" die we niet herkennen: die moet hij zelf bekijken. */
    onbekend: string[];
}

/**
 * Leest wat je van de productpagina of het etiket plakt: het stuk achter
 * "Ingrediënten" en de regels "Bevat:" en "Kan bevatten:".
 */
export function leesLeverancierstekst(ruw: string): Gelezen {
    const t = ruw.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim();
    /* Pas na "Allergie informatie" zoeken: in de ingrediënten staat soms ook "(bevat mosterd)". */
    const kop = t.search(/allergi(e|e-|ë)[ -]?informatie|allergenen(informatie)?\s*:?/i);
    const allergie = kop >= 0 ? t.slice(kop) : t;
    const einde = '(?=\\s*(?:kan (?:sporen )?bevatten|kan sporen|aanvullende vermeldingen|voedingswaarde|bewaar|gegarandeerde|bereiding|vrij van)|\\.\\s|\\.$|\\n\\n|$)';
    const pak = (r: string) => allergie.match(new RegExp(`(?:^|[\\s.])${r}\\s*:?\\s+([\\s\\S]*?)${einde}`, 'i'))?.[1] ?? null;
    /* Zonder kop telt alleen een echte regel met een dubbele punt. */
    const bevatRuw = kop >= 0 ? pak('(?<!kan )bevat') : allergie.match(/(?:^|\n|\.\s)bevat\s*:\s*([^\n.]*)/i)?.[1] ?? null;
    const kanRuw = pak('kan (?:sporen )?bevatten(?: van)?') ?? allergie.match(/kan sporen (?:van )?([^\n.]*?) bevatten/i)?.[1] ?? null;
    const bevat = bevatRuw ? leesLijst(bevatRuw) : { woorden: [], onbekend: [] };
    const kan = kanRuw ? leesLijst(kanRuw) : { woorden: [], onbekend: [] };

    const ingr = t.match(/ingredi[eë]nt(?:en)?(?:lijst)?\s*:?\s*(?:ingredi[eë]nten\s*:\s*)?([\s\S]*?)(?=\s*(?:allergi[eë][ -]?informatie|allergenen(?:informatie)?\s*:|kan (?:sporen )?bevatten\s*:|aanvullende vermeldingen|voedingswaarde|$))/i)?.[1]?.trim();
    /* Zonder kopje "Ingrediënten" is alles wat geen allergenenregel is de lijst. */
    const ingredienten = ingr || (kop < 0 && bevatRuw == null && kanRuw == null && !/ingredi[eë]nt/i.test(t) ? t : null);
    return {
        ingredienten: ingredienten ? ingredienten.replace(/\s+/g, ' ').replace(/\.$/, '').trim() || null : null,
        bevat: bevat.woorden,
        kanBevatten: kan.woorden.filter((w) => !bevat.woorden.includes(w)),
        allergenenGevonden: bevatRuw != null || kanRuw != null,
        onbekend: [...bevat.onbekend, ...kan.onbekend],
    };
}
