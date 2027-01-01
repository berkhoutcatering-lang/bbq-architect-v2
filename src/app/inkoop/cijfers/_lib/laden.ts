import type { SupabaseClient } from '@supabase/supabase-js';
import { alles } from '@/lib/alles';
import { naamUitMail, trekGelijk } from '@/lib/inkoop/leveranciers';
import type { Bon, BonRegel, InkoopProduct, Koppeling } from '@/lib/inkoop/bonregels';

const getal = (v: unknown): number | null => { const n = v === null || v === undefined || v === '' ? NaN : Number(v); return Number.isFinite(n) ? n : null; };
const lijst = (v: unknown): unknown[] => { if (typeof v === 'string') { try { return lijst(JSON.parse(v)); } catch { return []; } } return Array.isArray(v) ? v : []; };

/** Staat er van geen van beide iets, dan is de btw onbekend en niet nul. */
const som = (a: number | null, b: number | null) => (a === null && b === null ? null : (a ?? 0) + (b ?? 0));

function regelsUit(v: unknown): BonRegel[] {
    return lijst(v).flatMap((r) => {
        if (!r || typeof r !== 'object') return [];
        const x = r as Record<string, unknown>;
        return typeof x.naam === 'string' && x.naam.trim() ? [{ naam: x.naam, unit: typeof x.unit === 'string' ? x.unit : null, prijs: getal(x.prijs), aantal: getal(x.aantal), totaal: getal(x.totaal), btw_pct: getal(x.btw_pct) }] : [];
    });
}

export const PRODUCT = 'id, naam, type, eenheid, prijs_per, winkelprijs_incl_cents, inkoop_excl_cents, btw_pct, leverancier_id';
export const naarProductrij = (p: Record<string, unknown>): InkoopProduct => ({ ...(p as unknown as InkoopProduct), prijs_per: Number(p.prijs_per) || 1, btw_pct: getal(p.btw_pct) });

/** De tabel met onthouden keuzes bestaat pas na de databaseaanpassing. */
export const tabelMist = (code: string | undefined) => code === '42P01' || code === 'PGRST205';

/** Bonnen, producten en onthouden keuzes. Lukt één ervan niet, dan is `fout` waar en toont het scherm geen cijfers. */
export async function laadInkoop(sb: SupabaseClient, org: string) {
    const [bonnen, producten, leveranciers, keuzes, bedrijf, instellingen] = await Promise.all([
        alles<Record<string, unknown>>((a, b) => sb.from('bonnen').select('id, winkel, leverancier_id, datum, netto_bedrag, btw_laag_bedrag, btw_hoog_bedrag, totaal_bedrag, bon_items').eq('organization_id', org).order('id').range(a, b)),
        alles<Record<string, unknown>>((a, b) => sb.from('winkel_producten').select(PRODUCT).eq('organization_id', org).eq('actief', true).order('id').range(a, b)),
        alles<{ id: number; naam: string }>((a, b) => sb.from('leveranciers').select('id, naam').eq('organization_id', org).order('id').range(a, b)),
        alles<Koppeling>((a, b) => sb.from('winkel_inkoop_koppelingen').select('leverancier_sleutel, regel_sleutel, winkel_product_id').eq('organization_id', org).order('id').range(a, b)),
        sb.from('organizations').select('name').eq('id', org).maybeSingle(),
        sb.from('settings').select('bedrijfsnaam, email').eq('organization_id', org).maybeSingle(),
    ]);
    const onthouden = !tabelMist(keuzes.error?.code);
    const gelijk = trekGelijk(bonnen.data.map((b): Bon => ({
        id: Number(b.id), winkel: (b.winkel as string | null)?.trim() || null, leverancier_id: getal(b.leverancier_id), datum: typeof b.datum === 'string' ? b.datum.slice(0, 10) : null,
        netto: getal(b.netto_bedrag), btw: som(getal(b.btw_laag_bedrag), getal(b.btw_hoog_bedrag)), totaal: getal(b.totaal_bedrag), regels: regelsUit(b.bon_items),
    })), new Map(leveranciers.data.map((l) => [l.id, l.naam])), [bedrijf.data?.name, instellingen.data?.bedrijfsnaam, naamUitMail(instellingen.data?.email)]);
    return {
        fout: Boolean(bonnen.error || producten.error || leveranciers.error || bedrijf.error || instellingen.error || (keuzes.error && onthouden)),
        onthouden,
        bonnen: gelijk.bonnen,
        eigenNaam: gelijk.eigenNaam,
        producten: producten.data.map(naarProductrij).map((p) => ({ ...p, leverancier_id: gelijk.nummer(p.leverancier_id) })),
        leveranciers: gelijk.leveranciers,
        koppelingen: keuzes.data,
    };
}
