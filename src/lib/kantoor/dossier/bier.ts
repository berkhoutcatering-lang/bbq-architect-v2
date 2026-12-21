/**
 * Bierkenner (T05): BIER-01 t/m 05, 51 en de bierkaart BELEEF-51. Zuiver.
 *
 * AI-taken staan hier als opdracht plus keuring; er wordt niets aangeroepen.
 * De keuring staat naast die van het paspoort (paspoort/agents.ts) en gebruikt
 * dezelfde verboden woorden. Allergenen, lot en houdbaarheid komen hier niet voor.
 */
import { tekstFouten, keurCijfer } from '../paspoort/agents';
import { aantalZinnen, keurPlekwaarde, leesJson, maakOpdracht, verdachteRegels, type AiBron, type AiOpdracht, type Gekeurd, type Leeg } from './aitaak';
import { heelWoord } from './plek';

/* ---------- BIER-01 Bronverzamelaar ---------- */

export interface Bierbron { id: string; variantId: string; soort: 'etiketfoto' | 'fiche'; datum: string; vindplaats: string }
export type Bronnen = { soort: 'bronnen'; bronnen: Bierbron[] } | { soort: 'geen_bron'; melding: string };

/** Alleen eigen bronnen van precies deze variant. Geen bron: melden, niet zelf internet op. */
export function verzamelBronnen(variantId: string, alles: Bierbron[]): Bronnen {
    const bronnen = alles.filter((b) => b.variantId === variantId && b.vindplaats.trim() && b.datum);
    return bronnen.length ? { soort: 'bronnen', bronnen } : { soort: 'geen_bron', melding: 'geen etiketfoto en geen fiche bij deze variant' };
}

/* ---------- BIER-02 Bierdocumentalist ---------- */

export const FEITVELDEN = ['brouwer', 'stijl', 'inhoud_cl', 'herkomst', 'alcohol_pct'] as const;
export type Feitveld = (typeof FEITVELDEN)[number];
export type Feitenkaart = Record<Feitveld, Gekeurd | Leeg>;

export const opdrachtFeiten = (bronnen: AiBron[]): AiOpdracht => maakOpdracht({
    doel: 'lees brouwer, stijl, inhoud, herkomst en alcoholpercentage van dit bier', bronnen, velden: [...FEITVELDEN],
    vorm: '{"brouwer": {"w": string, "bron": string, "p": number, "r": number} | null, "stijl": …, "inhoud_cl": {"w": number, …} | null, "herkomst": …, "alcohol_pct": {"w": number, …} | null}',
    extra: ['inhoud_cl is een getal in centiliter; staat er 330 ml, geef dan 33.', 'Leid niets af: geen stijl uit het alcoholpercentage, geen herkomst uit de naam.'],
});

const getal = (s: string) => Number(s.replace(',', '.'));
/** Elke inhoud op een regel, in cl. */
export const inhoudenOp = (t: string) => [...t.matchAll(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(cl|ml|liter|l)\b/gi)].map((m) => { const e = m[2].toLowerCase(), n = getal(m[1]); return Math.round((e === 'cl' ? n : e === 'ml' ? n / 10 : n * 100) * 10) / 10; });
/** Elk percentage op een regel. */
export const procentenOp = (t: string) => [...t.matchAll(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s*%/g)].map((m) => getal(m[1]));

/** Elk gevuld veld heeft een bron en een passage die de software zelf ophaalde. Velden die niet gevraagd zijn vallen weg en worden genoemd. */
export function keurFeitenkaart(bronnen: AiBron[], antwoord: string): { feiten: Feitenkaart; genegeerd: string[]; verdacht: string[] } {
    const j = leesJson(antwoord) ?? {};
    const feiten = Object.fromEntries(FEITVELDEN.map((v) => {
        const past = v === 'inhoud_cl' ? (t: string, w: string | number) => typeof w === 'number' && inhoudenOp(t).includes(w)
            : v === 'alcohol_pct' ? (t: string, w: string | number) => typeof w === 'number' && procentenOp(t).includes(w) : undefined;
        return [v, keurPlekwaarde(bronnen, j[v], past)];
    })) as Feitenkaart;
    return { feiten, genegeerd: Object.keys(j).filter((k) => !(FEITVELDEN as readonly string[]).includes(k) && k !== 'verdacht'), verdacht: verdachteRegels(bronnen) };
}

/* ---------- BIER-03 Variantcontroleur ---------- */

export interface Uitvoering { inhoudCl: number | null; verpakking: string | null; jaargang: string | null }
export interface Variantcontrole { conflicten: { veld: keyof Uitvoering; feitenkaart: string; stamkaart: string }[]; nietVergeleken: (keyof Uitvoering)[]; stop: boolean }

/** Elk verschil is een conflict en stopt de biertak. Een leeg veld is geen conflict, maar wel zichtbaar niet vergeleken. */
export function controleerVariant(feit: Uitvoering, stam: Uitvoering): Variantcontrole {
    const conflicten: Variantcontrole['conflicten'] = [], nietVergeleken: Variantcontrole['nietVergeleken'] = [];
    for (const veld of ['inhoudCl', 'verpakking', 'jaargang'] as const) {
        const a = feit[veld], b = stam[veld];
        if (a === null && b === null && veld === 'jaargang') continue;
        if (a === null || b === null) { nietVergeleken.push(veld); continue; }
        if (String(a).toLowerCase() !== String(b).toLowerCase()) conflicten.push({ veld, feitenkaart: String(a), stamkaart: String(b) });
    }
    return { conflicten, nietVergeleken, stop: conflicten.length > 0 };
}

/* ---------- BIER-04 Proefschrijver ---------- */

/** Smaakwoorden die in een tekst alleen mogen als een bron ze ook noemt. */
export const SMAAKWOORDEN = ['bitter', 'zoet', 'zuur', 'fris', 'fruitig', 'moutig', 'kruidig', 'droog', 'romig', 'karamel', 'koffie', 'chocolade', 'cacao', 'citrus', 'citroen',
    'sinaasappel', 'grapefruit', 'mango', 'tropisch', 'perzik', 'banaan', 'kruidnagel', 'honing', 'vanille', 'rook', 'rokerig', 'geroosterd', 'hoppig', 'dennen', 'brood', 'rozijn', 'kersen', 'peper', 'koriander', 'zacht', 'volmondig', 'licht'];
const stam = (w: string) => w.toLowerCase().replace(/e$/, '');
const smaakIn = (t: string) => SMAAKWOORDEN.filter((w) => heelWoord(t, w, false) || heelWoord(t, `${w}e`, false));
const GEPROEFD = /\b(wij|we|ik)\b[^.]{0,40}\b(proef|proefden|geproefd|dronken|vinden|vind)\b|\bgeproefd door\b|\bonze (favoriet|proeverij)\b/i;
const SCORE = /untappd|ratebeer|beeradvocate|medaille|award|bekroond|prijswinnend|\b\d([.,]\d)?\s*(\/|van de)\s*(5|10)\b|sterren/i;

export interface Smaaktekst { status: 'concept'; tekst: string; toonbankzin: string | null; bronnen: string[]; eigenProef: boolean }

export const opdrachtSmaak = (bronnen: AiBron[], notitie: string | null): AiOpdracht => maakOpdracht({
    doel: 'schrijf hooguit 3 zinnen smaak en één zin voor aan de toonbank', bronnen: notitie ? [...bronnen, { id: 'notitie', soort: 'proefnotitie van Mathijs', tekst: notitie }] : bronnen, velden: ['tekst', 'toonbankzin'],
    vorm: '{"tekst": string | null, "toonbankzin": string | null, "bronnen": [{"bron": string, "p": number, "r": number}]}',
    extra: ['Gebruik alleen smaakwoorden die in een bron staan en wijs die regels aan in "bronnen".', 'Schrijf niet dat Hop & Bites het bier heeft geproefd als er geen proefnotitie is.', 'Geen medailles, scores of cijfers.'],
});

/** De teksten zijn eigen woorden, dus de software controleert wat erin beweerd wordt: elk smaakwoord moet in een aangewezen bronregel staan. */
export function keurSmaaktekst(bronnen: AiBron[], notitie: string | null, antwoord: string): Smaaktekst | { tekst: null; reden: string } {
    const alle = notitie ? [...bronnen, { id: 'notitie', soort: 'proefnotitie', tekst: notitie }] : bronnen;
    if (!alle.some((b) => smaakIn(b.tekst).length)) return { tekst: null, reden: 'geen bron over smaak' };
    const j = leesJson(antwoord);
    const tekst = typeof j?.tekst === 'string' ? j.tekst.trim().replace(/\s+/g, ' ') : '';
    const zin = typeof j?.toonbankzin === 'string' ? j.toonbankzin.trim() : null;
    if (!tekst) return { tekst: null, reden: 'geen tekst gekregen' };
    if (aantalZinnen(tekst) > 3) return { tekst: null, reden: 'meer dan 3 zinnen' };
    if (zin && aantalZinnen(zin) > 1) return { tekst: null, reden: 'de toonbankzin is meer dan één zin' };
    const samen = `${tekst} ${zin ?? ''}`;
    if (SCORE.test(samen)) return { tekst: null, reden: 'noemt een score of medaille' };
    if (!notitie && GEPROEFD.test(samen)) return { tekst: null, reden: 'beweert een eigen proeverij zonder proefnotitie' };
    const fout = tekstFouten(samen);
    if (fout.length) return { tekst: null, reden: `woorden die niet mogen: ${fout.join(', ')}` };
    const passages = (Array.isArray(j?.bronnen) ? j.bronnen : []).map((b) => keurPlekwaarde(alle, { ...(b as object), w: 'x' }, () => true)).filter((x): x is Gekeurd => x.waarde !== null);
    if (!passages.length) return { tekst: null, reden: 'geen bruikbare bronvermelding' };
    const gedekt = passages.map((p) => p.passage).join(' ');
    const los = smaakIn(samen).filter((w) => !smaakIn(gedekt).some((g) => stam(g) === stam(w)));
    if (los.length) return { tekst: null, reden: `staat niet in de bron: ${los.join(', ')}` };
    return { status: 'concept', tekst, toonbankzin: zin, bronnen: [...new Set(passages.map((p) => `${p.bron} p${p.p} r${p.r}`))], eigenProef: passages.some((p) => p.bron === 'notitie') };
}

/* ---------- BIER-05 Combinatieadviseur ---------- */

export interface Gerecht { id: string; naam: string }
export interface Combinatie { keuze: Gerecht; alternatief: Gerecht | null; waarom: string }

export const opdrachtCombinatie = (smaak: string, gerechten: Gerecht[]): AiOpdracht => maakOpdracht({
    doel: 'kies één gerecht uit de lijst dat bij dit bier past, en één alternatief', bronnen: [{ id: 'smaak', soort: 'smaakprofiel', tekst: smaak }, { id: 'gerechten', soort: 'nu verkrijgbaar', tekst: gerechten.map((g) => `${g.id}: ${g.naam}`).join('\n') }],
    velden: ['keuze', 'alternatief', 'waarom'], vorm: '{"keuze": id, "alternatief": id | null, "waarom": string}', extra: ['Kies alleen een id uit de lijst gerechten.', '"waarom" is één zin.'],
});

export function keurCombinaties(gerechten: Gerecht[], antwoord: string): Combinatie | { geenAdvies: string } {
    if (!gerechten.length) return { geenAdvies: 'er zijn nu geen gerechten verkrijgbaar' };
    const j = leesJson(antwoord);
    const keuze = gerechten.find((g) => g.id === j?.keuze);
    if (!keuze) return { geenAdvies: 'de keuze staat niet in de lijst' };
    const alternatief = gerechten.find((g) => g.id === j?.alternatief) ?? null;
    if (j?.alternatief && !alternatief) return { geenAdvies: 'het alternatief staat niet in de lijst' };
    if (alternatief?.id === keuze.id || (!alternatief && gerechten.length > 1)) return { geenAdvies: 'er is geen echt alternatief gegeven' };
    const waarom = typeof j?.waarom === 'string' ? j.waarom.trim() : '';
    if (!waarom || aantalZinnen(waarom) > 1) return { geenAdvies: 'de uitleg is geen ene zin' };
    const fout = tekstFouten(waarom);
    return fout.length ? { geenAdvies: `woorden die niet mogen: ${fout.join(', ')}` } : { keuze, alternatief, waarom };
}

/* ---------- BIER-51 Cijfervoorsteller ---------- */

export interface Cijfer { voorstel: number | null; reden: string; /** Alleen Mathijs vult dit. */ vast: number | null }

export const opdrachtCijfer = (notitie: string): AiOpdracht => maakOpdracht({
    doel: 'stel een eigen Hop & Bites-cijfer voor uit de proefnotitie van Mathijs', bronnen: [{ id: 'notitie', soort: 'proefnotitie', tekst: notitie }], velden: ['cijfer', 'reden'],
    vorm: '{"cijfer": number, "reden": string}', extra: ['Schaal 1 tot 10, hooguit één decimaal.', 'Gebruik geen scores van andere sites.'],
});

export function keurCijfervoorstel(notitie: string | null, antwoord: string): Cijfer {
    if (!notitie?.trim()) return { voorstel: null, reden: 'geen eigen proefnotitie', vast: null };
    const u = keurCijfer(leesJson(antwoord)).cijfervoorstel;
    const w = u.waarde as { cijfer: number; reden: string } | null;
    return w ? { voorstel: w.cijfer, reden: w.reden, vast: null } : { voorstel: null, reden: u.melding ?? 'niet te lezen', vast: null };
}

export function zetCijferVast(c: Cijfer, cijfer: number, door: string): Cijfer {
    if (door !== 'mathijs') throw new Error('alleen Mathijs zet het cijfer vast');
    if (!Number.isFinite(cijfer) || cijfer < 1 || cijfer > 10) throw new Error('een cijfer is 1 tot en met 10');
    return { ...c, vast: cijfer };
}

/* ---------- BELEEF-51 Bierkaart in de Experience-app ---------- */

export interface Belevingskaart { status: 'concept'; naam: string; feiten: Partial<Record<Feitveld, string | number>>; smaak: string | null; cijfer?: number }

/** Alleen bevestigde feiten; geen prijs; het cijfer pas als Mathijs het vastzette. Zonder feitenkaart geen kaart. */
export function maakBelevingskaart(r: { naam: string; feiten: Feitenkaart | null; bevestigd: boolean; smaak: string | null; cijfer: Cijfer | null }): Belevingskaart | { geenKaart: string } {
    if (!r.feiten) return { geenKaart: 'er is geen feitenkaart' };
    if (!r.bevestigd) return { geenKaart: 'de feiten zijn nog niet bevestigd' };
    const feiten = Object.fromEntries(FEITVELDEN.filter((v) => r.feiten![v].waarde !== null).map((v) => [v, r.feiten![v].waarde!])) as Belevingskaart['feiten'];
    if (!Object.keys(feiten).length) return { geenKaart: 'de feitenkaart is leeg' };
    return { status: 'concept', naam: r.naam, feiten, smaak: r.smaak, ...(r.cijfer?.vast != null ? { cijfer: r.cijfer.vast } : {}) };
}
