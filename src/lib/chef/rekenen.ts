/**
 * De rekenkern van de chef. Zuivere functies: geen database, geen AI.
 *
 * Elke uitkomst zegt met welke formule en welke invoer hij gemaakt is. Ontbreekt
 * er iets, dan is de waarde leeg en staat in `ontbreekt` wat er mist. Onbekend
 * is nooit nul, en nul is een echte waarde.
 */

export interface Uitkomst {
    waarde: number | null;
    eenheid: 'g' | '%' | 'cent' | 'mg' | 'stuks';
    /** Naam en versie van de formule; verandert de formule, dan gaat de versie omhoog. */
    formule: string;
    invoer: Record<string, number | null>;
    ontbreekt: string[];
}

const rond = (n: number, d = 6) => { const f = 10 ** d; return Math.round((n + Number.EPSILON) * f) / f; };
const goed = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;

function maak(eenheid: Uitkomst['eenheid'], formule: string, invoer: Uitkomst['invoer'], nodig: [string, number | null | undefined][], reken: () => number | null, waarom = 'bruikbare invoer'): Uitkomst {
    const ontbreekt = nodig.filter(([, v]) => !goed(v)).map(([naam]) => naam);
    if (ontbreekt.length) return { waarde: null, eenheid, formule, invoer, ontbreekt };
    const w = reken();
    return w === null || !Number.isFinite(w)
        ? { waarde: null, eenheid, formule, invoer, ontbreekt: [waarom] }
        : { waarde: rond(w), eenheid, formule, invoer, ontbreekt: [] };
}

/* ── Invoer lezen ────────────────────────────────────────────────────────── */

/** "6.400" kan 6,4 of 6400 zijn. Bij kilo's scheelt dat duizend keer, dus daar vragen we het na. */
export const dubbelzinnig = (tekst: string | null | undefined, eenheid: string) => (eenheid === 'kg' && /^[1-9]\d{0,2}(\.\d{3})+$/.test((tekst ?? '').trim()) ? `"${tekst!.trim()}" kan twee dingen zijn. Schrijf een komma voor kilo's (6,4) of kies gram.` : null);
/** Een ingetikt getal zoals Mathijs het schrijft: 6,4 · 6.400 · 0,25 · -18. Leeg of onleesbaar is null, nooit 0. */
export function getal(tekst: string | null | undefined): number | null {
    const t = (tekst ?? '').trim().replace(/\s/g, '');
    if (!/^-?\d+([.,]\d+)*$/.test(t)) return null;
    const punten = /^-?[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(t);
    const n = Number(punten ? t.replace(/\./g, '').replace(',', '.') : t.replace(',', '.'));
    return Number.isFinite(n) ? n : null;
}

export type Eenheid = 'g' | 'kg' | 'ml' | 'l';
/** Inhoud wordt alleen gewicht als de dichtheid (gram per ml) bekend is. */
export function naarGram(waarde: number | null, eenheid: Eenheid, dichtheid: number | null = null): Uitkomst {
    const vloeibaar = eenheid === 'ml' || eenheid === 'l';
    const factor = eenheid === 'kg' || eenheid === 'l' ? 1000 : 1;
    return maak('g', 'naar-gram@1', { waarde, dichtheid }, [['waarde', waarde], ...(vloeibaar ? [['dichtheid', dichtheid] as [string, number | null]] : [])],
        () => waarde! * factor * (vloeibaar ? dichtheid! : 1));
}

export interface WeegInvoer { grootheid: 'gewicht'; ruw: string; eenheid: 'g' | 'kg'; brutoNetto: 'bruto' | 'netto'; tarraGram: number | null }
/** Wat er van een weging bewaard wordt: wat er getikt is, in gram, en netto als dat echt te weten is. */
export function naarOpslag(w: WeegInvoer): { gram: number; nettoGram: number | null } | { fout: string } {
    const n = getal(w.ruw);
    if (n === null) return { fout: 'Dit is geen gewicht.' };
    const gram = rond(n * (w.eenheid === 'kg' ? 1000 : 1), 3);
    if (w.brutoNetto === 'netto') return { gram, nettoGram: gram };
    if (w.tarraGram === null) return { gram, nettoGram: null };
    if (w.tarraGram > gram) return { fout: 'De lege bak is zwaarder dan het geheel.' };
    return { gram, nettoGram: rond(gram - w.tarraGram, 3) };
}

/* ── Dosering en zout ────────────────────────────────────────────────────── */

export const doseringGram = (basisGram: number | null, procent: number | null): Uitkomst =>
    maak('g', 'dosering@1', { basisGram, procent }, [['gewicht waarover gerekend wordt', basisGram], ['procent', procent]], () => basisGram! * procent! / 100);

/** Hoeveel van de nieuwe saus geeft evenveel zout? Zegt niets over smaak, binding of allergenen. */
export function vervangZout(gram: number | null, zoutOudPer100: number | null, zoutNieuwPer100: number | null): Uitkomst {
    const zout = goed(gram) && goed(zoutOudPer100) ? rond(gram * zoutOudPer100 / 100) : null;
    return maak('g', 'zout-vervangen@1', { gram, zoutOudPer100, zoutNieuwPer100, zout_gram: zout },
        [['gewicht', gram], ['zout in de oude saus', zoutOudPer100], ['zout in de nieuwe saus', zoutNieuwPer100]],
        () => (zoutNieuwPer100! > 0 ? zout! / zoutNieuwPer100! * 100 : null), 'een nieuwe saus met zout erin');
}

export interface ZoutRegel { naam: string; gram: number | null; zoutPer100g: number | null }
/** Totaal zout. Eén onbekend bestanddeel maakt het totaal onbekend; wat wel bekend is blijft staan. */
export function zoutSom(regels: ZoutRegel[], eindmassaGram: number | null): Uitkomst & { bekendGram: number; procent: number | null } {
    const bekend = regels.filter((r) => goed(r.gram) && goed(r.zoutPer100g));
    const bekendGram = rond(bekend.reduce((s, r) => s + r.gram! * r.zoutPer100g! / 100, 0));
    const ontbreekt = regels.filter((r) => !bekend.includes(r)).map((r) => (goed(r.gram) ? `zout in ${r.naam}` : `gewicht van ${r.naam}`));
    if (regels.length === 0) ontbreekt.push('receptregels');
    const waarde = ontbreekt.length ? null : bekendGram;
    return {
        waarde, eenheid: 'g', formule: 'zout-som@1', invoer: { eindmassaGram, bekendGram }, ontbreekt, bekendGram,
        procent: waarde !== null && goed(eindmassaGram) && eindmassaGram > 0 ? rond(waarde / eindmassaGram * 100) : null,
    };
}

export const zoutUitNatrium = (natriumMg: number | null): Uitkomst =>
    maak('mg', 'natrium-naar-zout@1', { natriumMg }, [['natrium', natriumMg]], () => natriumMg! * 2.5);

export const retentieProcent = (zoutGram: number | null, blijftProcent: number | null, eindmassaGram: number | null): Uitkomst =>
    maak('%', 'zout-retentie@1', { zoutGram, blijftProcent, eindmassaGram }, [['zout', zoutGram], ['deel dat blijft zitten', blijftProcent], ['eindgewicht', eindmassaGram]],
        () => (eindmassaGram! > 0 ? zoutGram! * blijftProcent! / eindmassaGram! : null), 'een eindgewicht boven nul');

/* ── Opbrengst ───────────────────────────────────────────────────────────── */

export const OPBRENGSTEN = {
    snij: { naam: 'Snijrendement', van: 'ingekocht gewicht' },
    gaar: { naam: 'Gaaropbrengst', van: 'bruikbaar rauw gewicht' },
    vezel: { naam: 'Vezelopbrengst', van: 'gaar, uitgelekt gewicht' },
    thuis: { naam: 'Opbrengst thuis', van: 'gewicht vóór opwarmen' },
} as const;
export type Fase = keyof typeof OPBRENGSTEN;

/** Er kan nooit meer uitkomen dan erin ging. En minder dan een twintigste is geen garing maar een vergeten "kg". Dan is de opbrengst onbekend. */
export const faseOpbrengst = (fase: Fase, inGram: number | null, uitGram: number | null): Uitkomst =>
    maak('%', `opbrengst-${fase}@1`, { inGram, uitGram }, [[OPBRENGSTEN[fase].van, inGram], ['gewicht erna', uitGram]],
        () => (inGram! > 0 && uitGram! <= inGram! && uitGram! >= inGram! / 20 ? uitGram! / inGram! * 100 : null), inGram && uitGram !== null && uitGram < inGram / 20 ? 'een kloppende weging: er komt bijna niets uit, staat er gram waar kilo hoort?' : 'een kloppende weging: er komt meer uit dan erin ging');

export interface Stroom { naam: string; gram: number | null; /** Terug in hetzelfde product: telt niet nog een keer. */ retour?: boolean }
/** Wat er verdwenen is zonder dat iemand weet waarheen (verdamping, plakresten, meetfout). */
export function massabalans(inGram: number | null, uit: Stroom[]): Uitkomst {
    const echt = uit.filter((s) => !s.retour);
    return maak('g', 'massabalans@1', { inGram, ...Object.fromEntries(uit.map((s) => [s.naam, s.gram])) },
        [['begingewicht', inGram], ...echt.map((s) => [s.naam, s.gram] as [string, number | null])],
        () => { const rest = rond(inGram! - echt.reduce((s, x) => s + x.gram!, 0)); return rest < 0 ? null : rest; }, 'een kloppende weging: er komt meer eruit dan erin');
}

export function portiesUit(gaarGram: number | null, snijrestGram: number | null, portieGram: number | null): Uitkomst & { rest: number | null } {
    const u = maak('stuks', 'porties@1', { gaarGram, snijrestGram, portieGram }, [['gaar gewicht', gaarGram], ['snijrest', snijrestGram], ['gewicht per portie', portieGram]],
        () => (portieGram! > 0 && gaarGram! >= snijrestGram! ? Math.floor(rond((gaarGram! - snijrestGram!) / portieGram!)) : null));
    return { ...u, rest: u.waarde === null ? null : rond(gaarGram! - snijrestGram! - u.waarde * portieGram!) };
}

/** Opwarmen: wat er weg is (verlies) en wat er los in de bak ligt (vrij vocht). Geen van beide bewijst sappigheid. */
export function opwarmVerlies(g: { inGram: number | null; uitGram: number | null; uitgelektGram: number | null }): { verlies: Uitkomst; vrijVocht: Uitkomst } {
    const min = (naam: string, a: number | null, b: number | null, na: string, nb: string) => maak('g', naam, { [na]: a, [nb]: b }, [[na, a], [nb, b]], () => (a! >= b! ? a! - b! : null), 'een kloppende weging: er komt meer eruit dan erin');
    return {
        verlies: min('opwarmverlies@1', g.inGram, g.uitGram, 'gewicht vóór opwarmen', 'gewicht na opwarmen'),
        vrijVocht: min('vrij-vocht@1', g.uitGram, g.uitgelektGram, 'gewicht na opwarmen', 'gewicht na uitlekken'),
    };
}

/* ── Geld ────────────────────────────────────────────────────────────────── */

export interface KostenInvoer {
    grondstofCenten: number | null; arbeidCenten: number | null; energieCenten: number | null; verpakkingPerStukCenten: number | null;
    gemaakt: number | null; afgekeurd: number | null;
}
/** Alles zonder btw. Afronden pas op het eind. */
export function kostprijs(k: KostenInvoer): { totaalCenten: Uitkomst; perGemaaktCenten: Uitkomst; perVerkoopbaarCenten: Uitkomst; bekendCenten: number } {
    const invoer = { ...k };
    const posten: [string, number | null][] = [
        ['grondstof', k.grondstofCenten], ['arbeid', k.arbeidCenten], ['energie', k.energieCenten],
        ['verpakking', goed(k.verpakkingPerStukCenten) && goed(k.gemaakt) ? k.verpakkingPerStukCenten * k.gemaakt : null],
    ];
    const bekend = posten.reduce((s, [, v]) => s + (goed(v) ? v : 0), 0);
    const deel = (formule: string, door: number | null, naam: string) =>
        maak('cent', formule, invoer, [...posten, [naam, door]], () => (door! > 0 ? Math.round(bekend / door!) : null), naam);
    const verkoopbaar = goed(k.gemaakt) && goed(k.afgekeurd) && k.afgekeurd <= k.gemaakt ? k.gemaakt - k.afgekeurd : null;
    return {
        totaalCenten: maak('cent', 'kosten-totaal@1', invoer, posten, () => Math.round(bekend)),
        perGemaaktCenten: deel('kostprijs-gemaakt@1', k.gemaakt, 'aantal gemaakt'),
        perVerkoopbaarCenten: deel('kostprijs-verkoopbaar@1', verkoopbaar, 'aantal verkoopbaar'),
        bekendCenten: Math.round(bekend),
    };
}

/* ── Schalen ─────────────────────────────────────────────────────────────── */

export const SCHAALREGELS = {
    lineair: 'Groeit mee met het gewicht', per_bak: 'Vast per bak', per_oppervlakte: 'Groeit mee met het oppervlak', per_run: 'Vast per keer', opnieuw_beproeven: 'Eerst opnieuw beproeven',
} as const;
export type Schaalregel = keyof typeof SCHAALREGELS;

/** Hoeveelheden schalen; tijd en temperatuur schalen nooit vanzelf mee en gaan hier dus niet doorheen. */
export function schaalRegel(gram: number | null, regel: Schaalregel, naar: { factor: number | null; bakkenOud?: number | null; bakkenNieuw?: number | null; oppervlakOud?: number | null; oppervlakNieuw?: number | null }): Uitkomst {
    const invoer = { gram, factor: naar.factor };
    const f = `schaal-${regel}@1`;
    const verhouding = (oud: number | null | undefined, nieuw: number | null | undefined, naam: string) =>
        maak('g', f, { ...invoer, oud: oud ?? null, nieuw: nieuw ?? null }, [['hoeveelheid', gram], [`${naam} nu`, oud], [`${naam} straks`, nieuw]], () => (oud! > 0 ? gram! * nieuw! / oud! : null));
    if (regel === 'per_run') return maak('g', f, invoer, [['hoeveelheid', gram]], () => gram);
    if (regel === 'per_bak') return verhouding(naar.bakkenOud, naar.bakkenNieuw, 'aantal bakken');
    if (regel === 'per_oppervlakte') return verhouding(naar.oppervlakOud, naar.oppervlakNieuw, 'oppervlak');
    if (regel === 'lineair') return maak('g', f, invoer, [['hoeveelheid', gram], ['factor', naar.factor]], () => gram! * naar.factor!);
    return { waarde: null, eenheid: 'g', formule: f, invoer, ontbreekt: ['een nieuwe proef op deze grootte'] };
}

/* ── Vergelijken met eerdere partijen ────────────────────────────────────── */

export const MIN_DAGEN = 3;
/** Eén productiedag telt als één, hoe vaak er ook gemeten is. Onder drie dagen geen mediaan en geen bereik. */
export function spreiding(metingen: { dag: string; waarde: number }[]): { dagen: number; perDag: { dag: string; waarde: number }[]; mediaan: number | null; laag: number | null; hoog: number | null } {
    const groepen = new Map<string, number[]>();
    for (const m of metingen) groepen.set(m.dag, [...(groepen.get(m.dag) ?? []), m.waarde]);
    const perDag = [...groepen].map(([dag, w]) => ({ dag, waarde: rond(w.reduce((a, b) => a + b, 0) / w.length) })).sort((a, b) => a.dag.localeCompare(b.dag));
    const s = perDag.map((d) => d.waarde).sort((a, b) => a - b);
    if (s.length < MIN_DAGEN) return { dagen: s.length, perDag, mediaan: null, laag: null, hoog: null };
    const m = Math.floor(s.length / 2);
    return { dagen: s.length, perDag, mediaan: s.length % 2 ? s[m] : rond((s[m - 1] + s[m]) / 2), laag: s[0], hoog: s[s.length - 1] };
}
