import { describe, expect, it } from 'vitest';
import { mailTelling, toonbankOmzet, webshopOmzet } from './vandaagCijfers';

const nu = new Date('2026-12-08T12:00:00Z');
const dagenTerug = (n: number) => new Date(nu.getTime() - n * 86_400_000).toISOString();

describe('webshopOmzet', () => {
    it('telt alleen betaalde bestellingen van de laatste 30 dagen', () => {
        const r = webshopOmzet([
            { status: 'betaald', totaal_cents: 1000, betaald_at: dagenTerug(2), created_at: dagenTerug(2) },
            { status: 'betaald', totaal_cents: 2500, betaald_at: dagenTerug(29), created_at: dagenTerug(29) },
            { status: 'betaald', totaal_cents: 9999, betaald_at: dagenTerug(31), created_at: dagenTerug(31) },
            { status: 'geannuleerd', totaal_cents: 5000, betaald_at: null, created_at: dagenTerug(1) },
        ], nu);
        expect(r).toEqual({ cents: 3500, aantal: 2 });
    });

    it('valt terug op de aanmaakdatum als de betaaldatum ontbreekt', () => {
        expect(webshopOmzet([{ status: 'betaald', totaal_cents: 700, betaald_at: null, created_at: dagenTerug(3) }], nu)).toEqual({ cents: 700, aantal: 1 });
    });

    it('geeft null als er niets te tellen valt, zodat er geen verzonnen nul staat', () => {
        expect(webshopOmzet(null, nu)).toBeNull();
    });
});

describe('toonbankOmzet', () => {
    it('telt afgeronde bonnen van de laatste 7 dagen', () => {
        const r = toonbankOmzet([
            { status: 'afgerond', omzet_incl_cents: 1200, gebeurd_at: dagenTerug(1) },
            { status: 'afgerond', omzet_incl_cents: 800, gebeurd_at: dagenTerug(6.9) },
            { status: 'afgerond', omzet_incl_cents: 500, gebeurd_at: dagenTerug(8) },
            { status: 'geannuleerd', omzet_incl_cents: 400, gebeurd_at: dagenTerug(1) },
        ], nu);
        expect(r).toEqual({ cents: 2000, aantal: 2 });
    });

    it('geeft null zonder gegevens', () => {
        expect(toonbankOmzet(null, nu)).toBeNull();
    });
});

describe('mailTelling', () => {
    it('telt open mail per map en laat overig en verstuurd buiten het totaal', () => {
        const r = mailTelling([
            { map: 'aanvragen' }, { map: 'aanvragen' }, { map: 'vragen' }, { map: 'facturen' },
            { map: 'overig' }, { map: 'overig' }, { map: 'verstuurd' },
        ]);
        expect(r).toEqual({
            totaal: 4,
            mappen: [
                { map: 'aanvragen', naam: 'Aanvragen', aantal: 2 },
                { map: 'offertes', naam: 'Offertes', aantal: 0 },
                { map: 'facturen', naam: 'Facturen betalen', aantal: 1 },
                { map: 'vragen', naam: 'Vragen', aantal: 1 },
            ],
        });
    });

    it('geeft null als de mail niet geladen kon worden', () => {
        expect(mailTelling(null)).toBeNull();
    });
});
