/**
 * Een bestelling uit de mail en de herkomst WhatsApp, tegen een echte database met verzonnen gegevens.
 * Draait alleen met de lokale testdatabase (tools/testdb, seed en mensen.sql), net als ophaaltijd.db.test.ts; anders slaat hij zichzelf over.
 */
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { bewaarMailBestelling, naarBestelVoorstel, voorstelIdVan } from './bestelling';

const env = process.env.TESTDB_ENV
    ? Object.fromEntries(readFileSync(process.env.TESTDB_ENV, 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
    : {};
const url: string = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const lokaal = /^http:\/\/(127\.0\.0\.1|localhost):\d+/.test(url);

describe.skipIf(!lokaal)('bestelling uit de mail (testdatabase)', () => {
    const sb = lokaal ? createClient(url, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }) : (null as never);
    let org: string, user: string;
    beforeAll(async () => {
        org = (await sb.from('organizations').select('id').eq('slug', 'e2e-hop-en-bites').single()).data!.id;
        user = (await sb.from('organization_members').select('user_id').eq('organization_id', org).limit(1).single()).data!.user_id;
    });

    it('klaarzetten, terugvinden met de vraag van het scherm, bijwerken en niet terugkomen na wegzetten', async () => {
        const threadId = `proef-${randomUUID()}`, id = voorstelIdVan(org, threadId);
        const o = (naam: string, ontvangen: number) => ({
            orgId: org, userId: user, threadId, mail: { id: randomUUID(), van: 'Test Klant', onderwerp: 'Bestelling', ontvangen },
            voorstel: naarBestelVoorstel({ naam, telefoon: '', ophaaldag: null, tijd: null, opmerking: '', vegetarisch: 0, glutenvrij: 0, allergenen: [], onzeker: [], regels: [{ naam: 'charcuterie', aantal: 8, gram: null, toelichting: '' }] }, { vanNaam: null, vanEmail: 'test@voorbeeld.nl' })!,
        });
        const open = async () => (await sb.from('souschef_voorstellen').select('id, velden').eq('organization_id', org).eq('soort', 'bestelling').in('status', ['open', 'mislukt']).not('velden->mail', 'is', null).eq('id', id)).data ?? [];
        expect(await bewaarMailBestelling(sb, o('Eerste', 1))).toBe('nieuw');
        expect(await bewaarMailBestelling(sb, o('Tweede', 2))).toBe('bijgewerkt');
        expect(await open()).toMatchObject([{ id, velden: { naam: 'Tweede' } }]);
        await sb.from('souschef_voorstellen').update({ status: 'uitgevoerd', resultaat: { weggezet: true } }).eq('id', id);
        expect(await bewaarMailBestelling(sb, o('Derde', 3))).toBe('weggezet');
        expect(await open()).toEqual([]);
        await sb.from('souschef_voorstellen').delete().eq('id', id);
    });

    it('een kaartje van de souschef zelf komt niet tussen de mailbestellingen', async () => {
        const id = randomUUID();
        const { error } = await sb.from('souschef_voorstellen').insert({ id, organization_id: org, user_id: user, soort: 'bestelling', velden: { naam: 'Zonder mail' } });
        expect(error).toBeNull();
        expect((await sb.from('souschef_voorstellen').select('id').eq('id', id).not('velden->mail', 'is', null)).data).toEqual([]);
        await sb.from('souschef_voorstellen').delete().eq('id', id);
    });

    it('winkel_orders kent whatsapp; iets anders blijft geweigerd met de code waar invoeren.ts op let', async () => {
        const { data: order } = await sb.from('winkel_orders').select('id, bron').limit(1).maybeSingle();
        if (!order) return expect.fail('geen order in de testdatabase');
        expect((await sb.from('winkel_orders').update({ bron: 'whatsapp' }).eq('id', order.id)).error).toBeNull();
        expect((await sb.from('winkel_orders').update({ bron: 'postduif' }).eq('id', order.id)).error?.code).toBe('23514');
        await sb.from('winkel_orders').update({ bron: order.bron }).eq('id', order.id);
    });
});
