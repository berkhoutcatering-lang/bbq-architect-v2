/**
 * Vindbaarheid (T11, Sitewachter): SEO-51 t/m 54. Zuiver.
 * Er is geen koppeling met Google; de gegevens komen van buiten. Zonder
 * koppeling heet iets niet gecontroleerd. Er verandert niets aan de site.
 */
import { maakOpdracht, type AiOpdracht } from './aitaak';
import { keurTekst, tekstUit } from './schrijf';

/* ---------- SEO-51 SEO-wachter ---------- */

export interface Pagina { url: string; status: number | null; html: string | null; /** Uit de bestaande snelheidsmeting. */ laadtijdMs: number | null }
export interface Paginapunt { url: string; punt: string }
const kaal = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
/** Leest titel, omschrijving, koppen, plaatjes en links uit de broncode. Wat in commentaar of script staat telt niet. */
export function leesPagina(html: string): { titel: string; omschrijving: string; koppen: number; plaatjesZonderTekst: string[]; links: string[] } {
    const h = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, ''), kop = h.match(/<head\b[\s\S]*?<\/head>/i)?.[0] ?? h;
    const attr = (tag: string, naam: string) => { const m = tag.match(new RegExp(`(?:^|\\s)${naam}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')); return m ? (m[1] ?? m[2] ?? m[3] ?? '') : null; };
    const tags = (naam: string, waar = h) => [...waar.matchAll(new RegExp(`<${naam}\\b[^>]*>`, 'gi'))].map((m) => m[0]);
    return {
        titel: kaal(kop.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ''), omschrijving: (attr(tags('meta', kop).find((t) => attr(t, 'name')?.toLowerCase() === 'description') ?? '', 'content') ?? '').trim(),
        koppen: tags('h1').length, plaatjesZonderTekst: tags('img').filter((t) => attr(t, 'alt') === null && attr(t, 'role') !== 'presentation').map((t) => attr(t, 'src') ?? 'plaatje'),
        links: [...new Set(tags('a').map((t) => attr(t, 'href') ?? '').filter((l) => l && !/^(#|mailto:|tel:|javascript:)/i.test(l)))],
    };
}
export function controleerPaginas(paginas: Pagina[], linkstatus: Record<string, number | null>, maxLaadtijdMs: number | null): { punten: Paginapunt[]; nagelopen: number; nietBekeken: string[] } {
    const punten: Paginapunt[] = [], nietBekeken: string[] = [], titels = new Map<string, string[]>();
    for (const p of paginas) {
        const zeg = (punt: string) => punten.push({ url: p.url, punt });
        if (p.status !== 200 || !p.html) { zeg(p.status === null ? 'de pagina laadt niet' : `de pagina geeft fout ${p.status}`); nietBekeken.push(p.url); continue; }
        const l = leesPagina(p.html);
        if (!l.titel) zeg('geen titel'); else titels.set(l.titel.toLowerCase(), [...(titels.get(l.titel.toLowerCase()) ?? []), p.url]);
        if (!l.omschrijving) zeg('geen omschrijving');
        if (l.koppen !== 1) zeg(l.koppen ? `${l.koppen} hoofdkoppen` : 'geen hoofdkop');
        for (const s of l.plaatjesZonderTekst) zeg(`plaatje zonder tekst: ${s}`);
        for (const x of l.links) { let vol: string; try { vol = new URL(x, p.url).href; } catch { zeg(`kapotte link: ${x}`); continue; } const s = linkstatus[vol]; if (s === null || (s !== undefined && s >= 400)) zeg(`kapotte link: ${x}`); }
        if (p.laadtijdMs === null) zeg('snelheid niet gemeten'); else if (maxLaadtijdMs !== null && p.laadtijdMs > maxLaadtijdMs) zeg(`trage pagina: ${p.laadtijdMs} ms`);
    }
    for (const urls of titels.values()) if (urls.length > 1) for (const url of urls) punten.push({ url, punt: `dezelfde titel als ${urls.filter((u) => u !== url).join(', ')}` });
    return { punten, nagelopen: paginas.length - nietBekeken.length, nietBekeken };
}

/* ---------- SEO-52 Zoeklezer ---------- */

export interface Zoekregel { woord: string; vertoningen: number; klikken: number; positie: number }
export type Koppelingstand = 'werkt' | 'verlopen' | 'niet gekoppeld';
export interface Zoekweek { van: string; tot: string; regels: Zoekregel[]; nietOpgenomen: { url: string; waarom: string }[] }
export function maakZoekoverzicht(stand: Koppelingstand, week: Zoekweek | null, vorige: Zoekweek | null): { overzicht: { van: string; tot: string; bron: 'Google Search Console'; regels: (Zoekregel & { vorigePositie: number | null; verschil: string })[]; nietOpgenomen: Zoekweek['nietOpgenomen'] } } | { storing: string } {
    if (stand !== 'werkt' || !week) return { storing: stand === 'werkt' ? 'Google gaf geen cijfers' : `de koppeling met Google Search Console is ${stand}` };
    return { overzicht: {
        van: week.van, tot: week.tot, bron: 'Google Search Console', nietOpgenomen: week.nietOpgenomen,
        regels: [...week.regels].sort((a, b) => b.vertoningen - a.vertoningen).map((r) => { const v = vorige?.regels.find((x) => x.woord === r.woord)?.positie ?? null; return { ...r, vorigePositie: v, verschil: v === null ? 'vorige week niet gezien' : v === r.positie ? 'gelijk' : `van plek ${v} naar plek ${r.positie}` }; }),
    } };
}

/* ---------- SEO-53 SEO-schrijver ---------- */

export const VELD_MAX = { titel: 60, omschrijving: 160 } as const;
export type Seoveld = keyof typeof VELD_MAX;
export const opdrachtSeo = (o: { url: string; veld: Seoveld; oud: string; aanleiding: string; feiten: string[] }): AiOpdracht | { geenVoorstel: string } => (o.feiten.some((f) => f.trim()) ? maakOpdracht({
    doel: `stel een betere ${o.veld} voor bij ${o.url}`, bronnen: [{ id: 'feiten', soort: 'bevestigde feiten', tekst: o.feiten.join('\n') }, { id: 'nu', soort: 'hoe het nu is', tekst: o.oud || '(leeg)' }, { id: 'aanleiding', soort: 'bevinding of zoekwoord', tekst: o.aanleiding }], velden: ['nieuw'], vorm: '{"nieuw": string}',
    extra: [`Hooguit ${VELD_MAX[o.veld]} tekens.`, 'Alleen de feiten. Geen prijs, geen belofte, geen claim over gezondheid.'],
}) : { geenVoorstel: 'er zijn geen bevestigde feiten over deze pagina' });
/** Eén voorstel met oud en nieuw. Live gaat het pas na akkoord, en eerst als testversie. */
export function keurSeo(o: { url: string; veld: Seoveld; oud: string; feiten: string[] }, antwoord: string): { status: 'concept'; url: string; veld: Seoveld; oud: string; nieuw: string; live: false } | { geenVoorstel: string[] } {
    if (!o.feiten.some((f) => f.trim())) return { geenVoorstel: ['er zijn geen bevestigde feiten over deze pagina'] };
    const nieuw = tekstUit(antwoord, 'nieuw'), p = keurTekst(nieuw, { feiten: o.feiten, maxWoorden: 40, geenPrijs: true, geenBelofte: true, huisstijl: true });
    if (nieuw.length > VELD_MAX[o.veld]) p.push(`${nieuw.length} tekens, hooguit ${VELD_MAX[o.veld]}`);
    if (nieuw && nieuw === o.oud.trim()) p.push('dit is hetzelfde als nu');
    return p.length ? { geenVoorstel: p } : { status: 'concept', url: o.url, veld: o.veld, oud: o.oud, nieuw, live: false };
}

/* ---------- SEO-54 Google-profielwachter ---------- */

export interface Profiel { adres: string | null; telefoon: string | null; openingstijden: Record<string, string> }
export interface Profieluitslag { uitkomst: 'gecontroleerd' | 'niet gecontroleerd'; verschillen: { wat: string; google: string; site: string; app: string }[]; nieuweReviews: { id: string; tekst: string }[]; reden: string | null }
export const tel = (t: string | null) => { const d = (t ?? '').replace(/[^\d+]/g, '').replace(/^(\+31|0031)/, '0'); return d || null; };
const gelijk = (s: string | null) => (s ?? '').toLowerCase().replace(/[\s.,]+/g, ' ').trim();
export function vergelijkProfiel(o: { toegang: boolean; google: Profiel | null; site: Profiel; app: Profiel; reviews: { id: string; tekst: string }[]; gezien: string[] }): Profieluitslag {
    if (!o.toegang || !o.google) return { uitkomst: 'niet gecontroleerd', verschillen: [], nieuweReviews: [], reden: 'er is geen toegang tot het Google-bedrijfsprofiel' };
    const verschillen: Profieluitslag['verschillen'] = [], g = o.google, leeg = (s: string | null | undefined) => s?.trim() || 'leeg';
    const kijk = (wat: string, a: string | null | undefined, b: string | null | undefined, c: string | null | undefined, norm: (s: string | null) => string | null) => { if (norm(a ?? null) !== norm(b ?? null) || norm(a ?? null) !== norm(c ?? null)) verschillen.push({ wat, google: leeg(a), site: leeg(b), app: leeg(c) }); };
    kijk('adres', g.adres, o.site.adres, o.app.adres, gelijk);
    kijk('telefoon', g.telefoon, o.site.telefoon, o.app.telefoon, tel);
    for (const d of new Set([g, o.site, o.app].flatMap((p) => Object.keys(p.openingstijden)))) kijk(d, g.openingstijden[d], o.site.openingstijden[d], o.app.openingstijden[d], (s) => gelijk(s).replace(/\s*[-–]\s*/g, '-'));
    return { uitkomst: 'gecontroleerd', verschillen, nieuweReviews: o.reviews.filter((r) => !o.gezien.includes(r.id)), reden: null };
}
