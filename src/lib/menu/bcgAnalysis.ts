/**
 * Winnaars en verliezers onder de gerechten: hoe vaak gekozen tegenover wat een
 * gerecht per gast kost. Eén berekening voor /marges en /gerechten/analyse.
 *
 * Waarom kosten en geen marge: een gerecht op een vast menu heeft geen eigen
 * verkoopprijs. Zette je de kostprijs naast de hele menuprijs, dan kwam elk
 * gerecht op 90 tot 99% uit. Een marge bestaat alleen met een eigen prijs; de
 * marge van het menu staat in lib/menuMargin.
 *
 * De grens ligt op het midden (de mediaan) van je eigen gerechten.
 */
import { effectieveKostprijsPP } from '@/lib/gerecht-kosten';
import { calcDishFoodcost, countDishPopularity, median, type DishAnalysis, type Quadrant } from '@/lib/menu/bcgBerekening';
import { eigenMarge } from '@/lib/menuMargin';

export interface Ingedeeld { quadrant: Quadrant }
export interface Grenzen { grensPop: number; grensKost: number }

/** Zet elk gerecht in een vak. Alleen gerechten met een bekende kostprijs aanleveren. */
export function deelIn<T extends { popularity: number; foodcostPP: number }>(gerechten: T[]): Grenzen & { gerechten: (T & Ingedeeld)[] } {
    /* Nul keer gekozen is nooit "populair", ook niet als dat het midden is. */
    const grensPop = Math.max(1, median(gerechten.map((d) => d.popularity)));
    const grensKost = median(gerechten.map((d) => d.foodcostPP));
    return {
        grensPop, grensKost,
        gerechten: gerechten.map((d) => {
            const vaak = d.popularity >= grensPop, voordelig = d.foodcostPP <= grensKost;
            return { ...d, quadrant: vaak ? (voordelig ? 'star' : 'plowhorse') : voordelig ? 'puzzle' : 'dog' };
        }),
    };
}

/* De rijen komen rauw uit de database, met jsonb in wisselende vormen. */
/* eslint-disable @typescript-eslint/no-explicit-any */
/** Wat een gerecht per gast kost, in euro; 0 = onbekend. Marges en Analyse gebruiken allebei deze. */
export const kostPerGast = (g: any, voorraad: any[]): number => effectieveKostprijsPP(g, calcDishFoodcost(g, voorraad));
export const kostenPerGerecht = (gerechten: any[], voorraad: any[]): Record<string, number> => Object.fromEntries(gerechten.map((g) => [String(g.id), kostPerGast(g, voorraad)]));

export function bouwAnalyse(gerechten: any[], events: any[], offertes: any[], voorraad: any[]): Grenzen & { gerechten: DishAnalysis[] } {
    return deelIn(gerechten.flatMap((g) => {
        const kost = kostPerGast(g, voorraad);
        if (kost <= 0) return [];
        return [{
            id: g.id as number, naam: g.naam as string, gang_slug: (g.gang_slug as string) || 'anders', popularity: countDishPopularity(g.naam, g.id, events, offertes),
            foodcostPP: kost, eigenMargePct: eigenMarge(kost, g.verkoopprijs),
        }];
    }));
}

/** Het gerecht om voorop te zetten: voordelig én het vaakst gekozen. Niets gekozen: niemand. */
export function besteGerecht(gerechten: DishAnalysis[]): DishAnalysis | null {
    return gerechten.filter((d) => d.quadrant === 'star').sort((a, b) => b.popularity - a.popularity || a.foodcostPP - b.foodcostPP)[0] ?? null;
}
