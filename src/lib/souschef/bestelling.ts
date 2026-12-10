// Een bestelling die de souschef voorstelt (uit een briefje, foto, WhatsApp of zin) → Bestelling invoeren.
// Bijna alles is een regel op maat: eigen naam, toelichting, "prijs volgt". Een catalogusartikel
// alleen als het briefje er duidelijk één noemt; zijn prijs komt dan uit de database, nooit uit het voorstel.
// Een regel op maat mag een prijs dragen die Mathijs zelf in het gesprek afsprak; die staat op het kaartje.
import { z } from 'zod';
import { formatEur } from '@/lib/format';
import { ALLERGEEN_KEUZES, BRONNEN, letOpPunten, type Invoer, type InvoerRegel } from '@/lib/winkel/handmatig';
import { prijsUitGewicht } from '@/lib/winkel/opGewicht';
import type { VoorstelKaart } from './kaarten';
import { dagNaam, dagenTussen, isDatum, weekdag } from './tijd';

const Datum = z.string().refine(isDatum, 'Datum als JJJJ-MM-DD');
const Tijd = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Tijd als uu:mm');
const Slug = z.string().trim().min(1).max(80).nullable();
const Omschrijving = z.string().trim().min(1).max(120);
const Toelichting = z.string().trim().max(2000).default('');

export const BestelRegelSchema = z.discriminatedUnion('soort', [
    z.object({ soort: z.literal('stuk'), slug: Slug, omschrijving: Omschrijving, aantal: z.number().int().min(1).max(999) }),
    z.object({ soort: z.literal('gewicht'), slug: Slug, omschrijving: Omschrijving, gram: z.number().int().min(1).max(50_000) }),
    z.object({
        soort: z.literal('op-maat'),
        naam: Omschrijving,
        aantal: z.number().int().min(1).max(10_000),
        toelichting: Toelichting,
        /** null = prijs volgt. Alleen een prijs die in het gesprek is afgesproken. */
        stukCenten: z.number().int().min(0).max(10_000_000).nullable().default(null),
        /** 9, of 21 voor drank met alcohol, servies en verhuur. */
        btwPct: z.union([z.literal(9), z.literal(21)]).default(9),
    }),
]);

/** Allergenen als woorden uit de vaste lijst ("gluten", "noten"); hoofdletters maken niet uit. */
const Allergeen = z.string().trim().toLowerCase().pipe(z.enum(ALLERGEEN_KEUZES as [string, ...string[]]));

export const WensenSchema = z.object({
    vegetarisch: z.number().int().min(0).max(10_000).default(0),
    veganistisch: z.number().int().min(0).max(10_000).default(0),
    glutenvrij: z.number().int().min(0).max(10_000).default(0),
    allergenen: z.array(Allergeen).max(30).default([]),
    /** Harde regels: komen met een "!" op het event. */
    overig: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
});
const GEEN_WENSEN = { vegetarisch: 0, veganistisch: 0, glutenvrij: 0, allergenen: [], overig: [] };

export const BestelVoorstelSchema = z.object({
    naam: z.string().trim().min(1).max(120),
    telefoon: z.string().trim().max(40).default(''),
    ophaaldag: Datum,
    tijd: Tijd.nullable().default(null),
    wens: z.string().trim().max(2000).default(''),
    bron: z.enum(BRONNEN).default('anders'),
    regels: z.array(BestelRegelSchema).min(1).max(40),
    wensen: WensenSchema.default(GEEN_WENSEN),
    aantalOnzeker: z.boolean().default(false),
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
    return r.soort !== 'op-maat' && r.slug ? artikelen.find((a) => a.slug === r.slug) ?? null : null;
}

/** "€ 23,50" of "prijs volgt". */
const prijsTekst = (stukCenten: number | null) => (stukCenten == null ? 'prijs volgt' : `à ${euro(stukCenten)}`);

/**
 * Wat er van een regel in de bestelling komt. Een catalogusregel die niet
 * (goed) past wordt een regel op maat met "prijs volgt", met een melding die
 * Ja niet tegenhoudt: een kaartje loopt nooit vast op de catalogus.
 */
function regelUit(r: Regel, artikelen: ArtikelInfo[]): { regel: InvoerRegel; melding: string | null } {
    if (r.soort === 'op-maat') {
        return { regel: { soort: 'op-maat', naam: r.naam, aantal: r.aantal, toelichting: r.toelichting, stukCenten: r.stukCenten, btwPct: r.btwPct }, melding: null };
    }
    const a = zoek(r, artikelen);
    const opMaat = (naam: string, aantal: number, toelichting: string, melding: string | null) =>
        ({ regel: { soort: 'op-maat' as const, naam, aantal, toelichting, stukCenten: null, btwPct: btw(a?.btw_pct ?? 9) === 21 ? 21 : 9 } as InvoerRegel, melding });
    if (!a) {
        return r.soort === 'stuk'
            ? opMaat(r.omschrijving, r.aantal, '', null)
            : opMaat(`${r.omschrijving}, ± ${kilo(r.gram)}`, 1, 'Afrekenen na wegen.', null);
    }
    if (!a.actief) return opMaat(a.naam, r.soort === 'stuk' ? r.aantal : 1, r.soort === 'gewicht' ? `± ${kilo(r.gram)}` : '', `${a.naam} staat uit in de webshop; gaat erin op maat, prijs volgt.`);
    if (r.soort === 'stuk') {
        if (a.verkoop_per === 'kg') return opMaat(a.naam, r.aantal, 'Gaat op gewicht: prijs na wegen.', `${a.naam} gaat op gewicht; gaat erin op maat, prijs volgt.`);
        return { regel: { soort: 'artikel', slug: a.slug, aantal: r.aantal, stukCenten: null, toelichting: '' }, melding: null };
    }
    if (a.verkoop_per !== 'kg') return opMaat(`${a.naam}, ± ${kilo(r.gram)}`, 1, '', `${a.naam} gaat per stuk; gaat erin op maat, prijs volgt.`);
    return { regel: gewichtRegel(a, r.gram), melding: null };
}

export function naarInvoer(v: BestelVoorstel, artikelen: ArtikelInfo[], sleutel: string): { ok: true; invoer: Invoer; meldingen: string[] } {
    const uit = v.regels.map((r) => regelUit(r, artikelen));
    const opmerking = [v.aantalOnzeker ? 'Aantal nog niet zeker: navragen.' : '', v.wens].filter(Boolean).join('\n');
    return {
        ok: true,
        meldingen: uit.map((u) => u.melding).filter((m): m is string => !!m),
        invoer: {
            sleutel,
            klant: { naam: v.naam, email: '', telefoon: v.telefoon },
            bron: v.bron,
            datum: v.ophaaldag,
            tijd: v.tijd,
            regels: uit.map((u) => u.regel),
            wensen: { ...v.wensen, allergenen: [...v.wensen.allergenen], overig: [...v.wensen.overig] },
            opmerking: opmerking.slice(0, 2000),
            aantalOnzeker: v.aantalOnzeker,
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
        if (a && a.actief && r.soort === 'stuk' && a.verkoop_per !== 'kg' && a.minimum > 1 && r.aantal < a.minimum) uit.push({ tekst: `${a.naam}: minimaal ${a.minimum}.`, blokkeert: false });
    }
    for (const m of naarInvoer(v, artikelen, '00000000-0000-4000-8000-000000000000').meldingen) uit.push({ tekst: m, blokkeert: false });
    const veg = v.wensen.vegetarisch + v.wensen.veganistisch;
    if (veg > 0 && veg > v.regels.reduce((s, r) => s + (r.soort === 'gewicht' ? 1 : r.aantal), 0)) uit.push({ tekst: 'Meer vegetariërs dan er besteld is.', blokkeert: true });
    if (vooruit >= 0) {
        if (weekdag(v.ophaaldag) < 3) uit.push({ tekst: 'Ophalen kan wo t/m za.', blokkeert: false });
        if (vooruit < 1) uit.push({ tekst: 'In de winkel minstens 1 dag van tevoren bestellen.', blokkeert: false });
    }
    if (v.aantalOnzeker) uit.push({ tekst: 'Aantal nog niet zeker: navragen.', blokkeert: false });
    for (const o of v.onzeker) uit.push({ tekst: `Niet zeker: ${o}`, blokkeert: false });
    return uit;
}

/** Een regel zoals hij op het kaartje staat: "12 × Buffet — spareribs, … · prijs volgt". */
export function regelTekst(r: Regel, artikelen: ArtikelInfo[]): string {
    const a = zoek(r, artikelen);
    const { regel } = regelUit(r, artikelen);
    if (regel.soort === 'artikel') return `${regel.aantal} × ${a?.naam ?? regel.slug}`;
    if (r.soort === 'gewicht' && a && a.actief && a.verkoop_per === 'kg') {
        if (a.kiloprijs_cents == null) return `${a.naam}, ± ${kilo(r.gram)} · prijs volgt na wegen`;
        return `${a.naam}, ± ${kilo(r.gram)} · ${euro(a.kiloprijs_cents)}/kg · ± ${euro(prijsUitGewicht(r.gram, a.kiloprijs_cents))}, afrekenen na wegen`;
    }
    const toelichting = regel.toelichting ? ` — ${regel.toelichting}` : '';
    return `${regel.aantal} × ${regel.naam}${toelichting} · ${prijsTekst(regel.stukCenten)}`;
}

/** "2 glutenvrij · 1 vegetarisch" — vega/vegan/glutenvrij in één regel, leeg als er niets is. */
function dieetTekst(w: BestelVoorstel['wensen']): string {
    return [
        w.vegetarisch ? `${w.vegetarisch} vegetarisch` : '',
        w.veganistisch ? `${w.veganistisch} veganistisch` : '',
    ].filter(Boolean).join(' · ');
}

export function kaartVanBestelling(v: BestelVoorstel, artikelen: ArtikelInfo[], vandaag: string, voorstelId: string): VoorstelKaart {
    const w = waarschuwingen(v, artikelen, vandaag);
    const dieet = dieetTekst(v.wensen);
    const regels = [
        { label: 'Naam', waarde: v.naam },
        { label: 'Ophalen', waarde: dagNaam(v.ophaaldag, vandaag) + (v.tijd ? `, ${v.tijd}` : '') },
        ...v.regels.map((r) => ({ label: 'Product', waarde: regelTekst(r, artikelen) })),
        ...(v.telefoon ? [{ label: 'Telefoon', waarde: v.telefoon }] : []),
        ...letOpPunten(v.wensen).map((p) => ({ label: 'Let op', waarde: p })),
        ...(dieet ? [{ label: 'Dieet', waarde: dieet }] : []),
        ...(v.wens ? [{ label: 'Opmerking', waarde: v.wens }] : []),
    ];
    return {
        soort: 'voorstel',
        voorstelId,
        type: 'bestelling',
        titel: `Bestelling ${v.naam}`,
        regels,
        waarschuwingen: w.map((x) => x.tekst),
        kanBevestigen: !w.some((x) => x.blokkeert),
        velden: v,
    };
}
