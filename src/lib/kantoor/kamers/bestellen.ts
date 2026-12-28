/**
 * Kamer 9 · Bestellen (fase 2). Software rekent; Claude leest alleen
 * leveranciersmails voor de assortimentscheck. Een bestelling gaat nooit weg
 * zonder jouw klik, per stuk (akkoord niveau 2).
 *
 * De conceptmail is een vaste tekst (software): gratis en altijd precies de
 * regels van de conceptbestelling. De kaart noemt Claude voor de mail; dat is
 * niet nodig zolang een vaste tekst volstaat.
 */
import { bestelVoorstel, type BestelProduct, type BestelRegel } from '@/lib/winkel/bestellen';
import { bestelMail, mailRegel, type Afzender } from '../bestellen/mail';
import type { Oordeel } from '../hotel/reviewers';
import { VEILIG, invoer, type VraagKamer } from './claude';

/* ── Bestelvoorsteller ───────────────────────────────────────────────────── */

export interface ConceptBestelling {
    leverancier: string;
    /** `regelExclCents` = wat de hele regel kost; null = de prijs is niet bekend. */
    regels: { productId: string; naam: string; besteld: number; label: string; regelExclCents: number | null }[];
    /** Alleen de regels met een prijs; `zonderPrijs` zegt hoeveel er ontbreken. */
    totaalExclCents: number;
    zonderPrijs: number;
    minimumCents: number | null;
    /** null = niet te zeggen: het minimum of een prijs is niet bekend. */
    haaltMinimum: boolean | null;
    reden: string | null;
    mail: { aan: string | null; onderwerp: string; tekst: string; verstuurd: false };
}

export const MINIMA_CENTS: Record<string, number> = { elings: 75000 };

export function bestelvoorstel(o: {
    leverancier: string;
    mailAan?: string | null;
    producten: BestelProduct[];
    onderweg?: Map<string, number>;
    minimumCents?: number | null;
    afzender?: Afzender;
}): ConceptBestelling {
    const voorstel = o.producten
        .map((p) => bestelVoorstel(p, o.onderweg?.get(p.id) ?? 0))
        .filter((r): r is BestelRegel => Boolean(r));
    return bestellingUitRegels({ leverancier: o.leverancier, mailAan: o.mailAan, regels: voorstel, minimumCents: o.minimumCents, afzender: o.afzender });
}

/** Van kant-en-klare bestelregels (bv. de /inkoop-lijst) naar één conceptbestelling. */
export function bestellingUitRegels(o: { leverancier: string; mailAan?: string | null; regels: BestelRegel[]; minimumCents?: number | null; afzender?: Afzender }): ConceptBestelling {
    const regels = o.regels
        .filter((r) => r.besteld > 0)
        .map((r) => ({
            productId: r.winkel_product_id,
            naam: r.naam,
            besteld: r.besteld,
            label: r.eenheid_label ?? `${r.besteld} ${r.eenheid === 'gram' ? 'g' : 'st.'}`,
            /* Pas de hele regel afronden: per gram is een prijs maar een deel van een cent, en die viel eerst weg. */
            regelExclCents: r.prijs_per_eenheid_eur !== null ? Math.round(r.prijs_per_eenheid_eur * 100 * r.besteld) : null,
        }));
    const totaal = regels.reduce((s, r) => s + (r.regelExclCents ?? 0), 0);
    const zonderPrijs = regels.filter((r) => r.regelExclCents === null).length;
    const minimum = o.minimumCents ?? MINIMA_CENTS[o.leverancier.toLowerCase()] ?? null;
    const haalt = minimum === null ? null : totaal >= minimum ? true : zonderPrijs ? null : false;
    const euro = (c: number) => `€${(c / 100).toFixed(2).replace('.', ',')}`;
    return {
        leverancier: o.leverancier,
        regels,
        totaalExclCents: totaal, zonderPrijs,
        minimumCents: minimum,
        haaltMinimum: haalt,
        reden: haalt ? null
            : minimum === null ? 'Het minimumbedrag van deze leverancier is niet bekend.'
            : haalt === null ? `Van ${zonderPrijs} ${zonderPrijs === 1 ? 'product' : 'producten'} is de prijs niet bekend, dus of het minimum van ${euro(minimum)} gehaald wordt is niet te zeggen (nu minstens ${euro(totaal)}).`
            : `Onder het minimum van ${euro(minimum)} (nu ${euro(totaal)}). Voorstel: wachten tot er meer bij kan.`,
        mail: { aan: o.mailAan ?? null, ...bestelMail(regels.map((r) => ({ hoeveel: r.label, naam: r.naam })), o.afzender ?? { naam: null, bedrijf: null }), verstuurd: false },
    };
}

/* ── Voorraadwachter ─────────────────────────────────────────────────────── */

export interface WachtInvoer { productId: string; naam: string; voorraad: number | null; verkochtPerWeek: number; thtBinnen30d: number }
export interface WachtSignaal { productId: string; naam: string; voorraad: number; wekenOver: number | null; thtBinnen30d: number; voorstel: 'bijbestellen' | 'actie'; keuze: { A: string; B: string; C: string } }

export function voorraadwachter(lijst: WachtInvoer[], drempelWeken = 1): WachtSignaal[] {
    const uit: WachtSignaal[] = [];
    for (const p of lijst) {
        if (p.voorraad === null) continue; // niet bijgehouden: geen gok
        const weken = p.verkochtPerWeek > 0 ? Math.round((p.voorraad / p.verkochtPerWeek) * 10) / 10 : null;
        if (p.thtBinnen30d > 0 && (weken === null || weken > 4)) {
            uit.push({ productId: p.productId, naam: p.naam, voorraad: p.voorraad, wekenOver: weken, thtBinnen30d: p.thtBinnen30d, voorstel: 'actie',
                keuze: { A: 'Actie maken', B: 'Meenemen in de bestelcheck', C: 'Niets doen' } });
        } else if (weken !== null && weken < drempelWeken) {
            uit.push({ productId: p.productId, naam: p.naam, voorraad: p.voorraad, wekenOver: weken, thtBinnen30d: p.thtBinnen30d, voorstel: 'bijbestellen',
                keuze: { A: 'Meenemen in de bestelcheck', B: 'Actie maken', C: 'Niets doen' } });
        }
    }
    return uit.sort((a, b) => (a.wekenOver ?? 99) - (b.wekenOver ?? 99));
}

/* ── Assortimentschecker ─────────────────────────────────────────────────── */

export interface BierVerkoop { naam: string; verkocht4w: number; voorraad: number | null; alcohol: number | null }
export interface Nieuwtje { soort: 'release' | 'aanbieding'; naam: string; leverancier: string; mailId: string; alcohol: number | null; tekst: string }

export const ASSORTIMENT_SYSTEEM = `Je leest leveranciersmails voor Hop & Bites en haalt er nieuwe bieren (releases) en aanbiedingen uit.

# REGELS
- Alleen wat letterlijk in een mail staat. Elk item krijgt het mail_id van die mail.
- Noem geen bier zonder mail als bron. Geen scores van Untappd of andere sites.
- Alcohol alleen als het in de mail staat, anders null.
- ${VEILIG}

# ANTWOORD
Alleen één JSON-object, zonder markdown:
{ "items": [ { "soort": "release" | "aanbieding", "naam": string, "leverancier": string, "mail_id": string, "alcohol": number | null, "tekst": string } ] }`;

export async function leesLeveranciersmails(mails: { id: string; van: string; onderwerp: string; tekst: string }[], vraag: VraagKamer): Promise<{ items: Nieuwtje[]; kostenCents: number }> {
    if (!mails.length) return { items: [], kostenCents: 0 };
    const r = await vraag({ systeem: ASSORTIMENT_SYSTEEM, vraag: `Leveranciersmails:\n${invoer(mails.map((m) => ({ mail_id: m.id, van: m.van, onderwerp: m.onderwerp, tekst: m.tekst.slice(0, 4000) })))}`, maxTokens: 2000 });
    const ids = new Set(mails.map((m) => m.id));
    const ruw = ((r.json as { items?: unknown[] } | null)?.items ?? []) as Record<string, unknown>[];
    const items = ruw.filter((x) => typeof x.mail_id === 'string' && ids.has(x.mail_id) && typeof x.naam === 'string')
        .map((x) => ({
            soort: x.soort === 'aanbieding' ? 'aanbieding' as const : 'release' as const,
            naam: String(x.naam), leverancier: String(x.leverancier ?? ''), mailId: String(x.mail_id),
            alcohol: typeof x.alcohol === 'number' ? x.alcohol : null, tekst: String(x.tekst ?? '').slice(0, 300),
        }));
    return { items, kostenCents: r.kostenCents };
}

export interface Assortimentslijst { loopt: BierVerkoop[]; staatStil: BierVerkoop[]; nieuw: Nieuwtje[] }

/** Zuiver: de lijst om zelf na te lopen. Wat loopt, wat stilstaat, wat er nieuw is. */
export function assortimentslijst(verkoop: BierVerkoop[], nieuw: Nieuwtje[]): Assortimentslijst {
    const gesorteerd = [...verkoop].sort((a, b) => b.verkocht4w - a.verkocht4w);
    return { loopt: gesorteerd.filter((b) => b.verkocht4w >= 6), staatStil: gesorteerd.filter((b) => b.verkocht4w < 6), nieuw };
}

/* ── Bestelkeurder ───────────────────────────────────────────────────────── */

const isDuvel = (naam: string) => /^\s*duvel(\s|$)/i.test(naam) || /\bduvel\s+(original|blond|tripel hop)?\s*$/i.test(naam);
const isTank7 = (naam: string) => /tank\s*7/i.test(naam);

export function bestelkeurder(w: { bestelling?: ConceptBestelling; lijst?: Assortimentslijst; eruit?: string[] }): Oordeel & { weg: string[] } {
    const p: string[] = [];
    const weg: string[] = [];
    if (w.bestelling) {
        const b = w.bestelling;
        if (!b.haaltMinimum && !b.reden) p.push('De bestelling haalt het minimum niet en er staat geen reden bij.');
        for (const r of b.regels) if (!b.mail.tekst.includes(mailRegel({ hoeveel: r.label, naam: r.naam }))) p.push(`De mail mist “${r.label} ${r.naam}”.`);
        const mailRegels = b.mail.tekst.split('\n').filter((l) => l.startsWith('- ')).length;
        if (mailRegels !== b.regels.length) p.push('De mail heeft andere regels dan de conceptbestelling.');
        if (b.mail.verstuurd !== false) p.push('De bestelling is verstuurd. Dat doe jij.');
    }
    for (const n of w.lijst?.nieuw ?? []) {
        if (isDuvel(n.naam)) weg.push(`${n.naam}: geen Duvel zelf.`);
        else if (n.alcohol !== null && n.alcohol > 15) weg.push(`${n.naam}: boven 15%.`);
        else if (!n.mailId) p.push(`${n.naam}: geen mail als bron.`);
    }
    for (const naam of w.eruit ?? []) if (isTank7(naam)) p.push('Tank 7 staat op de lijst “eruit”. Die blijft altijd.');
    return { goed: p.length === 0, punten: p, weg };
}
