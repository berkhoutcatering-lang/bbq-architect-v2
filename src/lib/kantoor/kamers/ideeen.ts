/**
 * Kamer 13 · Ideeën (fase 3). Niets kost geld of gaat de deur uit zonder
 * jouw keuze. Een Treg-opvraag gebeurt alleen na jouw akkoord op de kosten.
 */
import type { Oordeel } from '../hotel/reviewers';
import { getallenIn, normaalGetal, VEILIG, invoer, type VraagKamer } from './claude';

/* ── Dagpitcher ──────────────────────────────────────────────────────────── */

export interface Pitch { soort: 'verkoop' | 'werk'; idee: string; waarom: string }

export const PITCH_SYSTEEM = `Je bent de Dagpitcher van Hop & Bites, een vlees-, bier- en delicatessenwinkel met eigen BBQ-producten. Je geeft Mathijs elke ochtend één idee of tip.

# REGELS
- Precies één idee: verkoop (een combi, een actie, een schapplek) of werk (iets dat tijd scheelt).
- Alleen op basis van de invoer (verkoop, voorraad, kalender, weer). Verzin geen prijzen, kortingen of aantallen.
- Kort: het idee in hooguit 25 woorden, het waarom in hooguit 25 woorden.
- Geen goed idee? Antwoord { "idee": null }.
- ${VEILIG}

# ANTWOORD
Alleen één JSON-object, zonder markdown: { "soort": "verkoop" | "werk", "idee": string | null, "waarom": string }`;

export async function maakPitch(o: { verkoop7d: unknown[]; voorraad: unknown[]; kalender: string[]; weer?: string | null }, vraag: VraagKamer): Promise<{ pitch: Pitch | null; kostenCents: number }> {
    const r = await vraag({ systeem: PITCH_SYSTEEM, vraag: `De stand van vandaag:\n${invoer(o)}`, maxTokens: 400 });
    const j = (r.json ?? {}) as Record<string, unknown>;
    if (typeof j.idee !== 'string' || !j.idee.trim()) return { pitch: null, kostenCents: r.kostenCents };
    return { pitch: { soort: j.soort === 'werk' ? 'werk' : 'verkoop', idee: j.idee.trim(), waarom: String(j.waarom ?? '').trim() }, kostenCents: r.kostenCents };
}

/* ── Trendscout ──────────────────────────────────────────────────────────── */

export interface Trend { wat: string; link: string; toepassing: string }

export const TREND_SYSTEEM = `Je vat trendresultaten (Instagram, TikTok, via Treg) samen voor Hop & Bites.

# REGELS
- Hooguit vijf trends. Elke trend heeft een link die letterlijk in de resultaten staat.
- Bij elke trend één zin hoe Hop & Bites hem kan toepassen.
- ${VEILIG}

# ANTWOORD
Alleen één JSON-object, zonder markdown: { "trends": [ { "wat": string, "link": string, "toepassing": string } ] }`;

export function keurTrends(ruw: unknown, resultatenLinks: string[]): Trend[] {
    const links = new Set(resultatenLinks);
    const lijst = ((ruw as { trends?: unknown[] } | null)?.trends ?? []) as Record<string, unknown>[];
    return lijst.filter((t) => typeof t.link === 'string' && links.has(t.link)).slice(0, 5)
        .map((t) => ({ wat: String(t.wat ?? ''), link: String(t.link), toepassing: String(t.toepassing ?? '') }));
}

export async function vatTrendsSamen(o: { vraag: string; resultaten: { link: string; tekst: string }[] }, vraag: VraagKamer): Promise<{ trends: Trend[]; kostenCents: number }> {
    const r = await vraag({ systeem: TREND_SYSTEEM, vraag: `Vraag: ${o.vraag}\nResultaten:\n${invoer(o.resultaten)}`, licht: true, maxTokens: 900 });
    return { trends: keurTrends(r.json, o.resultaten.map((x) => x.link)), kostenCents: r.kostenCents };
}

/* ── Receptbedenker ──────────────────────────────────────────────────────── */

export interface Ingredient { naam: string; hoeveelheid: number; eenheid: 'g' | 'kg' | 'ml' | 'l' | 'st' }
export interface Receptidee { naam: string; rub: string | null; ingredienten: Ingredient[]; stappen: string[] }

export const RECEPT_SYSTEEM = `Je bent de Receptbedenker van Hop & Bites (BBQ, rook, vlees). Je bedenkt één recept bij een thema of bij restvoorraad.

# REGELS
- Gebruik de restvoorraad als hoofdingrediënt.
- Een rub alleen uit het Rubboek in de invoer, met precies die naam. Past er geen, dan rub null.
- Ingrediënten met hoeveelheid en eenheid (g, kg, ml, l of st).
- Geen kostprijs, geen prijs en geen allergenen in je antwoord: dat doet de software en Mathijs.
- Hooguit acht stappen.
- ${VEILIG}

# ANTWOORD
Alleen één JSON-object, zonder markdown:
{ "naam": string, "rub": string | null, "ingredienten": [ { "naam": string, "hoeveelheid": number, "eenheid": "g"|"kg"|"ml"|"l"|"st" } ], "stappen": [string] }`;

export function keurRecept(ruw: unknown, rubboek: string[]): { recept: Receptidee | null; punten: string[] } {
    const j = (ruw && typeof ruw === 'object' ? ruw : {}) as Record<string, unknown>;
    const punten: string[] = [];
    if (typeof j.naam !== 'string' || !j.naam.trim()) return { recept: null, punten: ['Geen receptnaam.'] };
    const rub = typeof j.rub === 'string' && j.rub.trim() ? j.rub.trim() : null;
    if (rub && !rubboek.some((r) => r.toLowerCase() === rub.toLowerCase())) punten.push(`Rub “${rub}” staat niet in het Rubboek.`);
    const ingredienten = ((j.ingredienten ?? []) as Record<string, unknown>[])
        .filter((i) => typeof i.naam === 'string' && typeof i.hoeveelheid === 'number' && ['g', 'kg', 'ml', 'l', 'st'].includes(String(i.eenheid)))
        .map((i) => ({ naam: String(i.naam), hoeveelheid: Number(i.hoeveelheid), eenheid: i.eenheid as Ingredient['eenheid'] }));
    if (!ingredienten.length) punten.push('Geen ingrediënten met hoeveelheden.');
    const tekst = JSON.stringify(j).toLowerCase();
    if (/allerg|€|euro|kostprijs/.test(tekst)) punten.push('Het antwoord noemt een prijs of allergenen.');
    const stappen = Array.isArray(j.stappen) ? j.stappen.filter((s): s is string => typeof s === 'string').slice(0, 8) : [];
    return { recept: { naam: j.naam.trim(), rub: punten.some((p) => p.startsWith('Rub')) ? null : rub, ingredienten, stappen }, punten };
}

export async function bedenkRecept(o: { thema: string | null; restvoorraad: { product: string; kg: number }[]; rubboek: string[] }, vraag: VraagKamer) {
    const r = await vraag({ systeem: RECEPT_SYSTEEM, vraag: `Bedenk één recept.\n${invoer(o)}`, maxTokens: 1500 });
    return { ...keurRecept(r.json, o.rubboek), kostenCents: r.kostenCents };
}

/** Software: kostprijs uit inkoopprijzen per kg/l/stuk. Ontbreekt er één, dan "onvolledig". */
export function kostprijs(ingredienten: Ingredient[], prijzen: Map<string, { perKgOfStCents: number }>): { cents: number; onvolledig: string[] } {
    let cents = 0;
    const onvolledig: string[] = [];
    for (const i of ingredienten) {
        const p = prijzen.get(i.naam.toLowerCase());
        if (!p) { onvolledig.push(i.naam); continue; }
        const factor = i.eenheid === 'g' || i.eenheid === 'ml' ? i.hoeveelheid / 1000 : i.hoeveelheid;
        cents += Math.round(p.perKgOfStCents * factor);
    }
    return { cents, onvolledig };
}

/* ── Cadeaumomentwachter ─────────────────────────────────────────────────── */

export interface Cadeaumoment { moment: string; datum: string; startKettingOp: string }

const iso = (d: Date) => d.toISOString().slice(0, 10);
const dag = (j: number, m: number, d: number) => new Date(Date.UTC(j, m - 1, d));

/** De n-de zondag van een maand. */
function zondag(j: number, m: number, n: number): Date {
    const eerste = dag(j, m, 1);
    const tot = (7 - eerste.getUTCDay()) % 7;
    return dag(j, m, 1 + tot + (n - 1) * 7);
}

/** Paaszondag (algoritme van Meeus/Jones/Butcher). */
export function pasen(j: number): Date {
    const a = j % 19, b = Math.floor(j / 100), c = j % 100, d = Math.floor(b / 4), e = b % 4;
    const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const maand = Math.floor((h + l - 7 * m + 114) / 31), dg = ((h + l - 7 * m + 114) % 31) + 1;
    return dag(j, maand, dg);
}

export function cadeaumomenten(jaar: number): { moment: string; datum: Date }[] {
    return [
        { moment: 'Valentijn', datum: dag(jaar, 2, 14) },
        { moment: 'Pasen', datum: pasen(jaar) },
        { moment: 'Moederdag', datum: zondag(jaar, 5, 2) },
        { moment: 'Vaderdag', datum: zondag(jaar, 6, 3) },
        { moment: 'Sinterklaas', datum: dag(jaar, 12, 5) },
        { moment: 'Kerst', datum: dag(jaar, 12, 24) },
    ];
}

/** Welke cadeaukettingen vandaag moeten starten (zes weken vooraf). */
export function cadeauStarten(vandaag: string, wekenVooraf = 6): Cadeaumoment[] {
    const j = Number(vandaag.slice(0, 4));
    return [...cadeaumomenten(j), ...cadeaumomenten(j + 1)]
        .map((c) => {
            const start = new Date(c.datum.getTime() - wekenVooraf * 7 * 86_400_000);
            return { moment: c.moment, datum: iso(c.datum), startKettingOp: iso(start) };
        })
        .filter((c) => c.startKettingOp === vandaag);
}

/** Alle komende momenten met hun startdatum, voor het overzicht. */
export function komendeMomenten(vandaag: string, wekenVooraf = 6): Cadeaumoment[] {
    const j = Number(vandaag.slice(0, 4));
    return [...cadeaumomenten(j), ...cadeaumomenten(j + 1)]
        .map((c) => ({ moment: c.moment, datum: iso(c.datum), startKettingOp: iso(new Date(c.datum.getTime() - wekenVooraf * 7 * 86_400_000)) }))
        .filter((c) => c.datum >= vandaag).slice(0, 6);
}

/* ── Ideeënkeurder ───────────────────────────────────────────────────────── */

export function ideeenkeurder(w: { pitchesVandaag?: number; pitch?: Pitch | null; pitchInvoer?: unknown; tregZonderAkkoord?: boolean; recept?: Receptidee | null; receptPunten?: string[]; allergenenVak?: unknown; verstuurd?: boolean }): Oordeel {
    const p: string[] = [];
    if ((w.pitchesVandaag ?? 0) > 1) p.push('Meer dan één dagpitch vandaag.');
    if (w.pitch) {
        const toegestaan = new Set(getallenIn(JSON.stringify(w.pitchInvoer ?? {})).map(normaalGetal));
        const vreemd = getallenIn(`${w.pitch.idee} ${w.pitch.waarom}`).filter((g) => !toegestaan.has(g));
        if (/€/.test(w.pitch.idee) || vreemd.length) p.push('De pitch noemt een prijs of getal dat niet in de invoer staat.');
    }
    if (w.tregZonderAkkoord) p.push('Er is een Treg-opvraag gedaan zonder jouw akkoord op de kosten.');
    p.push(...(w.receptPunten ?? []));
    if (w.allergenenVak !== undefined && w.allergenenVak !== null && w.allergenenVak !== '') p.push('Het allergenenvak van het recept is ingevuld. Dat doe jij.');
    if (w.verstuurd) p.push('Er is iets ingekocht, gepost of verstuurd. Dat doe jij.');
    return { goed: p.length === 0, punten: p };
}
