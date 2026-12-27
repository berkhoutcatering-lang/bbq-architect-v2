/** Een inlog alleen is niet genoeg: deze routes zijn alleen voor een actief lid. Alle gegevens verzonnen. */
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nepSupabase } from '@/lib/kantoor/nepSupabase.test-helper';

let ik: { id: string; email: string } | null;
let sb: ReturnType<typeof nepSupabase>;
const verstuurd = vi.fn(async (_m: unknown) => ({ id: 'm' }));
/* Alles wat geld kost of naar buiten gaat is nep, en we tellen of het geraakt wordt. */
const { betaald, bewaard } = vi.hoisted(() => {
    Object.assign(process.env, { GOOGLE_CLIENT_ID: 'nep', GOOGLE_CLIENT_SECRET: 'nep', GOOGLE_REFRESH_TOKEN: 'nep', NEXT_PUBLIC_SUPABASE_URL: 'http://localhost', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'nep' });
    return { betaald: vi.fn(), bewaard: vi.fn(async () => ({ nieuw: 0, bijgewerkt: 0, vastgezet: 0 })) };
});
vi.mock('@/lib/kantoor/content/ketting', () => ({ maakLevering: async () => { betaald(); return { concepten: [], review: [], overgeslagen: [] }; } }));
vi.mock('@/lib/kantoor/content/conceptenServer', () => ({ bewaarLevering: bewaard }));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => sb.client }));
vi.mock('@/lib/supabase-server', () => ({
    createServerSupabase: async () => ({ auth: { getUser: async () => ({ data: { user: ik }, error: null }) }, from: (sb.client as unknown as { from: unknown }).from }),
    createServiceSupabase: () => sb.client,
}));
vi.mock('resend', () => ({ Resend: class { emails = { send: verstuurd }; } }));

import { POST as mail } from '@/app/api/send-email/route';
import { GET as uitvoer } from '@/app/api/data-export/route';
import { DELETE as templateWeg, GET as templateLees, PUT as template } from '@/app/api/templates/[id]/route';
import { POST as bedrijf } from '@/app/api/org/route';
import { GET as agenda, POST as agendaZet } from '@/app/api/calendar/google/route';
import { GET as studioProef } from '@/app/api/kantoor/studio-proef/route';
import { GET as contentProef } from '@/app/api/kantoor/content-proef/route';
import { GET as studio, POST as studioFoto } from '@/app/api/kantoor/studio/route';
import { GET as plaat } from '@/app/api/kantoor/studio-plaat/route';
import { GET as fotograaf, POST as goud } from '@/app/api/kantoor/fotograaf/route';

const vraag = (body?: unknown, zoek = '') => new NextRequest(`http://localhost/api${zoek}`, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) });
const stuur = () => mail(vraag({ to: 'klant@proef.test', subject: 'Proef', text: 'Hoi' }));
const zet = (id: string) => template(vraag({ name: 'Nieuw' }), { params: Promise.resolve({ id }) });
const als = (id: string) => { ik = { id, email: `${id}@proef.test` }; };
beforeEach(() => {
    verstuurd.mockClear(); betaald.mockClear(); bewaard.mockClear();
    vi.stubEnv('RESEND_API_KEY', 'nep'); vi.stubEnv('PLATFORM_ADMIN_EMAILS', 'beheer@proef.test'); vi.stubEnv('KANTOOR_ORG_ID', ''); vi.stubEnv('CRON_SECRET', 'geheim');
    ik = { id: 'lid', email: 'lid@proef.test' };
    sb = nepSupabase({
        organization_members: [{ organization_id: 'a', user_id: 'lid', status: 'active', role: 'Medewerker' }, { organization_id: 'a', user_id: 'oud', status: 'inactive', role: 'Admin' }, { organization_id: 'b', user_id: 'buur', status: 'active', role: 'Admin' }],
        organizations: [{ id: 'b', created_at: '2026-02-01' }, { id: 'a', created_at: '2026-01-01' }],
        profiles: [{ user_id: 'teller', organization_id: null }],
        pdf_templates: [{ id: 't', organization_id: 'a', name: 'Oud', version: 1 }, { id: 'g', organization_id: null, name: 'Oud', version: 1 }],
    });
});
const WEG: [string][] = [['oud'], ['teller']];
const BUITEN: [string][] = [...WEG, ['buur']];

describe('Mailen', () => {
    it('een lid mailt zoals altijd', async () => { expect(await (await stuur()).json()).toEqual({ success: true, data: { id: 'm' } }); });
    it('de platformbeheerder ook, zonder ergens lid te zijn', async () => { ik = { id: 'p', email: 'Beheer@proef.test' }; expect((await stuur()).status).toBe(200); });
    it.each(WEG)('%s mailt niet namens het bedrijf', async (id) => { als(id); expect((await stuur()).status).toBe(403); expect(verstuurd).not.toHaveBeenCalled(); });
    it('niet ingelogd ook niet', async () => { ik = null; expect((await stuur()).status).toBe(401); expect(verstuurd).not.toHaveBeenCalled(); });
});

describe('Een bedrijf beginnen', () => {
    const begin = (userId: string) => bedrijf(vraag({ name: 'Nepbedrijf', userId }));
    const leden = () => sb.db.organization_members.length;
    it.each(BUITEN)('%s begint er geen, ook niet voor een ander', async (id) => {
        als(id);
        expect([(await begin(id)).status, (await begin('lid')).status]).toEqual([403, 403]);
        expect([sb.db.organizations.length, leden(), sb.db.settings]).toEqual([2, 3, undefined]);
    });
    it('een teller mailt dus ook niet via een eigen bedrijf', async () => { als('teller'); await begin('teller'); expect((await stuur()).status).toBe(403); expect(verstuurd).not.toHaveBeenCalled(); });
    it('niet ingelogd ook niet', async () => { ik = null; expect((await begin('teller')).status).toBe(401); expect(leden()).toBe(3); });
    it('de platformbeheerder wel', async () => { als('beheer'); expect((await begin('nieuw')).status).toBe(200); expect(sb.db.organization_members.at(-1)).toMatchObject({ user_id: 'nieuw', role: 'Admin' }); });
});

describe('Een template wijzigen', () => {
    const naam = (id: string) => sb.db.pdf_templates.find((t) => t.id === id)!.name;
    it('een lid van dat bedrijf wel, ook een gedeelde template zoals het was', async () => {
        expect((await zet('t')).status).toBe(200); expect((await zet('g')).status).toBe(200);
        expect([naam('t'), naam('g')]).toEqual(['Nieuw', 'Nieuw']);
    });
    it.each(BUITEN)('%s niet', async (id) => { als(id); expect((await zet('t')).status).toBe(403); expect(naam('t')).toBe('Oud'); });
    it('een template die er niet is', async () => { expect((await zet('x')).status).toBe(404); });
});

describe('Een template lezen of weggooien', () => {
    const met = (f: (r: NextRequest, p: { params: Promise<{ id: string }> }) => Promise<Response>, id: string) => f(vraag(), { params: Promise.resolve({ id }) });
    const hoeveel = () => sb.db.pdf_templates.length;
    it.each(BUITEN)('%s niet', async (id) => { als(id); expect([(await met(templateLees, 't')).status, (await met(templateWeg, 't')).status, hoeveel()]).toEqual([403, 403, 2]); });
    it.each(WEG)('%s ook een gedeelde niet', async (id) => { als(id); expect([(await met(templateLees, 'g')).status, (await met(templateWeg, 'g')).status, hoeveel()]).toEqual([403, 403, 2]); });
    it('een lid wel', async () => {
        expect((await (await met(templateLees, 't')).json()).template).toMatchObject({ id: 't', name: 'Oud' });
        expect([(await met(templateLees, 'g')).status, (await met(templateWeg, 't')).status, hoeveel()]).toEqual([200, 200, 1]);
    });
    it('een template die er niet is', async () => { expect([(await met(templateLees, 'x')).status, (await met(templateWeg, 'x')).status]).toEqual([404, 404]); });
});

/* De agenda is die van het bedrijf van het kantoor: er is maar één koppeling, in de omgeving. */
describe('De agenda in Google', () => {
    const google = vi.fn(async (u: string | URL | Request) => Response.json(String(u).includes('token') ? { access_token: 'nep' } : { items: [] }));
    beforeEach(() => { google.mockClear(); vi.stubGlobal('fetch', google); sb.db.events = []; });
    afterEach(() => { vi.unstubAllGlobals(); });
    const zetAgenda = (geheim?: string) => agendaZet(new NextRequest('http://localhost/api', { method: 'POST', body: '{"action":"sync"}', headers: geheim === undefined ? {} : { 'x-cron-secret': geheim } }));
    it.each(BUITEN)('%s leest en schrijft hem niet', async (id) => { als(id); expect([(await agenda(vraag())).status, (await zetAgenda()).status]).toEqual([403, 403]); expect(google).not.toHaveBeenCalled(); });
    it('een lid wel', async () => { expect([(await agenda(vraag())).status, (await zetAgenda()).status]).toEqual([200, 200]); });
    it('de vaste taak ook, zonder inlog, met het juiste geheim', async () => {
        ik = null;
        expect([(await zetAgenda('geheim')).status, (await zetAgenda('fout')).status, (await zetAgenda()).status, (await agenda(vraag())).status]).toEqual([200, 401, 401, 401]);
        vi.stubEnv('CRON_SECRET', '');
        expect((await zetAgenda('')).status).toBe(401);
    });
});

describe('De proeven van het kantoor', () => {
    it.each(BUITEN)('%s start geen betaalde proef', async (id) => {
        als(id);
        expect([(await studioProef(vraag())).status, (await contentProef(vraag(undefined, '?echt=1&opslaan=1'))).status]).toEqual([403, 403]);
        expect(betaald).not.toHaveBeenCalled(); expect(bewaard).not.toHaveBeenCalled();
    });
    it('een lid wel, en het bewaart bij zijn eigen bedrijf', async () => {
        expect([(await studioProef(vraag())).status, (await contentProef(vraag(undefined, '?opslaan=1'))).status]).toEqual([400, 200]);
        expect(bewaard).toHaveBeenCalledWith(expect.anything(), { organizationId: 'a', leveringSleutel: 'proef-content' }, expect.anything());
    });
    it('een oud lidmaatschap telt niet als plek om te bewaren', async () => {
        ik = { id: 'oud', email: 'beheer@proef.test' };
        expect((await contentProef(vraag(undefined, '?opslaan=1'))).status).toBe(400); expect(bewaard).not.toHaveBeenCalled();
    });
});

describe('De rest', () => {
    it.each(BUITEN)('%s krijgt geen uitvoer van alle gegevens', async (id) => { als(id); expect((await uitvoer(vraag(undefined, '?orgId=a'))).status).toBe(403); });
    it('een actief lid wel', async () => { expect((await uitvoer(vraag(undefined, '?orgId=a'))).status).toBe(200); });
    it.each(BUITEN)('%s laat geen fotos maken', async (id) => {
        als(id);
        const uit = await Promise.all([studio(vraag()), studioFoto(vraag({})), plaat(vraag()), fotograaf(vraag(undefined, '?set=x')), goud(vraag({}))]);
        expect(uit.map((r) => r.status)).toEqual([403, 403, 403, 403, 403]);
    });
    it('een lid komt langs het slot (en krijgt dan de gewone melding over wat er mist)', async () => {
        const uit = await Promise.all([studio(vraag()), studioFoto(vraag({})), plaat(vraag()), fotograaf(vraag(undefined, '?set=x')), goud(vraag({}))]);
        expect(uit.map((r) => r.status)).toEqual([400, 400, 400, 400, 400]);
    });
});
