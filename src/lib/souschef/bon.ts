// Bonnetje via de souschef: dezelfde bonnenlezer en hetzelfde bonnenkistje als /bonnen.
// Hier alleen de vertaling: uitlezing → bewaren → kaartje en een zin in het gesprek.
import type Anthropic from '@anthropic-ai/sdk';
import { formatEur } from '@/lib/format';
import { BON_VOORVOEGSEL, type BonKaart } from './kaarten';
import { nuTekst } from './prompt';

export type { BonKaart };

/* Wat /api/bonnen/extract teruggeeft (alleen de velden die we gebruiken). */
type Json = Record<string, unknown> | null | undefined;
interface Preview { leverancier_naam: string | null; leverancier_id: number | null; datum: string | null; totaal_bedrag: number; netto_bedrag: number; btw_laag_bedrag: number; btw_hoog_bedrag: number }
export interface Uitlezing {
    bon_preview: Preview;
    items_with_suggestions: unknown[];
    leverancier_state?: string;
    image_hash: string; mime_type: string; source_type: string; ocr_engine?: string;
    confidence?: number; ai_cost_eur_cents?: number | null;
    reconciliation?: { status?: string };
    ai_passes?: unknown[];
}

export type Stap = { soort: 'lees'; extract: Uitlezing } | { soort: 'klaar'; kaart: BonKaart } | { soort: 'fout'; fout: string; /** Het papier is gelezen en het is geen bon (of niet te lezen): geen storing, nog eens lezen helpt niet. */ geenBon?: true };

const tekst = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const getal = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const NIET_GELEZEN = 'De bon kon niet gelezen worden. Probeer het opnieuw.';

/** Na het uitlezen: doorgaan, stond er al in, of eerlijk zeggen dat het niet lukte. */
export function naExtract(status: number, j: Json): Stap {
    if (status === 409 && j?.error === 'duplicate') {
        return { soort: 'klaar', kaart: { soort: 'bon', bonId: getal(j.duplicate_bon_id), winkel: tekst(j.duplicate_winkel), datum: tekst(j.duplicate_datum), totaal: getal(j.duplicate_totaal), staat: 'al_bewaard', nakijken: [] } };
    }
    if (status !== 200 || !j || j.ok !== true) {
        return { soort: 'fout', fout: tekst(j?.message) ?? NIET_GELEZEN, ...(j?.geen_bon === true ? { geenBon: true as const } : {}) };
    }
    const u = j as unknown as Uitlezing;
    if (!u.bon_preview?.totaal_bedrag && !u.items_with_suggestions?.length) {
        /* Viel een deel van de lezer weg, dan zegt "niets gevonden" niets over het papier. */
        if (j.geen_bon === false) return { soort: 'fout', fout: NIET_GELEZEN };
        return { soort: 'fout', fout: 'Ik zie geen bedrag op deze foto. Is het wel een bon? Probeer een scherpere foto.', geenBon: true };
    }
    return { soort: 'lees', extract: u };
}

/** Wat /api/bonnen/commit krijgt — gelijk aan persistEntry op /bonnen. Nooit een nieuwe leverancier aanmaken. */
export function commitBody(u: Uitlezing, bestand: { dataUrl: string; naam?: string }) {
    return {
        bon_preview: u.bon_preview,
        items: u.items_with_suggestions,
        image_hash: u.image_hash,
        mime_type: u.mime_type,
        source_type: u.source_type,
        ocr_engine: u.ocr_engine,
        confidence: u.confidence,
        ai_cost_eur_cents: u.ai_cost_eur_cents,
        file_data_url: bestand.dataUrl,
        file_name: bestand.naam,
        reconciliation_status: u.reconciliation?.status,
        ai_passes: u.ai_passes,
    };
}

function nakijken(u: Uitlezing): string[] {
    const uit: string[] = [];
    const r = u.reconciliation?.status;
    if (r === 'mismatch') uit.push('De regels tellen niet op tot het totaal.');
    if (r === 'no_total') uit.push('Geen totaalbedrag gevonden.');
    if (!u.bon_preview.datum) uit.push('Geen datum gevonden.');
    if (!u.bon_preview.leverancier_id) uit.push('Leverancier nog niet gekoppeld.');
    return uit;
}

/** Na het bewaren: kaartje, of een fout zonder te doen alsof. */
export function naCommit(u: Uitlezing, status: number, j: Json): Exclude<Stap, { soort: 'lees' }> {
    const p = u.bon_preview;
    const basis = { soort: 'bon' as const, winkel: p.leverancier_naam, datum: p.datum, totaal: p.totaal_bedrag };
    if (status === 409 && getal(j?.bon_id) !== null) return { soort: 'klaar', kaart: { ...basis, bonId: getal(j?.bon_id), staat: 'al_bewaard', nakijken: [] } };
    if (status === 200 && j?.ok === true && getal(j.bon_id) !== null) return { soort: 'klaar', kaart: { ...basis, bonId: getal(j.bon_id), staat: 'bewaard', nakijken: nakijken(u) } };
    return { soort: 'fout', fout: 'De bon is gelezen maar kon niet bewaard worden. Probeer het opnieuw.' };
}

function dagMaand(datum: string): string | null {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(datum);
    if (!m) return null;
    return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', timeZone: 'UTC' });
}

/* formatEur zet een harde spatie na het €-teken: dan breekt de regel niet tussen € en het bedrag. */
const euro = (n: number) => formatEur(n);

/** Eén zin voor in het gesprek. Wat de bon niet zegt, laat hij weg. */
export function bonZin(k: BonKaart): string {
    const wat = [k.winkel, k.datum && dagMaand(k.datum) ? `van ${dagMaand(k.datum)}` : null].filter(Boolean).join(' ');
    const bedrag = k.totaal !== null ? euro(k.totaal) : null;
    if (k.staat === 'al_bewaard') return `Deze bon stond al in het bonnenkistje${[wat, bedrag].filter(Boolean).length ? `: ${[wat, bedrag].filter(Boolean).join(', ')}` : ''}.`;
    const kern = wat ? `Bon van ${wat}${bedrag ? `, ${bedrag},` : ''}` : `Bon${bedrag ? ` van ${bedrag}` : ''}`;
    return `${kern} staat in het bonnenkistje.${k.nakijken.length ? ' Kijk hem daar even na.' : ''}`;
}

/**
 * Het bonnetje in het gesprek van vandaag: jouw foto (zonder beeld) en mijn antwoord.
 * stil: de foto stond al in het gesprek (de souschef herkende de bon zelf), dus zonder de regel "Bonnetje".
 */
export function bonBerichten(k: BonKaart, nu: Date, o: { stil?: boolean } = {}): [Anthropic.MessageParam, Anthropic.MessageParam] {
    return [
        { role: 'user', content: [
            { type: 'text', text: nuTekst(nu) },
            ...(o.stil ? [] : [{ type: 'text' as const, text: 'Bonnetje' }]),
            { type: 'text', text: `${BON_VOORVOEGSEL}${JSON.stringify(k)}` },
        ] },
        { role: 'assistant', content: [{ type: 'text', text: bonZin(k) }] },
    ];
}
