import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { aandeelTekst, geldigePeriode, isCadeaubon, maandagVan, telIngetikt, wekenTot, type KassaArtikelRij, type KassaRegelRij } from './ingetikt';
import { laadIngetikt } from './ingetiktLaden';

/* Verzonnen bonnen. Woensdag 14 januari 2026 is "vandaag". */
const VANDAAG = '2026-01-14';
const WEKEN = wekenTot(VANDAAG, 4);

const regel = (o: Partial<KassaRegelRij> = {}): KassaRegelRij => ({
    bon_id: 'b1', bedrijfsdag: '2026-01-13', bonsoort: 'verkoop', status: 'afgerond', kanaal: 'winkel', soort: 'verkoop',
    naam: 'Open ingave', prijs_bron: 'open_prijs', artikel_id: null, aantal: 1, stuk_cents: 300, bedrag_cents: 300, btw_pct: [9], ...o,
});
const gescand = (o: Partial<KassaRegelRij> = {}) => regel({ naam: 'Worst', prijs_bron: 'catalogus', artikel_id: 'a1', stuk_cents: 700, bedrag_cents: 700, ...o });
const artikel = (o: Partial<KassaArtikelRij> = {}): KassaArtikelRij => ({ naam: 'Mosterd', prijs_cents: 300, actief: true, kanalen: ['toonbank'], verkoop_per: 'stuk', ...o });
const tel = (rijen: KassaRegelRij[], artikelen: KassaArtikelRij[] | null = []) => telIngetikt(rijen, artikelen, WEKEN, VANDAAG);

describe('ingetikt: aandeel van de omzet', () => {
    it('rekent met geld, regels en bonnen', () => {
        const u = tel([regel(), gescand(), gescand({ bon_id: 'b2' })]);
        expect(u).toMatchObject({ omzet_cents: 1700, ingetikt_cents: 300, regels: 3, regels_ingetikt: 1, bonnen: 2, bonnen_ingetikt: 1 });
        expect(aandeelTekst(u.aandeel)).toBe('18%');
    });

    it('rondt bijna niets en bijna alles niet af naar 0% of 100%', () => {
        expect([0, 0.3, 1, 59.5, 99.7, 100, null].map(aandeelTekst)).toEqual(['0%', '< 1%', '1%', '60%', '> 99%', '100%', '—']);
    });

    it('een retour op iets anders geeft nooit meer dan 100%', () => {
        const u = tel([regel({ stuk_cents: 1000, bedrag_cents: 1000 }), gescand({ bon_id: 't1', bonsoort: 'tegenbon', aantal: -1, bedrag_cents: -800 })]);
        expect(u.aandeel).toBeNull();
        expect(u.weken.at(-1)).toMatchObject({ aandeel: null, verkocht: true });
    });

    it('alleen evenement, cadeaubon of retour: er is wel iets binnen', () => {
        for (const r of [regel({ kanaal: 'event' }), regel({ naam: 'Kadobon' }), regel({ bonsoort: 'tegenbon', aantal: -1, bedrag_cents: -300 })]) expect(tel([r]).gezien).toBe(1);
        expect(tel([]).gezien).toBe(0);
    });

    it('een verkochte en teruggenomen cadeaubon komt op nul uit', () => {
        const u = tel([regel({ naam: 'Kadobon', bedrag_cents: 2500 }), regel({ naam: 'Kadobon', bonsoort: 'tegenbon', aantal: -1, bedrag_cents: -2500 })]);
        expect(u.cadeaubonnen).toMatchObject({ keer: 1, cents: 0 });
        expect(u.omzet_cents).toBe(0);
    });

    it('zonder verkoop is het aandeel onbekend, niet nul', () => {
        const u = tel([]);
        expect(u.aandeel).toBeNull();
        expect(u.weken).toEqual([]);
    });

    it('alles gescand is wel echt nul', () => {
        expect(tel([gescand()]).aandeel).toBe(0);
    });

    it('sticker, prijscode en bestelling zijn herkend', () => {
        for (const prijs_bron of ['sticker', 'prijscode', 'bestelling']) {
            const u = tel([gescand({ prijs_bron })]);
            expect(u.regels_ingetikt).toBe(0);
            expect(u.herkomst_onbekend.keer).toBe(0);
        }
    });

    it('zonder prijsbron en zonder artikel is de herkomst onbekend, maar het blijft omzet', () => {
        const u = tel([gescand({ prijs_bron: null, artikel_id: null })]);
        expect(u.herkomst_onbekend).toEqual({ keer: 1, cents: 700 });
        expect(u.omzet_cents).toBe(700);
        expect(u.ingetikt_cents).toBe(0);
    });
});

describe('ingetikt: een verplaatsing van geld is geen omzet', () => {
    it('betaling, statiegeld en restbetaling tellen niet mee', () => {
        const u = tel([gescand(), ...['betaling', 'statiegeld', 'order_rest'].map((soort) => regel({ soort, bedrag_cents: 5000 }))]);
        expect(u.omzet_cents).toBe(700);
        expect(u.ingetikt_cents).toBe(0);
    });

    it('een ingetikte cadeaubon staat apart en telt nergens mee', () => {
        const u = tel([regel({ naam: 'Kadobon 25 euro', stuk_cents: 2500, bedrag_cents: 2500 }), gescand({ bon_id: 'b2' })]);
        expect(u.cadeaubonnen).toEqual({ keer: 1, cents: 2500, dagen: ['2026-01-13'] });
        expect(u).toMatchObject({ omzet_cents: 700, ingetikt_cents: 0, regels: 1, bonnen: 1 });
        expect(u.bedragen).toEqual([]);
    });

    it('herkent de schrijfwijzen, maar geen product waar een cadeaubon in zit', () => {
        for (const n of ['Kado bon 2x10 euro', 'cadeaubon', 'Cadeau-bon 10', '2x kadobonnen', 'Waardebon', 'tegoedbon', '25 euro kadobon', 'Winkel cadeaubon', 'Cadeaukaart 25', 'Giftcard', 'Cadobon', 'Cadeaubonnetje', 'Dinerbon']) expect(isCadeaubon(n), n).toBe(true);
        for (const n of ['Open ingave', 'Kerstpakket met cadeaubon', 'Kado bonbons', 'Cadeaubon doosje', 'Cadeaupapier', null]) expect(isCadeaubon(n), String(n)).toBe(false);
    });

    it('een geannuleerde bon telt niet, een evenement staat apart', () => {
        const u = tel([regel({ status: 'geannuleerd' }), regel({ kanaal: 'event', bedrag_cents: 900 })]);
        expect(u.omzet_cents).toBe(0);
        expect(u.evenement).toEqual({ keer: 1, cents: 900 });
    });
});

describe('ingetikt: welke bedragen komen terug', () => {
    it('telt keer, stuks, dagen, laatste dag en geld per bedrag, vaakst eerst', () => {
        const u = tel([
            regel({ stuk_cents: 695, bedrag_cents: 695 }),
            regel({ bon_id: 'b2', aantal: 2, bedrag_cents: 600 }),
            regel({ bon_id: 'b3', bedrijfsdag: '2026-01-10' }),
        ]);
        expect(u.bedragen).toEqual([
            { stuk_cents: 300, keer: 2, stuks: 3, dagen: 2, laatst: '2026-01-13', cents: 900, artikelen: [] },
            { stuk_cents: 695, keer: 1, stuks: 1, dagen: 1, laatst: '2026-01-13', cents: 695, artikelen: [] },
        ]);
    });

    it('een retour gaat van het geld af en telt niet als keer', () => {
        const u = tel([regel(), regel({ bon_id: 'b2' }), regel({ bon_id: 't1', bonsoort: 'tegenbon', aantal: -1, bedrag_cents: -300 })]);
        expect(u.bedragen[0]).toMatchObject({ keer: 2, stuks: 2, cents: 300 });
        expect(u).toMatchObject({ omzet_cents: 300, regels: 2, bonnen: 2 });
    });

    it('noemt alleen actieve kassa-artikelen met precies deze stuksprijs', () => {
        const u = tel([regel()], [
            artikel({ naam: 'Zout' }), artikel(), artikel({ naam: 'Oud', actief: false }), artikel({ naam: 'Web', kanalen: ['webshop'] }),
            artikel({ naam: 'Kaas', verkoop_per: 'kg' }), artikel({ naam: 'Duurder', prijs_cents: 301 }), artikel({ naam: 'Leeg', prijs_cents: null }),
        ]);
        expect(u.bedragen[0].artikelen).toEqual(['Mosterd', 'Zout']);
    });

    it('zonder geladen artikelen is het onbekend, niet "geen artikel"', () => {
        expect(tel([regel()], null).bedragen[0].artikelen).toBeNull();
    });

    it('zonder stuksprijs komt een regel niet bij een verzonnen bedrag', () => {
        const u = tel([regel({ stuk_cents: null, bedrag_cents: 450 })]);
        expect(u.bedragen).toEqual([]);
        expect(u.zonder_stukprijs).toEqual({ keer: 1, cents: 450 });
        expect(u.ingetikt_cents).toBe(450);
    });

    it('telt de btw-tarieven van de ingetikte regels', () => {
        expect(tel([regel(), regel(), regel({ btw_pct: [21] }), gescand({ btw_pct: [21] })]).btw).toEqual([{ pct: 9, keer: 2 }, { pct: 21, keer: 1 }]);
    });
});

describe('ingetikt: weken', () => {
    it('een week begint op maandag, ook over de jaarwisseling', () => {
        expect(maandagVan('2026-01-12')).toBe('2026-01-12');
        expect(maandagVan('2026-01-18')).toBe('2026-01-12');
        expect(maandagVan('2026-01-01')).toBe('2025-12-29');
        expect(WEKEN).toEqual(['2025-12-22', '2025-12-29', '2026-01-05', '2026-01-12']);
    });

    it('laat weken vóór de eerste verkoop weg en houdt een lege week ertussen als onbekend', () => {
        const u = tel([regel({ bedrijfsdag: '2025-12-30' }), gescand()]);
        expect(u.weken.map((w) => [w.maandag, w.aandeel, w.loopt])).toEqual([
            ['2025-12-29', 100, false], ['2026-01-05', null, false], ['2026-01-12', 0, true],
        ]);
    });

    it('telt niets van buiten de gekozen weken', () => {
        expect(tel([regel({ bedrijfsdag: '2025-12-21' })]).omzet_cents).toBe(0);
    });

    it('een onbekende periode wordt 4 weken', () => {
        expect(geldigePeriode(undefined).weken).toBe(4);
        expect(geldigePeriode('99').weken).toBe(4);
        expect(geldigePeriode('13').weken).toBe(13);
    });
});

/** Een nep-database die per tabel pagina's geeft en elke aanroep bijhoudt. */
function nep(tabellen: Record<string, { rijen?: unknown[]; foutVanaf?: number; perKeer?: number }>) {
    const aanroepen: string[] = [];
    const sb = {
        from(tabel: string) {
            const t = tabellen[tabel] ?? {};
            const q: Record<string, unknown> = {};
            for (const m of ['select', 'eq', 'in', 'gte', 'order', 'limit']) q[m] = (...a: unknown[]) => { aanroepen.push(`${tabel}.${m}(${a.map(String).join(',')})`); return q; };
            /* Een telling wacht je direct af. */
            q.then = (klaar: (v: unknown) => void) => klaar(t.foutVanaf === 0 ? { count: null, error: { message: 'stuk' } } : { count: (t.rijen ?? []).length, error: null });
            q.range = async (van: number, tot: number) => {
                if (t.foutVanaf !== undefined && van >= t.foutVanaf) return { data: null, error: { message: 'stuk' } };
                return { data: (t.rijen ?? []).slice(van, Math.min(tot + 1, van + (t.perKeer ?? 1000))), error: null };
            };
            q.maybeSingle = async () => ({ data: (t.rijen ?? [])[0] ?? null, error: null });
            return q;
        },
    } as unknown as SupabaseClient;
    return { sb, aanroepen };
}
const dbRij = { bon_id: 'b1', soort: 'verkoop', naam: 'Open ingave', prijs_bron: 'open_prijs', artikel_id: null, aantal: '2', stuk_cents: 300, bedrag_cents: 600, btw: [{ pct: 9 }], toonbank_bonnen: { bedrijfsdag: '2026-01-13', soort: 'verkoop', status: 'afgerond', kanaal: 'winkel' } };

describe('ingetikt: laden', () => {
    it('haalt meer dan 1000 regels op en vraagt alleen de eigen organisatie', async () => {
        const { sb, aanroepen } = nep({ toonbank_bon_regels: { rijen: Array(2300).fill(dbRij) } });
        const u = await laadIngetikt(sb, 'org-1', '2025-12-22');
        expect(u.regels).toHaveLength(2300);
        expect(u.regels![0]).toEqual(regel({ aantal: 2, bedrag_cents: 600 }));
        for (const t of ['toonbank_bon_regels', 'winkel_artikelen', 'toonbank_bonnen']) expect(aanroepen).toContain(`${t}.eq(organization_id,org-1)`);
        expect(aanroepen).toContain('toonbank_bon_regels.gte(toonbank_bonnen.bedrijfsdag,2025-12-22)');
        expect(u.laatsteBon).toBeNull();
    });

    it('mist niets als de database minder rijen per keer geeft', async () => {
        const { sb } = nep({ toonbank_bon_regels: { rijen: Array(1100).fill(dbRij), perKeer: 500 }, toonbank_journaal: { rijen: [1, 2] } });
        const u = await laadIngetikt(sb, 'org-1', '2025-12-22');
        expect(u.regels).toHaveLength(1100);
        expect(u.wachtend).toBe(2);
    });

    it('geeft bij een fout halverwege geen halve telling', async () => {
        const stil = vi.spyOn(console, 'error').mockImplementation(() => {});
        const { sb } = nep({ toonbank_bon_regels: { rijen: Array(2300).fill(dbRij), foutVanaf: 1000 }, winkel_artikelen: { foutVanaf: 0 }, toonbank_journaal: { foutVanaf: 0 } });
        const u = await laadIngetikt(sb, 'org-1', '2025-12-22');
        expect(u.regels).toBeNull();
        expect(u.artikelen).toBeNull();
        expect(u.wachtend).toBeNull();
        stil.mockRestore();
    });
});
