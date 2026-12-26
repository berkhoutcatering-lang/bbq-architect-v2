/**
 * Weekrapport en btw tegen een echte database, met verzonnen bonnen.
 *
 *   TESTDB_ENV=tools/testdb/.api/ba.env npx vitest run src/lib/kantoor/cijfers/laden.db.test.ts
 *
 * Zonder TESTDB_ENV, of met een adres dat niet op deze computer staat, slaat hij zichzelf over.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { laadCijfers } from './laden';

const env = process.env.TESTDB_ENV
    ? Object.fromEntries(readFileSync(process.env.TESTDB_ENV, 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
    : {};
const url: string = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const lokaal = /^http:\/\/(127\.0\.0\.1|localhost):\d+/.test(url);

describe.skipIf(!lokaal)('cijfers (testdatabase)', () => {
    const sb = lokaal ? createClient(url, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }) : (null as never);
    /* Elke run een eigen jaar, ver weg, zodat runs elkaar niet raken. 4 januari van zo'n jaar valt altijd na het vierde kwartaal. */
    const jaar = 2040 + Math.floor(Math.random() * 7000);
    const nu = new Date(`${jaar + 1}-01-08T10:00:00Z`);
    let org = '';
    beforeAll(async () => {
        const { data, error } = await sb.from('organizations').select('id').eq('slug', 'e2e-hop-en-bites').single();
        if (error) throw error;
        org = data!.id;
    });

    it('leest alles zonder fout, telt een factuur en een bon mee, en ziet het vastzetten', async () => {
        const leeg = await laadCijfers(sb, org, nu);
        expect(leeg.mist).toEqual([]);
        expect(leeg.btw).toMatchObject({ naam: `vierde kwartaal ${jaar}`, fase: 'klaarzetten', verschuldigdCents: 0 });

        const { error: f } = await sb.from('facturen').insert({ organization_id: org, nummer: `C-${jaar}-${Date.now()}`, status: 'verzonden', client_naam: 'Proefklant', datum: leeg.week!.van < `${jaar + 1}` ? leeg.week!.van : `${jaar}-12-31`, items: [{ desc: 'Proef', qty: 1, prijs: 100, btw: 21 }] });
        if (f) throw f;
        const { error: b } = await sb.from('bonnen').insert({ organization_id: org, datum: `${jaar}-11-03`, winkel: 'Proefwinkel', totaal_bedrag: 109, netto_bedrag: 100, btw_laag_bedrag: 9, btw_hoog_bedrag: 0, voorbelasting_bevestigd: false });
        if (b) throw b;
        const na = await laadCijfers(sb, org, nu);
        expect(na.btw).toMatchObject({ verschuldigdCents: 2100, voorbelastingCents: 0, saldoCents: 2100 });
        expect(na.btw!.punten.map((p) => p.id)).toContain('bonnen');

        const { data: lid } = await sb.from('organization_members').select('user_id').eq('organization_id', org).limit(1).maybeSingle();
        const { error: v } = await sb.from('btw_aangiftes').insert({ organization_id: org, jaar, kwartaal: 4, periode_start: `${jaar}-10-01`, periode_eind: `${jaar}-12-31`, rubrieken: { rubriek_5a: 21, rubriek_5b: 9, saldo: 12, voorbelasting_onbevestigd_count: 0, gaten: [], gaten_bedrag: 0 }, saldo: 12, meta: {}, vastgezet_by: lid?.user_id ?? null });
        if (v) throw v;
        expect((await laadCijfers(sb, org, nu)).btw).toMatchObject({ fase: 'vastgezet', saldoCents: 1200, punten: [] });
    });

    it('leest de kassabon die op een factuur staat, en zegt het als die er niet is', async () => {
        const { error } = await sb.from('facturen').insert({ organization_id: org, nummer: `K-${jaar}-${Date.now()}`, status: 'concept', client_naam: 'Proefklant', datum: `${jaar + 1}-01-02`, items: [{ desc: 'Factuur bij kassabon T9-999999', qty: 1, prijs: 100, btw: 9 }] });
        if (error) throw error;
        const stand = await laadCijfers(sb, org, new Date(`${jaar + 1}-02-10T10:00:00Z`));
        expect(stand.mist).toEqual([]);
        expect(stand.btw!.punten.find((p) => p.id === 'kassabon')?.zin).toMatch(/kassabon T9-999999 bestaat niet/);
    });

    it('telt mee wat bij het ophalen is afgerekend, op de dag van afrekenen en niet als online', async () => {
        const voor = (await laadCijfers(sb, org, nu)).week!;
        const los = () => randomBytes(8).toString('hex');
        const { data: m, error: mFout } = await sb.from('winkel_momenten').insert({ organization_id: org, groep: `cijfers-${los()}`, datum: voor.van, van: null, actief: true }).select('id').single();
        if (mFout) throw mFout;
        const { error } = await sb.from('winkel_orders').insert({
            organization_id: org, nummer: `C-${los()}`, sleutel: los(), terug_url: '', token: los(), status: 'betaald', leverwijze: 'afhalen', moment_id: m!.id,
            contact_naam: 'Proefklant', contact_email: 'proef@example.com', subtotaal_cents: 4700, leverkosten_cents: 0, totaal_cents: 4700, btw_cents: { 9: 388 },
            betaalwijze: 'bij_afhalen', nu_te_betalen_cents: 0, rest_cents: 4700, reservering_tot: nu.toISOString(), bron: 'telefoon', rest_betaald_at: `${voor.van}T12:00:00Z`,
        });
        if (error) throw error;
        const na = (await laadCijfers(sb, org, nu)).week!;
        expect(na.cents - voor.cents).toBe(4700);
        expect(na.onlineCents).toBe(voor.onlineCents);
    });
});
