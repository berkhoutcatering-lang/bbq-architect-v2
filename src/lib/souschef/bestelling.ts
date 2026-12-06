// Een bestelling die de souschef voorstelt (uit een briefje, foto of zin) → Bestelling invoeren.
// Prijzen komen hier nooit uit het voorstel: alleen uit de artikelen in de database.
import { z } from 'zod';
import { formatEur } from '@/lib/format';
import { BRONNEN, type Invoer, type InvoerRegel } from '@/lib/winkel/handmatig';
import { prijsUitGewicht } from '@/lib/winkel/opGewicht';
import type { VoorstelKaart } from './kaarten';
import { dagNaam, dagenTussen, isDatum, weekdag } from './tijd';

const Datum = z.string().refine(isDatum, 'Datum als JJJJ-MM-DD');
const Tijd = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Tijd als uu:mm');
const Slug = z.string().trim().min(1).max(80).nullable();
const Omschrijving = z.string().trim().min(1).max(120);

export const BestelRegelSchema = z.discriminatedUnion('soort', [
    z.object({ soort: z.literal('stuk'), slug: Slug, omschrijving: Omschrijving, aantal: z.number().int().min(1).max(999) }),
    z.object({ soort: z.literal('gewicht'), slug: Slug, omschrijving: Omschrijving, gram: z.number().int().min(1).max(50_000) }),
]);

export const BestelVoorstelSchema = z.object({
    naam: z.string().trim().min(1).max(120),
    telefoon: z.string().trim().max(40).default(''),
    ophaaldag: Datum,
    tijd: Tijd.nullable().default(null),
    wens: z.string().trim().max(2000).default(''),
    bron: z.enum(BRONNEN).default('anders'),
    regels: z.array(BestelRegelSchema).min(1).max(40),
    onzeker: z.array(z.string().trim().min(1).max(200)).max(10).default([]),
});
export type BestelVoorstel = z.infer<typeof BestelVoorstelSchema>;
type Regel = BestelVoorstel['regels'][number];

export interface ArtikelInfo {
    slug: string;
    naam: string;
    actief: boolean;
    prijs_cents: number | null;
    verkoop_per: 'stuk' | 'kg';
    kiloprijs_cents: number | null;
    btw_pct: number;
    minimum: number;
}

const euro = (centen: number) => formatEur(centen / 100).replace(/\s/g, ' ');
const kilo = (gram: number) => `${String(gram / 1000).replace('.', ',')} kg`;
const btw = (p: number): 0 | 9 | 21 => (p === 0 || p === 21 ? p : 9);

/** Een regel op gewicht: op maat, prijs volgt; de Toonbank rekent het echte gewicht af. */
export function gewichtRegel(a: ArtikelInfo, gram: number): InvoerRegel {
    const toelichting = a.kiloprijs_cents == null
        ? 'Kiloprijs onbekend: prijs volgt na wegen.'
        : `Kiloprijs ${euro(a.kiloprijs_cents)}. Ongeveer ${euro(prijsUitGewicht(gram, a.kiloprijs_cents))} voor ${kilo(gram)}; afrekenen na wegen.`;
    return { soort: 'op-maat', naam: `${a.naam}, ± ${kilo(gram)}`, aantal: 1, stukCenten: null, btwPct: btw(a.btw_pct), toelichting };
}

function zoek(r: Regel, artikelen: ArtikelInfo[]): ArtikelInfo | null {
    return r.slug ? artikelen.find((a) => a.slug === r.slug) ?? null : null;
}

export function naarInvoer(v: BestelVoorstel, artikelen: ArtikelInfo[], sleutel: string): { ok: true; invoer: Invoer } | { ok: false; fouten: string[] } {
    const fouten: string[] = [];
    const regels: InvoerRegel[] = [];
    for (const r of v.regels) {
        const a = zoek(r, artikelen);
        if (!a) { fouten.push(`Kies het product voor "${r.omschrijving}".`); continue; }
        if (r.soort === 'stuk') {
            if (a.verkoop_per === 'kg') { fouten.push(`${a.naam} gaat op gewicht. Zeg hoeveel gram of kilo.`); continue; }
            regels.push({ soort: 'artikel', slug: a.slug, aantal: r.aantal, stukCenten: null, toelichting: '' });
        } else {
            if (a.verkoop_per !== 'kg') { fouten.push(`${a.naam} gaat per stuk. Zeg hoeveel stuks.`); continue; }
            regels.push(gewichtRegel(a, r.gram));
        }
    }
    if (fouten.length) return { ok: false, fouten };
    return {
        ok: true,
        invoer: {
            sleutel,
            klant: { naam: v.naam, email: '', telefoon: v.telefoon },
            bron: v.bron,
            datum: v.ophaaldag,
            tijd: v.tijd,
            regels,
            wensen: { vegetarisch: 0, veganistisch: 0, glutenvrij: 0, allergenen: [], overig: [] },
            opmerking: v.wens,
            inDeKassa: true,
            leadId: null,
        },
    };
}

export function waarschuwingen(v: BestelVoorstel, artikelen: ArtikelInfo[], vandaag: string): { tekst: string; blokkeert: boolean }[] {
    const uit: { tekst: string; blokkeert: boolean }[] = [];
    const vooruit = dagenTussen(vandaag, v.ophaaldag);
    if (vooruit < 0) uit.push({ tekst: 'Die ophaaldag is al geweest.', blokkeert: true });
    for (const r of v.regels) {
        const a = zoek(r, artikelen);
        if (!a) continue;
        if (!a.actief) uit.push({ tekst: `${a.naam} staat uit.`, blokkeert: true });
        if (r.soort === 'stuk' && a.minimum > 1 && r.aantal < a.minimum) uit.push({ tekst: `${a.naam}: minimaal ${a.minimum}.`, blokkeert: false });
    }
    if (vooruit >= 0) {
        if (weekdag(v.ophaaldag) < 3) uit.push({ tekst: 'Ophalen kan wo t/m za.', blokkeert: false });
        if (vooruit < 1) uit.push({ tekst: 'In de winkel minstens 1 dag van tevoren bestellen.', blokkeert: false });
    }
    for (const o of v.onzeker) uit.push({ tekst: `Niet zeker: ${o}`, blokkeert: false });
    return uit;
}

function regelTekst(r: Regel, a: ArtikelInfo | null): string {
    if (r.soort === 'stuk') return `${r.aantal} × ${a?.naam ?? `${r.omschrijving} (kies het product)`}`;
    if (!a) return `${r.omschrijving}, ± ${kilo(r.gram)} (kies het product)`;
    if (a.kiloprijs_cents == null) return `${a.naam}, ± ${kilo(r.gram)} · prijs volgt na wegen`;
    return `${a.naam}, ± ${kilo(r.gram)} · ${euro(a.kiloprijs_cents)}/kg · ± ${euro(prijsUitGewicht(r.gram, a.kiloprijs_cents))}, afrekenen na wegen`;
}

export function kaartVanBestelling(v: BestelVoorstel, artikelen: ArtikelInfo[], vandaag: string, voorstelId: string): VoorstelKaart {
    const invoer = naarInvoer(v, artikelen, voorstelId);
    const w = waarschuwingen(v, artikelen, vandaag);
    const regels = [
        { label: 'Naam', waarde: v.naam },
        { label: 'Ophalen', waarde: dagNaam(v.ophaaldag, vandaag) + (v.tijd ? `, ${v.tijd}` : '') },
        ...v.regels.map((r) => ({ label: 'Product', waarde: regelTekst(r, zoek(r, artikelen)) })),
        ...(v.telefoon ? [{ label: 'Telefoon', waarde: v.telefoon }] : []),
        ...(v.wens ? [{ label: 'Wens', waarde: v.wens }] : []),
    ];
    return {
        soort: 'voorstel',
        voorstelId,
        type: 'bestelling',
        titel: `Bestelling ${v.naam}`,
        regels,
        waarschuwingen: [...(invoer.ok === false ? invoer.fouten : []), ...w.map((x) => x.tekst)],
        kanBevestigen: invoer.ok && !w.some((x) => x.blokkeert),
        velden: v,
    };
}
