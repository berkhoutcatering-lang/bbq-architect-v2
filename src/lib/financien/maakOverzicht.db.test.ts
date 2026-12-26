/**
 * Het financieel overzicht tegen een echte database: van verzonnen bestelling tot bewaarde zin.
 *
 *   TESTDB_ENV=tools/testdb/.api/ba.env npx vitest run src/lib/financien/maakOverzicht.db.test.ts
 *
 * Zonder TESTDB_ENV, of met een adres dat niet op deze computer staat, slaat hij zichzelf over. De kolom
 * organizations.plan is op live met de hand gemaakt en zit in geen migratie. Eenmalig op de testdatabase:
 *   alter table organizations add column plan text not null default 'starter' check (plan in ('starter','professional','enterprise'));
 */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { laadCijfers, laadOmzetStand } from '@/lib/kantoor/cijfers/laden';
import { amsterdamDag, plusDagen } from '@/lib/today/vandaagBlokken';
import { maakOverzichten } from './maakOverzicht';
import { overzichtFeiten } from './overzicht';

const env = process.env.TESTDB_ENV
    ? Object.fromEntries(readFileSync(process.env.TESTDB_ENV, 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
    : {};
const url: string = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const lokaal = /^http:\/\/(127\.0\.0\.1|localhost):\d+/.test(url);

describe.skipIf(!lokaal)('financieel overzicht (testdatabase)', () => {
    const sb = lokaal ? createClient(url, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }) : (null as never);
    const nu = new Date(`${2100 + Math.floor(Math.random() * 50)}-06-17T06:00:00Z`);
    const gisteren = plusDagen(amsterdamDag(nu), -1);
    let org = '', plan = '';
    beforeAll(async () => {
        const { data, error } = await sb.from('organizations').select('id, plan').eq('slug', 'e2e-hop-en-bites').single();
        if (error) throw error;
        org = data!.id; plan = data!.plan;
    });

    it('telt de bestelling van gisteren en bewaart één zin per dag; een tweede ronde vraagt niets meer', async () => {
        const los = () => randomBytes(8).toString('hex');
        const { data: m, error: mFout } = await sb.from('winkel_momenten').insert({ organization_id: org, groep: `overzicht-${los()}`, datum: gisteren, van: null, actief: true }).select('id').single();
        if (mFout) throw mFout;
        const { error } = await sb.from('winkel_orders').insert({
            organization_id: org, nummer: `F-${los()}`, sleutel: los(), terug_url: '', token: los(), status: 'betaald', leverwijze: 'afhalen', moment_id: m!.id,
            contact_naam: 'Proefklant', contact_email: 'proef@example.com', subtotaal_cents: 4700, leverkosten_cents: 0, totaal_cents: 4700, btw_cents: { 9: 388 },
            betaalwijze: 'bij_afhalen', nu_te_betalen_cents: 0, rest_cents: 4700, reservering_tot: nu.toISOString(), bron: 'telefoon', rest_betaald_at: `${gisteren}T12:00:00Z`,
        });
        if (error) throw error;

        await sb.from('organizations').update({ plan: 'enterprise' }).eq('id', org);
        try {
            const gezien: string[][] = [];
            const ronde = (zin: string) => maakOverzichten(sb, {
                feiten: async (id) => {
                    const [omzet, c] = await Promise.all([laadOmzetStand(sb, id, nu), laadCijfers(sb, id, nu)]);
                    return { feiten: overzichtFeiten({ omzet, week: c.week!, btw: c.btw }), btw: c.btw, mist: c.mist };
                },
                magLezen: async () => null,
                schrijf: async (id, feiten) => { if (id === org) gezien.push([...feiten]); return zin; },
            }, nu);
            expect(await ronde('Er kwam gisteren iets binnen.')).toMatchObject({ mislukt: 0, fouten: [] });
            expect(await ronde('Gisteren liep het door.')).toMatchObject({ gemaakt: 0, mislukt: 0, fouten: [] });
            expect(gezien).toHaveLength(1);
            expect(gezien[0]).toContain('Gisteren: € 47,00 omzet.');
            const { data: rijen } = await sb.from('finance_copilot_daily_summary').select('summary_md, chips_json').eq('organization_id', org).eq('date', amsterdamDag(nu));
            expect(rijen).toHaveLength(1);
            expect(rijen![0].summary_md).toBe('Er kwam gisteren iets binnen.');
            expect((rijen![0].chips_json as { action: string }[]).map((k) => k.action)).toContain('kia_modal');
        } finally {
            await sb.from('organizations').update({ plan }).eq('id', org);
            await sb.from('finance_copilot_daily_summary').delete().eq('date', amsterdamDag(nu));
        }
    });
});
