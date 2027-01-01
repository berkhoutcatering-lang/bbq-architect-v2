import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { heleEenheden, laadBron } from './laden';

const producten = [{ id:'id1', naam:'Broodje', eenheid:'stuk' }, { id:'id2', naam:'Kaas', eenheid:'gram' }];
const vrij = producten.map((p,i) => ({ product_id:p.id, eenheid:p.eenheid, vrij:i ? null : '19.99999999999999999', bijgehouden:!i }));

/** Echte querybuilder, lokaal antwoord van één rij per pagina. Geen netwerk of geheimen. */
function client(fout = '') {
    return createClient('https://voorbeeld.invalid', 'test', {
        auth: { persistSession:false, autoRefreshToken:false, detectSessionInUrl:false },
        global: { fetch: async (url, opts) => {
            const u = new URL(String(url));
            const rpc = u.pathname.endsWith('/rpc/winkel_vrij_producten');
            const q = u.searchParams;
            if (rpc) {
                expect(opts?.method).toBe('POST');
                expect(JSON.parse(String(opts?.body))).toEqual({ p_org:'onze-winkel' });
                expect(q.get('select')).toContain('vrij::text');
            } else {
                expect(u.pathname.endsWith('/winkel_producten')).toBe(true);
                expect(opts?.method).toBe('GET');
                expect(q.get('organization_id')).toBe('eq.onze-winkel');
                expect(q.get('actief')).toBe('eq.true');
                expect(q.get('alcohol')).toBe('eq.false');
            }
            expect(new Headers(opts?.headers).get('prefer')).toContain('count=exact');
            const i = Number(q.get('offset'));
            if (i > 1 || fout === 'netwerk') throw Error('Onverwacht verzoek');
            const inhoud = rpc ? vrij : producten.map(p => ({ ...p, prijs_per:1, winkelprijs_incl_cents:125 }));
            const regels = fout === 'afgekapt' && i ? [] : [inhoud[fout === 'dubbel' ? 0 : i]];
            const n = fout === 'veranderd' && i ? 3 : 2;
            return Response.json(regels, { headers:fout === 'onbekend' ? {} : { 'content-range':i + '-' + i + '/' + n } });
        } },
    });
}
describe('vrije voorraad in de juiste organisatie', () => {
    it('telt alleen hele eenheden en geeft onbekende voorraad niet vrij', async () => {
        const r = await laadBron(client(), 'onze-winkel');
        expect(r.producten).toEqual([{ ...producten[0], vrij:19, prijsPer:1, winkelCent:125 }, { ...producten[1], vrij:null, prijsPer:1, winkelCent:125 }]);
    });
    it('rondt ook heel kleine tekorten nooit weg', () => {
        expect(heleEenheden('0.9996')).toBe(0);
        expect(heleEenheden('-0.0004')).toBe(-1);
        for (const n of [null,'','1e20','123456789123456789','NaN']) expect(heleEenheden(n)).toBeNull();
    });
    for (const f of ['netwerk','afgekapt','dubbel','veranderd','onbekend'])
        it('stopt bij ' + f, async () => expect(laadBron(client(f),'onze-winkel')).rejects.toThrow());
});
