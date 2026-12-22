/**
 * Server: de software-klussen van de fase-2-kamers draaien op jouw klik.
 * Leest alleen; schrijft niets weg behalve een werkbon op het opdrachtenbord.
 * Geen cron: die zet jij aan na 3 januari.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { laadAangifteBronnen } from '@/lib/btwAangifteBronnen';
import { computeBtwAangifte, currentQuarterPeriod } from '@/lib/financeAnalytics';
import { laadWinkelBestelRegels } from '@/lib/dal/winkelBestelling';
import { bestellingUitRegels, bestelkeurder, type ConceptBestelling } from './bestellen';
import { btwConcept, cijferkeurder, omzetPerDag, schrijfWeekZinnen, weekCijfers, type BtwConcept, type WeekCijfers } from './cijfers';
import { haccpTaken, type HaccpTaak } from './keuken';
import type { VraagKamer } from './claude';
import type { Oordeel } from '../hotel/reviewers';

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** ISO-weeknummer, bv. 2027-W06. */
export function isoWeek(d: Date): string {
    const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    const dag = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - dag);
    const jaarStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
    const week = Math.ceil(((t.getTime() - jaarStart.getTime()) / 86_400_000 + 1) / 7);
    return `${t.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** Maandag t/m zondag van de vorige week. */
export function vorigeWeek(nu: Date): { start: string; eind: string; week: string } {
    const dag = nu.getUTCDay() || 7;
    const maandag = new Date(Date.UTC(nu.getUTCFullYear(), nu.getUTCMonth(), nu.getUTCDate() - dag - 6));
    const zondag = new Date(maandag.getTime() + 6 * 86_400_000);
    return { start: iso(maandag), eind: iso(zondag), week: isoWeek(maandag) };
}

export async function draaiCijfers(svc: SupabaseClient, orgId: string, nu: Date, o: { vraag?: VraagKamer; aiKostenEur?: number } = {}): Promise<{ week: WeekCijfers; zinnen: string[]; btw: BtwConcept | null; oordeel: Oordeel; kostenCents: number; let_op: string[] }> {
    const let_op: string[] = [];
    const w = vorigeWeek(nu);
    const bronWeek = await laadAangifteBronnen(svc, orgId, w.start, w.eind);
    if (bronWeek.kassa_fout) let_op.push(`Kassa: ${bronWeek.kassa_fout}`);
    const dagen = omzetPerDag(bronWeek.kassa);
    const week = weekCijfers(w.week, dagen, { aiKostenEur: o.aiKostenEur ?? 0, tijdwinstMin: null });
    const { zinnen, kostenCents } = await schrijfWeekZinnen(week, o.vraag);

    let btw: BtwConcept | null = null;
    const k = currentQuarterPeriod(nu);
    const bronK = await laadAangifteBronnen(svc, orgId, k.start_date, k.end_date);
    if (bronK.fout) let_op.push(`Btw: ${bronK.fout}`);
    else btw = btwConcept(`${k.year}-K${k.quarter}`, computeBtwAangifte(bronK.facturen ?? [], bronK.bonnen, k, bronK.kassa));

    return { week, zinnen, btw, oordeel: cijferkeurder({ dagen, week, zinnen, btw: btw ?? undefined }), kostenCents, let_op };
}

export async function draaiBestellen(svc: SupabaseClient, orgId: string): Promise<{ bestellingen: (ConceptBestelling & { oordeel: Oordeel })[] }> {
    const regels = await laadWinkelBestelRegels(svc, orgId);
    const namen = new Map<number, string>();
    const { data } = await svc.from('leveranciers').select('id, naam').eq('organization_id', orgId);
    for (const l of (data ?? []) as { id: number; naam: string }[]) namen.set(l.id, l.naam);
    const perLev = new Map<string, typeof regels>();
    for (const r of regels) {
        const naam = r.leverancier_id !== null ? namen.get(r.leverancier_id) ?? `Leverancier ${r.leverancier_id}` : 'Zonder leverancier';
        perLev.set(naam, [...(perLev.get(naam) ?? []), r]);
    }
    const bestellingen = [...perLev.entries()].map(([leverancier, rs]) => {
        const b = bestellingUitRegels({ leverancier, regels: rs });
        return { ...b, oordeel: bestelkeurder({ bestelling: b }) };
    });
    return { bestellingen };
}

export function draaiKeuken(nu: Date): { haccp: HaccpTaak[]; let_op: string[] } {
    return {
        haccp: haccpTaken(iso(nu)),
        let_op: ['HACCP-taken zijn een voorstel: bevestig de lijst eerst.', 'Snijlijst en labels: koppeling met de bestellingen volgt.'],
    };
}
