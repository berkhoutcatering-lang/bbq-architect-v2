/**
 * Beleving (T07): BELEEF-01 t/m 06. Zuiver.
 *
 * De Experience-app is een eigen app met een eigen database. Hier wordt niets
 * naartoe gestuurd: BELEEF-06 is de wijziging met zijn bewijs, in het geheugen.
 */
import { aantalZinnen, keurPlekwaarde, leesJson, maakOpdracht, type AiBron, type AiOpdracht, type Gekeurd } from './aitaak';
import type { Persoon } from './basis';
import { heelWoord, regel } from './plek';
import { keurTekst } from './schrijf';
import type { Bestemming, Bewijs, Uitvoeropdracht } from './uitvoer';

/* ---------- BELEEF-01 Inhoudsbeheerder ---------- */

export interface Onderdeel { id: string; naam: string; soort: 'bier' | 'gerecht' | 'overig' }
export interface Selectie { code: string; versie: number; onderdelen: Onderdeel[] }
const sleutel = (o: { id: string }[]) => o.map((x) => x.id).sort().join('|');
/** Precies wat er in de doos of op het bevestigde menu staat. Verandert de inhoud, dan komt er een nieuwe versie. */
export function maakSelectie(bron: { code: string; bevestigd: boolean; onderdelen: Onderdeel[] | null }, vorige: Selectie | null = null): Selectie | { geenSelectie: string } {
    if (!bron.onderdelen?.length) return { geenSelectie: 'er is geen inhoud vastgelegd' };
    if (!bron.bevestigd) return { geenSelectie: 'de inhoud is nog niet bevestigd' };
    if (vorige && vorige.code === bron.code && sleutel(vorige.onderdelen) === sleutel(bron.onderdelen)) return vorige;
    return { code: bron.code, versie: vorige && vorige.code === bron.code ? vorige.versie + 1 : 1, onderdelen: bron.onderdelen };
}

/* ---------- BELEEF-02 Proeverijplanner ---------- */

/** Bevestigde feiten per onderdeel; ontbreekt de kaart, dan komt er geen uitleg. */
export type Feitenkaarten = Record<string, string[] | undefined>;
const SCORE = /\b\d+([.,]\d+)?\s*(\/|van de|uit)\s*\d+|\b(sterren|score|cijfer|beste|untappd)\b/i;
const kaartbron = (s: Selectie, k: Feitenkaarten): AiBron[] => s.onderdelen.map((o) => ({ id: o.id, soort: `feiten van ${o.naam}`, tekst: (k[o.id] ?? []).join('\n') }));
const inRoute = (s: Selectie) => s.onderdelen.filter((o) => o.soort !== 'overig');
export const opdrachtRoute = (s: Selectie, k: Feitenkaarten): AiOpdracht => maakOpdracht({ doel: 'zet deze bieren en gerechten in een proefvolgorde', bronnen: kaartbron(s, k), velden: ['rondes'], vorm: '{"rondes": [{"id": string, "zin": string of null, "feit": {"w": string, "bron": id, "p": getal, "r": getal} of null}]}', extra: [`Gebruik elk onderdeel één keer: ${inRoute(s).map((o) => o.id).join(', ')}.`, 'Eén zin uitleg per ronde, uit de feiten van dat onderdeel. Geen feiten: zin is null.', 'Geen score of cijfer.'] });
export interface Route { status: 'concept'; rondes: { nr: number; id: string; naam: string; zin: string | null; waarom: string | null }[] }
export function keurRoute(s: Selectie, k: Feitenkaarten, antwoord: string): Route | { geenRoute: string } {
    const j = leesJson(antwoord), rijen = (Array.isArray(j?.rondes) ? j.rondes : []) as { id?: unknown; zin?: unknown; feit?: unknown }[], moet = inRoute(s);
    if (sleutel(rijen.map((r) => ({ id: String(r?.id) }))) !== sleutel(moet) || !moet.length) return { geenRoute: 'niet elk onderdeel staat er precies één keer in' };
    return { status: 'concept', rondes: rijen.map((r, i) => {
        const o = moet.find((x) => x.id === r.id)!, feiten = k[o.id] ?? [], zin = typeof r.zin === 'string' ? r.zin.trim() : '', f = keurPlekwaarde(kaartbron(s, k).filter((b) => b.id === o.id), r.feit);
        const mis = !feiten.length ? 'geen feitenkaart' : !zin ? 'geen uitleg gekregen' : 'reden' in f ? `uitleg zonder feit: ${f.reden}` : !heelWoord(zin, String(f.waarde), false) ? 'het feit staat niet in de zin' : aantalZinnen(zin) > 1 ? 'meer dan één zin' : SCORE.test(zin) ? 'noemt een score' : keurTekst(zin, { feiten: [o.naam, ...feiten], maxWoorden: 30, geenPrijs: true, huisstijl: true })[0] ?? null;
        return { nr: i + 1, id: o.id, naam: o.naam, zin: mis ? null : zin, waarom: mis };
    }) };
}

/* ---------- BELEEF-03 Quizredacteur ---------- */

export interface Quizbron extends AiBron { url: string; jaargang: number | null }
export interface Quizvraag { vraag: string; antwoord: string; uitleg: string; bron: string; p: number; r: number; passage: string; jaargang: number | null; status: 'concept' | 'te keuren' | 'valt af' | 'vrijgegeven'; reden: string | null }
export const opdrachtQuiz = (thema: string, bronnen: Quizbron[]): AiOpdracht | { geenVragen: string } => (bronnen.some((b) => b.tekst.trim()) ? maakOpdracht({ doel: `schrijf per bron één quizvraag met antwoord en uitleg over ${thema}`, bronnen, velden: ['vragen'], vorm: '{"vragen": [{"vraag": string, "antwoord": {"w": string of getal, "bron": string, "p": getal, "r": getal}, "uitleg": string}]}', extra: ['Het antwoord staat letterlijk op de aangewezen regel en niet in de vraag zelf.', 'Geen bron: geen vraag.'] }) : { geenVragen: 'er is geen bronpassage' });
export function keurQuiz(bronnen: Quizbron[], antwoord: string): { vragen: Quizvraag[]; afgevallen: string[] } {
    const rijen = (leesJson(antwoord)?.vragen ?? []) as { vraag?: unknown; antwoord?: unknown; uitleg?: unknown }[], vragen: Quizvraag[] = [], afgevallen: string[] = [];
    (Array.isArray(rijen) ? rijen : []).forEach((x, i) => {
        const g = keurPlekwaarde(bronnen, x?.antwoord), v = typeof x?.vraag === 'string' ? x.vraag.trim() : '', u = typeof x?.uitleg === 'string' ? x.uitleg.trim() : '';
        const mis = 'reden' in g ? g.reden : !v || !u ? 'vraag of uitleg ontbreekt' : heelWoord(v, String(g.waarde), false) ? 'het antwoord staat al in de vraag' : vragen.some((y) => y.bron === g.bron) ? 'al een vraag uit deze bron' : keurTekst(`${v} ${u}`, { feiten: [bronnen.find((b) => b.id === g.bron)!.tekst], maxWoorden: 80 })[0] ?? null;
        if (mis) { afgevallen.push(`vraag ${i + 1}: ${mis}`); return; }
        const { bron, p, r, passage, waarde } = g as Gekeurd;
        vragen.push({ vraag: v, antwoord: String(waarde), uitleg: u, bron, p, r, passage, jaargang: bronnen.find((b) => b.id === bron)!.jaargang, status: 'concept', reden: null });
    });
    return { vragen, afgevallen };
}

/* ---------- BELEEF-04 Bronnencontroleur ---------- */

/** `nu` is de bron zoals hij net geopend is; null of afwezig = niet bereikbaar. */
export function controleerBronnen(vragen: Quizvraag[], nu: Record<string, { tekst: string; jaargang: number | null } | null | undefined>): Quizvraag[] {
    return vragen.map((v) => {
        const b = nu[v.bron], t = b ? regel(b.tekst, v.p, v.r) : null;
        const reden = !b ? 'de bron is niet te openen' : t === null || !heelWoord(t, v.antwoord, false) ? 'het antwoord staat niet meer in de bron' : b.jaargang !== v.jaargang ? 'de bron is van een andere jaargang' : null;
        return { ...v, status: reden ? 'valt af' : 'te keuren', reden };
    });
}
export function geefVrij(vragen: Quizvraag[], door: Persoon): Quizvraag[] {
    if (door.rol !== 'mathijs') throw new Error('vragen geeft alleen Mathijs vrij');
    return vragen.filter((v) => v.status === 'te keuren').map((v) => ({ ...v, status: 'vrijgegeven' }));
}

/* ---------- BELEEF-05 QR-tester ---------- */

export interface Gastpagina { code: string; onderdelen: Onderdeel[] }
/** Vergelijkt wat een gast ziet met de selectie. Bij een onbekende code hoort de pagina leeg te zijn. */
export function testCode(code: string, s: Selectie | null, pagina: Gastpagina | null): { goed: boolean; verschillen: string[] } {
    const ziet = pagina?.onderdelen ?? [], hoort = s && s.code === code ? s.onderdelen : [], p: string[] = [];
    if (pagina && pagina.code !== code) p.push(`de pagina hoort bij ${pagina.code}`);
    if (!hoort.length && ziet.length) p.push('onbekende code, maar er staat inhoud van een ander');
    if (hoort.length && !pagina) p.push('de pagina opent niet');
    if (hoort.length && pagina) p.push(...hoort.filter((o) => !ziet.some((z) => z.id === o.id)).map((o) => `${o.naam} ontbreekt`), ...ziet.filter((z) => !hoort.some((o) => o.id === z.id)).map((z) => `${z.naam} hoort er niet bij`), ...(ziet.length !== new Set(ziet.map((z) => z.id)).size ? ['iets staat er dubbel'] : []));
    return { goed: !p.length, verschillen: p };
}

/* ---------- BELEEF-06 Gastenpaginabeheerder (V-G) ---------- */

/** De gastpagina's in het geheugen: zo'n bestemming komt later voor de echte app. */
export class Gastpaginas implements Bestemming<Selectie, Record<string, Selectie>> {
    stand: Record<string, Selectie> = {};
    private bewijzen = new Map<string, Bewijs<Record<string, Selectie>>>();
    zoek(s: string) { return this.bewijzen.get(s) ?? null; }
    lees() { return this.stand; }
    schrijf(o: Uitvoeropdracht<Selectie>, besluitId: string) {
        const voor = this.stand;
        this.stand = { ...voor, [o.wijziging.code]: o.wijziging };
        const b = { sleutel: o.sleutel, besluitId, versie: o.versie, voor, na: this.stand };
        this.bewijzen.set(o.sleutel, b);
        return b;
    }
    open(code: string): Gastpagina | null { const s = this.stand[code]; return s ? { code, onderdelen: s.onderdelen } : null; }
}
export const publiceeropdracht = (s: Selectie): Uitvoeropdracht<Selectie> => ({ sleutel: `experience:${s.code}:v${s.versie}`, actie: 'publiceer selectie', bestemming: `experience:${s.code}`, versie: s.versie, wijziging: s });
