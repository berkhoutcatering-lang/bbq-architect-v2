import { describe, it, expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { laadAangifteBronnen, laadJaaromzet, laadJaarVerkoop, laadKassa, laadBonnen, nlDatum, toonbankRegels, verdeelOverTarieven, webshopRegels, type ToonbankBon, type WebshopOrder, type WebshopRegel } from './btwAangifteBronnen';

/* Minimale nep-Supabase: filtert rijen in het geheugen zoals PostgREST dat
   zou doen. `kolomFout` laat een select met die kolom falen (42703), zoals de
   echte database doet als een migratie nog niet gedraaid is. */
type Rij = Record<string, unknown>;
function nepSupabase(tabellen: Record<string, Rij[]>, opts: { kolomFout?: string; tabelFout?: string; foutCode?: string } = {}) {
    return {
        from(tabel: string) {
            let rijen = [...(tabellen[tabel] ?? [])];
            let kolommen = '*';
            let van = 0, tot = Infinity;
            const b = {
                select(k: string) { kolommen = k; return b; },
                eq(k: string, v: unknown) { rijen = rijen.filter(r => r[k] === v); return b; },
                gte(k: string, v: string) { rijen = rijen.filter(r => String(r[k]) >= v); return b; },
                lte(k: string, v: string) { rijen = rijen.filter(r => String(r[k]) <= v); return b; },
                lt(k: string, v: string) { rijen = rijen.filter(r => String(r[k]) < v); return b; },
                in(k: string, vs: unknown[]) { rijen = rijen.filter(r => vs.includes(r[k])); return b; },
                order() { return b; },
                or() { return b; },
                maybeSingle() { return Promise.resolve({ data: rijen[0] ?? null, error: null }); },
                range(a: number, z: number) { van = a; tot = z; return b; },
                then(ok: (v: unknown) => unknown) {
                    if (opts.tabelFout === tabel) {
                        return Promise.resolve({ data: null, error: { message: 'relation does not exist', code: opts.foutCode ?? '42P01' } }).then(ok);
                    }
                    if (opts.kolomFout && kolommen.includes(opts.kolomFout)) {
                        return Promise.resolve({ data: null, error: { message: `column bonnen.${opts.kolomFout} does not exist`, code: '42703' } }).then(ok);
                    }
                    return Promise.resolve({ data: rijen.slice(van, tot + 1), error: null }).then(ok);
                },
            };
            return b;
        },
    } as unknown as SupabaseClient;
}

const ORG = 'org-1';

describe('nlDatum', () => {
    it('zet een UTC-tijdstip om naar de Nederlandse kalenderdag', () => {
        /* 30 sep 23:30 UTC = 1 okt 01:30 in Nederland (zomertijd). */
        expect(nlDatum('2026-09-30T23:30:00Z')).toBe('2026-10-01');
        expect(nlDatum('2026-08-29T14:00:00Z')).toBe('2026-08-29');
    });
});

describe('laadKassa', () => {
    /* Kolomnamen zoals live vastgesteld op 2026-10-26: org_id, name, voided_at, refunded_at. */
    const orders: Rij[] = [
        { id: 1, org_id: ORG, status: 'served', created_at: '2026-08-29T12:00:00Z', paid_at: '2026-08-29T12:01:00Z' },
        { id: 2, org_id: ORG, status: 'voided', created_at: '2026-08-29T12:05:00Z' },
        { id: 3, org_id: ORG, status: 'served', created_at: '2026-08-30T12:00:00Z', refunded_at: '2026-08-30T13:00:00Z' },
        { id: 4, org_id: 'andere-org', status: 'served', created_at: '2026-08-29T12:00:00Z' },
        { id: 5, org_id: ORG, status: 'served', created_at: '2026-09-30T23:30:00Z' }, /* = 1 okt NL */
        { id: 6, org_id: ORG, status: 'placed', created_at: '2026-08-28T09:00:00Z' }, /* testbestelling, niet betaald */
    ];
    const items: Rij[] = [
        { id: 10, order_id: 1, org_id: ORG, name: 'Pulled pork', btw_rate: 9, line_excl_cents: 596, line_btw_cents: 54 },
        { id: 11, order_id: 1, org_id: ORG, name: 'Bier', btw_rate: 21, line_excl_cents: 300, line_btw_cents: 63 },
        { id: 12, order_id: 2, org_id: ORG, name: 'Pulled pork', btw_rate: 9, line_excl_cents: 596, line_btw_cents: 54 },
        { id: 13, order_id: 3, org_id: ORG, name: 'Pulled pork', btw_rate: 9, line_excl_cents: 596, line_btw_cents: 54 },
        { id: 14, order_id: 5, org_id: ORG, name: 'Pulled pork', btw_rate: 9, line_excl_cents: 596, line_btw_cents: 54 },
        { id: 15, order_id: 6, org_id: ORG, name: 'Test', btw_rate: 9, line_excl_cents: 92, line_btw_cents: 8 },
    ];

    it('telt geannuleerde en terugbetaalde bonnen niet, en ook geen andere organisatie of periode', async () => {
        const sb = nepSupabase({ pos_orders: orders, pos_order_items: items });
        const r = await laadKassa(sb, ORG, '2026-07-01', '2026-09-30');
        expect(r.fout).toBeNull();
        expect(r.regels).toEqual([
            { datum: '2026-08-29', btw_pct: 9, omzet: 5.96, btw: 0.54, omschrijving: 'Pulled pork', referentie: 'kassa #1' },
            { datum: '2026-08-29', btw_pct: 21, omzet: 3, btw: 0.63, omschrijving: 'Bier', referentie: 'kassa #1' },
            { datum: '2026-08-28', btw_pct: 9, omzet: 0.92, btw: 0.08, omschrijving: 'Test', referentie: 'kassa #6' },
        ]);
        expect(r.statussen).toEqual({ served: 2, voided: 1, placed: 1 });
    });

    it('filtert testbestellingen NIET vanzelf weg, maar toont ze per dag', async () => {
        const sb = nepSupabase({ pos_orders: orders, pos_order_items: items });
        const r = await laadKassa(sb, ORG, '2026-07-01', '2026-09-30');
        expect(r.dagen).toEqual([
            { datum: '2026-08-28', orders: 1, betaald: 0, omzet: 0.92, btw: 0.08, uitgesloten: false },
            { datum: '2026-08-29', orders: 1, betaald: 1, omzet: 8.96, btw: 1.17, uitgesloten: false },
        ]);
    });

    it('een dag op "telt niet mee" blijft zichtbaar maar levert geen regels', async () => {
        const sb = nepSupabase({
            pos_orders: orders,
            pos_order_items: items,
            btw_kassa_uitsluitingen: [{ organization_id: ORG, datum: '2026-08-28' }],
        });
        const r = await laadKassa(sb, ORG, '2026-07-01', '2026-09-30');
        expect(r.regels.some(x => x.datum === '2026-08-28')).toBe(false);
        expect(r.dagen.find(d => d.datum === '2026-08-28')?.uitgesloten).toBe(true);
        expect(r.uitsluiten_beschikbaar).toBe(true);
    });

    it('zonder uitsluitingentabel telt alles mee', async () => {
        const sb = nepSupabase({ pos_orders: orders, pos_order_items: items }, { tabelFout: 'btw_kassa_uitsluitingen' });
        const r = await laadKassa(sb, ORG, '2026-07-01', '2026-09-30');
        expect(r.fout).toBeNull();
        expect(r.uitsluiten_beschikbaar).toBe(false);
        expect(r.regels).toHaveLength(3);
    });

    it('kan hij niet zien welke dagen uitgesloten zijn, dan is dat een fout en telt een proefdag niet stil mee', async () => {
        const storing = { tabelFout: 'btw_kassa_uitsluitingen', foutCode: '57014' };
        const kassa = await laadKassa(nepSupabase({ pos_orders: orders, pos_order_items: items }, storing), ORG, '2026-07-01', '2026-09-30');
        expect(kassa.regels).toEqual([]);
        expect(kassa.fout).toMatch(/Uitgesloten kassadagen/);
        const bon = { id: '1', organization_id: ORG, bonnummer: 'T1-000001', soort: 'verkoop', status: 'afgerond', bedrijfsdag: '2026-11-03', btw: { 9: { incl_cents: 1090, btw_cents: 90 } } };
        const jaar = await laadJaarVerkoop(nepSupabase({ toonbank_bonnen: [bon] }, storing), ORG, 2026);
        expect(jaar.fout).toMatch(/Uitgesloten kassadagen/);
    });

    it('meldt een fout in plaats van stil € 0 als de kassa niet te lezen is', async () => {
        const sb = nepSupabase({}, { tabelFout: 'pos_orders' });
        const r = await laadKassa(sb, ORG, '2026-07-01', '2026-09-30');
        expect(r.regels).toEqual([]);
        expect(r.fout).toMatch(/Kassa niet te lezen/);
    });

    it('meldt een fout als de kassaregels de verwachte bedragvelden missen', async () => {
        const sb = nepSupabase({
            pos_orders: [orders[0]],
            pos_order_items: [{ id: 10, order_id: 1, org_id: ORG, name: 'x', prijs: 6.5 }],
        });
        const r = await laadKassa(sb, ORG, '2026-07-01', '2026-09-30');
        expect(r.fout).toMatch(/line_excl_cents/);
    });
});

describe('laadBonnen', () => {
    const bonnen: Rij[] = [
        { id: 1, organization_id: ORG, datum: '2026-08-04', totaal_bedrag: 144, btw_verlegd: 'buiten_eu', leveranciers: { naam: 'Wispr' } },
    ];

    it('leest btw_verlegd en de leveranciersnaam', async () => {
        const r = await laadBonnen(nepSupabase({ bonnen }), ORG, '2026-07-01', '2026-09-30');
        expect(r.fout).toBeNull();
        expect(r.verlegd_beschikbaar).toBe(true);
        expect(r.bonnen[0].btw_verlegd).toBe('buiten_eu');
        expect(r.bonnen[0].leverancier_naam).toBe('Wispr');
    });

    it('werkt door zonder btw_verlegd als de migratie nog niet gedraaid is', async () => {
        const r = await laadBonnen(nepSupabase({ bonnen }, { kolomFout: 'btw_verlegd' }), ORG, '2026-07-01', '2026-09-30');
        expect(r.fout).toBeNull();
        expect(r.verlegd_beschikbaar).toBe(false);
        expect(r.bonnen).toHaveLength(1);
    });
});

describe('webshop in de aangifte: de omzet volgt het geld', () => {
    const regels: WebshopRegel[] = [
        { order_id: 1, bedrag_cents: 10900, btw_cents: { '9': 900 }, btw_pct: 9 },
        { order_id: 1, bedrag_cents: 12100, btw_cents: { '21': 2100 }, btw_pct: 21 },
    ];
    const order = (o: Partial<WebshopOrder>): WebshopOrder => ({
        id: 1, nummer: 'HB-1', status: 'betaald', totaal_cents: 23000, betaald_cents: 0,
        betaald_at: null, rest_betaald_at: null, leverkosten_cents: 0, ...o,
    });
    const som = (r: { omzet: number; btw: number }[]) => Math.round(r.reduce((s, x) => s + x.omzet + x.btw, 0) * 100);

    it('volledig online betaald telt op de betaaldag', () => {
        const r = webshopRegels(order({ betaald_cents: 23000, betaald_at: '2026-11-10T10:00:00Z' }), regels, 21, '2026-11-01', '2026-11-30');
        expect(som(r)).toBe(23000);
        expect(r.map((x) => x.datum)).toEqual(['2026-11-10', '2026-11-10']);
    });

    it('betalen bij afhalen telt niet vóór het afrekenen', () => {
        const r = webshopRegels(order({ betaald_at: '2026-10-30T10:00:00Z' }), regels, 21, '2026-10-01', '2026-12-31');
        expect(r).toEqual([]);
    });

    it('betalen bij afhalen telt op de dag aan de balie', () => {
        const r = webshopRegels(order({ rest_betaald_at: '2026-12-24T12:00:00Z' }), regels, 21, '2026-12-01', '2026-12-31');
        expect(som(r)).toBe(23000);
    });

    it('reservering en rest vallen elk in hun eigen maand en tellen samen het totaal', () => {
        const o = order({ betaald_cents: 250, betaald_at: '2026-11-20T10:00:00Z', rest_betaald_at: '2026-12-24T12:00:00Z' });
        const nov = webshopRegels(o, regels, 21, '2026-11-01', '2026-11-30');
        const dec = webshopRegels(o, regels, 21, '2026-12-01', '2026-12-31');
        expect(som(nov)).toBe(250);
        expect(som(dec)).toBe(22750);
    });

    it('geannuleerd telt niet', () => {
        expect(webshopRegels(order({ status: 'geannuleerd', betaald_cents: 23000, betaald_at: '2026-11-10T10:00:00Z' }), regels, 21, '2026-11-01', '2026-11-30')).toEqual([]);
    });

    it('deelbetaling verliest geen cent', () => {
        const t = verdeelOverTarieven([{ pct: 9, incl: 3333, btw: 275 }, { pct: 21, incl: 6667, btw: 1157 }], 1001, 10000);
        expect(t.reduce((s, x) => s + x.incl, 0)).toBe(1001);
    });
});

describe('toonbank in de aangifte', () => {
    const bon = (b: Partial<ToonbankBon>): ToonbankBon => ({
        bonnummer: 'T-1', soort: 'verkoop', status: 'afgerond', bedrijfsdag: '2026-11-21',
        btw: { '9': { incl_cents: 1090, btw_cents: 90 } }, ...b,
    });

    it('telt de omzet per tarief', () => {
        expect(toonbankRegels(bon({}))).toMatchObject([{ datum: '2026-11-21', btw_pct: 9, omzet: 10, btw: 0.9, bron: 'toonbank' }]);
    });
    it('een tegenbon trekt af', () => {
        expect(toonbankRegels(bon({ soort: 'tegenbon', btw: { '9': { incl_cents: -1090, btw_cents: -90 } } }))[0].omzet).toBe(-10);
    });
    it('een geannuleerde bon telt niet', () => {
        expect(toonbankRegels(bon({ status: 'geannuleerd' }))).toEqual([]);
    });
});

describe('laadJaarVerkoop en laadJaaromzet', () => {
    const tabellen = {
        facturen: [
            { id: 1, organization_id: ORG, datum: '2026-08-31', status: 'betaald', items: [{ qty: 1, prijs: 100, btw: 9 }] },
            { id: 2, organization_id: ORG, datum: '2025-12-31', status: 'betaald', items: [{ qty: 1, prijs: 70, btw: 9 }] },
            { id: 3, organization_id: 'andere-org', datum: '2026-08-31', status: 'betaald', items: [{ qty: 1, prijs: 900, btw: 9 }] },
        ],
        pos_orders: [{ id: 1, org_id: ORG, status: 'served', created_at: '2026-08-29T12:00:00Z', paid_at: '2026-08-29T12:01:00Z' }],
        pos_order_items: [{ id: 10, order_id: 1, org_id: ORG, name: 'Pulled pork', btw_rate: 9, line_excl_cents: 596, line_btw_cents: 54 }],
    };
    it('telt alleen het gevraagde jaar en alleen de eigen zaak', async () => {
        expect(await laadJaaromzet(nepSupabase(tabellen), ORG, 2026)).toMatchObject({ jaar: 2026, totaal: 105.96, kassa: 5.96, facturen: 100, aantalFacturen: 1 });
    });
    it('geeft geen half bedrag als de kassa of de facturen niet te lezen zijn', async () => {
        for (const tabelFout of ['toonbank_bonnen', 'winkel_orders', 'facturen']) {
            const sb = nepSupabase(tabellen, { tabelFout });
            expect((await laadJaarVerkoop(sb, ORG, 2026)).fout, tabelFout).toMatch(/niet te lezen/);
            await expect(laadJaaromzet(sb, ORG, 2026), tabelFout).rejects.toThrow(/niet te lezen/);
        }
    });
});

describe('een factuur bij een kassabon telt niet dubbel', () => {
    const bon = { id: '1', organization_id: ORG, bonnummer: 'T1-000001', soort: 'verkoop', status: 'afgerond', bedrijfsdag: '2026-11-27', btw: { 9: { incl_cents: 10900, btw_cents: 900 } } };
    const factuur = (id: number, datum: string, extra: Rij = {}): Rij => ({
        id, organization_id: ORG, nummer: `F-${id}`, client_naam: 'Testklant', datum, status: 'betaald',
        items: [{ qty: 1, prijs: 100, btw: 9, desc: 'Factuur bij kassabon T1-000001' }], ...extra,
    });
    const Q4 = ['2026-10-01', '2026-12-31'] as const, Q1 = ['2027-01-01', '2027-03-31'] as const;

    it('in de jaaromzet en in de bronnen van de aangifte', async () => {
        const sb = nepSupabase({ toonbank_bonnen: [bon], facturen: [factuur(1, '2026-12-01')] });
        expect(await laadJaaromzet(sb, ORG, 2026)).toMatchObject({ totaal: 100, kassa: 100, facturen: 0, bijKassabon: { aantal: 1, omzet: 100 } });
        const r = await laadAangifteBronnen(sb, ORG, ...Q4);
        expect(r.fout).toBeNull();
        expect(r.facturen[0].kassabon).toEqual({ nummers: ['T1-000001'], dag: '2026-11-27', delen: [{ btw_pct: 9, omzet: 100, btw: 9 }], vraag: null });
        expect(r.kassa).toHaveLength(1);
    });
    it('ook als de bon uit een vorig kwartaal is', async () => {
        const r = await laadAangifteBronnen(nepSupabase({ toonbank_bonnen: [bon], facturen: [factuur(1, '2027-01-04')] }), ORG, ...Q1);
        expect(r.kassa).toEqual([]);
        expect(r.facturen[0].kassabon?.delen).toHaveLength(1);
    });
    it('een bon die al op een factuur uit een ander kwartaal staat, gaat er niet nog een keer af', async () => {
        const sb = nepSupabase({ toonbank_bonnen: [bon], facturen: [factuur(1, '2026-12-01'), factuur(2, '2027-01-04')] });
        const r = await laadAangifteBronnen(sb, ORG, ...Q1);
        expect(r.facturen.map((f) => f.kassabon)).toEqual([{ nummers: ['T1-000001'], dag: null, delen: [], vraag: 'kassabon T1-000001 staat al op factuur F-1, dus nu telt die verkoop misschien dubbel' }]);
    });
    it('ook niet als die andere factuur nog een tweede bon noemt', async () => {
        const twee = { ...bon, id: '3', bonnummer: 'T1-000003', btw: { 9: { incl_cents: 5450, btw_cents: 450 } } };
        const samen = factuur(1, '2026-12-01', { items: [{ qty: 1, prijs: 150, btw: 9, desc: 'kassabonnen T1-000001 en T1-000003' }] });
        const sb = nepSupabase({ toonbank_bonnen: [bon, twee], facturen: [samen, factuur(2, '2027-01-04')] });
        expect((await laadAangifteBronnen(sb, ORG, ...Q1)).facturen[0].kassabon).toMatchObject({ delen: [], vraag: expect.stringContaining('staat al op factuur F-1') });
    });
    it('wordt de bon pas in een later kwartaal teruggeboekt, dan blijft het eerste kwartaal zoals het was', async () => {
        const terug = { ...bon, id: '2', bonnummer: 'T1-000002', soort: 'tegenbon', verwijst_naar_bon_id: '1', bedrijfsdag: '2027-01-05', btw: { 9: { incl_cents: -10900, btw_cents: -900 } } };
        const sb = nepSupabase({ toonbank_bonnen: [bon, terug], facturen: [factuur(1, '2026-12-01')] });
        expect(await laadJaaromzet(sb, ORG, 2026)).toMatchObject({ totaal: 100, kassa: 100, facturen: 0 });
        expect((await laadAangifteBronnen(sb, ORG, ...Q4)).facturen[0].kassabon?.vraag).toMatch(/na de factuur teruggeboekt/);
    });
    it('een creditfactuur op factuurnummer vraagt om het retour, en met het retour erop klopt het', async () => {
        const terug = { ...bon, id: '2', bonnummer: 'T1-000002', soort: 'tegenbon', verwijst_naar_bon_id: '1', bedrijfsdag: '2027-01-05', btw: { 9: { incl_cents: -10900, btw_cents: -900 } } };
        const eerste = factuur(1, '2026-12-01'), credit = (desc: string) => factuur(2, '2027-01-05', { items: [{ qty: 1, prijs: -100, btw: 9, desc }] });
        const zonder = nepSupabase({ toonbank_bonnen: [bon, terug], facturen: [eerste, credit(`Credit bij factuur ${eerste.nummer}`)] });
        expect((await laadJaaromzet(zonder, ORG, 2026))).toMatchObject({ totaal: 100 });
        expect((await laadJaaromzet(zonder, ORG, 2027)).kassabonVragen).toEqual([expect.stringContaining('Zet T1-000002 op de creditfactuur')]);
        const met = nepSupabase({ toonbank_bonnen: [bon, terug], facturen: [eerste, credit('Retour T1-000002')] });
        expect(await laadJaaromzet(met, ORG, 2026)).toMatchObject({ totaal: 100, kassabonVragen: [] });
        expect(await laadJaaromzet(met, ORG, 2027)).toMatchObject({ totaal: -100, kassa: -100, facturen: 0, kassabonVragen: [] });
    });
    it('staat er alleen "kassabon" zonder goed nummer, dan vraagt hij erom', async () => {
        const sb = nepSupabase({ toonbank_bonnen: [bon], facturen: [factuur(1, '2026-12-01', { items: [{ qty: 1, prijs: 100, btw: 9, desc: 'Factuur bij kassabon 000001' }] })] });
        expect((await laadAangifteBronnen(sb, ORG, ...Q4)).facturen[0].kassabon?.vraag).toMatch(/geen goed kassabonnummer/);
    });
    it('op een dag die niet meetelt, telt de factuur wel gewoon', async () => {
        const sb = nepSupabase({ toonbank_bonnen: [bon], facturen: [factuur(1, '2026-12-01')], btw_kassa_uitsluitingen: [{ organization_id: ORG, datum: '2026-11-27' }] });
        expect(await laadJaaromzet(sb, ORG, 2026)).toMatchObject({ totaal: 100, kassa: 0, facturen: 100 });
    });
    it('is de bon later teruggeboekt, dan staat hij niet meer in de kassa en telt de factuur gewoon', async () => {
        const terug = { ...bon, id: '2', bonnummer: 'T1-000002', soort: 'tegenbon', verwijst_naar_bon_id: '1', bedrijfsdag: '2026-11-28', btw: { 9: { incl_cents: -10900, btw_cents: -900 } } };
        const sb = nepSupabase({ toonbank_bonnen: [bon, terug], facturen: [factuur(1, '2026-12-01')] });
        expect(await laadJaaromzet(sb, ORG, 2026)).toMatchObject({ totaal: 100, kassa: 0, facturen: 100 });
        expect((await laadAangifteBronnen(sb, ORG, ...Q4)).facturen[0].kassabon?.vraag).toBe('kassabon T1-000001 telt niet mee in de kassa, dus de factuur telt helemaal mee');
    });
    it('is de bon voor een deel teruggeboekt, dan telt wat er overbleef', async () => {
        const terug = { ...bon, id: '2', bonnummer: 'T1-000002', soort: 'tegenbon', verwijst_naar_bon_id: '1', btw: { 9: { incl_cents: -5450, btw_cents: -450 } } };
        const half = factuur(1, '2026-12-01', { items: [{ qty: 1, prijs: 50, btw: 9, desc: 'kassabon T1-000001' }] });
        expect(await laadJaaromzet(nepSupabase({ toonbank_bonnen: [bon, terug], facturen: [half] }), ORG, 2026)).toMatchObject({ totaal: 50, kassa: 50, facturen: 0 });
    });
    it('een bon van een ander bedrijf telt niet', async () => {
        const sb = nepSupabase({ toonbank_bonnen: [{ ...bon, organization_id: 'andere-org' }], facturen: [factuur(1, '2026-12-01')] });
        expect((await laadAangifteBronnen(sb, ORG, ...Q4)).facturen[0].kassabon?.vraag).toBe('kassabon T1-000001 bestaat niet, dus nu telt die verkoop misschien dubbel');
    });
    it('zijn de kassabonnen niet te lezen, dan geen bedrag in plaats van een dubbel bedrag', async () => {
        const sb = nepSupabase({ facturen: [factuur(1, '2026-12-01')] }, { tabelFout: 'toonbank_bonnen' });
        expect((await laadAangifteBronnen(sb, ORG, ...Q4)).fout).toMatch(/Kassabonnen bij facturen niet te lezen/);
        await expect(laadJaaromzet(sb, ORG, 2026)).rejects.toThrow(/niet te lezen/);
    });
});
