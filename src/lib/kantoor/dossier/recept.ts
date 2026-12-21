/**
 * Recept en kostprijs (T08): RECEPT-01 t/m 06. Zuiver.
 * Rendement komt alleen uit een echte meting. Een onbekende prijs is geen nul.
 */
import { som, type Persoon } from './basis';

/* ---------- RECEPT-01 Receptbeheerder ---------- */

export interface Ingredient { id: string; naam: string; gram: number }
export interface Receptversie { receptId: string; versie: number; stand: 'vast' | 'werk'; geldig: boolean; ingredienten: Ingredient[] }
export interface Verschil { ingredient: string; veld: 'naam' | 'gram' | 'toegevoegd' | 'weg'; oud: string | number | null; nieuw: string | number | null }

export class Receptboek {
    readonly versies: Receptversie[] = [];
    van(receptId: string) { return this.versies.filter((v) => v.receptId === receptId); }
    geldig(receptId: string) { return this.van(receptId).find((v) => v.geldig) ?? null; }
    begin(receptId: string, ingredienten: Ingredient[]): Receptversie {
        if (this.van(receptId).length) throw new Error('dit recept bestaat al');
        const v: Receptversie = { receptId, versie: 1, stand: 'vast', geldig: true, ingredienten };
        this.versies.push(v);
        return v;
    }
    /** Kopieert de geldige versie. Er is hooguit één werkversie tegelijk. */
    werkversie(receptId: string): Receptversie {
        const er = this.van(receptId).find((v) => v.stand === 'werk'), nu = this.geldig(receptId);
        if (er) return er;
        if (!nu) throw new Error('er is geen geldige versie');
        const v: Receptversie = { receptId, versie: this.van(receptId).length + 1, stand: 'werk', geldig: false, ingredienten: nu.ingredienten.map((i) => ({ ...i })) };
        this.versies.push(v);
        return v;
    }
    wijzig(receptId: string, versie: number, ingredienten: Ingredient[]): Receptversie {
        const v = this.van(receptId).find((x) => x.versie === versie);
        if (!v) throw new Error('die versie bestaat niet');
        if (v.stand === 'vast') throw new Error('deze versie staat vast: maak een werkversie');
        v.ingredienten = ingredienten.map((i) => ({ ...i }));
        return v;
    }
    verschillen(receptId: string): Verschil[] {
        const oud = this.geldig(receptId)?.ingredienten ?? [], nieuw = this.van(receptId).find((v) => v.stand === 'werk')?.ingredienten;
        if (!nieuw) return [];
        const uit: Verschil[] = [];
        for (const o of oud) {
            const n = nieuw.find((x) => x.id === o.id);
            if (!n) { uit.push({ ingredient: o.naam, veld: 'weg', oud: o.gram, nieuw: null }); continue; }
            if (n.naam !== o.naam) uit.push({ ingredient: o.naam, veld: 'naam', oud: o.naam, nieuw: n.naam });
            if (n.gram !== o.gram) uit.push({ ingredient: o.naam, veld: 'gram', oud: o.gram, nieuw: n.gram });
        }
        for (const n of nieuw) if (!oud.some((o) => o.id === n.id)) uit.push({ ingredient: n.naam, veld: 'toegevoegd', oud: null, nieuw: n.gram });
        return uit;
    }
    /** Zet een versie als geldige. Zo wordt een werkversie vast, en is een oude terug te halen. */
    maakGeldig(receptId: string, versie: number, door: Persoon): Receptversie {
        if (door.rol !== 'mathijs') throw new Error('een recept zet alleen Mathijs vast');
        const v = this.van(receptId).find((x) => x.versie === versie);
        if (!v) throw new Error('die versie bestaat niet');
        for (const x of this.van(receptId)) x.geldig = false;
        v.stand = 'vast'; v.geldig = true;
        return v;
    }
}

/* ---------- RECEPT-02 Grondstoffenkoppelaar ---------- */

export interface Inkoopvariant { variantId: string; bevestigd: boolean; centsPerKilo: number | null }
export interface Grondstof { ingredientId: string; naam: string; herkomst: string | null; centsPerKilo: number | null }
export const koppelGrondstoffen = (ingredienten: Ingredient[], koppelingen: Record<string, Inkoopvariant | undefined>): Grondstof[] => ingredienten.map((i) => {
    const k = koppelingen[i.id];
    return k?.bevestigd ? { ingredientId: i.id, naam: i.naam, herkomst: k.variantId, centsPerKilo: k.centsPerKilo } : { ingredientId: i.id, naam: i.naam, herkomst: null, centsPerKilo: null };
});

/* ---------- RECEPT-03 Rendementsrekenaar ---------- */

export interface Rendement { pct: number; /** Niet afgerond, om mee door te rekenen. */ exactPerKilo: number | null; centsPerKilo: number | null; nakijken: string | null }
export function rekenRendement(r: { rauwGram: number | null; bruikbaarGram: number | null; inkoopCents: number | null }): Rendement | { geenRendement: string } {
    if (!r.rauwGram || r.rauwGram <= 0) return { geenRendement: 'het rauwe gewicht ontbreekt' };
    if (!r.bruikbaarGram || r.bruikbaarGram <= 0) return { geenRendement: 'het eindgewicht is niet gemeten' };
    const exact = r.inkoopCents === null ? null : (r.inkoopCents / r.bruikbaarGram) * 1000;
    return { pct: Math.round((r.bruikbaarGram / r.rauwGram) * 1000) / 10, exactPerKilo: exact, centsPerKilo: exact === null ? null : Math.round(exact), nakijken: r.bruikbaarGram > r.rauwGram ? 'er is meer uit gekomen dan erin ging: klopt de weging?' : null };
}

/* ---------- RECEPT-04 Portieplanner ---------- */

export function planPorties(bruikbaarGram: number | null, portieGram: number | null): { porties: number; restGram: number } | { geenPorties: string } {
    if (bruikbaarGram === null || !portieGram || portieGram <= 0) return { geenPorties: 'opbrengst of portie ontbreekt' };
    const porties = Math.floor(bruikbaarGram / portieGram);
    return { porties, restGram: Math.round(bruikbaarGram - porties * portieGram) };
}

/* ---------- RECEPT-05 Receptcalculator ---------- */

export type Kaartpost = { naam: string; soort: 'ingredient' | 'verpakking' | 'overig'; /** Per portie, niet afgerond. */ cents: number | null } | { naam: string; soort: 'deelrecept'; kaart: Kostprijskaart; /** Hoeveel porties van het deelrecept. */ aantal: number };
export interface Kostprijskaart { regels: { naam: string; cents: number | null }[]; onbekend: string[]; bekendCents: number; totaalCents: number | null; exact: number | null }
export const perPortie = (exactPerKilo: number | null, gram: number) => (exactPerKilo === null ? null : (exactPerKilo * gram) / 1000);
export function maakKostprijskaart(posten: Kaartpost[]): Kostprijskaart {
    const uit = posten.map((p) => (p.soort === 'deelrecept' ? { naam: p.naam, exact: p.kaart.exact === null ? null : p.kaart.exact * p.aantal, mist: p.kaart.onbekend.map((o) => `${p.naam}: ${o}`) } : { naam: p.naam, exact: p.cents, mist: p.cents === null ? [p.naam] : [] }));
    const onbekend = uit.flatMap((u) => u.mist), bekend = som(uit.map((u) => u.exact ?? 0)), compleet = onbekend.length === 0 && posten.length > 0;
    return { regels: uit.map((u) => ({ naam: u.naam, cents: u.exact === null ? null : Math.round(u.exact) })), onbekend, bekendCents: Math.round(bekend), totaalCents: compleet ? Math.round(bekend) : null, exact: compleet ? bekend : null };
}

/* ---------- RECEPT-06 Gevolgenonderzoeker ---------- */

export interface Gebruiker { soort: 'recept' | 'gerecht' | 'pakket' | 'offerte'; id: string; naam: string; gebruikt: string[]; /** Alleen een open offerte telt. */ open?: boolean }
/** Volgt ook deelrecepten: raakt het recept een ander recept, dan ook alles daarboven. Verandert niets. */
export function onderzoekGevolgen(receptId: string, alles: Gebruiker[]): { soort: Gebruiker['soort']; id: string; naam: string }[] {
    const geraakt = new Set([receptId]), lijst: Gebruiker[] = [];
    for (let groei = true; groei;) {
        groei = false;
        for (const g of alles) if (!lijst.includes(g) && g.id !== receptId && (g.soort !== 'offerte' || g.open === true) && g.gebruikt.some((x) => geraakt.has(x))) { lijst.push(g); geraakt.add(g.id); groei = true; }
    }
    return lijst.map(({ soort, id, naam }) => ({ soort, id, naam }));
}
