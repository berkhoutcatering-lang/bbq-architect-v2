// Rekenwerk achter de vragen over facturen, prijzen, btw en het kantoor. Zuiver:
// het lezen zelf staat in kantoorLezen.ts.
import { isConcept, isOpenstaand, isVervallen } from '@/lib/factuurStatus';
import { currentQuarterPeriod, quarterPeriod, type BtwAangiftePeriod } from '@/lib/financeAnalytics';
import { formatEur } from '@/lib/format';
import { KAMERS } from '@/lib/kantoor/hotel/register';
import type { HotelStand, Status } from '@/lib/kantoor/hotel/stand';
import { calcLineTotals } from '@/lib/utils';
import { dagenTussen } from './tijd';

export const euroTekst = (bedrag: number) => formatEur(bedrag).replace(/\s/g, ' ');

/* ── Facturen aan klanten ──────────────────────────────────────────────── */

export interface KlantfactuurRij { nummer: string | null; status: string | null; client_naam: string | null; datum: string | null; vervaldatum: string | null; items: { qty?: number | null; prijs?: number | null; btw?: number | null }[] | null }

export function openKlantfacturen(rijen: readonly KlantfactuurRij[], vandaag: string) {
    const open = rijen.filter((f) => isOpenstaand(f)).map((f) => ({
        nummer: f.nummer ?? 'zonder nummer', klant: f.client_naam || 'onbekend', datum: f.datum, vervaldatum: f.vervaldatum,
        bedrag: calcLineTotals((f.items ?? []) as Parameters<typeof calcLineTotals>[0]).totaal,
        /* null = geen vervaldatum ingevuld; dan weten we niet of hij te laat is. */
        dagen_te_laat: !f.vervaldatum ? null : isVervallen(f, vandaag) ? dagenTussen(f.vervaldatum, vandaag) : 0,
    })).sort((a, b) => (b.dagen_te_laat ?? -1) - (a.dagen_te_laat ?? -1));
    return {
        open: open.map(({ bedrag, ...rest }) => ({ ...rest, bedrag_incl_btw: euroTekst(bedrag) })),
        totaal_open: euroTekst(open.reduce((s, f) => s + f.bedrag, 0)),
        concepten: rijen.filter((f) => isConcept(f)).length,
    };
}

/* ── Prijzen van leveranciers ──────────────────────────────────────────── */

export interface PrijsRij { supplier_product_id: number; naam: string; leverancier: string; regular_price_ex_vat: number | null; price_basis: string | null; captured_at: string }
export interface Prijswijziging { product: string; leverancier: string; was: string; nu: string; verschil: string; sinds: string }

const MAX_WIJZIGINGEN = 15;

/** Per product: de laatste prijs tegen de vorige andere prijs. Een andere verpakking of een prijs van nul is niet te vergelijken. */
export function prijsWijzigingen(rijen: readonly PrijsRij[]) {
    const per = new Map<number, PrijsRij[]>();
    for (const r of rijen) per.set(r.supplier_product_id, [...(per.get(r.supplier_product_id) ?? []), r]);
    const gevonden: (Prijswijziging & { pct: number })[] = [];
    let gelijk = 0;
    let niet = 0;
    for (const lijst of per.values()) {
        const tijdlijn = lijst.toSorted((a, b) => b.captured_at.localeCompare(a.captured_at));
        const nu = tijdlijn[0];
        const bruikbaar = tijdlijn.filter((r) => Number(r.regular_price_ex_vat) > 0 && r.price_basis === nu.price_basis);
        if (bruikbaar[0] !== nu || bruikbaar.length < 2) { niet++; continue; }
        const i = bruikbaar.findIndex((r) => Number(r.regular_price_ex_vat) !== Number(nu.regular_price_ex_vat));
        if (i < 0) { gelijk++; continue; }
        const was = Number(bruikbaar[i].regular_price_ex_vat);
        const pct = (Number(nu.regular_price_ex_vat) / was - 1) * 100;
        gevonden.push({
            product: nu.naam, leverancier: nu.leverancier, was: euroTekst(was), nu: euroTekst(Number(nu.regular_price_ex_vat)),
            verschil: `${pct > 0 ? '+' : '-'}${Math.abs(pct).toFixed(1).replace('.', ',')}%`, sinds: bruikbaar[i - 1].captured_at.slice(0, 10), pct,
        });
    }
    const zonderPct = ({ pct: _pct, ...w }: Prijswijziging & { pct: number }): Prijswijziging => w;
    const duurder = gevonden.filter((w) => w.pct > 0).sort((a, b) => b.pct - a.pct);
    const goedkoper = gevonden.filter((w) => w.pct < 0).sort((a, b) => a.pct - b.pct);
    return {
        duurder: duurder.slice(0, MAX_WIJZIGINGEN).map(zonderPct), aantal_duurder: duurder.length,
        goedkoper: goedkoper.slice(0, MAX_WIJZIGINGEN).map(zonderPct), aantal_goedkoper: goedkoper.length,
        gelijk, niet_te_vergelijken: niet,
        laatst_bijgewerkt: rijen.reduce<string | null>((m, r) => (!m || r.captured_at > m ? r.captured_at : m), null)?.slice(0, 10) ?? null,
    };
}

/* ── Btw ───────────────────────────────────────────────────────────────── */

export function kwartaalVoorVraag(v: { jaar?: number; kwartaal?: 1 | 2 | 3 | 4 }, nu: Date): BtwAangiftePeriod {
    if (!v.kwartaal) return currentQuarterPeriod(nu);
    return quarterPeriod(v.jaar ?? nu.getFullYear(), v.kwartaal, nu);
}

/* ── Het kantoor ───────────────────────────────────────────────────────── */

const STAND: Record<Status, string> = { vast: 'loopt vast', wacht_op_jou: 'wacht op Mathijs', bezig: 'bezig', proef: 'loopt mee op proef', klaar: 'klaar', vrij: 'niets te doen' };

export function bordVoorGesprek(stand: HotelStand) {
    return {
        wacht_op_mathijs: stand.taken.map((t) => ({ wat: t.titel, waarover: t.onder })),
        kamers: stand.kamers.filter((k) => k.open).map((k) => ({
            kamer: KAMERS.find((x) => x.slug === k.slug)?.naam ?? k.slug, stand: STAND[k.lampje], loopt: k.lopend, klaar: k.tel.klaar, vast: k.tel.vast,
        })),
        niet_te_lezen: stand.mist,
    };
}
