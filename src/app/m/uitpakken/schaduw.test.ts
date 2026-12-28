/** "Klaar" in schaduw boekt niets (besluit Mathijs 22-12-2026). Alle gegevens verzonnen. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Uit = { data: unknown; error?: unknown };
const rpc = vi.fn(async (): Promise<Uit> => ({ data: { nieuwe_producten: 0, barcodes: 0 }, error: null }));
let tabellen: Record<string, Uit>;
const vraag = (uit: Uit) => {
    const q: Record<string, unknown> = { maybeSingle: async () => uit, then: (ok: (v: unknown) => unknown) => Promise.resolve(uit).then(ok) };
    for (const f of ['select', 'eq', 'limit']) q[f] = () => q;
    return q;
};
const from = (t: string) => vraag(tabellen[t] ?? { data: null });
vi.mock('@/lib/supabase-server', () => ({
    createServerSupabase: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u' } } }) }, from, rpc }),
    createServiceSupabase: () => ({ from }),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));

import { klaar } from './actions';
import Uitpakscherm from './[id]/Uitpakscherm';

const invoerId = '00000000-0000-4000-8000-000000000001';
const UITLEG = 'Het kantoor kijkt nu alleen mee. Je telling is bewaard, de voorraad is niet veranderd.';
const zet = (levering: string | null, drank = 'echt', ketting: Uit = { data: { soort: 'drank', modus: 'echt' } }, begonnen: string | null = 'T1') => {
    tabellen = {
        organization_members: { data: { organization_id: 'org', role: 'Admin' } },
        voorraad_invoer: { data: { ketting_id: 'k', kantoor_echt_periode: begonnen } },
        kantoor_ketens: ketting,
        kantoor_kettingsoorten: { data: [{ soort: 'drank', modus: drank }, ...(levering ? [{ soort: 'levering', modus: levering, echt_periode: 'T1' }] : [])], error: null },
    };
};
const nietGeboekt = async (tekst = UITLEG) => {
    expect(await klaar({ invoerId })).toEqual({ error: tekst });
    expect(rpc).not.toHaveBeenCalled();
};
beforeEach(() => { rpc.mockClear(); });

describe('Klaar', () => {
    it.each([['schaduw'], [null], ['ECHT']])('levering op %s: er wordt niets geboekt', async (modus) => { zet(modus); await nietGeboekt(); });
    it('levering op echt, maar de ketting begon in schaduw: niets geboekt', async () => { zet('echt', 'echt', { data: { soort: 'drank', modus: 'schaduw' } }); await nietGeboekt(); });
    it('levering op echt, maar drank staat op schaduw: niets geboekt', async () => { zet('echt', 'schaduw'); await nietGeboekt(); });
    it.each([[null], ['T0']])('de levering kwam binnen in schaduw (%s), levering gaat daarna op echt: niets geboekt', async (toen) => { zet('echt', 'echt', undefined, toen); await nietGeboekt(); });
    it('beide zonder tijdstip is geen bewijs: niets geboekt', async () => {
        zet('echt', 'echt', undefined, null);
        tabellen.kantoor_kettingsoorten = { data: [{ soort: 'drank', modus: 'echt' }, { soort: 'levering', modus: 'echt', echt_periode: null }], error: null };
        await nietGeboekt();
    });
    it('de ketting is niet te vinden: niets geboekt', async () => { zet('echt', 'echt', { data: null }); await nietGeboekt(); });
    it.each([['kantoor_kettingsoorten'], ['kantoor_ketens'], ['voorraad_invoer']])('%s is niet te lezen: niets geboekt, en dat zeggen we', async (t) => {
        zet('echt');
        tabellen[t] = { data: null, error: { message: 'even weg' } };
        await nietGeboekt('Ik kan nu niet zien of dit op echt staat. Er is niets geboekt. Probeer het zo nog eens.');
    });
    it('levering en ketting op echt: boekt gewoon', async () => {
        zet('echt');
        expect(await klaar({ invoerId })).toEqual({ data: { nieuweProducten: 0, barcodes: 0 } });
        expect(rpc).toHaveBeenCalledWith('kantoor_ontvangst_klaar', { p_org: 'org', p_invoer_id: invoerId });
    });
    it('weigert de database zelf, dan krijg je dezelfde uitleg', async () => {
        zet('echt');
        rpc.mockResolvedValueOnce({ data: null, error: { code: 'WV033', message: 'intern' } });
        expect(await klaar({ invoerId })).toEqual({ error: UITLEG });
    });
});

describe('Het scherm', () => {
    const regel = { id: 'r', naam: 'Test Blond', bron: 'Test Blond', nieuw: false, foto: null, maat: '', gefactureerd: 12, ontvangen: 12, afwijking: null, notitie: null, barcode: null,
        opFactuur: 12, eenheid: 'stuk', inhoud: 1, dozen: null, telInhoud: null, los: 12, kapot: 0, kapotFoto: null, gekoppeld: true };
    const html = (schaduw: boolean, afgetikt = true, geboekt = false) => renderToStaticMarkup(createElement(Uitpakscherm,
        { invoerId, leverancier: 'Test', datum: null, geboekt, schaduw, kantoor: false, magTellen: true, eigenaar: true, regels: [{ ...regel, afgetikt }] }));
    it('in schaduw: geen knop om te boeken, wel uitleg', () => {
        expect(html(true)).toContain('Alleen meekijken');
        expect(html(true)).not.toContain('Klaar · in de voorraad');
        expect(html(true)).toContain('Alles geteld. Er wordt niets geboekt.');
        const knop = (h: string) => h.match(/<button[^>]*>(?:(?!<\/button>).)*(?:Alles geteld|Klaar · in)/)?.[0] ?? '';
        expect(knop(html(true))).toMatch(/ disabled=""[^>]*>(?:(?!<button).)*Alles geteld/);
        expect(knop(html(false))).not.toMatch(/ disabled=""[^>]*>(?:(?!<button).)*Klaar · in/);
        expect(html(true, false)).toContain('Nog 1 af te tikken');
    });
    it('op echt: de knop zoals altijd', () => {
        expect(html(false)).toContain('Klaar · in de voorraad');
        expect(html(false)).not.toContain('Alleen meekijken');
    });
    it('wat al geboekt is, blijft als geboekt te zien', () => { expect(html(true, true, true)).toContain('In de voorraad'); });
});
