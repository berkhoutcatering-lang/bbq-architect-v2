/**
 * Beeld en campagne (T11): CAMP-01 t/m 06, 51, 52 en 53. Zuiver, op het
 * tekenen in CAMP-52 na. Plaatsen gaat alleen via het akkoord van Mathijs in
 * Metricool (B7). Er wordt geen AI aangeroepen en geen eten bijgemaakt.
 */
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { laadLettertypes } from '../content/kaartje';
import { logoLicht, passend, POST_H, POST_W } from '../content/post';
import { beeldkeurder, type ContentPlan, type Shoot } from '../kamers/beeld';
import { keurPlekwaarde, leesJson, maakOpdracht, type AiBron, type AiOpdracht } from './aitaak';
import { meetBeeld, zoekFoto, type Archieffoto, type Formaat, type Fotogrenzen } from './foto';
import { keurTekst, tekstUit } from './schrijf';

/* ---------- CAMP-01 Campagneplanner ---------- */

export interface Productstand { id: string; naam: string; /** null = niet bijgehouden. */ vrij: number | null }
export interface Postvoorstel { dag: string; productId: string; tekst: string; reden: string }
/** Eén voorstel per open dag zonder post. Een product dat op is of niet wordt bijgehouden, komt er niet in. */
export function planMomenten(dagen: { dag: string; open: boolean; gepland: boolean; moment: string | null }[], producten: Productstand[]): Postvoorstel[] {
    const kan = producten.filter((p) => p.vrij !== null && p.vrij > 0);
    if (!kan.length) return [];
    return dagen.filter((d) => d.open && !d.gepland).map((d, i) => { const p = kan[i % kan.length]; return { dag: d.dag, productId: p.id, tekst: `${p.naam}${d.moment ? `, bij ${d.moment}` : ''}`, reden: 'open dag, nog geen post, op voorraad' }; });
}

/* ---------- CAMP-02 Invalshoekredacteur ---------- */

export const INVALSHOEKEN = ['ambacht', 'maker', 'serveermoment'] as const;
export interface Eigenschap { tekst: string; bevestigd: boolean }
const bronVan = (e: Eigenschap[]): AiBron => ({ id: 'eigenschappen', soort: 'bevestigde eigenschappen', tekst: e.filter((x) => x.bevestigd && x.tekst.trim()).map((x) => x.tekst.trim()).join('\n') });
export function opdrachtInvalshoek(e: Eigenschap[], doelgroep: string): AiOpdracht | { geenVoorstel: string } {
    const b = bronVan(e);
    return b.tekst ? maakOpdracht({ doel: `kies één invalshoek voor een post, voor ${doelgroep}`, bronnen: [b], velden: ['invalshoek'], vorm: `{"soort": ${INVALSHOEKEN.map((x) => `"${x}"`).join(' | ')}, "eigenschap": {"w": string, "bron": string, "p": number, "r": number}}`, extra: ['Kies precies één eigenschap uit de lijst.', 'Verzin geen verhaal.'] }) : { geenVoorstel: 'er is geen bevestigde eigenschap' };
}
export function keurInvalshoek(e: Eigenschap[], antwoord: string): { soort: (typeof INVALSHOEKEN)[number]; eigenschap: string; bron: string } | { geenVoorstel: string } {
    const b = bronVan(e), j = leesJson(antwoord);
    if (!b.tekst) return { geenVoorstel: 'er is geen bevestigde eigenschap' };
    const soort = INVALSHOEKEN.find((s) => s === j?.soort), k = keurPlekwaarde([b], j?.eigenschap);
    if (!soort) return { geenVoorstel: 'geen bekende invalshoek' };
    return 'reden' in k ? { geenVoorstel: k.reden } : { soort, eigenschap: k.passage, bron: `${k.bron} p${k.p} r${k.r}` };
}

/* ---------- CAMP-03 Tekstschrijver ---------- */

export type Kanaal = 'instagram' | 'facebook' | 'poster';
const MAX: Record<Kanaal, number> = { instagram: 80, facebook: 80, poster: 40 };
export const opdrachtPosttekst = (kanaal: Kanaal, feiten: string[]): AiOpdracht => maakOpdracht({
    doel: `schrijf een tekst voor ${kanaal}`, bronnen: [{ id: 'feiten', soort: 'goedgekeurde feiten', tekst: feiten.join('\n') }], velden: ['header', 'tekst'], vorm: '{"header": string, "tekst": string}',
    extra: ['De header is hooguit 30 tekens.', `Hooguit ${MAX[kanaal]} woorden.`, 'Geen prijs en geen belofte.', ...(kanaal === 'poster' ? ['Een poster is tijdloos: geen dagen en geen openingstijden.'] : [])],
});
export function keurPosttekst(kanaal: Kanaal, feiten: string[], antwoord: string): { status: 'concept'; kanaal: Kanaal; header: string; tekst: string } | { afgekeurd: string[] } {
    if (!feiten.some((f) => f.trim())) return { afgekeurd: ['er zijn geen goedgekeurde feiten'] };
    const header = tekstUit(antwoord, 'header'), tekst = tekstUit(antwoord), p: string[] = [];
    if (!header) p.push('de header ontbreekt');
    if (header.length > 30) p.push('de header is langer dan 30 tekens');
    p.push(...keurTekst(`${header}\n${tekst}`, { feiten, maxWoorden: MAX[kanaal], geenPrijs: true, geenBelofte: true, geenOpeningstijd: kanaal === 'poster', huisstijl: true }));
    if (!tekst) p.push('geen tekst gekregen');
    return p.length ? { afgekeurd: p } : { status: 'concept', kanaal, header, tekst };
}

/* ---------- CAMP-04 Beeldselecteur ---------- */

export interface Campagnebeeld extends Archieffoto { rechten: boolean; formaten: Formaat[] }
export function kiesBeeld(beelden: Campagnebeeld[], artikelId: string, verpakkingsversie: number, formaat: Formaat): { beeldId: string; formaat: Formaat } | { fototaak: string } {
    const mag = beelden.filter((b) => b.rechten && b.formaten.includes(formaat)), z = zoekFoto(mag, artikelId, verpakkingsversie);
    if (z.soort === 'hergebruik') return { beeldId: z.foto.beeldId, formaat };
    const wel = zoekFoto(beelden, artikelId, verpakkingsversie);
    return { fototaak: wel.soort === 'hergebruik' ? (beelden.find((b) => b.beeldId === wel.foto.beeldId)!.rechten ? `het formaat ${formaat} ontbreekt` : 'we mogen dit beeld niet gebruiken') : z.reden };
}

/* ---------- CAMP-05 Actiecontroleur ---------- */

export interface Actie { id: string; versie: number; productId: string; prijsCents: number | null; moment: string; nodig: number }
export function controleerActie(a: Actie, nu: { tijd: string; vrij: number | null; prijsCents: number | null; doelgroepGekozen: boolean }): { soort: 'vrijgavevraag'; vraag: string } | { soort: 'waarschuwing'; punten: string[] } {
    const p: string[] = [];
    if (nu.vrij === null) p.push('de voorraad is niet bijgehouden');
    else if (nu.vrij <= 0) p.push('het product is op');
    else if (nu.vrij < a.nodig) p.push(`er zijn er ${nu.vrij}, nodig is ${a.nodig}`);
    if (a.prijsCents !== null && nu.prijsCents === null) p.push('de prijs is onbekend');
    else if (a.prijsCents !== null && a.prijsCents !== nu.prijsCents) p.push('de prijs is veranderd');
    if (nu.tijd > a.moment) p.push('het moment is voorbij');
    if (!nu.doelgroepGekozen) p.push('de doelgroep is niet gekozen');
    return p.length ? { soort: 'waarschuwing', punten: p } : { soort: 'vrijgavevraag', vraag: `Mag deze post op ${a.moment.replace('T', ' om ')} worden geplaatst?` };
}

/* ---------- CAMP-06 Campagneuitvoerder ---------- */

export interface Metricoolstand { postId: string; versie: number; goedgekeurdDoor: string | null; goedgekeurdOp: string | null; link: string | null }
/** Leest wat er in Metricool gebeurde. Het systeem plaatst zelf niets. */
export function leesPlaatsing(a: { postId: string; versie: number }, m: Metricoolstand | null): { status: 'geplaatst'; bewijs: { link: string; door: string; op: string } } | { status: 'niet geplaatst' | 'uitvoering_onzeker'; reden: string } {
    if (!m || m.postId !== a.postId || !m.goedgekeurdDoor || !m.goedgekeurdOp) return { status: 'niet geplaatst', reden: 'nog niet goedgekeurd in Metricool' };
    if (m.versie !== a.versie) return { status: 'niet geplaatst', reden: `goedgekeurd is versie ${m.versie}, het voorstel is versie ${a.versie}` };
    if (!m.link || !/^https:\/\/\S+$/.test(m.link)) return { status: 'uitvoering_onzeker', reden: 'goedgekeurd, maar er is nog geen link naar de post' };
    return { status: 'geplaatst', bewijs: { link: m.link, door: m.goedgekeurdDoor, op: m.goedgekeurdOp } };
}

/* ---------- CAMP-51 Contentplanner ---------- */

export function opdrachtContentplan(maand: string, producten: Productstand[], kalender: string[]): AiOpdracht | { geenPlan: string } {
    const er = producten.filter((p) => p.vrij !== null && p.vrij > 0);
    return er.length ? maakOpdracht({
        doel: `maak een plan voor precies twee shoots in ${maand}`, bronnen: [{ id: 'producten', soort: 'op voorraad', tekst: er.map((p) => p.naam).join('\n') }, ...(kalender.length ? [{ id: 'kalender', soort: 'kalender', tekst: kalender.join('\n') }] : [])], velden: ['shoots'],
        vorm: '{"shoots": [{"titel": string, "plek": string, "minuten": number, "shots": [{"wat": string, "hoek": string, "licht": string}]}]}', extra: ['Zonder gezicht en zonder stem.', 'Alleen producten uit de lijst.', 'Hooguit 120 minuten per shoot.'],
    }) : { geenPlan: 'er is geen product op voorraad' };
}
const STEM = /\b(stem|voice-?over|praat|praten|vertelt?|interview|spreekt?)\b/i;
/** Keurt met de bestaande Beeldkeurder, plus stem en voorraad. */
export function keurContentplan(maand: string, producten: Productstand[], antwoord: string): { plan: ContentPlan; status: 'voorstel' } | { geenPlan: string[] } {
    const er = producten.filter((p) => p.vrij !== null && p.vrij > 0), op = producten.filter((p) => !er.includes(p));
    if (!er.length) return { geenPlan: ['er is geen product op voorraad'] };
    const ruw = leesJson(antwoord)?.shoots, t = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
    const shoots: Shoot[] = (Array.isArray(ruw) ? ruw as Record<string, unknown>[] : []).map((s) => ({ titel: t(s.titel), plek: t(s.plek), minuten: Number(s.minuten) || 0, shots: (Array.isArray(s.shots) ? s.shots as Record<string, unknown>[] : []).map((x) => ({ wat: t(x.wat), hoek: t(x.hoek), licht: t(x.licht) })) }));
    const plan = { periode: maand, shoots }, p = [...beeldkeurder({ plan }).punten], tekst = JSON.stringify(shoots);
    if (STEM.test(tekst)) p.push('er zit een stem in het plan');
    for (const s of shoots) if (!s.titel || !s.shots.length) p.push('een shoot heeft geen titel of geen opnames');
    for (const x of op) if (tekst.toLowerCase().includes(x.naam.toLowerCase())) p.push(`${x.naam} is niet op voorraad`);
    return p.length ? { geenPlan: p } : { plan, status: 'voorstel' };
}

/* ---------- CAMP-52 Beeldbewerker ---------- */

/**
 * Snijdt de foto van Mathijs op maat en zet het logo en de header erop, met
 * dezelfde letters en hetzelfde logo als de posts. Het origineel blijft; aan
 * het eten verandert niets. Video vraagt ander gereedschap en is hier niet gebouwd.
 */
export async function bewerkFoto(origineel: Buffer, header: string, grenzen: Fotogrenzen | null, root = process.cwd()): Promise<{ png: Buffer; breedte: number; hoogte: number; meldingen: string[] } | { nieuweFoto: string } | { naarMathijs: string }> {
    if (!header.trim()) return { naarMathijs: 'de header ontbreekt' };
    const m = await meetBeeld(origineel);
    if (!grenzen) return { naarMathijs: 'er is nog geen grens voor scherpte en licht' };
    if (m.scherpte < grenzen.scherpteMin) return { nieuweFoto: 'De foto is niet scherp. Maak een nieuwe.' };
    if (m.helderheid < grenzen.helderheidMin) return { nieuweFoto: 'De foto is te donker. Maak een nieuwe.' };
    laadLettertypes(root);
    const img = await loadImage(origineel), cv = createCanvas(POST_W, POST_H), ctx = cv.getContext('2d'), meldingen: string[] = [];
    if (img.width < POST_W || img.height < POST_H) meldingen.push('de foto is kleiner dan het formaat en is vergroot');
    const s = Math.max(POST_W / img.width, POST_H / img.height), w = img.width * s, h = img.height * s;
    ctx.drawImage(img, (POST_W - w) / 2, (POST_H - h) / 2, w, h);
    const sch = ctx.createLinearGradient(0, 0, 0, 380);
    sch.addColorStop(0, 'rgba(14,16,10,0.72)'); sch.addColorStop(0.6, 'rgba(14,16,10,0.4)'); sch.addColorStop(1, 'rgba(14,16,10,0)');
    ctx.fillStyle = sch; ctx.fillRect(0, 0, POST_W, 380);
    const lg = await logoLicht(root), lgH = 72, lgW = lgH * (lg.width / lg.height);
    ctx.drawImage(lg, (POST_W - lgW) / 2, 40, lgW, lgH);
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = '#F4EFE2';
    ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 18;
    passend(ctx, header.trim(), 800, '"Bitter", Georgia, serif', 64, POST_W - 160, 40);
    if (ctx.measureText(header.trim()).width > POST_W - 160) return { naarMathijs: 'de header is te lang voor het beeld' };
    ctx.fillText(header.trim(), POST_W / 2, 196);
    return { png: cv.toBuffer('image/png'), breedte: POST_W, hoogte: POST_H, meldingen };
}

/* ---------- CAMP-53 Sitewachter ---------- */

export interface Bezoek { url: string; status: number | null; /** Naam van de schermafbeelding. */ beeld: string | null; tekst: string | null }
export interface Bevinding { url: string; wat: string; bewijs: string; bron: 'software' | 'ai' }
export function opdrachtSitewacht(b: Bezoek[]): AiOpdracht | null {
    const goed = b.filter((x) => x.status === 200 && x.tekst?.trim() && x.beeld);
    return goed.length ? maakOpdracht({ doel: 'noem fouten, lege plekken en lelijke plaatjes op deze pagina’s', bronnen: goed.map((x) => ({ id: x.url, soort: 'openbare pagina', tekst: x.tekst! })), velden: ['bevindingen'], vorm: '{"bevindingen": [{"url": string, "wat": string, "p": number, "r": number}]}', extra: ['Pas niets aan.', 'Alleen wat je echt ziet.'] }) : null;
}
/** Een pagina die niet laadt is zelf de bevinding. Een punt van de AI telt alleen met een echte plek en een schermafbeelding. */
export function maakBevindingen(b: Bezoek[], kapotteLinks: { op: string; link: string }[], antwoord: string | null): Bevinding[] {
    const uit: Bevinding[] = b.filter((x) => x.status !== 200).map((x) => ({ url: x.url, wat: x.status === null ? 'de pagina laadt niet' : `de pagina geeft fout ${x.status}`, bewijs: x.beeld ?? 'geen schermafbeelding: niet geladen', bron: 'software' }));
    for (const k of kapotteLinks) uit.push({ url: k.op, wat: `kapotte link naar ${k.link}`, bewijs: k.link, bron: 'software' });
    const ruw = antwoord ? leesJson(antwoord)?.bevindingen : [];
    for (const x of (Array.isArray(ruw) ? ruw as Record<string, unknown>[] : [])) {
        const p = b.find((y) => y.url === x.url && y.status === 200 && y.tekst && y.beeld), regel = p?.tekst!.split('\f')[Number(x.p) - 1]?.split('\n')[Number(x.r) - 1];
        if (p && regel?.trim() && typeof x.wat === 'string' && x.wat.trim()) uit.push({ url: p.url, wat: x.wat.trim(), bewijs: `${p.beeld}: "${regel.trim().slice(0, 60)}"`, bron: 'ai' });
    }
    return uit;
}
