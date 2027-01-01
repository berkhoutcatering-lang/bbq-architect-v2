import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { laadBuffers } from './buffer';

const nu = new Date('2027-01-30T12:00:00Z');
const p = 'b5130c2e-6da2-4c12-8d0d-976ebc37ffe9';
const q = 'c4e6d3bf-c6e9-4c63-8f33-4cfc97138b97';
function rij(id: string, dagen: number, hoeveelheid: string, product = p) {
    return { id, organization_id:'winkel', winkel_product_id:product, hoeveelheid,
        created_at:new Date(+nu - dagen * 86_400_000).toISOString() };
}

// De querybuilder ziet uitsluitend synthetische mutaties, één per pagina.
function bron(regels: unknown[], fout = '') {
    const urls: URL[] = [];
    const sb = createClient('https://voorbeeld.invalid', 'test', {
        auth: { autoRefreshToken:false, persistSession:false, detectSessionInUrl:false },
        global: { fetch: async (url, opts) => {
            const u = new URL(String(url));
            urls.push(u);
            const i = Number(u.searchParams.get('offset'));
            if (opts?.method !== 'GET' || !new Headers(opts.headers).get('prefer')?.includes('count=exact')
                || i > regels.length || fout === 'geweigerd') return Response.json({}, { status:403 });
            const data = i && fout === 'afgekapt' ? [] : regels.slice(i, i + 1);
            const totaal = regels.length + (i && fout === 'gewijzigd' ? 1 : 0);
            return Response.json(data, { headers:fout === 'onbekend' ? {} : { 'content-range':i + '-' + i + '/' + totaal } });
        } },
    });
    return { urls, sb };
}
const advies = (regels: unknown[], fout = '') => laadBuffers(bron(regels, fout).sb, 'winkel', nu);

describe('weekbuffer uit verkoopboekingen', () => {
    it('vraagt alleen eigen negatieve verkoopboekingen in het venster op', async () => {
        const { urls, sb } = bron([rij('1', 28, '-401')]);
        expect(await laadBuffers(sb, 'winkel', nu)).toEqual({ [p]:101 });
        expect(urls[0].pathname).toBe('/rest/v1/winkel_voorraad_mutaties');
        const z = urls[0].searchParams;
        expect(z.get('select')).toBe('id::text,organization_id,winkel_product_id,hoeveelheid::text,created_at');
        expect(z.get('organization_id')).toBe('eq.winkel');
        expect(z.get('type')).toBe('in.(verkoop_kassa,verkoop_online)');
        expect(z.get('hoeveelheid')).toBe('lt.0');
        expect(z.getAll('created_at')).toEqual(['gte.2027-01-02T12:00:00.000Z','lte.2027-01-30T12:00:00.000Z']);
        expect(z.get('order')).toBe('id.asc');
    });
    it('bepaalt de historie per product, ook bij niet-chronologische boekingen', async () => {
        expect(await advies([rij('1',0,'-4'),rij('2',6,'-800',q),rij('3',14,'-7')])).toEqual({ [p]:6 });
        expect(await advies([])).toEqual({});
    });
    it('rondt alleen de uitkomst omhoog en gebruikt ook de fractie van de week', async () => {
        expect(await advies([rij('1',7,'-0.8'),rij('2',3,'-0.2'),rij('3',10.5,'-15.0000000000000001',q)]))
            .toEqual({ [p]:1, [q]:11 });
    });
    for (const fout of ['geweigerd','afgekapt','gewijzigd','onbekend'])
        it('weigert een onvolledige bron bij ' + fout, async () => {
            expect(await advies([rij('1',7,'-2'),rij('2',1,'-5')], fout)).toBeNull();
        });
    it('toont geen advies bij ongeldige of dubbele boekingen', async () => {
        const a = rij('1',7,'-5');
        for (const b of [a, rij('2',7,'0'), rij('2',7,'2'), rij('2',29,'-2'), rij('2',-1,'-2'),
            { ...a, id:'2', organization_id:'andere' }, { ...a, id:'2', hoeveelheid:null }])
            expect(await advies([a,b])).toBeNull();
    });
});
