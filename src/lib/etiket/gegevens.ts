/**
 * Alles voor het scherm Etiketten in één keer: winkelproducten, productkaarten,
 * eigen bouwstenen en de regels ertussen. Het rekenwerk staat in berekenen.ts.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { alles } from '@/lib/alles';
import { berekenEtiket, etiketStand, type Bronnen, type EtiketStand, type EtiketUitkomst, type Onderdeel, type Productkaart } from './berekenen';

export const BRONNEN = [
    { id: 'productpagina', label: 'Site van de leverancier' },
    { id: 'verpakking', label: 'Verpakking' },
    { id: 'leverancier', label: 'Opgave van de leverancier' },
    { id: 'puur', label: 'Puur product (vlees, zout)' },
] as const;
export type BronSoort = (typeof BRONNEN)[number]['id'];

export interface Kaart extends Productkaart {
    leverancier: string | null;
    artikelnummer: string | null;
    supplier_product_id: number | null;
    component_id: number | null;
    bron_soort: BronSoort | null;
    bron_url: string | null;
    bevestigd_at: string | null;
}

export interface EtiketProduct {
    id: string;
    naam: string;
    /** Krijgt een sticker van de weegschaal: dan print de kassa dit etiket. */
    opGewicht: boolean;
    ingredienten: string[];
    allergenen: string[];
    onderdelen: Onderdeel[];
    /** Wat er het laatst uit de receptuur op kwam; null = nog nooit. */
    gezet: { ingredienten: string[]; allergenen: string[] } | null;
}

export interface Bouwsteen {
    id: number;
    naam: string;
    /** Zelfgemaakt (een rub, een saus) of ingekocht. */
    zelf: boolean;
    onderdelen: Onderdeel[];
    /** De regels uit het recept zelf, als begin van de receptuur. */
    voorstel: { naam: string; gram: number | null }[];
}

export interface EtiketData {
    /** false = de tabellen staan nog niet in de database. */
    klaar: boolean;
    producten: EtiketProduct[];
    kaarten: Kaart[];
    bouwstenen: Bouwsteen[];
}

export function bronnenVan(d: Pick<EtiketData, 'kaarten' | 'bouwstenen'>): Bronnen {
    return {
        kaarten: new Map(d.kaarten.map((k) => [k.id, k])),
        recepturen: new Map(d.bouwstenen.map((b) => [b.id, { naam: b.naam, onderdelen: b.onderdelen }])),
    };
}

export interface EtiketRegel { product: EtiketProduct; uitkomst: EtiketUitkomst; stand: EtiketStand; ontbreekt: string[] }

export function etiketRegels(d: EtiketData): EtiketRegel[] {
    const bronnen = bronnenVan(d);
    return d.producten.map((product) => {
        const uitkomst = berekenEtiket(product.onderdelen, bronnen);
        return { product, uitkomst, ...etiketStand(product.onderdelen, uitkomst, product) };
    });
}

const gelijk = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Welke etiketten lopen vanzelf mee na een wijziging? Alleen die nog precies zo
 * staan als ze uit de receptuur kwamen. Zelf ingevuld = daar blijven we af.
 * Is de receptuur nu niet compleet, dan blijft het oude etiket staan en staat
 * het product in `wacht`.
 */
export function meelopers(d: EtiketData): { zet: EtiketRegel[]; wacht: string[] } {
    const volgt = etiketRegels(d).filter(({ product: p }) => p.gezet && gelijk(p.ingredienten, p.gezet.ingredienten) && gelijk(p.allergenen, p.gezet.allergenen));
    return {
        zet: volgt.filter((r) => r.uitkomst.compleet && r.stand !== 'klopt'),
        wacht: volgt.filter((r) => !r.uitkomst.compleet).map((r) => r.product.naam),
    };
}

/** Bestaat de tabel of functie nog niet? */
export const nogNietInDatabase = (code: string | undefined) => code === '42P01' || code === 'PGRST205' || code === 'PGRST202' || code === '42883';

const lijst = (x: unknown): string[] => (Array.isArray(x) ? x.map(String) : []);
const getal = (x: unknown): number | null => { const n = typeof x === 'string' && x.trim() === '' ? NaN : Number(x ?? NaN); return Number.isFinite(n) && n > 0 ? n : null; };

/** De regels uit components.ingredients: alleen namen en, als het er echt staat, het gewicht. Kopjes zonder hoeveelheid blijven ook staan: jij kiest. */
export function voorstelUitRecept(ingredients: unknown): { naam: string; gram: number | null }[] {
    if (!Array.isArray(ingredients)) return [];
    return ingredients.flatMap((r) => {
        if (typeof r === 'string') return r.trim() ? [{ naam: r.trim().slice(0, 200), gram: null }] : [];
        if (!r || typeof r !== 'object') return [];
        const o = r as Record<string, unknown>;
        const naam = String(o.naam ?? o.name ?? '').trim();
        if (!naam) return [];
        const eenheid = String(o.eenheid ?? o.unit ?? '').toLowerCase();
        const hoeveel = getal(o.hoeveelheid ?? o.qty);
        const gram = getal(o.gram) ?? (hoeveel == null ? null : eenheid === 'kg' ? hoeveel * 1000 : eenheid === 'g' || eenheid === 'gram' ? hoeveel : null);
        return [{ naam: naam.slice(0, 200), gram }];
    });
}

/** "1.000" en "1000" zijn duizend gram, "1,5" is anderhalf. Onleesbaar = null. */
export function leesGram(tekst: string): number | null {
    const t = tekst.trim();
    return /^(\d+|\d{1,3}(\.\d{3})+)(,\d+)?$/.test(t) ? getal(t.replace(/\./g, '').replace(',', '.')) : /^\d+\.\d{1,2}$/.test(t) ? getal(t) : null;
}

type Rij = Record<string, unknown>;

export async function laadEtiketten(supabase: SupabaseClient, orgId: string): Promise<EtiketData> {
    const [producten, slots, artikelen, bouwstenen, kaarten, regels, gezet] = await Promise.all([
        /* Bier en wijn komen van de brouwer en hebben hun eigen etiket. */
        alles<Rij>((a, b) => supabase.from('winkel_producten').select('id, naam, ingredienten, allergenen').eq('organization_id', orgId).eq('actief', true).not('type', 'in', '(bier,wijn,doos)').order('naam').order('id').range(a, b)),
        alles<Rij>((a, b) => supabase.from('winkel_artikel_slots').select('artikel_id, standaard_product_id').eq('organization_id', orgId).order('id').range(a, b)),
        alles<Rij>((a, b) => supabase.from('winkel_artikelen').select('id').eq('organization_id', orgId).eq('actief', true).eq('verkoop_per', 'kg').not('sticker_plu', 'is', null).order('id').range(a, b)),
        alles<Rij>((a, b) => supabase.from('components').select('id, name, type, ingredients').eq('organization_id', orgId).order('name').order('id').range(a, b)),
        alles<Rij>((a, b) => supabase.from('productkaarten').select('id, naam, etiketnaam, leverancier, artikelnummer, supplier_product_id, component_id, ingredienten, bevat, kan_bevatten, bron_soort, bron_url, bevestigd_at').eq('organization_id', orgId).order('naam').order('id').range(a, b)),
        alles<Rij>((a, b) => supabase.from('etiket_onderdelen').select('winkel_product_id, component_id, naam, gram, productkaart_id, onderdeel_component_id').eq('organization_id', orgId).order('volgorde').order('id').range(a, b)),
        alles<Rij>((a, b) => supabase.from('winkel_etiketten').select('winkel_product_id, ingredienten, allergenen').eq('organization_id', orgId).order('winkel_product_id').range(a, b)),
    ]);
    for (const r of [producten, slots, artikelen, bouwstenen]) if (r.error) throw new Error(`Etiketten laden: ${r.error.message}`);
    const nieuw = [kaarten, regels, gezet];
    for (const r of nieuw) if (r.error && !nogNietInDatabase(r.error.code)) throw new Error(`Etiketten laden: ${r.error.message}`);
    const klaar = nieuw.every((r) => !r.error);

    const perProduct = new Map<string, Onderdeel[]>();
    const perBouwsteen = new Map<number, Onderdeel[]>();
    for (const r of klaar ? regels.data : []) {
        const o: Onderdeel = {
            naam: String(r.naam), gram: getal(r.gram), kaart_id: (r.productkaart_id as string | null) ?? null,
            component_id: r.onderdeel_component_id == null ? null : Number(r.onderdeel_component_id),
        };
        if (r.winkel_product_id) perProduct.set(String(r.winkel_product_id), [...(perProduct.get(String(r.winkel_product_id)) ?? []), o]);
        else perBouwsteen.set(Number(r.component_id), [...(perBouwsteen.get(Number(r.component_id)) ?? []), o]);
    }
    /* Het artikel op gewicht van een product: één vak, en dat vak is dit product (zoals in zetStickergegevens). */
    const kilo = new Set(artikelen.data.map((a) => String(a.id)));
    const vakken = new Map<string, (string | null)[]>();
    for (const s of slots.data) vakken.set(String(s.artikel_id), [...(vakken.get(String(s.artikel_id)) ?? []), (s.standaard_product_id as string | null) ?? null]);
    const opGewicht = new Set([...vakken].filter(([a, l]) => kilo.has(a) && l.length === 1 && l[0]).map(([, l]) => l[0]!));
    const gezetVan = new Map((klaar ? gezet.data : []).map((g) => [String(g.winkel_product_id), { ingredienten: lijst(g.ingredienten), allergenen: lijst(g.allergenen) }]));

    return {
        klaar,
        producten: producten.data.map((p) => ({
            id: String(p.id), naam: String(p.naam), opGewicht: opGewicht.has(String(p.id)),
            ingredienten: lijst(p.ingredienten), allergenen: lijst(p.allergenen),
            onderdelen: perProduct.get(String(p.id)) ?? [], gezet: gezetVan.get(String(p.id)) ?? null,
        })),
        kaarten: (klaar ? kaarten.data : []).map((k) => ({
            id: String(k.id), naam: String(k.naam), etiketnaam: String(k.etiketnaam),
            leverancier: (k.leverancier as string | null) ?? null, artikelnummer: (k.artikelnummer as string | null) ?? null,
            supplier_product_id: k.supplier_product_id == null ? null : Number(k.supplier_product_id),
            component_id: k.component_id == null ? null : Number(k.component_id),
            ingredienten: (k.ingredienten as string | null) ?? null, bevat: lijst(k.bevat), kan_bevatten: lijst(k.kan_bevatten),
            bron_soort: (k.bron_soort as BronSoort | null) ?? null, bron_url: (k.bron_url as string | null) ?? null,
            bevestigd_at: (k.bevestigd_at as string | null) ?? null, bevestigd: k.bevestigd_at != null,
        })),
        bouwstenen: bouwstenen.data.map((b) => ({
            id: Number(b.id), naam: String(b.name), zelf: b.type === 'prepared',
            onderdelen: perBouwsteen.get(Number(b.id)) ?? [], voorstel: voorstelUitRecept(b.ingredients),
        })),
    };
}
