import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { MailFeiten } from './bericht';
import { maakOpslag, maakSlot } from './opslag';

/**
 * Een nep-database die doet wat de echte doet met eq, in, is en lt, alleen de gevraagde kolommen teruggeeft,
 * en update en upsert (met "bestaat al? dan niets doen") uitvoert. Onthoudt hoe lang elke in-lijst was.
 */
function nepSvc(tabellen: Record<string, Record<string, unknown>[]>) {
    const lijsten: { tabel: string; kolom: string; aantal: number; tekens: number }[] = [];
    const svc = {
        from(tabel: string) {
            const filters: ((r: Record<string, unknown>) => boolean)[] = [];
            let kolommen: string[] | null = null;
            let wijzig: Record<string, unknown> | null = null;
            let nieuw: { rij: Record<string, unknown>; sleutel: string; negeer: boolean } | null = null;
            const alle = () => (tabellen[tabel] ??= []);
            const voer = () => {
                let rijen: Record<string, unknown>[];
                if (nieuw) {
                    const { rij, sleutel, negeer } = nieuw;
                    const er = alle().find((r) => r[sleutel] === rij[sleutel]);
                    if (er && negeer) rijen = [];
                    else if (er) { Object.assign(er, rij); rijen = [er]; }
                    else { alle().push(rij); rijen = [rij]; }
                } else {
                    rijen = alle().filter((r) => filters.every((f) => f(r)));
                    if (wijzig) rijen.forEach((r) => Object.assign(r, wijzig));
                }
                return kolommen ? rijen.map((r) => Object.fromEntries(kolommen!.map((k) => [k, r[k]]))) : rijen;
            };
            const keten: Record<string, unknown> = new Proxy({}, {
                get(_doel, naam: string) {
                    if (naam === 'select') return (k?: string) => { kolommen = k && k !== '*' ? k.split(',').map((x) => x.trim()) : null; return keten; };
                    if (naam === 'update') return (v: Record<string, unknown>) => { wijzig = v; return keten; };
                    if (naam === 'upsert') return (rij: Record<string, unknown>, o: { onConflict: string; ignoreDuplicates?: boolean }) => { nieuw = { rij: { ...rij }, sleutel: o.onConflict, negeer: !!o.ignoreDuplicates }; return keten; };
                    if (naam === 'eq') return (k: string, v: unknown) => { filters.push((r) => r[k] === v); return keten; };
                    if (naam === 'is') return (k: string, v: unknown) => { filters.push((r) => (r[k] ?? null) === v); return keten; };
                    if (naam === 'lt') return (k: string, v: string) => { filters.push((r) => r[k] != null && String(r[k]) < v); return keten; };
                    if (naam === 'in') return (k: string, vs: unknown[]) => { lijsten.push({ tabel, kolom: k, aantal: vs.length, tekens: vs.join(',').length }); filters.push((r) => vs.includes(r[k])); return keten; };
                    if (naam === 'maybeSingle') return async () => ({ data: voer()[0] ?? null, error: null });
                    if (naam === 'then') return (klaar: (x: unknown) => unknown) => klaar({ data: voer(), error: null });
                    return () => keten;
                },
            });
            return keten;
        },
    };
    return { svc: svc as unknown as SupabaseClient, lijsten, tabellen };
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
    it('bestaand: geeft mee wanneer zijn eigen bericht wegging, zodat een later opgehaalde vraag als beantwoord telt', async () => {
        const { svc } = nepSvc({ mail_berichten: [
            { id: 'r1', user_id: 'u1', gmail_id: 's1', thread_id: 'T', message_id_header: null, status: 'afgehandeld', van_mij: true, ontvangen_at: '2026-12-07T09:00:00Z' },
        ] });
        const er = await maakOpslag(svc, 'u1', 'o1').bestaand({ gmailIds: [], threadIds: ['T'], messageIds: [] });
        expect(er).toEqual([{ id: 'r1', gmailId: 's1', threadId: 'T', messageId: null, status: 'afgehandeld', vanMij: true, ontvangen: Date.parse('2026-12-07T09:00:00Z') }]);
    });
});

describe('handelAfGmail', () => {
    it('honderden mails tegelijk (hij ruimde zijn inbox op in Gmail) gaan in stukken naar de database, en gaan allemaal dicht', async () => {
        const rijen = Array.from({ length: 300 }, (_, i) => ({ id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, user_id: 'u1', status: 'open' }));
        const { svc, lijsten, tabellen } = nepSvc({ mail_berichten: rijen });
        await maakOpslag(svc, 'u1', 'o1').handelAfGmail(rijen.map((r) => r.id));
        expect(tabellen.mail_berichten.every((r) => r.status === 'afgehandeld')).toBe(true);
        expect(Math.max(...lijsten.filter((l) => l.kolom === 'id').map((l) => l.tekens))).toBeLessThanOrEqual(3000);
    });
});

describe('maakSlot: één ophaalronde per gebruiker tegelijk', () => {
    const NU = new Date('2026-12-08T11:00:00.000Z');
    const stand = (bezig_tot: string | null) => ({ user_id: 'u1', organization_id: 'o1', history_id: '100', labels: {}, bezig_tot });

    it('niemand bezig: het slot is van ons, tot over twee minuten', async () => {
        const db = nepSvc({ mail_stand: [stand(null)] });
        expect(await maakSlot(db.svc, 'u1', 'o1', () => NU).claim(120_000)).toBe(true);
        expect(db.tabellen.mail_stand[0].bezig_tot).toBe('2026-12-08T11:02:00.000Z');
        expect(db.tabellen.mail_stand[0].history_id).toBe('100'); // de stand zelf blijft staan
    });
    it('een andere ronde is bezig: geen slot', async () => {
        const db = nepSvc({ mail_stand: [stand('2026-12-08T11:01:00.000Z')] });
        expect(await maakSlot(db.svc, 'u1', 'o1', () => NU).claim(120_000)).toBe(false);
        expect(db.tabellen.mail_stand[0].bezig_tot).toBe('2026-12-08T11:01:00.000Z');
    });
    it('een ronde die is afgebroken houdt het slot niet voor altijd: na de eindtijd is het weer vrij', async () => {
        const db = nepSvc({ mail_stand: [stand('2026-12-08T10:59:00.000Z')] });
        expect(await maakSlot(db.svc, 'u1', 'o1', () => NU).claim(120_000)).toBe(true);
    });
    it('de allereerste keer bestaat de rij nog niet: dan maken we hem, zonder stand', async () => {
        const db = nepSvc({ mail_stand: [] });
        expect(await maakSlot(db.svc, 'u1', 'o1', () => NU).claim(120_000)).toBe(true);
        expect(db.tabellen.mail_stand).toEqual([{ user_id: 'u1', organization_id: 'o1', bezig_tot: '2026-12-08T11:02:00.000Z' }]);
        expect(await maakOpslag(db.svc, 'u1', 'o1').stand()).toEqual({ historyId: null, labels: {} });
    });
    it('het slot van een ander is niet het onze', async () => {
        const db = nepSvc({ mail_stand: [{ ...stand(null), user_id: 'u2' }] });
        await maakSlot(db.svc, 'u1', 'o1', () => NU).claim(120_000);
        expect(db.tabellen.mail_stand.find((r) => r.user_id === 'u2')?.bezig_tot).toBeNull();
    });
    it('is ons slot verlopen en heeft een andere ronde het gepakt, dan laat teruggeven dat van de ander staan', async () => {
        const db = nepSvc({ mail_stand: [stand(null)] });
        const traag = maakSlot(db.svc, 'u1', 'o1', () => NU);
        await traag.claim(120_000);
        const ander = maakSlot(db.svc, 'u1', 'o1', () => new Date(NU.getTime() + 180_000));
        expect(await ander.claim(120_000)).toBe(true);
        await traag.geefVrij();
        expect(db.tabellen.mail_stand[0].bezig_tot).toBe('2026-12-08T11:05:00.000Z');
    });
    it('teruggeven maakt het slot vrij voor de volgende', async () => {
        const db = nepSvc({ mail_stand: [stand(null)] });
        const slot = maakSlot(db.svc, 'u1', 'o1', () => NU);
        await slot.claim(120_000);
        await slot.geefVrij();
        expect(db.tabellen.mail_stand[0].bezig_tot).toBeNull();
        expect(await maakSlot(db.svc, 'u1', 'o1', () => NU).claim(120_000)).toBe(true);
    });
});

describe('bewaarStand', () => {
    const rij = () => ({ user_id: 'u1', organization_id: 'o1', history_id: '100', labels: {}, laatst_opgehaald_at: '2026-12-07T06:00:00.000Z', bezig_tot: '2026-12-08T11:02:00.000Z' });

    it('een tussenstand verzet het tijdstip van de laatste volledige ronde niet, en laat het slot met rust', async () => {
        const db = nepSvc({ mail_stand: [rij()] });
        await maakOpslag(db.svc, 'u1', 'o1').bewaarStand({ historyId: '120', labels: { 'BBQ/Vragen': 'L1' }, eersteKeer: false, tussenstand: true, gelezenOp: new Date('2026-12-08T11:00:00.000Z') });
        expect(db.tabellen.mail_stand[0]).toEqual({ ...rij(), history_id: '120', labels: { 'BBQ/Vragen': 'L1' } });
    });
    it('een volledige ronde bewaart het tijdstip waarop hij Gmail las, niet het tijdstip waarop hij klaar was', async () => {
        /* Mail die tijdens de ronde binnenkomt zit niet in wat hij las. Voor het zoekvak moet die nog als nieuw tellen. */
        const db = nepSvc({ mail_stand: [rij()] });
        await maakOpslag(db.svc, 'u1', 'o1').bewaarStand({ historyId: '900', labels: {}, eersteKeer: false, gelezenOp: new Date('2026-12-08T11:00:00.000Z') });
        expect(db.tabellen.mail_stand[0].history_id).toBe('900');
        expect(db.tabellen.mail_stand[0].laatst_opgehaald_at).toBe('2026-12-08T11:00:00.000Z');
        expect(db.tabellen.mail_stand[0].bezig_tot).toBe('2026-12-08T11:02:00.000Z');
    });
});
