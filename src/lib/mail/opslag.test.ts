import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { MailFeiten } from './bericht';
import { maakOpslag } from './opslag';

/** Een nep-database die eq en in echt toepast en onthoudt hoe lang elke in-lijst was. */
function nepSvc(tabellen: Record<string, Record<string, unknown>[]>) {
    const lijsten: { tabel: string; kolom: string; aantal: number; tekens: number }[] = [];
    const svc = {
        from(tabel: string) {
            const filters: ((r: Record<string, unknown>) => boolean)[] = [];
            const rijen = () => (tabellen[tabel] ?? []).filter((r) => filters.every((f) => f(r)));
            const keten: Record<string, unknown> = new Proxy({}, {
                get(_doel, naam: string) {
                    if (naam === 'eq') return (k: string, v: unknown) => { filters.push((r) => r[k] === v); return keten; };
                    if (naam === 'in') return (k: string, vs: unknown[]) => { lijsten.push({ tabel, kolom: k, aantal: vs.length, tekens: vs.join(',').length }); filters.push((r) => vs.includes(r[k])); return keten; };
                    if (naam === 'maybeSingle') return async () => ({ data: rijen()[0] ?? null, error: null });
                    if (naam === 'then') return (klaar: (x: unknown) => unknown) => klaar({ data: rijen(), error: null });
                    return () => keten;
                },
            });
            return keten;
        },
    };
    return { svc: svc as unknown as SupabaseClient, lijsten };
}

const feit = (i: number): MailFeiten => ({
    gmailId: `g${i}`, threadId: `t${i}`, messageId: `<${'x'.repeat(80)}-${i}@mail.voorbeeld.example>`, references: null, vanNaam: null,
    vanEmail: `klant${i}@een-lang-domein-voorbeeld.example`, afzenderEmail: `klant${i}@een-lang-domein-voorbeeld.example`, aan: '', onderwerp: 'Vraag',
    ontvangen: new Date('2026-12-07T09:00:00Z'), stukje: '', labels: ['INBOX'], lijstUitschrijven: false, bijlagen: [], heeftPdf: false,
});

describe('maakOpslag: lange lijsten gaan in stukken naar de database', () => {
    it('context: 130 afzenders in één ronde, en de laatste klant wordt nog gevonden', async () => {
        const feiten = Array.from({ length: 130 }, (_, i) => feit(i));
        const { svc, lijsten } = nepSvc({ klanten: [{ id: 77, organization_id: 'o1', email: feiten[129].vanEmail }] });
        const ctx = await maakOpslag(svc, 'u1', 'o1').context(feiten);
        expect(ctx.get('g129')?.koppels.klantId).toBe(77);
        expect(ctx.get('g0')?.koppels.klantId).toBeNull();
        expect(Math.max(...lijsten.map((l) => l.tekens))).toBeLessThanOrEqual(3000);
    });
    it('bestaand: 130 lange Message-ID’s, en het laatste bericht wordt nog herkend', async () => {
        const feiten = Array.from({ length: 130 }, (_, i) => feit(i));
        const { svc, lijsten } = nepSvc({ mail_berichten: [{ id: 'r129', user_id: 'u1', gmail_id: 'anders', thread_id: 't', message_id_header: feiten[129].messageId, status: 'open', van_mij: false }] });
        const er = await maakOpslag(svc, 'u1', 'o1').bestaand({ gmailIds: feiten.map((f) => f.gmailId), threadIds: [], messageIds: feiten.map((f) => f.messageId!) });
        expect(er.map((b) => b.id)).toEqual(['r129']);
        expect(Math.max(...lijsten.map((l) => l.tekens))).toBeLessThanOrEqual(3000);
    });
});
