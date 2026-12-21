/** Onderdeel 2, blok 1: PRIJS-01 t/m 07, 51 en 52. Per kaart: slaagt en faalt. */
import { describe, expect, it } from 'vitest';
import type { Modus } from '../poortwachterServer';
import { adviseer, keurMarktprijzen, kostprijs, kostprijzenVanFactuur, margeVan, normaliseer, Prijsboek, splitsKorting, statiegeld, vergelijkPrijs } from './prijs';
import { leesTerug, voerUit, type Akkoord } from './uitvoer';

const echt = { modi: new Map<string, Modus>([['drank', 'echt']]), soort: 'drank' };
const schaduw = { modi: new Map<string, Modus>(), soort: 'drank' };

describe('PRIJS-01 Prijsnormalisator', () => {
    it('slaagt: 6240 per doos van 24 = 260 per stuk; per kilo uit gram', () => {
        expect(normaliseer({ nettoCents: 6240, basis: 'eenheid', per: 'stuk', factor: 24 })).toMatchObject({ exact: 260, cents: 260 });
        expect(normaliseer({ nettoCents: 1500, basis: 'eenheid', per: 'kilo', factor: 2500 })).toMatchObject({ exact: 600, per: 'kilo' });
        expect(normaliseer({ nettoCents: 260, basis: 'stuk', per: 'stuk', factor: null })).toMatchObject({ cents: 260 });
    });
    it('faalt: onbekende factor of prijs geeft geen prijs per stuk', () => {
        expect(normaliseer({ nettoCents: 6240, basis: 'eenheid', per: 'stuk', factor: null })).toHaveProperty('wacht');
        expect(normaliseer({ nettoCents: null, basis: 'stuk', per: 'stuk', factor: 24 })).toHaveProperty('wacht');
    });
});

describe('PRIJS-02 Kortingsrekenaar', () => {
    it('slaagt: 10% actie = 234, regulier blijft 260', () => {
        expect(splitsKorting({ regulierCents: 260, pct: 10, tot: '2027-01-31' })).toEqual({ regulierCents: 260, actieCents: 234, tot: '2027-01-31', tijdelijk: true, vraag: null });
    });
    it('faalt: zonder periode tijdelijk, met een vraag; pas blijvend als een mens het zegt', () => {
        const k = splitsKorting({ regulierCents: 260, pct: 10 });
        expect(k).toMatchObject({ regulierCents: 260, tijdelijk: true });
        expect(k.vraag).toBeTruthy();
        expect(splitsKorting({ regulierCents: 260, pct: 10, blijvendVolgensMens: true })).toMatchObject({ regulierCents: 234, tijdelijk: false });
    });
});

describe('PRIJS-03 Kostprijsrekenaar', () => {
    it('slaagt: 12480 + 624 vracht over 48 = 273', () => {
        expect(kostprijs({ regelCents: 12480, stuks: 48, posten: [{ naam: 'vracht', cents: 624 }] })).toMatchObject({ cents: 273, exact: 273, onbekend: [] });
    });
    it('slaagt: vracht naar het bedrag van de regel (B9), op de cent', () => {
        const k = kostprijzenVanFactuur([{ nr: 1, cents: 12480, stuks: 48 }, { nr: 2, cents: 6240, stuks: 24 }], 936);
        expect(k.get(1)).toMatchObject({ cents: 273 });
        expect(k.get(2)).toMatchObject({ opbouw: [{ naam: 'inkoop', cents: 6240 }, { naam: 'vracht', cents: 312 }] });
    });
    it('faalt: onbekende verpakking of vracht staat op onbekend, niet op nul', () => {
        expect(kostprijs({ regelCents: 12480, stuks: 48, posten: [{ naam: 'verpakking', cents: null }] })).toMatchObject({ onbekend: ['verpakking'], opbouw: [{ cents: 12480 }, { cents: null }] });
        expect(kostprijzenVanFactuur([{ nr: 1, cents: 12480, stuks: 48 }], null).get(1)).toMatchObject({ onbekend: ['vracht'] });
        expect(kostprijs({ regelCents: 12480, stuks: null, posten: [] })).toHaveProperty('wacht');
    });
    it('faalt: statiegeld kan niet in de kostprijs', () => {
        expect(() => kostprijs({ regelCents: 100, stuks: 1, posten: [{ naam: 'Statiegeld', cents: 15 }] })).toThrow();
    });
});

describe('PRIJS-04 Prijsvergelijker', () => {
    it('slaagt: 250 → 260 is 10 cent en 4%', () => expect(vergelijkPrijs(260, { cents: 250, bron: 'F-TEST-000' })).toEqual({ soort: 'verschil', cents: 10, pct: 4, vorigeBron: 'F-TEST-000' }));
    it('faalt: geen vorige = eerste inkoop', () => expect(vergelijkPrijs(260, null)).toEqual({ soort: 'eerste_inkoop' }));
});

describe('PRIJS-05 Margerekenaar', () => {
    it('slaagt: 495 incl en 260 = 36%, 409 zonder btw, oranje', () => {
        expect(margeVan({ prijsInclCents: 495, kostprijsCents: 260, btwPct: 21, groep: 'bier' })).toMatchObject({ pct: 36, verkoopExCents: 409, kleur: 'oranje' });
    });
    it('faalt: onbekende kostprijs geeft geen marge; andere groep geen verzonnen kleur', () => {
        expect(margeVan({ prijsInclCents: 495, kostprijsCents: null, btwPct: 21, groep: 'bier' })).toBeNull();
        expect(margeVan({ prijsInclCents: 495, kostprijsCents: 260, btwPct: 9, groep: 'kaas' })!.kleur).toBeNull();
    });
});

describe('PRIJS-06 Prijsadviseur', () => {
    it('slaagt: inkoop 185 en online 379 = 375', () => {
        expect(adviseer({ kostprijs: { exact: 185 }, btwPct: 21, groep: 'bier', onlineCents: 379 })).toMatchObject({ prijsCents: 375, richtprijs: { bron: 'online' }, waarschuwingen: [] });
    });
    it('slaagt: inkoop 260 = 525 (reken 524), 40%, waarschuwing boven € 5, alternatief 495 met 36%', () => {
        const a = adviseer({ kostprijs: { exact: 260 }, btwPct: 21, groep: 'bier' });
        expect(a).toMatchObject({ prijsCents: 525, rekenprijsCents: 524, margePct: 40, waarschuwingen: ['boven jouw grens van € 5'] });
        expect((a as { opties: unknown[] }).opties).toContainEqual({ soort: 'alternatief', prijsCents: 495, margePct: 36 });
    });
    it('slaagt: precies € 5,00 geeft geen waarschuwing', () => expect(adviseer({ kostprijs: { exact: 250 }, btwPct: 21, groep: 'bier', onlineCents: 500 })).toMatchObject({ prijsCents: 500, waarschuwingen: [] }));
    it('slaagt: opties behouden en tijdelijk; lage marge en onbekende kosten waarschuwen', () => {
        const a = adviseer({ kostprijs: { exact: 200, onbekend: ['vracht'] }, btwPct: 21, groep: 'bier', onlineCents: 325, huidigeCents: 395, actie: { kostprijsCents: 140, tot: '2027-01-31' } });
        expect((a as { opties: { soort: string }[] }).opties.map((o) => o.soort)).toEqual(['voorstel', 'behouden', 'tijdelijk']);
        expect((a as { waarschuwingen: string[] }).waarschuwingen).toHaveLength(2);
    });
    it('faalt: lege of nul inkoopprijs geeft geen voorstel; andere groep zonder doelmarge ook niet', () => {
        expect(adviseer({ kostprijs: null, btwPct: 21, groep: 'bier' })).toHaveProperty('wacht');
        expect(adviseer({ kostprijs: { exact: 0 }, btwPct: 21, groep: 'bier' })).toHaveProperty('wacht');
        expect(adviseer({ kostprijs: { exact: 200 }, btwPct: 9, groep: 'kaas' })).toHaveProperty('wacht');
    });
});

describe('PRIJS-07 Prijsbeheerder', () => {
    const opdracht = (versie: number, prijsCents: number) => ({ sleutel: `prijs|blond|v${versie}`, actie: 'prijs', bestemming: 'prijsboek:blond', versie, wijziging: { prijsCents, kanalen: ['toonbank' as const, 'webshop' as const], vanaf: '2026-12-22' } });
    const akkoord = (versie: number): Akkoord => ({ besluitId: `b${versie}`, actie: 'prijs', bestemming: 'prijsboek:blond', versie, door: 'mathijs' });
    it('slaagt: akkoord op 495 = één prijsversie, oude in de historie, catalogus omhoog', () => {
        const boek = new Prijsboek();
        voerUit(opdracht(1, 450), akkoord(1), boek, echt);
        expect(voerUit(opdracht(2, 495), akkoord(2), boek, echt)).toMatchObject({ status: 'uitgevoerd', bestond: false });
        expect(boek.lees()).toMatchObject({ prijsCents: 495, versie: 2 });
        expect(boek.historie.map((v) => v.prijsCents)).toEqual([450]);
        expect(boek.catalogusversie).toBe(2);
        expect(leesTerug('prijs|blond|v2', boek, (s) => s?.prijsCents === 495).status).toBe('bevestigd');
    });
    it('faalt: voorstel intussen gewijzigd, ander doel of geen akkoord = niets', () => {
        const boek = new Prijsboek();
        expect(voerUit(opdracht(2, 525), akkoord(1), boek, echt).status).toBe('verouderd');
        expect(voerUit(opdracht(1, 495), { ...akkoord(1), bestemming: 'prijsboek:tripel' }, boek, echt).status).toBe('akkoord_nodig');
        expect(voerUit(opdracht(1, 495), null, boek, echt).status).toBe('akkoord_nodig');
        expect(boek.versies).toHaveLength(0);
    });
    it('faalt: twee keer aangeboden verandert niets; in schaduw wordt er niet geschreven', () => {
        const boek = new Prijsboek();
        voerUit(opdracht(1, 495), akkoord(1), boek, echt);
        expect(voerUit(opdracht(1, 495), akkoord(1), boek, echt)).toMatchObject({ status: 'uitgevoerd', bestond: true });
        expect(boek.versies).toHaveLength(1);
        const s = new Prijsboek();
        expect(voerUit(opdracht(1, 495), akkoord(1), s, schaduw).status).toBe('schaduw');
        expect(s.versies).toHaveLength(0);
    });
    it('geen antwoord: onzeker, eerst teruglezen, geen tweede prijs', () => {
        const wel = new Prijsboek(); wel.storing = 'na_schrijven';
        expect(voerUit(opdracht(1, 495), akkoord(1), wel, echt).status).toBe('uitvoering_onzeker');
        expect(leesTerug('prijs|blond|v1', wel, (s) => s?.prijsCents === 495).status).toBe('bevestigd');
        const niet = new Prijsboek(); niet.storing = 'voor_schrijven';
        voerUit(opdracht(1, 495), akkoord(1), niet, echt);
        expect(leesTerug('prijs|blond|v1', niet, () => true).status).toBe('goedgekeurd');
    });
});

describe('PRIJS-51 Marktprijszoeker (alleen de keuring, vast antwoord)', () => {
    const vraag = { naam: 'Schoonoorder Blond', brouwer: 'Brouwerij Test', inhoudCl: 33 };
    const p = (n: number, prijs: number, cl = 33) => ({ winkel: `Winkel ${n}`, url: `https://winkel${n}.test/blond`, prijs_incl: prijs, inhoud_cl: cl, stuks: 1 });
    const basis = { verzoekVanMathijs: true, betaald: false, akkoordKosten: false, vraag, datum: '2026-12-21', gezien: [1, 2, 3, 4].map((n) => `https://winkel${n}.test/blond`) };
    it('slaagt: hooguit 3 prijzen met link en datum', () => {
        const u = keurMarktprijzen({ ...basis, ruw: { prijzen: [p(1, 3.75), p(2, 3.79), p(3, 3.95), p(4, 9)] } });
        expect(u).toMatchObject({ soort: 'gevonden', mediaanCents: 379 });
        expect((u as { prijzen: { url: string; datum: string }[] }).prijzen).toHaveLength(3);
        expect((u as { prijzen: { url: string; datum: string }[] }).prijzen.every((x) => x.url && x.datum === '2026-12-21')).toBe(true);
    });
    it('faalt: niets of alleen een andere inhoud = niet gevonden, geen schatting', () => {
        expect(keurMarktprijzen({ ...basis, ruw: { prijzen: [] } }).soort).toBe('niet_gevonden');
        expect(keurMarktprijzen({ ...basis, ruw: { prijzen: [p(1, 5, 75)] } }).soort).toBe('niet_gevonden');
    });
    it('faalt: zonder verzoek, zonder akkoord op kosten of zonder geopende pagina', () => {
        const ruw = { prijzen: [p(1, 3.75), p(2, 3.79)] };
        expect(keurMarktprijzen({ ...basis, ruw, verzoekVanMathijs: false }).soort).toBe('geen_verzoek');
        expect(keurMarktprijzen({ ...basis, ruw, betaald: true }).soort).toBe('akkoord_nodig');
        expect(keurMarktprijzen({ ...basis, ruw, gezien: [] }).soort).toBe('niet_gevonden');
    });
});

describe('PRIJS-52 Statiegeld', () => {
    it('slaagt: 15 cent is een eigen bonregel en telt niet mee in de marge', () => {
        const s = statiegeld(15);
        expect(s).toMatchObject({ bonregel: { cents: 15 }, naarKassa: true });
        const a = adviseer({ kostprijs: { exact: 150 }, btwPct: 21, groep: 'bier', onlineCents: 295 }) as { prijsCents: number; margePct: number };
        expect(a.prijsCents).toBe(295);
        expect(a.margePct).toBe(margeVan({ prijsInclCents: 295, kostprijsCents: 150, btwPct: 21, groep: 'bier' })!.pct);
        expect(statiegeld(0)).toMatchObject({ bonregel: null, naarKassa: true });
    });
    it('faalt: onbekend blijft leeg en gaat niet naar de kassa', () => expect(statiegeld(null)).toMatchObject({ cents: null, naarKassa: false }));
});
