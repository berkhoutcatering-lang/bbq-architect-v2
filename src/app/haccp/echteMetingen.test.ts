/**
 * HACCP toont alleen wat echt gemeten is.
 *
 * Tot december 2026 verving "afronden" de eigen metingen door voorbeeldcijfers,
 * viel een leeg dossier terug op een voorbeeldklus en stond die ook in de
 * NVWA-pdf. Alle gegevens in deze test zijn verzonnen.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { generateNvwaHaccpPdf } from '@/lib/haccpPdf';
import { maakDossier } from '@/lib/haccp/metingen';
import DossierView from './_components/DossierView';
import type { HaccpCheck, HaccpEvent, HaccpLogEntry } from './_data';

const KLUS: HaccpEvent = {
    id: '1', title: 'Proefklus', date: '2027-01-14', servingTime: '18:00', servingHour: 18,
    guests: 20, type: '', status: 'bevestigd',
};
const check = (id: string, over: Partial<HaccpCheck> = {}): HaccpCheck => ({
    id, dishIds: [], type: 'bewaring', label: `Controle ${id}`, target: '≤ 4°C', time: '10:00', hour: 10, risk: 'hoog', enabled: true, ...over,
});
const PLAN = [check('c1'), check('c2'), check('c3', { type: 'kern', target: '≥ 75°C' })];
const EIGEN: Record<string, HaccpLogEntry> = { c1: { at: '09:12', val: '3,4°C', status: 'ok', by: 'Proefkok' } };

const toon = (logEntries: Record<string, HaccpLogEntry>, archiveMode = false, checks = PLAN) =>
    renderToStaticMarkup(createElement(DossierView, { event: KLUS, checks, logEntries, archiveMode, onBack: () => {} }));
const pdfTekst = (logEntries: Record<string, HaccpLogEntry>) => generateNvwaHaccpPdf({ event: KLUS, checks: PLAN, logEntries }).output();

describe('na afronden', () => {
    it('blijven precies de eigen metingen staan', () => {
        const dossier = maakDossier(PLAN, EIGEN);
        expect(dossier.regels.map((r) => r.entry)).toEqual([EIGEN.c1, null, null]);
        expect(dossier).toMatchObject({ ingevuld: 1, nietIngevuld: 2 });
    });
    it('wordt er niets ingevuld als er niets gemeten is', () => {
        expect(maakDossier(PLAN, {})).toMatchObject({ ingevuld: 0, nietIngevuld: 3 });
    });
    it('telt een afwijking, zodat eerst de herstelactie komt', () => {
        expect(maakDossier(PLAN, { c1: { ...EIGEN.c1, status: 'afwijking' } }).afwijkingen).toBe(1);
        expect(maakDossier(PLAN, EIGEN).afwijkingen).toBe(0);
    });
});

describe('dossier op het scherm', () => {
    it('is er niet zonder metingen', () => {
        const html = toon({});
        expect(html).toContain('Er is nog niets gemeten');
        expect(html).not.toContain('Goedgekeurd');
        expect(html).not.toContain('NVWA-rapport downloaden');
    });
    it('toont een niet-ingevulde controle als niet ingevuld', () => {
        const html = toon(EIGEN);
        expect(html).toContain('3,4°C');
        expect(html.match(/Niet ingevuld/g)?.length).toBeGreaterThanOrEqual(2);
    });
    it('toont in het archief geen voorbeeldklussen', () => {
        expect(toon({}, true)).not.toMatch(/Scheveningen|Brasserie Noord|De Vries|Teamuitje/);
    });
});

describe('NVWA-pdf', () => {
    it('kan niet zonder minstens één echte meting', () => {
        expect(() => pdfTekst({})).toThrow(/geen metingen/i);
    });
    it('bevat de eigen meting en noemt de rest niet ingevuld', () => {
        const t = pdfTekst(EIGEN);
        expect(t).toContain('Proefkok');
        expect(t.match(/NIET INGEVULD/g)?.length).toBeGreaterThanOrEqual(2);
    });
    it('noemt geen verzonnen bedrijfsnaam', () => {
        expect(pdfTekst(EIGEN)).not.toContain('BBQ Catering');
    });
});

describe('broncode van /haccp', () => {
    it('bevat geen voorbeeldgegevens meer', () => {
        const map = path.resolve(__dirname);
        const bestanden = (readdirSync(map, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.test.ts'));
        const met = bestanden.filter((f) => /HACCP_(EVENT|UPCOMING|DISHES|AI_CHECKS|LOG_ENTRIES|PAST_DOSSIERS|ALL_DISHES)|Demo-chef|Thomas K|Pulled Pork/.test(readFileSync(path.join(map, f), 'utf8')));
        expect(met).toEqual([]);
    });
});
