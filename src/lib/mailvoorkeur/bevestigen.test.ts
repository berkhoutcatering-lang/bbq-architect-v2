import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GET, POST } from '@/app/api/public-mailvoorkeur/bevestigen/route';
import { createServiceSupabase } from '@/lib/supabase-server';
import { tokenHash } from './ontvangst';
import { bevestigingspad, verstuurVolgendeBevestiging } from './bevestigen';

vi.mock('@/lib/supabase-server', () => ({createServiceSupabase:vi.fn()}));

const origin = 'https://voorbeeld.invalid';
const url = origin + bevestigingspad;
const org = '081c84be-b787-4bdb-b30c-19a2bc8f1716';
const kenmerk = '9906d3d5-fd65-48a5-b80e-3418a80dfe0e';
const aan = 'proef@example.invalid';
const opdracht = {aan,doel:'specials',kenmerk};
const keuze = {doel:'specials',code:'x'.repeat(43)};
const reactie = vi.fn();
const rpc = vi.fn((_naam:string,_params:Record<string,string>) => ({abortSignal:reactie}));
const bezorg = vi.fn(async (_bericht:{aan:string; onderwerp:string; tekst:string; kenmerk:string}) => true);
const stuur = (waarde:unknown, herkomst=origin, pad=url, type='application/json') => POST(new Request(pad,{
    method:'POST',headers:{origin:herkomst,'content-type':type},body:JSON.stringify(waarde),
}));

beforeEach(() => {
    vi.stubEnv('HB_MAIL_BRUG','aan');
    vi.stubEnv('HB_MAIL_SLEUTEL','test'.repeat(12));
    vi.stubEnv('HB_MAIL_ORGANISATIE_ID',org);
    vi.stubEnv('HB_MAIL_BEVESTIGING','aan');
    vi.stubEnv('HB_MAIL_BEVESTIGINGSORIGIN',origin);
    vi.mocked(createServiceSupabase).mockReturnValue({rpc} as never);
    reactie.mockResolvedValue({data:opdracht,error:null});
});
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

it('blijft zonder expliciete configuratie uit voor lezen, bevestigen en bezorgen',async () => {
    for (const naam of ['HB_MAIL_BRUG','HB_MAIL_ORGANISATIE_ID','HB_MAIL_SLEUTEL','HB_MAIL_BEVESTIGING','HB_MAIL_BEVESTIGINGSORIGIN']) {
        const eerder = process.env[naam];
        vi.stubEnv(naam,'');
        expect(GET(new Request(url)).status).toBe(404);
        expect((await stuur(keuze)).status).toBe(404);
        expect(await verstuurVolgendeBevestiging(bezorg)).toBe('uit');
        vi.stubEnv(naam,eerder);
    }
    for (const fout of [origin+'/pad',origin+'?x=1',origin+'#fragment','http://voorbeeld.invalid','https://naam@voorbeeld.invalid','ongeldig']) {
        vi.stubEnv('HB_MAIL_BEVESTIGINGSORIGIN',fout);
        expect(await verstuurVolgendeBevestiging(bezorg)).toBe('uit');
    }
    expect(createServiceSupabase).not.toHaveBeenCalled();
    expect(bezorg).not.toHaveBeenCalled();
});

it('toont een zelfstandige pagina zonder een code op te vragen, te bewaren of te verbruiken', async () => {
    const res = GET(new Request(url));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(res.headers.get('content-security-policy')).not.toContain('unsafe-inline');
    const html = await res.text();
    expect(html).toContain('bevestig mijn keuze');
    expect(html).toContain('history.replaceState');
    expect(html).not.toMatch(/localStorage|sessionStorage|document.cookie|<script src/);
    expect(html).not.toContain(org);
    expect(html).not.toContain(aan);
    expect(GET(new Request(url+'?code=oud')).status).toBe(404);
    expect(createServiceSupabase).not.toHaveBeenCalled();
});

it('weigert extra gegevens, een afwijkend doel, een onjuiste herkomst of een te grote aanvraag vóór opslag',async () => {
    for (const x of [null,[],{...keuze,org},{...keuze,kenmerk},{...keuze,aan},{...keuze,doel:'kerst'},
        {...keuze,code:'kort'},{...keuze,code:'A'.repeat(42)+'+'}]) {
        expect((await stuur(x)).status).toBe(400);
    }
    expect((await stuur(keuze,'https://andere.invalid')).status).toBe(403);
    expect((await stuur(keuze,'')).status).toBe(403);
    expect((await stuur(keuze,origin,url+'?code=bad')).status).toBe(404);
    expect((await stuur(keuze,origin,url,'text/plain')).status).toBe(415);
    expect((await stuur('x'.repeat(600))).status).toBe(413);
    expect(createServiceSupabase).not.toHaveBeenCalled();
});

it('maakt per doel een eigen link. Alleen de hash gaat naar de database en een actieve klik geeft bewijs', async () => {
    const codes = new Set<string>();
    for (const doel of ['specials','afhaalmoment']) {
        reactie.mockResolvedValueOnce({data:{...opdracht,doel},error:null});
        expect(await verstuurVolgendeBevestiging(bezorg)).toBe('overgedragen');
        const brief = bezorg.mock.calls.at(-1)![0];
        expect(brief.kenmerk).toBe('bevestiging/'+kenmerk);
        expect(brief.aan).toBe(aan);
        expect(brief.onderwerp).toContain(doel === 'specials' ? 'aanbiedingen' : 'nieuw aanbod');
        expect(brief.tekst).not.toContain(aan);
        expect(brief.tekst).not.toContain(kenmerk);
        const link = new URL(brief.tekst.split('\n\n')[3]);
        expect(link.origin+link.pathname).toBe(url);
        expect(link.search).toBe('');
        const [gegeven,code] = link.hash.substring(1).split('.');
        expect(gegeven).toBe(doel);
        expect(code).toMatch(/^[a-zA-Z0-9_-]{43}$/);
        codes.add(code);
        expect(rpc).toHaveBeenLastCalledWith('mail_bevestigingsbrief',{p_org:org,p_code_hash:tokenHash(code)});
        reactie.mockResolvedValueOnce({data:true,error:null});
        const antwoord = await stuur({code,doel});
        expect(antwoord.status).toBe(200);
        expect(await antwoord.json()).toEqual({ok:true});
        expect(rpc).toHaveBeenLastCalledWith('mail_bevestig_via_link',{p_org:org,p_doel:doel,p_code_hash:tokenHash(code)});
        expect(JSON.stringify(rpc.mock.calls)).not.toContain(code);
    }
    expect(codes.size).toBe(2);
});

it('weigert een oud bewijs en verraadt niets uit de database bij fouten', async () => {
    reactie.mockResolvedValueOnce({data:false,error:null});
    expect((await stuur(keuze)).status).toBe(410);
    for (const fout of [{data:true,error:{message:aan}},{data:null},{data:'true'}]) {
        reactie.mockResolvedValueOnce(fout);
        const r = await stuur(keuze);
        expect(r.status).toBe(503);
        expect(await r.json()).toEqual({ok:false});
    }
    reactie.mockRejectedValueOnce(Error(aan));
    expect((await stuur(keuze)).status).toBe(503);
});

it('draagt nooit een ongeldige opdracht over en herhaalt geen onzekere uitkomst', async () => {
    reactie.mockResolvedValueOnce({data:null,error:null});
    expect(await verstuurVolgendeBevestiging(bezorg)).toBe('leeg');
    for (const data of [{...opdracht,aan:'a,b@example.invalid'},{...opdracht,aan:aan+'\r\nNaam'},
        {...opdracht,doel:'kerst'},{...opdracht,org},{...opdracht,kenmerk:'geen'}]) {
        reactie.mockResolvedValueOnce({data,error:null});
        expect(await verstuurVolgendeBevestiging(bezorg)).toBe('fout');
    }
    reactie.mockRejectedValueOnce(Error(aan));
    expect(await verstuurVolgendeBevestiging(bezorg)).toBe('fout');
    expect(bezorg).not.toHaveBeenCalled();
    bezorg.mockRejectedValueOnce(Error(aan));
    expect(await verstuurVolgendeBevestiging(bezorg)).toBe('onzeker');
    expect(bezorg).toHaveBeenCalledTimes(1);
    bezorg.mockResolvedValueOnce(false);
    expect(await verstuurVolgendeBevestiging(bezorg)).toBe('onzeker');
    expect(bezorg).toHaveBeenCalledTimes(2);
});
