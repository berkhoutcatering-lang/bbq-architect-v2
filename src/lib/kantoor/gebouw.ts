/**
 * Het gebouw: de enige bron voor "welke kamers zijn er, wie werkt waar en wat
 * zegt het lampje". Het beginscherm, /kantoor en de kamers lezen alleen dit;
 * zo kan dezelfde kamer nooit op twee plekken iets anders zeggen. Puur.
 *
 * Eén lampje per kamer, drie standen: goud met een getal (hier ligt iets voor
 * jou), uit (rustig) en rood (hier loopt nu iets vast). Wat de mensen zelf
 * doen (bezig, klaar, oefenen) staat in de zin en binnen in de kamer.
 */
import { formatEur } from '@/lib/format';
import type { ZichtbaarheidOpties } from '@/lib/navigation';
import type { PlanningDag } from '@/lib/planning/planning';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';
import { volgendeWerkdag, type Dagsoort } from './dagsoort';
import type { KamerStand } from './hotel/stand';
import { NIET_ALLES, STAAT_STIL } from './hotel/taal';
import { RUIMTES, ruimteHref, schermenVan, type Ruimte } from './ruimtes';
import { bestellingenSamen, dagwoord, telPlanning, type HalTaak } from './voordeur';

const penthouse = RUIMTES.filter((r) => r.id === 'penthouse'), kelder = RUIMTES.filter((r) => r.id === 'onderhoud');
/** Van boven naar beneden: het penthouse, de kamers, en Onderhoud in de kelder. */
export const GEBOUW: readonly Ruimte[] = [...penthouse, ...RUIMTES.filter((r) => r.id !== 'penthouse' && r.id !== 'onderhoud'), ...kelder];

/** In welke kamer een team uit het register (hotel/register.ts) werkt. */
export const kamerVanTeam = (slug: string): Ruimte | undefined => RUIMTES.find((r) => r.agents.includes(slug));
export const teamHref = (slug: string, voorbeeld = false): string => `${ruimteHref(kamerVanTeam(slug)?.id ?? 'penthouse')}${voorbeeld ? '?voorbeeld=1' : ''}#team`;

export type Celstand = 'voor_jou' | 'rustig' | 'vast';
export interface Kamerbeeld { lamp: Celstand; /** Hoeveel er op jou wacht; alleen bij goud. */ getal: number; /** Leeg = nog niet bekend. */ zin: string; /** Het team is nu aan het werk. */ bezig?: true; /** Hier is vandaag gewerkt: het licht brandt. */ licht?: true; /** Alle schermen van deze kamer staan uit bij Onderdelen. */ uit?: true; /** Hier zit iets vast, ook als het lampje goud is omdat er werk ligt. */ vast?: true; /** Wat er stuk is, als dat bekend is. */ storing?: string }
export interface Cel { kamer: Ruimte; beeld: Kamerbeeld }

export interface GebouwBron {
    soort: Dagsoort;
    vandaag: string;
    /** null = nog aan het laden: dan zegt het lampje nog niets. */
    nu: readonly HalTaak[] | null;
    rand: readonly HalTaak[] | null;
    /** null = nog onbekend of niet te lezen. */
    kamers: readonly KamerStand[] | null;
    planning: readonly PlanningDag[] | null;
    aiVandaagEur: number | null;
}

const rustig = (zin: string): Kamerbeeld => ({ lamp: 'rustig', getal: 0, zin });

/** Wat er te zeggen valt als er niets voor jou ligt en niets vastzit. */
function rustzin(r: Ruimte, b: GebouwBron, open: readonly KamerStand[]): string {
    if (r.id === 'bibliotheek') return 'Jouw regels';
    if (r.id === 'planning') {
        const dag = volgendeWerkdag(b.vandaag), n = telPlanning(b.planning?.find((d) => d.dag === dag));
        return !b.planning ? '' : n ? `${dag === b.vandaag ? 'Vandaag' : dagwoord(dag)} ${n} gepland` : 'Rustig';
    }
    if (r.id === 'onderhoud') {
        const oud = [...new Set((b.kamers ?? []).filter((k) => k.open && k.oudeFout).map((k) => kamerVanTeam(k.slug)?.naam))];
        if (oud.length) return oud.length === 1 ? `Oude fout bij ${oud[0]}` : `Oude fouten in ${oud.length} kamers`;
        if (open.some((k) => k.onbekend)) return NIET_ALLES;
        if (b.aiVandaagEur !== null) return `AI vandaag ${formatEur(b.aiVandaagEur)}`;
    }
    if (!b.kamers) return '';
    if (!open.length) return 'Hier werk je zelf';
    const heeft = (s: KamerStand['lampje']) => open.some((k) => k.lampje === s);
    /* Op zondag en maandag staat elke vraag van het team al als taak in de lijst, vaak in het penthouse; hier niet nog eens meetellen. */
    return heeft('wacht_op_jou') ? (b.soort === 'werk' ? 'Kan wachten tot zondag' : 'Wacht op een antwoord') : heeft('bezig') ? 'Aan het werk' : open.some((k) => k.onbekend) ? NIET_ALLES : open.some((k) => k.stil) ? STAAT_STIL : heeft('proef') ? 'Oefende mee' : heeft('klaar') && !open.some((k) => k.oudeFout) ? 'Alles klaar' : 'Rustig';
}

/** Is hier vandaag gewerkt? Alleen wat een team echt vastlegde telt; iemand zonder werk heeft geen tijdstip van vandaag. */
const gewerkt = (open: readonly KamerStand[], vandaag: string) => open.some((k) => [...k.agents, k.reviewer, ...k.bord].some((p) => p.status !== 'vrij' && p.wanneer !== null && amsterdamDag(new Date(p.wanneer)) === vandaag));

export function kamerbeeld(r: Ruimte, b: GebouwBron): Kamerbeeld {
    const beeld = lampje(r, b);
    return gewerkt((b.kamers ?? []).filter((k) => k.open && r.agents.includes(k.slug)), b.vandaag) ? { ...beeld, licht: true } : beeld;
}

function lampje(r: Ruimte, b: GebouwBron): Kamerbeeld {
    if (!b.nu || !b.rand) return rustig('');
    /* Net als op de tafel in de kamer: één order is één regel, en veel bestellingen samen ook. */
    const hier = (l: readonly HalTaak[]) => bestellingenSamen(l.filter((t) => t.ruimte === r.id)).length;
    const werkdag = b.soort === 'werk', rand = hier(b.rand);
    const open = (b.kamers ?? []).filter((k) => k.open && r.agents.includes(k.slug));
    const vast = open.some((k) => k.lampje === 'vast'), storing = open.find((k) => k.storing)?.storing;
    const stuk = vast ? { vast: true as const, ...(storing ? { storing } : {}) } : {};
    const jij = werkdag ? hier(b.nu) : hier(b.nu) + rand;
    if (jij) return { lamp: 'voor_jou', getal: jij, zin: vast ? `${jij} voor jou, loopt vast` : !werkdag ? `${jij} voor jou` : jij === 1 ? '1 ding voor vandaag' : `${jij} dingen voor vandaag`, ...stuk };
    /* Zijn er meer dingen stuk, dan past dat niet onder de kamer; binnen en in de zin bovenaan staat het hele verhaal. */
    if (vast) return { lamp: 'vast', getal: 0, zin: storing && !storing.includes(',') ? storing : 'Loopt vast', ...stuk };
    const zin = rand ? `${rand} voor zondag` : rustzin(r, b, open);
    return { ...rustig(zin), ...(open.some((k) => k.lampje === 'bezig') ? { bezig: true as const } : {}) };
}

/** Het hele gebouw, klaar om te tekenen. Een kamer zonder aangezette schermen blijft staan, met het licht uit. */
export function cellen(b: GebouwBron, opties?: ZichtbaarheidOpties): Cel[] {
    return GEBOUW.map((kamer) => {
        const beeld = kamerbeeld(kamer, b);
        const uit = opties !== undefined && kamer.schermen.length > 0 && !schermenVan(kamer, opties).length;
        return { kamer, beeld: uit && beeld.lamp === 'rustig' ? { ...rustig('Staat uit'), uit: true } : beeld };
    });
}

const opsomming = (l: readonly string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} en ${l.at(-1)}` : l[0]);

/** Wat op de eigenaar wacht krijgt een medewerker niet te zien; dan ook niet zeggen dat er niets ligt. */
export const NIET_VOOR_JOU = 'Wat op de eigenaar wacht, staat hier niet.';

/** Eén zin over het hele gebouw. `mist`: er kon iets niet gelezen worden, dan zegt hij nooit dat er niets is. */
export function gebouwzin(c: readonly Cel[], mist: boolean, medewerker = false): string {
    /* Een kamer die uit staat weet dat al tijdens het laden; de rest nog niet. */
    if (c.every((x) => !x.beeld.zin || x.beeld.uit)) return '';
    const jij = c.filter((x) => x.beeld.lamp === 'voor_jou'), vast = c.filter((x) => x.beeld.vast && !x.beeld.storing), kapot = c.filter((x) => x.beeld.storing);
    const n = jij.reduce((t, x) => t + x.beeld.getal, 0);
    const eerst = n ? `${n === 1 ? 'Er ligt 1 ding' : `Er liggen ${n} dingen`} voor je klaar, in ${jij.length === 1 ? jij[0].kamer.naam : `${jij.length} kamers`}.` : mist ? 'Niet alles was te lezen.' : medewerker ? NIET_VOOR_JOU : 'Er ligt niets voor je klaar.';
    const mis = [vast.length ? `${opsomming(vast.map((x) => x.kamer.naam))} ${vast.length === 1 ? 'loopt' : 'lopen'} vast.` : '', ...kapot.map((x) => `${x.kamer.naam}: ${x.beeld.storing}.`)].filter(Boolean);
    return [eerst, ...(mis.length ? mis : mist ? [] : ['Er loopt niets vast.'])].join(' ');
}
