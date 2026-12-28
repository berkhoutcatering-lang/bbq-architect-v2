/** Wie mag tellen zetten, en uitnodigen als teller. Alle gegevens verzonnen. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nepSupabase } from '@/lib/kantoor/nepSupabase.test-helper';

const ORG = '00000000-0000-4000-8000-0000000000a1', MENS = '00000000-0000-4000-8000-0000000000f4';
let ik: { id: string; email: string } | null;
let sb: ReturnType<typeof nepSupabase>;
let leesfout: { code: string; message: string } | null, rpcfout: { code: string; message: string } | null;
let rpcs: { wie: string; naam: string; args: unknown }[];
const rpc = (wie: string) => async (naam: string, args: unknown) => { rpcs.push({ wie, naam, args }); return { data: null, error: rpcfout }; };
const from = (t: string) => (sb.client as unknown as { from: (t: string) => Record<string, unknown> }).from(t);
/* Een leesfout op kantoor_rechten, zoals zonder de migratie. */
const kapot = () => { const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: leesfout }).then(ok) }; for (const f of ['select', 'eq', 'order']) q[f] = () => q; return q; };
vi.mock('@/lib/supabase-server', () => ({
    createServerSupabase: async () => ({ auth: { getUser: async () => ({ data: { user: ik } }) }, from, rpc: rpc('eigen') }),
    createServiceSupabase: () => ({ from: (t: string) => (t === 'kantoor_rechten' && leesfout ? kapot() : from(t)), rpc: rpc('server') }),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
let zoek = '';
vi.mock('next/navigation', () => ({ usePathname: () => '/gebruikers', useRouter: () => ({}), useSearchParams: () => new URLSearchParams(zoek) }));
vi.mock('@/lib/supabase', () => ({ supabase: null }));

import { leesTelrechten, zetTelrecht } from './actions';
import Scherm, { TellerUitleg, type Props } from './Scherm';
import Uitnodiging from '../invite/Uitnodiging';
import LoginPage from '../login/page';
import { telplekVoor } from '../onboarding/telplek';
import { POST as neemAan } from '../api/org/accept-invite/route';
import { POST as nodigUit } from '../api/org/invite/route';

const vraag = (body: unknown) => new NextRequest('http://localhost/api', { method: 'POST', body: JSON.stringify(body) });
beforeEach(() => {
    ik = { id: 'baas', email: 'eva@proef.test' }; leesfout = null; rpcfout = null; rpcs = [];
    sb = nepSupabase({
        organization_members: [
            { id: 1, organization_id: ORG, user_id: 'baas', role: 'Admin', status: 'active' }, { id: 2, organization_id: ORG, user_id: 'mede', role: 'Medewerker', status: 'active' },
            { id: 3, organization_id: ORG, user_id: 'oud', role: 'Medewerker', status: 'inactive' }],
        kantoor_rechten: [{ organization_id: ORG, user_id: 'mede', recht: 'tellen', actief: true, alleen: false, gezet_at: '1' }, { organization_id: ORG, user_id: MENS, recht: 'tellen', actief: false, alleen: true, gezet_at: '2' },
            { organization_id: 'ander', user_id: 'x', recht: 'tellen', actief: true, alleen: true, gezet_at: '3' }],
        profiles: [{ user_id: MENS, naam: 'Tess Teller', email: 'tess@proef.test' }, { user_id: 'mede', naam: 'Mees', email: 'mees@proef.test' }, { user_id: 'oud', naam: 'Olaf', email: 'olaf@proef.test' }],
        invitations: [{ id: 'i1', token: 'tok', email: 'Tess@Proef.test ', role: 'Teller', organization_id: ORG, invited_by: 'baas', accepted_at: null, expires_at: '2099-01-01', created_at: '2027-01-04T08:00:00.123456+00:00' },
            { id: 'i3', token: 'tok-nog-een', email: 'tess@proef.test', role: 'Teller', organization_id: ORG, invited_by: 'baas', accepted_at: null, expires_at: '2099-01-01' },
            { id: 'i4', token: 'tok-elders', email: 'tess@proef.test', role: 'Teller', organization_id: 'ander', invited_by: 'x', accepted_at: null, expires_at: '2099-01-01' },
            { id: 'i5', token: 'tok-mees', email: 'mees@proef.test', role: 'Teller', organization_id: ORG, invited_by: 'baas', accepted_at: null, expires_at: '2099-01-01' },
            { id: 'i2', token: 'tok-lid', email: 'tess@proef.test', role: 'Medewerker', organization_id: ORG, invited_by: 'baas', accepted_at: null, expires_at: '2099-01-01' }],
    });
});

describe('Wie mag tellen', () => {
    it('de eigenaar ziet zijn tellers en de leden met het recht, van zijn eigen bedrijf', async () => {
        expect(await leesTelrechten({ orgId: ORG })).toEqual({ data: { aan: true, tellers: [{ userId: MENS, naam: 'Tess Teller', email: 'tess@proef.test', actief: false }], leden: ['mede'] } });
    });
    it.each([['mede'], ['oud'], ['vreemd']])('%s ziet en verandert niets', async (wie) => {
        ik = { id: wie, email: 'x@proef.test' };
        expect(await leesTelrechten({ orgId: ORG })).toEqual({ error: 'Alleen de eigenaar ziet wie er mag tellen.' });
        expect(await zetTelrecht({ orgId: ORG, userId: MENS, actief: true })).toEqual({ error: 'Alleen de eigenaar bepaalt wie er mag tellen.' });
        expect(rpcs).toEqual([]);
    });
    it.each([['42P01'], ['42703'], ['PGRST204'], ['PGRST205']])('zonder de migratie (%s) valt alleen dit deel weg', async (code) => {
        leesfout = { code, message: 'bestaat niet' };
        expect(await leesTelrechten({ orgId: ORG })).toEqual({ data: { aan: false } });
    });
    it('even niet te lezen is iets anders dan niemand', async () => {
        leesfout = { code: '57014', message: 'timeout' };
        expect(await leesTelrechten({ orgId: ORG })).toEqual({ error: 'Wie er mag tellen is nu niet te lezen. Ververs de pagina.' });
    });
    it('aan en uit gaat met de eigen inlog, dus de database controleert mee', async () => {
        expect(await zetTelrecht({ orgId: ORG, userId: MENS, actief: true })).toEqual({ data: { actief: true } });
        expect(rpcs).toEqual([{ wie: 'eigen', naam: 'kantoor_recht_zet', args: { p_org: ORG, p_user: MENS, p_recht: 'tellen', p_actief: true } }]);
        rpcfout = { code: 'P0002', message: 'intern' };
        expect(await zetTelrecht({ orgId: ORG, userId: MENS, actief: true })).toEqual({ error: 'Deze persoon hoort hier niet meer bij. Ververs de pagina.' });
    });
});

describe('Uitnodigen', () => {
    const nodig = async (o: object) => { const r = await nodigUit(vraag({ email: 'Nieuw@Proef.test', role: 'Teller', organizationId: ORG, ...o })); return [r.status, await r.json()] as const; };
    it('een teller uitnodigen', async () => {
        expect(await nodig({})).toEqual([200, { invitation: expect.objectContaining({ email: 'nieuw@proef.test', role: 'Teller', invited_by: 'baas' }) }]);
    });
    it('wie al lid is wordt geen teller zonder prijzen, een oud-medewerker wel', async () => {
        const [status, uit] = await nodig({ email: 'mees@proef.test' });
        expect(status).toBe(409); expect(uit.error).toContain('kan dus prijzen zien');
        expect((await nodig({ email: 'olaf@proef.test' }))[0]).toBe(200);
        expect((await nodig({ email: 'olaf@proef.test', role: 'Medewerker' }))[0]).toBe(409);
    });
    it('een verzonnen rol gaat niet, zonder rol word je medewerker', async () => {
        expect((await nodig({ role: 'Baas' }))[0]).toBe(400);
        expect((await nodig({ role: '' }))[1].invitation.role).toBe('Medewerker');
    });
    it('alleen de eigenaar', async () => { ik = { id: 'mede', email: 'mees@proef.test' }; expect((await nodig({}))[0]).toBe(403); });
});

describe('Aannemen', () => {
    const aan = async (token: string) => { const r = await neemAan(vraag({ token })); return [r.status, await r.json()] as const; };
    const open = (i: string) => sb.db.invitations.find((r) => r.id === i)!.accepted_at === null;
    beforeEach(() => { ik = { id: MENS, email: 'tess@proef.TEST' }; });
    it('een teller krijgt alleen het recht om te tellen en wordt geen lid', async () => {
        const r = await neemAan(vraag({ token: 'tok' }));
        expect([r.status, await r.json()]).toEqual([200, { success: true, teller: true }]);
        expect(r.cookies.get('ba_onb')?.value).toBe('');
        expect(rpcs).toEqual([{ wie: 'server', naam: 'kantoor_teller_erbij', args: { p_org: ORG, p_user: MENS, p_door: 'baas', p_sinds: '2027-01-04T08:00:00.123456+00:00' } }]);
        expect(sb.db.organization_members).toHaveLength(3);
        expect(sb.db.profiles[0]).not.toHaveProperty('organization_id');
        expect(open('i1')).toBe(false);
        expect((await aan('tok'))[0]).toBe(404);
    });
    it('een tweede open link om hier te tellen is daarna ook gebruikt, de rest blijft staan', async () => {
        await aan('tok');
        expect(['i1', 'i3', 'i4', 'i5', 'i2'].map(open)).toEqual([false, false, true, true, true]);
        expect((await aan('tok-nog-een'))[0]).toBe(404); expect(rpcs).toHaveLength(1);
    });
    it('is het tellen na de uitnodiging uitgezet, dan geldt hij niet meer', async () => {
        rpcfout = { code: '42501', message: 'intern' };
        expect(await aan('tok-nog-een')).toEqual([410, { error: 'Deze uitnodiging geldt niet meer. Vraag een nieuwe.' }]);
        expect(rpcs[0].args).toHaveProperty('p_sinds');
    });
    it('een gewoon lid zoals altijd', async () => {
        expect(await aan('tok-lid')).toEqual([200, { success: true }]);
        expect(sb.db.organization_members.at(-1)).toMatchObject({ user_id: MENS, role: 'Medewerker', status: 'active' });
        expect(sb.db.profiles[0].organization_id).toBe(ORG);
        expect(rpcs).toEqual([]);
    });
    it.each([['tok', 'i1'], ['tok-lid', 'i2']])('een doorgestuurde link werkt niet voor een ander (%s)', async (token, i) => {
        ik = { id: 'dief', email: 'ander@proef.test' };
        expect((await aan(token))[0]).toBe(403);
        expect(rpcs).toEqual([]); expect(sb.db.organization_members).toHaveLength(3); expect(open(i)).toBe(true);
        ik = { id: 'dief', email: '' };
        expect((await aan(token))[0]).toBe(403);
    });
    it.each([['PGRST202', 503], ['42501', 410], ['23505', 409]])('lukt het in de database niet (%s), dan blijft de uitnodiging open', async (code, status) => {
        rpcfout = { code, message: 'intern' };
        const [s, uit] = await aan('tok');
        expect(s).toBe(status); expect(uit.error).not.toContain('intern'); expect(open('i1')).toBe(true);
    });
});

describe('Het scherm', () => {
    const lid = (id: string, naam: string, role: 'Admin' | 'Medewerker', status: 'active' | 'inactive' = 'active') => ({ id, user_id: id, naam, email: `${id}@proef.test`, role, status });
    const html = (o: Partial<Props>) => renderToStaticMarkup(createElement(Scherm, {
        members: [lid('baas', 'Eva', 'Admin'), lid('mede', 'Mees', 'Medewerker'), lid('oud', 'Olaf', 'Medewerker', 'inactive')], userId: 'baas', isAdmin: true,
        tellen: { aan: true, tellers: [{ userId: 't', naam: 'Tess', email: null, actief: false }], leden: ['mede'] }, onUitnodigen: async () => ({ error: '' }), onTelrecht: async () => null, ...o }));
    const schakel = (h: string) => [...h.matchAll(/aria-checked="(\w+)" aria-label="Mag tellen: (\w+)"/g)].map((m) => `${m[2]}:${m[1]}`);
    it('elke teller en elk gewoon lid een schakelaar, met eerlijk erbij wie prijzen ziet', () => {
        const h = html({});
        expect(schakel(h)).toEqual(['Tess:false', 'Mees:true']);
        expect(h).toContain('Alleen tellen, ziet geen prijzen'); expect(h).toContain('Gewoon lid, kan ook prijzen zien');
    });
    it('zonder de migratie, of als je geen Admin bent: gewoon de lijst', () => {
        for (const h of [html({ tellen: { aan: false } }), html({ tellen: null }), html({ isAdmin: false })]) { expect(schakel(h)).toEqual([]); expect(h).toContain('Mees'); expect(h).not.toContain('Mag tellen'); }
    });
    it('de uitnodiging van een teller zegt niet dat je lid wordt', () => {
        const kaart = (role: string) => renderToStaticMarkup(createElement(Uitnodiging, { invite: { email: 'tess@proef.test', role, organization_name: 'Proefbedrijf' }, onAccept: () => {} }));
        expect(kaart('Teller')).not.toMatch(/Word lid|lid van/); expect(kaart('Teller')).toContain('leveringen tellen');
        expect(kaart('Medewerker')).toContain('Word lid van');
        expect(kaart('Teller')).toContain('Nog geen account? Vraag het aan degene die je uitnodigde.'); expect(kaart('Medewerker')).not.toContain('Nog geen account');
    });
});

describe('De eerste teller komt binnen', () => {
    it('de eigenaar leest hoe hij het account maakt, en in welke volgorde', () => {
        const h = renderToStaticMarkup(createElement(TellerUitleg));
        const plek = ['ziet alleen de leveringen', 'Maak eerst zelf een account', 'Authentication', 'Add user', 'Auto Confirm User', 'wachtwoord', 'Stuur daarna'].map((t) => h.indexOf(t));
        expect(plek.every((n) => n >= 0)).toBe(true); expect(plek[6]).toBeGreaterThan(plek[1]);
    });
    it('wie via een uitnodiging inlogt gaat niet naar de prijzen', () => {
        const pagina = (r: string) => { zoek = new URLSearchParams(r ? { redirect: r } : {}).toString(); return renderToStaticMarkup(createElement(LoginPage)); };
        const h = pagina('/invite?token=abc');
        expect(h).toContain('Vraag het aan degene die je uitnodigde.'); expect(h).not.toContain('/pricing');
        for (const r of ['', '/agenda', '/inviteren']) { expect(pagina(r)).toContain('/pricing'); expect(pagina(r)).not.toContain('uitnodigde'); }
    });
    const sbMet = (data: unknown, error: unknown = null) => { const gevraagd: string[] = []; return { gevraagd, sb: { rpc: async (n: string) => { gevraagd.push(n); return { data, error }; } } as never }; };
    it('op onboarding zonder bedrijf: een teller gaat naar het tellen', async () => {
        expect(await telplekVoor(sbMet(ORG).sb, { loading: false, orgId: null })).toBe('/m/uitpakken');
        expect(await telplekVoor(sbMet(null).sb, { loading: false, orgId: null })).toBeNull();
        expect(await telplekVoor(sbMet(null, { code: 'PGRST202' }).sb, { loading: false, orgId: null })).toBeNull();
        expect(await telplekVoor({ rpc: async () => { throw new Error('geen verbinding'); } } as never, { loading: false, orgId: null })).toBeNull();
    });
    it('een lid, en wie nog laadt, krijgt geen extra vraag aan de database', async () => {
        for (const o of [{ loading: false, orgId: ORG }, { loading: true, orgId: null }]) { const m = sbMet(ORG); expect(await telplekVoor(m.sb, o)).toBeNull(); expect(m.gevraagd).toEqual([]); }
    });
});
