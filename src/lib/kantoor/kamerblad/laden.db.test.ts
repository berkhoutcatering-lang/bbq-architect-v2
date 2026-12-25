/**
 * De kamers tegen een echte database, met verzonnen klanten. Bewaakt vooral dat
 * elke tabel en kolom die we lezen ook echt bestaat.
 *
 *   TESTDB_ENV=tools/testdb/.api/ba.env npx vitest run src/lib/kantoor/kamerblad/laden.db.test.ts
 *
 * Zonder TESTDB_ENV, of met een adres dat niet op deze computer staat, slaat hij zichzelf over.
 */
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { BLADKAMERS } from './blokken';
import { laadBlad, laadKlant } from './laden';

vi.mock('server-only', () => ({}));

const env = process.env.TESTDB_ENV
    ? Object.fromEntries(readFileSync(process.env.TESTDB_ENV, 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
    : {};
const url: string = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const lokaal = /^http:\/\/(127\.0\.0\.1|localhost):\d+/.test(url);

describe.skipIf(!lokaal)('kamers (testdatabase)', () => {
    const sb = lokaal ? createClient(url, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }) : (null as never);
    const zet = async (tabel: string, rij: object) => {
        const { data, error } = await sb.from(tabel).insert(rij).select('id').single();
        if (error) throw new Error(`${tabel}: ${error.message}`);
        return data!.id as number;
    };
    let org = '';
    beforeAll(async () => {
        const { data, error } = await sb.from('organizations').select('id').eq('slug', 'e2e-hop-en-bites').single();
        if (error) throw error;
        org = data!.id;
    });

    it.each([...BLADKAMERS])('%s leest zonder fout', async (kamer) => {
        const blokken = await laadBlad(kamer, { sb, svc: sb, orgId: org, nu: new Date() });
        expect(blokken.length).toBeGreaterThan(0);
        for (const b of blokken) expect(b.rijen.length > 0 || !!b.leeg).toBe(true);
    });

    it('bierkenner en onderhoud weigeren zonder serversleutel', async () => {
        await expect(laadBlad('bierkenner', { sb, svc: null, orgId: org, nu: new Date() })).rejects.toThrow('serversleutel');
        await expect(laadBlad('onderhoud', { sb, svc: null, orgId: org, nu: new Date() })).rejects.toThrow('serversleutel');
    });

    it('klant: aanvraag, geschreven antwoord en wat er die dag al staat', async () => {
        /* Een dag ver weg die bij deze run hoort, zodat runs elkaar niet raken. */
        const dag = `${2040 + Math.floor(Math.random() * 50)}-0${1 + Math.floor(Math.random() * 9)}-1${Math.floor(Math.random() * 10)}`, merk = `${dag}-${Date.now()}`;
        const { data: u, error: fout } = await sb.auth.admin.listUsers().catch(() => ({ data: null, error: new Error('geen auth') }));
        const lead = await zet('leads', { organization_id: org, naam: `Proef ${merk}`, email: `a${merk}@voorbeeld.test`, event_datum: dag, gasten: 30, event_type: 'Barbecue', status: 'nieuw' });
        await zet('events', { organization_id: org, name: `Feest ${merk}`, date: dag, guests: 50 });
        const nu = new Date();
        const een = (await laadKlant(sb, org, nu));
        expect(een.mist).toEqual([]);
        const rij = een.aanvragen.find((a) => a.leadId === lead)!;
        expect(rij).toMatchObject({ stand: 'vragen', dagVol: true, ontbreekt: ['de plek'] });
        expect(rij.dag).toContain(`Feest ${merk} (50 personen)`);
        expect(een.leads.some((l) => l.id === lead)).toBe(true);

        const { data: lid } = await sb.from('organization_members').select('user_id').eq('organization_id', org).limit(1).maybeSingle();
        const gebruiker = (lid as { user_id?: string } | null)?.user_id ?? (fout ? undefined : u?.users[0]?.id);
        if (gebruiker) {
            const mail = await zet('mail_berichten', { organization_id: org, user_id: gebruiker, gmail_id: merk, thread_id: merk, van_email: `a${merk}@voorbeeld.test`, onderwerp: 'Barbecue', ontvangen_at: nu.toISOString(), map: 'aanvragen', lead_id: lead });
            await zet('mail_concepten', { mail_id: mail, user_id: gebruiker, onderwerp: 'Re', tekst: 'Hoi', status: 'klaar' });
            expect((await laadKlant(sb, org, nu)).aanvragen.find((a) => a.leadId === lead)).toMatchObject({ stand: 'antwoord', href: `/mailbox?mail=${mail}` });
        }
        const { error } = await sb.from('leads').update({ status: 'verloren' }).eq('id', lead);
        if (error) throw error;
        expect((await laadKlant(sb, org, nu)).aanvragen.some((a) => a.leadId === lead)).toBe(false);
    });
});
