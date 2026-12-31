import { describe, expect, it } from 'vitest';
import { artikelenUit, maakVoorstellen, vooraf, type Bon } from './bonregels';
import { naamSleutels, naamUitMail, trekGelijk } from './leveranciers';
import { perLeverancier, prijswijzigingen } from './overzicht';

/* Alles verzonnen: geen echte bonnen, leveranciers of prijzen. */
const bon = (id: number, winkel: string | null, leverancier_id: number | null = null, prijs = 10): Bon => ({
    id, winkel, leverancier_id, datum: `2026-12-${String(id).padStart(2, '0')}`, netto: prijs, totaal: prijs * 1.09,
    regels: [{ naam: 'Proefzout', unit: 'stuks', prijs, aantal: 1, totaal: prijs, btw_pct: 9 }],
});
const eigen = ['Vuur & Vlam', 'proefkokerij'];

describe('zelfde leverancier', () => {
    const zelfde = (a: string, b: string) => naamSleutels(a).some((x) => naamSleutels(b).includes(x));
    it('ziet spaties, rechtsvorm, & en volgorde niet als verschil', () => {
        expect(zelfde('De Proef Handel', 'De Proefhandel B.V.')).toBe(true);
        expect(zelfde('Noord Zuid Rubs & Zout', 'noord zuid rubs and zout')).toBe(true);
        expect(zelfde('Slagerij Proef / Jansma', 'Jansma (Slagerij Proef)')).toBe(true);
        expect(zelfde('Proefhandel V.O.F.', 'Proefhandel')).toBe(true);
    });
    it('houdt namen die alleen lijken apart', () => {
        expect(zelfde('Proefhandel Noord', 'Proefhandel Zuid')).toBe(false);
        expect(zelfde('Proefhandel', 'Proefhandel Ierland')).toBe(false);
        expect(zelfde('Slagerij De Proef', 'Slagerij Proef')).toBe(false);
        expect(zelfde('Het Proefhuis', 'Proefhuis')).toBe(false);
        expect(naamSleutels('B.V.')).toEqual([]);
    });
    it('hangt een bon zonder nummer onder de kaart met dezelfde naam, en dubbele kaarten onder de laagste', () => {
        const g = trekGelijk([bon(1, 'Proefhandel BV'), bon(2, null, 7), bon(3, 'iets', 9)], new Map([[9, 'proef handel'], [7, 'Proefhandel']]), eigen);
        expect(g.bonnen.map((b) => b.leverancier_id)).toEqual([7, 7, 7]);
        expect(g.nummer(9)).toBe(7);
        expect(g.nummer(null)).toBeNull();
        const u = perLeverancier(g.bonnen, g.leveranciers, ['2026-12']);
        expect(u.rijen).toMatchObject([{ naam: 'Proefhandel', bonnen: 3, cents: 3000 }]);
    });
    it('gebruikt zonder kaart de naam van de oudste bon', () => {
        const g = trekGelijk([bon(2, 'Jansma (Slagerij Proef)'), bon(1, 'Slagerij Proef / Jansma'), bon(3, null)], new Map(), eigen);
        expect(g.bonnen.map((b) => b.winkel)).toEqual(['Slagerij Proef / Jansma', 'Slagerij Proef / Jansma', null]);
        expect(g.eigenNaam).toBe(0);
    });
});

describe('je eigen naam is geen leverancier', () => {
    const g = trekGelijk([bon(1, 'Vuur en Vlam'), bon(2, null, 5, 20), bon(3, 'Proefkokerij'), bon(4, 'Echte Handel', 5), bon(5, 'Vuur & Vlam', 6)], new Map([[5, 'vuur&vlam'], [6, 'Andere Handel']]), eigen);
    it('telt de bon mee als leverancier onbekend', () => {
        expect(g.eigenNaam).toBe(3);
        expect(g.bonnen.map((b) => [b.leverancier_id, b.winkel])).toEqual([[null, null], [null, null], [null, null], [null, 'Echte Handel'], [6, 'Vuur & Vlam']]);
        expect(perLeverancier(g.bonnen, g.leveranciers, ['2026-12']).rijen.find((r) => r.naam === 'Leverancier onbekend')).toMatchObject({ bonnen: 3, cents: 4000 });
    });
    it('zet zo een prijs nooit vooraf aan, en vergelijkt hem niet met een andere onbekende', () => {
        const artikelen = artikelenUit(g.bonnen.slice(0, 3), g.leveranciers);
        const { voorstellen: [v] } = maakVoorstellen(artikelen, [{ id: 'p', naam: 'Proefzout', type: 'overig', eenheid: 'stuk', prijs_per: 1, winkelprijs_incl_cents: null, inkoop_excl_cents: null, btw_pct: 9, leverancier_id: null }]);
        expect(v.letOp).toEqual(['leverancier onbekend, kijk op de bon']);
        expect(vooraf(v)).toBe(false);
        expect(prijswijzigingen(artikelen, '2026-01-01')).toEqual([]);
    });
    it('leest een bedrijfsnaam uit het mailadres, maar niet uit "info"', () => {
        expect(naamUitMail('proef.kokerij@voorbeeld.nl')).toBe('proefkokerij');
        expect(naamUitMail('info@voorbeeld.nl')).toBeNull();
        expect(naamUitMail(null)).toBeNull();
    });
});
