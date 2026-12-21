/**
 * Kwaliteit (T08): KWAL-01 t/m 07 en 51. Zuiver.
 *
 * Grenzen, controleplannen, allergenen en de schoonmaaklijst komen alleen van
 * Mathijs. AI wijst hooguit een plek aan. Iedereen mag een partij blokkeren,
 * alleen Mathijs geeft vrij. (De bestaande partij-afronding geeft een partij
 * zonder verplichte punten vanzelf vrij; het kantoor doet dat niet.)
 */
import { leesJson, maakOpdracht, verdachteRegels, type AiBron, type AiOpdracht } from './aitaak';
import { dagenTussen, plusDagen, type Persoon } from './basis';
import { regel } from './plek';

/* ---------- KWAL-01 Fichebeheerder ---------- */

export interface Fiche { id: string; variantId: string; leverancierId: string; versie: number; datum: string }
export function zoekFiche(variantId: string, leverancierId: string, fiches: Fiche[]): { fiche: Fiche; naarEtiket: true } | { openPunt: string; naarEtiket: false } {
    const f = fiches.filter((x) => x.variantId === variantId && x.leverancierId === leverancierId).sort((a, b) => b.versie - a.versie || b.datum.localeCompare(a.datum))[0];
    return f ? { fiche: f, naarEtiket: true } : { openPunt: 'er is geen productspecificatie bij deze variant en leverancier', naarEtiket: false };
}

/* ---------- KWAL-02 Specificatielezer ---------- */

export const opdrachtFiche = (bron: AiBron): AiOpdracht => maakOpdracht({
    doel: 'wijs aan op welke regels van deze productspecificatie de ingrediëntenlijst staat', bronnen: [bron], velden: ['plekken'], vorm: '{"plekken": [{"p": number, "r": number}]}',
    extra: ['Alleen de plek. Neem niets over, vul niets in en keur niets goed.', 'Wijs ook de regel aan waar het woord "bevat" of "sporen" staat.', 'Staat er geen lijst: geef een lege lijst.'],
});
const LIJSTWOORD = /ingredi[eë]nt|samenstelling|\bbevat\b|\bsporen\b/i;
/** Een kopregel zonder inhoud: dan staat de lijst op de regel eronder. */
const LIJSTKOP = /^\s*(ingredi[eë]nten(lijst)?|samenstelling)\s*:?\s*$/i;
export interface Aanwijzing { gevonden: { p: number; r: number; tekst: string }[]; uitkomst: 'aangewezen' | 'niet gevonden'; genegeerd: string[]; verdacht: string[]; /** Blijft leeg tot een mens het overneemt. */ overgenomen: null }
/** De software haalt de regel zelf op. Alles wat de AI erbij schrijft valt weg en wordt genoemd. */
export function keurAanwijzing(bron: AiBron, antwoord: string): Aanwijzing {
    const j = leesJson(antwoord) ?? {}, ruw = Array.isArray(j.plekken) ? j.plekken as { p?: unknown; r?: unknown }[] : [];
    const gevonden = ruw.flatMap((x) => {
        if (typeof x?.p !== 'number' || typeof x?.r !== 'number') return [];
        const t = regel(bron.tekst, x.p, x.r), vorige = regel(bron.tekst, x.p, x.r - 1);
        return t?.trim() && (LIJSTWOORD.test(t) || (vorige !== null && LIJSTKOP.test(vorige))) ? [{ p: x.p, r: x.r, tekst: t.trim() }] : [];
    });
    return { gevonden, uitkomst: gevonden.length ? 'aangewezen' : 'niet gevonden', genegeerd: Object.keys(j).filter((k) => k !== 'plekken' && k !== 'verdacht'), verdacht: verdachteRegels([bron]), overgenomen: null };
}

/* ---------- KWAL-03 Allergenenvergelijker ---------- */

export interface Onderdeel { id: string; naam: string; delen?: Onderdeel[]; ficheVersie?: number | null; /** Alleen wat een mens overnam. */ bevestigd?: { door: string; op: string; allergenen: string[]; ficheVersie: number | null } | null }
export interface Allergenenoverzicht { stand: 'compleet' | 'te verifiëren'; regels: { onderdeel: string; allergenen: string[] | null; door: string | null }[]; mist: string[]; /** Alleen bij compleet: alles naast elkaar. */ samen: string[] | null }
export function vergelijkAllergenen(recept: Onderdeel): Allergenenoverzicht {
    const bladen = (o: Onderdeel): Onderdeel[] => (o.delen?.length ? o.delen.flatMap(bladen) : [o]);
    const regels: Allergenenoverzicht['regels'] = [], mist: string[] = [];
    for (const o of bladen(recept)) {
        const b = o.bevestigd, oud = b && o.ficheVersie != null && b.ficheVersie !== o.ficheVersie;
        if (!b?.door.trim() || oud) { mist.push(oud ? `${o.naam}: de specificatie is vernieuwd` : `${o.naam}: nog niet bevestigd`); regels.push({ onderdeel: o.naam, allergenen: null, door: null }); }
        else regels.push({ onderdeel: o.naam, allergenen: b.allergenen, door: b.door });
    }
    return { stand: mist.length ? 'te verifiëren' : 'compleet', regels, mist, samen: mist.length ? null : [...new Set(regels.flatMap((r) => r.allergenen!))].sort() };
}

/* ---------- KWAL-04 Meetplanner ---------- */

export interface Controlepunt { id: string; stapId: string; naam: string; /** De grens die Mathijs vastzette. Beide leeg = alleen vastleggen dat het gedaan is. */ min: number | null; max: number | null; soort: 'waarde' | 'gedaan' }
export interface Controleplan { productId: string; versie: number; vastgezetDoor: Persoon; punten: Controlepunt[] }
export interface Meettaak { id: string; partijId: string; punt: Controlepunt; planVersie: number; status: 'open' | 'gemeten' }
export function planMetingen(o: { productId: string; partijId: string; stapId: string; plannen: Controleplan[] }): { taken: Meettaak[]; melding: string | null } {
    const plan = o.plannen.filter((p) => p.productId === o.productId && p.vastgezetDoor.rol === 'mathijs').sort((a, b) => b.versie - a.versie)[0];
    if (!plan) return { taken: [], melding: 'het controleplan ontbreekt' };
    return { taken: plan.punten.filter((p) => p.stapId === o.stapId).map((punt) => ({ id: `${o.partijId}|${punt.id}|v${plan.versie}`, partijId: o.partijId, punt, planVersie: plan.versie, status: 'open' })), melding: null };
}

/* ---------- KWAL-05 Meetmedewerker ---------- */

export interface Meting { taakId: string; waarde: number | null; gedaan: boolean; apparaat: string | null; door: string; op: string }
export function legMetingVast(t: Meettaak, i: { weetIkNiet: true } | { waarde?: number | null; gedaan?: boolean; apparaat?: string | null }, door: string, op: string): { taak: Meettaak; meting: Meting | null; melding: string | null } {
    const open = (melding: string) => ({ taak: { ...t, status: 'open' as const }, meting: null, melding });
    if ('weetIkNiet' in i) return open(`${door} weet het niet: ${t.punt.naam} blijft open`);
    if (!door.trim()) return open('wie heeft gemeten?');
    if (t.punt.soort === 'waarde' && (typeof i.waarde !== 'number' || !Number.isFinite(i.waarde))) return open('vul de meetwaarde in');
    if (t.punt.soort === 'waarde' && !i.apparaat?.trim()) return open('met welk apparaat is gemeten?');
    if (t.punt.soort === 'gedaan' && i.gedaan !== true) return open('nog niet gedaan');
    return { taak: { ...t, status: 'gemeten' }, meting: { taakId: t.id, waarde: t.punt.soort === 'waarde' ? i.waarde! : null, gedaan: true, apparaat: i.apparaat?.trim() || null, door, op }, melding: null };
}

/* ---------- KWAL-06 Afwijkingsbewaker ---------- */

/** De laatste meting per taak telt. Buiten de grens, geen grens of geen meting: de partij staat apart. */
export function bewaakAfwijking(taken: Meettaak[], metingen: Meting[], planMelding: string | null = null): { apart: boolean; redenen: string[] } {
    const redenen = planMelding ? [planMelding] : [];
    for (const t of taken) {
        const m = metingen.filter((x) => x.taakId === t.id).sort((a, b) => a.op.localeCompare(b.op)).at(-1), { min, max, naam, soort } = t.punt;
        if (!m) { redenen.push(`${naam}: niet gemeten`); continue; }
        if (soort === 'gedaan') continue;
        if (min === null && max === null) redenen.push(`${naam}: er is geen grens vastgezet`);
        else if (m.waarde === null || (min !== null && m.waarde < min)) redenen.push(`${naam}: ${m.waarde} is lager dan ${min}`);
        else if (max !== null && m.waarde > max) redenen.push(`${naam}: ${m.waarde} is hoger dan ${max}`);
    }
    return { apart: redenen.length > 0, redenen };
}

/* ---------- KWAL-07 Kwaliteitsverantwoordelijke ---------- */

export type Partijstand = 'apart' | 'vrijgegeven' | 'onderzoeken' | 'afgekeurd';
export interface Kwaliteitspartij { id: string; stand: Partijstand; blokkades: string[]; log: { wat: string; door: string; op: string; reden: string | null }[] }
/** Elke nieuwe partij staat apart tot Mathijs besluit. */
export const nieuwePartij = (id: string, blokkades: string[] = []): Kwaliteitspartij => ({ id, stand: 'apart', blokkades, log: [] });
export const isVerkoopbaar = (p: Kwaliteitspartij) => p.stand === 'vrijgegeven';
export function blokkeer(p: Kwaliteitspartij, door: Persoon, op: string, reden: string): Kwaliteitspartij {
    if (!reden.trim()) throw new Error('geef een reden');
    return { ...p, stand: p.stand === 'afgekeurd' ? 'afgekeurd' : 'apart', blokkades: [...p.blokkades, reden.trim()], log: [...p.log, { wat: 'geblokkeerd', door: door.naam, op, reden: reden.trim() }] };
}
export function beslisPartij(p: Kwaliteitspartij, b: { keuze: 'vrijgeven' | 'onderzoeken' | 'afkeuren'; door: Persoon; op: string; reden?: string }): { partij: Kwaliteitspartij; naarDerving: boolean } {
    if (b.door.rol !== 'mathijs') throw new Error('hierover beslist alleen Mathijs');
    if (p.stand === 'afgekeurd') throw new Error('een afgekeurde partij komt niet terug');
    if (b.keuze === 'afkeuren' && !b.reden?.trim()) throw new Error('geef een reden');
    if (b.keuze === 'vrijgeven' && p.blokkades.length && !b.reden?.trim()) throw new Error(`waarom mag dit toch? Open staat: ${p.blokkades.join('; ')}`);
    const stand: Partijstand = b.keuze === 'vrijgeven' ? 'vrijgegeven' : b.keuze === 'afkeuren' ? 'afgekeurd' : 'onderzoeken';
    return { partij: { ...p, stand, blokkades: stand === 'vrijgegeven' ? [] : p.blokkades, log: [...p.log, { wat: b.keuze, door: b.door.naam, op: b.op, reden: b.reden?.trim() || null }] }, naarDerving: stand === 'afgekeurd' };
}

/* ---------- KWAL-51 Dagelijkse lijst ---------- */

export interface Vastelijst { vastgezetDoor: Persoon; vanaf: string; taken: { id: string; naam: string; plek: string; /** 0 = zondag. */ weekdagen: number[] }[] }
export interface Dagtaak { id: string; naam: string; plek: string; dag: string; stand: 'open' | 'gedaan' | 'overgeslagen' }
/** Zet vandaag klaar. Wat eerder niet is gedaan blijft zichtbaar, zoveel dagen als gevraagd. */
export function zetLijstKlaar(lijst: Vastelijst | null, vandaag: string, gedaan: { taakId: string; dag: string }[], dagenTerug: number): { taken: Dagtaak[]; melding: string | null } {
    if (!lijst || lijst.vastgezetDoor.rol !== 'mathijs' || !lijst.taken.length) return { taken: [], melding: 'de lijst ontbreekt' };
    const taken: Dagtaak[] = [];
    for (let n = Math.min(dagenTerug, Math.max(0, dagenTussen(lijst.vanaf, vandaag))); n >= 0; n--) {
        const dag = plusDagen(vandaag, -n), weekdag = new Date(`${dag}T00:00:00Z`).getUTCDay();
        for (const t of lijst.taken.filter((x) => x.weekdagen.includes(weekdag))) {
            const klaar = gedaan.some((g) => g.taakId === t.id && g.dag === dag);
            if (n === 0 || !klaar) taken.push({ id: t.id, naam: t.naam, plek: t.plek, dag, stand: klaar ? 'gedaan' : n === 0 ? 'open' : 'overgeslagen' });
        }
    }
    return { taken, melding: null };
}
