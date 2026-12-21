/**
 * Kamer 11 · Beeld (fase 2). Jij maakt het echte beeld; deze kamer doet de rest.
 * Niets wordt ingepland of op de site aangepast zonder jouw akkoord.
 *
 * - Contentplanner (AI): twee shoots met draaiboek. Voorbeeldbeelden (Gemini)
 *   maakt hij niet vanzelf: die kosten per beeld en komen pas op jouw vraag.
 * - Beeldbewerker (software): zet header en logo bovenaan in het midden op
 *   jouw foto. De header-tekst komt van de Postschrijver (Etalage).
 * - Sitewachter (AI, beeld): loopt een pagina na en zegt wat lelijk, fout of
 *   beter kan, steeds met plek en voorstel.
 */
import type { Oordeel } from '../hotel/reviewers';
import { VEILIG, invoer, type VraagKamer } from './claude';

/* ── Contentplanner ──────────────────────────────────────────────────────── */

export interface Shot { wat: string; hoek: string; licht: string }
export interface Shoot { titel: string; plek: string; minuten: number; shots: Shot[] }
export interface ContentPlan { periode: string; shoots: Shoot[] }

export const PLAN_SYSTEEM = `Je bent de Contentplanner van Hop & Bites, een ambachtelijke vlees-, bier- en delicatessenwinkel in Schoonoord. Je maakt een plan voor twee fotoshoots die Mathijs zelf maakt met zijn telefoon.

# REGELS
- Precies twee shoots, elk hooguit 120 minuten.
- Elk shot noemt wat er op komt, de hoek (bv. 45 graden, recht van boven) en het licht (bv. zijlicht door het raam).
- Geen mensen in beeld, geen gezichten, geen handen met sieraden.
- Productfoto's van bier maakt de Studio al; plan sfeer, vlees, borrelplanken en de winkel.
- Gebruik de kalender en de nieuwe producten uit de invoer; verzin geen acties of prijzen.
- ${VEILIG}

# ANTWOORD
Alleen één JSON-object, zonder markdown:
{ "shoots": [ { "titel": string, "plek": string, "minuten": number, "shots": [ { "wat": string, "hoek": string, "licht": string } ] } ] }`;

export async function maakContentplan(o: { periode: string; nieuweProducten: string[]; kalender: string[]; vorigPlan?: string | null }, vraag: VraagKamer): Promise<{ plan: ContentPlan; kostenCents: number }> {
    const r = await vraag({ systeem: PLAN_SYSTEEM, vraag: `Maak het plan voor ${o.periode}.\n${invoer(o)}`, maxTokens: 2500 });
    const ruw = ((r.json as { shoots?: unknown[] } | null)?.shoots ?? []) as Record<string, unknown>[];
    const shoots: Shoot[] = ruw.map((s) => ({
        titel: String(s.titel ?? ''), plek: String(s.plek ?? ''), minuten: Number(s.minuten ?? 0),
        shots: ((s.shots ?? []) as Record<string, unknown>[]).map((x) => ({ wat: String(x.wat ?? ''), hoek: String(x.hoek ?? ''), licht: String(x.licht ?? '') })),
    }));
    return { plan: { periode: o.periode, shoots }, kostenCents: r.kostenCents };
}

const GEZICHT = /\b(gezicht|portret|persoon|personen|mensen|klant(en)?|selfie|model)\b/i;

/* ── Beeldbewerker ───────────────────────────────────────────────────────── */

export interface Bewerkopdracht { uploadId: string; soort: 'foto' | 'video'; header: string; logo: 'boven_midden'; formaat: '1080x1350' | '1080x1920'; inplannen: false }

export function bewerkopdracht(uploadId: string, soort: 'foto' | 'video', header: string): Bewerkopdracht {
    return { uploadId, soort, header: header.trim(), logo: 'boven_midden', formaat: soort === 'video' ? '1080x1920' : '1080x1350', inplannen: false };
}

/* ── Sitewachter ─────────────────────────────────────────────────────────── */

export interface SitePunt { plek: string; wat: string; soort: 'lelijk' | 'fout' | 'beter'; voorstel: string; paspoortVak: string | null }

export const SITE_SYSTEEM = `Je bent de Sitewachter van Hop & Bites. Je kijkt naar een schermafdruk van één pagina van de webshop en zegt wat lelijk, fout of beter kan.

# REGELS
- Elk punt heeft een plek op de pagina ("foto boven", "prijsregel", "knop bestellen") en een concreet voorstel.
- "fout" alleen voor feiten die afwijken van het paspoort in de invoer (alcohol, inhoud, prijs); noem dan het vakje.
- Een foto die er nep, plastic of gegenereerd uitziet: soort "lelijk", voorstel "opnieuw door de Studio halen".
- Geen smaakoordeel zonder reden. Geen punten over teksten die je niet kunt lezen.
- Hooguit vijf punten. Niets aan de hand: een lege lijst.
- ${VEILIG}

# ANTWOORD
Alleen één JSON-object, zonder markdown:
{ "punten": [ { "plek": string, "wat": string, "soort": "lelijk" | "fout" | "beter", "voorstel": string, "paspoort_vak": string | null } ] }`;

export async function wachtSite(o: { url: string; screenshotPng: string; paspoort?: Record<string, unknown> | null }, vraag: VraagKamer): Promise<{ punten: SitePunt[]; kostenCents: number }> {
    const r = await vraag({ systeem: SITE_SYSTEEM, vraag: `Pagina ${o.url}. Paspoort:\n${invoer(o.paspoort ?? {})}`, beeld: { mediaType: 'image/png', base64: o.screenshotPng }, maxTokens: 1200 });
    const ruw = ((r.json as { punten?: unknown[] } | null)?.punten ?? []) as Record<string, unknown>[];
    const punten = ruw.slice(0, 5).map((x) => ({
        plek: String(x.plek ?? ''), wat: String(x.wat ?? ''), soort: (['lelijk', 'fout', 'beter'].includes(String(x.soort)) ? x.soort : 'beter') as SitePunt['soort'],
        voorstel: String(x.voorstel ?? ''), paspoortVak: typeof x.paspoort_vak === 'string' ? x.paspoort_vak : null,
    }));
    return { punten, kostenCents: r.kostenCents };
}

/* ── Beeldkeurder ────────────────────────────────────────────────────────── */

export function beeldkeurder(w: { plan?: ContentPlan; bewerk?: Bewerkopdracht[]; punten?: SitePunt[]; creditsGeboekt?: boolean }): Oordeel {
    const p: string[] = [];
    if (w.plan) {
        if (w.plan.shoots.length !== 2) p.push(`Het plan heeft ${w.plan.shoots.length} shoots; het moeten er precies twee zijn.`);
        for (const s of w.plan.shoots) {
            if (!(s.minuten > 0 && s.minuten <= 120)) p.push(`${s.titel || 'Shoot'}: duurt ${s.minuten} minuten; hooguit 120.`);
            for (const x of s.shots) {
                if (!x.hoek || !x.licht) p.push(`${s.titel}: shot “${x.wat}” mist hoek of licht.`);
                if (GEZICHT.test(x.wat)) p.push(`${s.titel}: shot “${x.wat}” heeft iemand in beeld.`);
            }
        }
    }
    for (const b of w.bewerk ?? []) {
        if (!b.header) p.push(`Upload ${b.uploadId}: geen header.`);
        if (b.logo !== 'boven_midden') p.push(`Upload ${b.uploadId}: het logo staat niet bovenaan in het midden.`);
        if (b.inplannen !== false) p.push(`Upload ${b.uploadId}: staat ingepland. Dat doe jij.`);
    }
    for (const x of w.punten ?? []) {
        if (!x.plek || !x.voorstel) p.push(`Sitepunt “${x.wat}”: mist een plek of een voorstel.`);
        if (x.soort === 'fout' && !x.paspoortVak) p.push(`Sitepunt “${x.wat}”: een fout moet naar het paspoort verwijzen.`);
    }
    if (w.creditsGeboekt === false) p.push('De Higgsfield-credits van deze opdracht staan niet bij de Kostenteller.');
    return { goed: p.length === 0, punten: p };
}
