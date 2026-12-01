/**
 * Voorraad aan, V1: "Verkocht zonder voorraad". Aan de Toonbank verkocht,
 * maar er ging niets af — nooit stil, en niet met terugwerkende kracht.
 * Opdracht: docs/OPDRACHT-BBQ-ARCHITECT-VOORRAAD-AAN.md §3 V1.
 */
import { describe, expect, it } from 'vitest';
import { MELDINGSOORTEN, verkochtZonderVoorraadMeldingen, verschil, type Melding, type VerkoopRegel } from './meldingRegels';

const AAN = '2026-12-07T08:00:00Z';
const prod = (id: string, naam: string, voorraad: number | null) => ({ id, naam, voorraad, actief: true });
const regel = (over: Partial<VerkoopRegel>): VerkoopRegel => ({
    gebeurd_at: '2026-12-08T10:00:00Z', naam: 'Mr. Hop', aantal: 1, bedrag_cents: 350,
    artikel_id: 'a-mrhop', open_prijs_groep: null, prijs_bron: 'catalogus', voorraad_status: 'niet_bijgehouden', product_ids: ['p-mrhop'],
    ...over,
});

describe('verkocht zonder voorraad', () => {
    it('staat de voorraad nog niet aan (nog nooit iets geboekt), dan zegt het niets', () => {
        expect(verkochtZonderVoorraadMeldingen([prod('p-mrhop', 'Mr. Hop', null)], [regel({})], null)).toEqual([]);
    });

    it('niet met terugwerkende kracht: bonnen van vóór de eerste boeking tellen niet', () => {
        const m = verkochtZonderVoorraadMeldingen([prod('p-mrhop', 'Mr. Hop', null)], [regel({ gebeurd_at: '2026-12-06T10:00:00Z' })], AAN);
        expect(m).toEqual([]);
    });

    it('product nog niet geteld: één melding per product, met hoe vaak en sinds wanneer', () => {
        const m = verkochtZonderVoorraadMeldingen([prod('p-mrhop', 'Mr. Hop', null)], [
            regel({ aantal: 2, gebeurd_at: '2026-12-09T10:00:00Z' }),
            regel({ aantal: 1, gebeurd_at: '2026-12-08T10:00:00Z' }),
        ], AAN);
        expect(m).toHaveLength(1);
        expect(m[0]).toMatchObject({ bron: 'winkel', item_id: 'p-mrhop', soort: 'verkocht_zonder_voorraad', titel: 'Verkocht zonder voorraad: Mr. Hop' });
        expect(m[0].tekst).toContain('3× verkocht aan de Toonbank sinds di 8 dec');
        expect(m[0].tekst).toContain('nog nooit binnen gescand');
        expect(m[0].link).toBe('/voorraad/winkel?product=p-mrhop');
    });

    it('zodra het product bijgehouden wordt (gescand of geteld), hoort de melding weg', () => {
        const m = verkochtZonderVoorraadMeldingen([prod('p-mrhop', 'Mr. Hop', 12)], [regel({})], AAN);
        expect(m).toEqual([]);
    });

    it('geboekt, tekort gecorrigeerd of vóór de telling: geen "zonder voorraad"', () => {
        const m = verkochtZonderVoorraadMeldingen([prod('p-mrhop', 'Mr. Hop', null)], [
            regel({ voorraad_status: 'geboekt' }), regel({ voorraad_status: 'tekort_gecorrigeerd' }), regel({ voorraad_status: 'voor_telling' }),
        ], AAN);
        expect(m).toEqual([]);
    });

    it('een artikel zonder voorraadproduct: één melding per artikel', () => {
        const m = verkochtZonderVoorraadMeldingen([], [
            regel({ artikel_id: 'a-bon', naam: 'Cadeaubon-doosje', product_ids: [], voorraad_status: 'nvt' }),
            regel({ artikel_id: 'a-bon', naam: 'Cadeaubon-doosje', product_ids: [], voorraad_status: 'nvt' }),
        ], AAN);
        expect(m).toHaveLength(1);
        expect(m[0]).toMatchObject({ bron: 'artikel', item_id: 'a-bon' });
        expect(m[0].tekst).toContain('hangt aan geen voorraadproduct');
    });

    it('open prijs: per groep, met het aantal regels en het bedrag', () => {
        const m = verkochtZonderVoorraadMeldingen([], [
            regel({ artikel_id: null, open_prijs_groep: 'Vlees', naam: 'Vlees', bedrag_cents: 1250, product_ids: [], prijs_bron: 'open_prijs', voorraad_status: 'nvt' }),
            regel({ artikel_id: null, open_prijs_groep: 'vlees', naam: 'Vlees', bedrag_cents: 840, product_ids: [], prijs_bron: 'open_prijs', voorraad_status: 'nvt' }),
            regel({ artikel_id: null, open_prijs_groep: 'Kaas', naam: 'Kaas', bedrag_cents: 500, product_ids: [], prijs_bron: 'open_prijs', voorraad_status: 'nvt' }),
        ], AAN);
        expect(m.map((x) => x.item_id).sort()).toEqual(['open:kaas', 'open:vlees']);
        const vlees = m.find((x) => x.item_id === 'open:vlees')!;
        expect(vlees.titel).toBe('Verkocht zonder voorraad: open prijs Vlees');
        expect(vlees.tekst).toMatch(/^2 regels met open prijs \(€\s?20,90\)/);
    });

    it('een Veerbeek-pakje (prijscode) telt per pakje: geen melding', () => {
        const m = verkochtZonderVoorraadMeldingen([], [regel({ prijs_bron: 'prijscode', product_ids: [], voorraad_status: 'nvt' })], AAN);
        expect(m).toEqual([]);
    });

    it('een tegenbon verkoopt niets: geen melding', () => {
        expect(verkochtZonderVoorraadMeldingen([prod('p-mrhop', 'Mr. Hop', null)], [regel({ aantal: -1 })], AAN)).toEqual([]);
    });

    it('één melding, ook na tien bonnen (de staat houdt hem vast)', () => {
        let aan: Pick<Melding, 'bron' | 'item_id' | 'soort'>[] = [];
        let gemaakt = 0;
        const regels: VerkoopRegel[] = [];
        for (let i = 0; i < 10; i++) {
            regels.push(regel({}));
            const { nieuw } = verschil(aan, verkochtZonderVoorraadMeldingen([prod('p-mrhop', 'Mr. Hop', null)], regels, AAN), () => true);
            gemaakt += nieuw.length;
            aan = [...aan, ...nieuw];
        }
        expect(gemaakt).toBe(1);
    });

    it('de soort is bekend (en staat dus ook in de database-check)', () => {
        expect(MELDINGSOORTEN).toContain('verkocht_zonder_voorraad');
    });
});
