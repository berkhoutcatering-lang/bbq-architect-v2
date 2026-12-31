import { describe, expect, it } from 'vitest';
import { leegPaspoort, PRODUCT_VAKJES, type Vakjes } from '@/lib/kantoor/paspoort/vakjes';
import { RUIMTES } from '@/lib/kantoor/ruimtes';
import { bierBlokken, BLADKAMERS, etalageBlokken, factuurBlokken, isBladkamer, keukenBlokken, onderhoudBlokken, ontvangstBlokken, planningBlokken } from './blokken';

const VANDAAG = '2026-12-28';

it('elke kamer op de voordeur heeft inhoud: een eigen scherm of blokken', () => {
    const eigen = ['bestellen', 'bibliotheek', 'cijfers', 'klant', 'planning'];
    expect(RUIMTES.filter((r) => r.id !== 'penthouse').map((r) => r.id).sort()).toEqual([...eigen, ...BLADKAMERS].sort());
    expect(isBladkamer('penthouse')).toBe(false);
});

describe('factuur', () => {
    it('zegt eerlijk wat er niet gelezen is', () => {
        const [b] = factuurBlokken([{ id: 1, winkel: ' ', datum: null, totaal_bedrag: null, rgs_code: null, ai_classify_status: null, voorbelasting_bevestigd: null, created_at: '' }], 1);
        expect(b).toMatchObject({ rechts: '1 nog nakijken', rijen: [{ titel: 'Afzender onbekend', sub: 'Geen datum gelezen, geen bedrag gelezen', rechts: 'Nog nakijken', toon: 'let' }] });
    });
    it('nagekeken is wat het nakijkscherm nagekeken noemt', () => {
        const [b] = factuurBlokken([{ id: 1, winkel: 'Proef', datum: '2027-01-05', totaal_bedrag: 10, rgs_code: 'WKprInh', ai_classify_status: 'manual', voorbelasting_bevestigd: true, created_at: '' }], 0);
        expect(b).toMatchObject({ rechts: undefined, rijen: [{ rechts: 'Nagekeken', toon: 'goed' }] });
    });
});

describe('ontvangst', () => {
    it('noemt nooit een tijd voor een levering, en splitst nog tellen en geteld', () => {
        const b = ontvangstBlokken([{ id: 'o', naam: 'Proef', sent_at: '2026-12-27T23:30:00Z', regels: 1 }], [
            { id: 'a', status: 'concept', leverancier_naam: null, datum: null, geboekt_at: null, created_at: '2026-12-28T08:00:00Z' }, { id: 'b', status: 'geboekt', leverancier_naam: 'X', datum: null, geboekt_at: '2026-12-20T08:00:00Z', created_at: '2026-12-20T08:00:00Z' }]);
        expect(b.map((x) => [x.kop, x.rijen.length])).toEqual([['Nog uitpakken', 1], ['Besteld en onderweg', 1], ['Eerder binnen', 1]]);
        expect(b[1].rijen[0].sub).toBe('Besteld op maandag 28 december, 1 product. Hoe laat hij komt is niet bekend.');
        expect(ontvangstBlokken([], []).map((x) => x.kop)).toEqual(['Besteld en onderweg', 'Eerder binnen']);
    });
});

describe('keuken', () => {
    const k = (id: number, dag: string, klaar = false) => ({ id, dag, tekst: `klus ${id}`, klaar });
    it('deze week, en wat te laat is blijft staan tot het klaar is', () => {
        const [b] = keukenBlokken([k(1, '2026-12-26'), k(2, '2026-12-26', true), k(3, '2026-12-29'), k(4, '2027-01-03', true), k(5, '2027-01-04')], 2, VANDAAG);
        expect(b.rijen.map((r) => [r.id, r.toon])).toEqual([['klus-1', 'fout'], ['klus-3', undefined], ['klus-4', 'goed']]);
        expect(b).toMatchObject({ rechts: '1 van 3 klaar', meer: { tekst: '2 klussen nog op een dag zetten', href: '/kantoor/week' } });
    });
    it('leeg betekent iets anders als er nog verdeeld moet worden', () => {
        expect(keukenBlokken([], 1, VANDAAG)[0].leeg).toContain('verdeeld');
        expect(keukenBlokken([], 0, VANDAAG)[0].leeg).toContain('niets te maken');
    });
});

describe('etalage', () => {
    it('dicht en uitverkocht vragen aandacht; anders staat er dat het gewoon is', () => {
        const [b, f] = etalageBlokken({ live: 2, klaar: [{ id: 'p', naam: 'Worst' }], klaarTotaal: 9, dicht: { reden: 'We staan op locatie', tot: '2026-12-29T16:00:00Z' }, uitverkocht: ['texas-bbq'] });
        expect(b.rijen.map((r) => r.titel)).toEqual(['2 producten met een eigen pagina', 'De site zegt dat je dicht bent', '1 product staat op uitverkocht']);
        expect(b.rijen[1].sub).toMatch(/^We staan op locatie, tot dinsdag 29 december/);
        expect(f.meer).toEqual({ tekst: 'Nog 3 bekijken', href: '/verkoop/webshop' });
        expect(etalageBlokken({ live: 1, klaar: [], klaarTotaal: 0, dicht: null, uitverkocht: [] })[0].rijen).toHaveLength(2);
    });
});

describe('bierkenner', () => {
    const p = (naam: string, klaar: readonly string[], concept: string[] = []) => ({ product_id: naam, naam, updated_at: '', vakjes: { ...leegPaspoort(), ...Object.fromEntries([...klaar.map((k) => [k, { status: 'klaar' }]), ...concept.map((k) => [k, { status: 'concept' }])]) } as Vakjes });
    it('klaar is pas klaar als alles goedgekeurd is; wat het verst is staat bovenaan', () => {
        const [b] = bierBlokken([p('Af', PRODUCT_VAKJES), p('Leeg', []), p('Bijna', PRODUCT_VAKJES.filter((k) => k !== 'hb_cijfer'))]);
        expect(b.rechts).toBe('1 van 3 klaar');
        expect(b.rijen.map((r) => [r.titel, r.rechts])).toEqual([['Bijna', 'Niet af'], ['Leeg', 'Niet af'], ['Af', 'Klaar']]);
        expect(b.rijen[0].sub).toBe(`${PRODUCT_VAKJES.length - 1} van ${PRODUCT_VAKJES.length} ingevuld, van jou: cijfer`);
    });
    it('een concept van het kantoor telt als nakijken, niet als ingevuld', () => {
        expect(bierBlokken([p('X', [], ['stijl', 'alcohol'])])[0].rijen[0].sub).toContain('0 van 10 ingevuld, 2 nog nakijken');
    });
});

describe('onderhoud', () => {
    const bol = (kleur: 'groen' | 'rood' | 'oranje' | 'grijs') => ({ taak: kleur, wat: `Taak ${kleur}`, kleur, reden: 'omdat', laatsteRun: null, laatsteGelukt: null, fout: null });
    it('één rode taak maakt de regel rood en noemt hem', () => {
        const [, b] = onderhoudBlokken({ koppelingen: [], op: null, bolletjes: [bol('groen'), bol('oranje'), bol('rood')], maandEur: 1.5, maand: 'december' });
        expect(b.rijen[0]).toMatchObject({ rechts: '2 nakijken', toon: 'fout', sub: '1 van 3 lopen goed' });
        expect(b.rijen.map((r) => r.id)).toEqual(['taken', 'taak-oranje', 'taak-rood', 'kosten', 'voorbeeld']);
        /* Niet terug naar deze kamer: de uitleg staat op het onderhoudsscherm. */
        expect(b.rijen[1].href).toBe('/systeem/onderhoud');
    });
    it('een taak die nog niet aan de beurt was telt niet als nakijken en niet als goed', () => {
        const [, b] = onderhoudBlokken({ koppelingen: [], op: null, bolletjes: [bol('groen'), bol('grijs')], maandEur: 0, maand: 'december' });
        expect(b.rijen[0]).toMatchObject({ rechts: 'Werkt', toon: 'goed', sub: 'Alle 1 lopen op tijd, 1 nog niet gelopen' });
        expect(b.rijen.map((r) => r.id)).toEqual(['taken', 'kosten', 'voorbeeld']);
    });
    it('alles goed blijft één regel; niet gekoppeld is geen storing', () => {
        const [k, b] = onderhoudBlokken({ koppelingen: [{ naam: 'Metricool', kleur: 'grijs', zin: 'Nog niet gekoppeld.' }], op: '2026-12-28T05:00:00Z', bolletjes: [bol('groen')], maandEur: 0, maand: 'december' });
        expect(k.rijen[0]).toMatchObject({ rechts: 'Niet gekoppeld', toon: undefined });
        expect(b.rijen.map((r) => r.id)).toEqual(['taken', 'kosten', 'voorbeeld']);
    });
});

it('planning: drie dagen, met de hele planning onderaan', () => {
    const b = planningBlokken([{ dag: VANDAAG, regels: [], afhalen: 0 }, { dag: '2026-12-29', regels: [], afhalen: 0 }], VANDAAG);
    expect(b.map((x) => [x.kop, x.meer?.href])).toEqual([['Vandaag', undefined], ['Morgen', '/kantoor/planning']]);
});
