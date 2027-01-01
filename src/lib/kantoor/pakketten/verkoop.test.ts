import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { laadKassaverkoop } from './verkoop';

const nu = new Date('2027-04-04T08:30:00Z');
const org = 'winkel';
const product = '67d6d958-ea2c-4cfa-b612-41586cc03a11';
const ander = '2a123eb8-9d4c-44ae-b451-258e7411f210';
const stuk = { product_id: product, hoeveelheid: 1, eenheid: 'stuk' };
function regel(id: string, aantal = 1, onderdelen: unknown = [stuk]) {
    return { id, organization_id: org, aantal, bedrag_cents: aantal * 325, onderdelen,
        toonbank_bonnen: { organization_id: org, soort: aantal < 0 ? 'tegenbon' : 'verkoop' } };
}

// Alleen een lokale respons. Bewaar de echte query om ook de grenzen en de geselecteerde kolommen te testen.
function kas(rijen: unknown[], fout = '') {
    const urls: URL[] = [];
    const sb = createClient('https://voorbeeld.invalid', 'test', {
        auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
        global: { fetch: async (url, opts) => {
            const u = new URL(String(url));
            urls.push(u);
            if (opts?.method !== 'GET' || !new Headers(opts.headers).get('prefer')?.includes('count=exact'))
                throw Error('Onverwacht verzoek');
            const i = Number(u.searchParams.get('offset'));
            if (i > rijen.length || fout === 'geweigerd') return Response.json({ message: 'Geen toegang' }, { status: 403 });
            const data = i && fout === 'afgekapt' ? [] : rijen.slice(i, i + 1);
            const n = rijen.length + (i && fout === 'gewijzigd' ? 1 : 0);
            return Response.json(data, { headers: fout === 'onbekend' ? {} : { 'content-range': i + '-' + i + '/' + n } });
        } },
    });
    return { urls, sb };
}

describe('populariteit over 28 dagen', () => {
    it('gebruikt de winkel en organisatie van bon én regel, zonder persoonsgegevens of bonnummers', async () => {
        const { urls, sb } = kas([regel('1')]);
        expect(await laadKassaverkoop(sb, org, nu)).toEqual({ [product]: 1 });
        expect(urls).toHaveLength(1);
        expect(urls[0].pathname).toBe('/rest/v1/toonbank_bon_regels');
        const q = urls[0].searchParams;
        expect(q.get('select')).toBe('id::text,organization_id,aantal,bedrag_cents,onderdelen,toonbank_bonnen!inner(organization_id,soort)');
        expect(q.get('organization_id')).toBe('eq.winkel');
        expect(q.get('toonbank_bonnen.organization_id')).toBe('eq.winkel');
        expect(q.get('toonbank_bonnen.kanaal')).toBe('eq.winkel');
        expect(q.get('toonbank_bonnen.status')).toBe('eq.afgerond');
        expect(q.getAll('toonbank_bonnen.gebeurd_at')).toEqual(['gt.2027-03-07T08:30:00.000Z', 'lte.2027-04-04T08:30:00.000Z']);
        expect(q.get('soort')).toBe('eq.verkoop');
        expect(q.get('prijs_bron')).toBe('in.(catalogus,sticker)');
        expect(q.get('bedrag_cents')).toBe('neq.0');
        expect(q.get('order')).toBe('id.asc');
    });

    it('telt een sticker als een pakje, tegenbonnen negatief, ook bij meerdere pagina’s', async () => {
        const sticker = [{ product_id: ander, hoeveelheid: 375, eenheid: 'gram' }];
        const { urls, sb } = kas([regel('1', 4), regel('2', -1), regel('3', 1, sticker),
            regel('4', 9, [stuk, ...sticker]), regel('5', 50, []), regel('6', 3, null)]);
        expect(await laadKassaverkoop(sb, org, nu)).toEqual({ [product]: 3, [ander]: 1 });
        expect(urls.map(x => x.searchParams.get('offset'))).toEqual(['0','1','2','3','4','5']);
    });

    it('onderscheidt een lege periode, een netto nul en een netto retour', async () => {
        expect(await laadKassaverkoop(kas([]).sb, org, nu)).toEqual({});
        expect(await laadKassaverkoop(kas([regel('1'), regel('2', -1)]).sb, org, nu)).toEqual({ [product]: 0 });
        expect(await laadKassaverkoop(kas([regel('1', -2)]).sb, org, nu)).toEqual({ [product]: -2 });
    });

    for (const f of ['geweigerd', 'afgekapt', 'gewijzigd', 'onbekend'])
        it('geeft geen gedeeltelijk signaal bij ' + f, async () => {
            expect(await laadKassaverkoop(kas([regel('1'), regel('2')], f).sb, org, nu)).toBeNull();
        });

    const verkeerd = [regel('1'), regel('2', 1.5), regel('2', 1, [{...stuk, product_id: 'onbekend'}]),
        { ...regel('2'), organization_id: 'andere' },
        { ...regel('2'), toonbank_bonnen: { organization_id: 'andere', soort: 'verkoop' } },
        { ...regel('2'), bedrag_cents: -400 }, { ...regel('2'), toonbank_bonnen: null },
        { ...regel('2'), toonbank_bonnen: { organization_id: org, soort: 'tegenbon' } }];
    verkeerd.forEach((f, i) => it('weigert een onbetrouwbare regel ' + (i + 1), async () => {
        expect(await laadKassaverkoop(kas([regel('1'), f]).sb, org, nu)).toBeNull();
    }));
});
