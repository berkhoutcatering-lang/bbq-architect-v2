/**
 * Uitpaklijst (software): van het factuurplan naar de regels van het
 * ontvangst-concept. Per product wat er moet zijn, met een leeg barcodevak.
 *
 * Hier komt de voorraad niet aan: aantal blijft leeg, ontvangen_aantal ook.
 * Alleen de aftik bij het uitpakken vult die.
 */

import type { FactuurRegel, PlanRegel } from '../drankketen';
import { getal, isVerpakking, STUKS, sleutel } from '../drankketen';
import { leesCode } from './artikelmatcher';
import { rekenPrijzen, type PrijsUit } from './prijsrekenaar';

/** Wat de Elings-ophaler vond: titel en foto, nooit de barcode. */
export interface Opgehaald { titel: string; fotoUrl: string | null; artikelnr: string | null }

export interface ConceptRegel {
    volgorde: number;
    bron_naam: string;
    bron_aantal: number | null;
    bron_eenheid: string | null;
    bron_prijs_cents: number | null;
    btw_pct: number | null;
    omrekening: number | null;
    gefactureerd_aantal: number | null;
    winkel_product_id: string | null;
    plek: 'winkel' | null;
    leverancier_code: string | null;
    overslaan: boolean;
    ean: null;
    concept: Record<string, unknown>;
}

/**
 * Statiegeld per stuk uit de factuur: een regel "Kessemus statiegeld blik" hoort bij Kessemus.
 * De prijs komt uit de factuurregel zelf (items[i], zelfde volgorde als het plan).
 */
export function statiegeldPerBier(plan: PlanRegel[], items: FactuurRegel[]): Map<string, number> {
    const uit = new Map<string, number>();
    const bieren = plan.filter((r) => r.regel.soort === 'drank');
    plan.forEach((s, i) => {
        if (s.regel.soort !== 'statiegeld') return;
        const prijs = Number(String(items[i]?.prijs ?? '').replace(',', '.'));
        if (!Number.isFinite(prijs) || prijs <= 0 || prijs > 1) return;
        const sk = sleutel(s.regel.origineel.replace(/statiegeld.*$/i, ''));
        if (!sk) return;
        const bier = bieren.filter((b) => sleutel(b.regel.naam) === sk);
        if (bier.length === 1) uit.set(bier[0].regel.origineel, Math.round(prijs * 100));
    });
    return uit;
}

export function maakUitpaklijst(
    plan: PlanRegel[],
    opgehaald: Map<string, Opgehaald> = new Map(),
    items: FactuurRegel[] = [],
): { regels: ConceptRegel[]; prijzen: PrijsUit[]; mix: number; let_op: string[] } {
    const statiegeld = statiegeldPerBier(plan, items);
    const drank = plan.filter((r) => r.actie !== 'overslaan' && !r.wijn && r.regel.stukprijsExclCents !== null && r.regel.btwPct !== null);
    const rekening = rekenPrijzen(drank.map((r) => ({
        sleutel: r.regel.origineel,
        stukprijsExclCents: r.regel.stukprijsExclCents!,
        btwPct: r.regel.btwPct!,
        aantalStuks: r.regel.aantalStuks ?? 0,
        inhoudCl: r.regel.inhoudCl,
    })));
    const prijsVan = new Map(rekening.prijzen.map((p) => [p.sleutel, p]));

    const regels: ConceptRegel[] = [];
    plan.forEach((r, i) => {
        if (r.actie === 'overslaan') return; // statiegeld, fust, correcties: niet uitpakken
        const g = r.regel;
        const o = opgehaald.get(g.origineel) ?? null;
        const prijs = prijsVan.get(g.origineel) ?? null;
        const code = o?.artikelnr ?? leesCode(g.origineel);
        const nieuw = r.actie === 'nieuw';
        const let_op = [...r.let_op, ...(prijs?.let_op ?? [])];
        if (nieuw && !statiegeld.has(g.origineel)) let_op.push('statiegeld niet op de factuur gevonden');
        if (nieuw && !o) let_op.push('niet gevonden bij de leverancier: titel en foto ontbreken');
        /* Een onbekende doos: bewaar wat er op papier staat ("2 doos"), zodat een ontbrekende doos opvalt. De omrekening en de
           prijs blijven leeg: met de doosprijs erbij zou het boeken die als stukprijs opslaan. */
        const onbekend = g.stuksPerDoos === null, eenheid = String(items[i]?.unit ?? '').trim();
        const verpakt = !eenheid || isVerpakking(eenheid) || isVerpakking(g.origineel);
        regels.push({
            volgorde: i,
            bron_naam: g.origineel,
            bron_aantal: onbekend ? getal(items[i]?.aantal) : g.aantalStuks,
            bron_eenheid: !onbekend ? 'stuk' : verpakt ? 'doos' : STUKS.test(eenheid) ? null : eenheid,
            bron_prijs_cents: g.stukprijsExclCents,
            btw_pct: g.btwPct === 0 || g.btwPct === 9 || g.btwPct === 21 ? g.btwPct : null,
            omrekening: onbekend ? null : 1,
            gefactureerd_aantal: g.aantalStuks,
            winkel_product_id: r.productId,
            plek: r.productId ? 'winkel' : null,
            leverancier_code: code,
            overslaan: false,
            ean: null,
            concept: {
                nieuw,
                naam: o?.titel ?? g.naam,
                type: r.wijn ? 'wijn' : 'bier',
                foto_url: o?.fotoUrl ?? null,
                stijl: g.stijl,
                inhoud_cl: g.inhoudCl,
                verpakking: g.verpakking,
                alcohol_pct: g.alcoholPct,
                statiegeld_cents: statiegeld.get(g.origineel) ?? null,
                prijs_voorstel_cents: prijs?.prijsInclCents ?? null,
                marge: prijs ? Math.round(prijs.marge * 1000) / 1000 : null,
                let_op,
                reden: r.reden,
            },
        });
    });
    return { regels, prijzen: rekening.prijzen, mix: rekening.mix, let_op: rekening.let_op };
}
