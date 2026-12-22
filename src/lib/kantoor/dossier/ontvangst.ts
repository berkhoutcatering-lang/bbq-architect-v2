/**
 * Levering tellen: ONTV-01 t/m 06, ONTV-51, VERSCHIL-01 en 02, en het plafond.
 * Zuiver. Hier wordt niets geboekt: boeken doet de database (ONTV-07).
 */

/** Een aantal is een gewoon getal van nul of hoger. */
export const isAantal = (n: number) => Number.isFinite(n) && n >= 0;
const ONDER_NUL = 'een aantal is een getal en kan niet onder nul zijn';
/** Voor rekenstappen na de invoer: hier hoort nooit meer een fout aantal binnen te komen. */
function eisAantal(...ns: number[]): void {
    if (!ns.every(isAantal)) throw new RangeError(ONDER_NUL);
}

/* ---------- Plafond: de beste bron die er is ---------- */

export type Plafondbron = 'factuur' | 'pakbon' | 'bestelling' | 'mathijs';
export type Plafond = { aantal: number; bron: Plafondbron } | { vraag: string };

/** Factuur, anders pakbon, anders de bestelling. Geen bron: Mathijs beslist met één tik (besluit 21-12-2026). */
export function kiesPlafond(b: { factuur?: number | null; pakbon?: number | null; bestelling?: number | null; tikMathijs?: number | null }): Plafond {
    if ([b.factuur, b.pakbon, b.bestelling, b.tikMathijs].some((n) => n != null && !isAantal(n))) return { vraag: ONDER_NUL };
    if (b.factuur != null) return { aantal: b.factuur, bron: 'factuur' };
    if (b.pakbon != null) return { aantal: b.pakbon, bron: 'pakbon' };
    if (b.bestelling != null) return { aantal: b.bestelling, bron: 'bestelling' };
    if (b.tikMathijs != null) return { aantal: b.tikMathijs, bron: 'mathijs' };
    return { vraag: 'geen factuur, pakbon of bestelling: hoeveel mag er geboekt worden?' };
}

/** De factuur komt later: vergelijk met wat al geboekt is en meld elk verschil. Er wordt niets geboekt. */
export function vergelijkAchteraf(geboekt: { product: string; aantal: number }[], gefactureerd: { product: string; aantal: number }[]): { product: string; geboekt: number; gefactureerd: number; verschil: number }[] {
    const namen = [...new Set([...geboekt, ...gefactureerd].map((x) => x.product))];
    return namen.map((p) => {
        const g = geboekt.filter((x) => x.product === p).reduce((s, x) => s + x.aantal, 0);
        const f = gefactureerd.filter((x) => x.product === p).reduce((s, x) => s + x.aantal, 0);
        return { product: p, geboekt: g, gefactureerd: f, verschil: f - g };
    }).filter((r) => r.verschil !== 0);
}

/* ---------- ONTV-01 Ontvangstplanner ---------- */

export function verwacht(p: { gefactureerd: number; eerderOntvangen: number }): { open: number; telling: boolean } {
    eisAantal(p.gefactureerd, p.eerderOntvangen);
    const open = Math.max(0, p.gefactureerd - p.eerderOntvangen);
    return { open, telling: open > 0 };
}

/* ---------- ONTV-02 Locatieverdeler ---------- */

export type Plek = 'winkel' | 'makerij';
export function verdeelPlek(aantal: number, vast: Plek | null, verdeling?: Partial<Record<Plek, number>>): { per: Partial<Record<Plek, number>> } | { vraag: string } {
    if (![aantal, ...Object.values(verdeling ?? {}).map((x) => x ?? 0)].every(isAantal)) return { vraag: ONDER_NUL };
    if (verdeling) {
        const som = Object.values(verdeling).reduce((s, x) => s + (x ?? 0), 0);
        return som === aantal ? { per: verdeling } : { vraag: `verdeling telt op tot ${som}, verwacht ${aantal}` };
    }
    if (!vast) return { vraag: 'waar hoort dit: winkel of makerij?' };
    return { per: { [vast]: aantal } };
}

/* ---------- ONTV-03 Teller ---------- */

export type Telling = { dozen: number; los: number; inhoud: number } | { weetIkNiet: true };
export type Teluitslag = { totaal: number; hertellen: boolean } | { weetIkNiet: true } | { fout: string };

/** Totaal = dozen × inhoud + los. Wijkt het af van verwacht: deze ene regel opnieuw tellen. Weet ik niet: er verandert niets. */
export function tel(t: Telling, verwachtAantal: number): Teluitslag {
    if ('weetIkNiet' in t) return { weetIkNiet: true };
    if (![t.dozen, t.los, t.inhoud].every(isAantal)) return { fout: ONDER_NUL };
    const totaal = t.dozen * t.inhoud + t.los;
    return { totaal, hertellen: totaal !== verwachtAantal };
}

/* ---------- ONTV-04 Partijregistrator ---------- */

export type Partij = { lot: string; datum: string; teller: string } | { lot: null; datum: null; teller: string; reden: 'staat er niet op' };

/** Neemt alleen over wat op het etiket staat. Nooit zelf een datum bedenken. */
export function partij(etiket: { lot?: string | null; datum?: string | null } | 'staat er niet op', teller: string): Partij {
    if (etiket === 'staat er niet op' || !etiket.lot || !etiket.datum) return { lot: null, datum: null, teller, reden: 'staat er niet op' };
    return { lot: etiket.lot, datum: etiket.datum, teller };
}

/* ---------- ONTV-05 Schadecontroleur ---------- */

export function schade(r: { aanwezig: number; kapot: number; geweigerd: number; foto: boolean; verwacht: number }): { heel: number; kapot: number; geweigerd: number; nietGeleverd: number } | { fout: string } {
    if (![r.aanwezig, r.kapot, r.geweigerd, r.verwacht].every(isAantal)) return { fout: ONDER_NUL };
    if (r.kapot + r.geweigerd > r.aanwezig) return { fout: 'meer kapot en geweigerd dan er aanwezig is' };
    if (r.kapot > 0 && !r.foto) return { fout: 'bij kapot is een foto verplicht' };
    return { heel: r.aanwezig - r.kapot - r.geweigerd, kapot: r.kapot, geweigerd: r.geweigerd, nietGeleverd: Math.max(0, r.verwacht - r.aanwezig) };
}

/* ---------- ONTV-06 Ontvangstvergelijker ---------- */

export interface Voorstel { telling: string; boek: number; open: number; overschot: number; naarMathijs: boolean }

/**
 * H4: voorstel = het kleinste van geteld heel en nog te ontvangen; open = de rest;
 * meer geteld dan verwacht = overschot apart, met een vraag. Kapot telt niet als
 * niet geleverd. Klopt alles, dan mag een ingewerkte medewerker afronden; elk
 * verschil is één tik voor Mathijs (B1). Dezelfde telling opnieuw voegt niets toe.
 */
export function vergelijkOntvangst(r: { tellingId: string; verwacht: number; heel: number; eerderGeaccepteerd?: number }, alGedaan: Set<string>): Voorstel & { extra: number } {
    eisAantal(r.verwacht, r.heel, r.eerderGeaccepteerd ?? 0);
    const nog = Math.max(0, r.verwacht - (r.eerderGeaccepteerd ?? 0));
    const boek = Math.min(r.heel, nog);
    const open = nog - boek;
    const overschot = Math.max(0, r.heel - nog);
    const naarMathijs = open > 0 || overschot > 0;
    if (alGedaan.has(r.tellingId)) return { telling: r.tellingId, boek, open, overschot, naarMathijs, extra: 0 };
    alGedaan.add(r.tellingId);
    return { telling: r.tellingId, boek, open, overschot, naarMathijs, extra: boek };
}

/* ---------- ONTV-51 Barcode koppelen bij de scan ---------- */

export type Barcode = { soort: 'klaar'; variantId: string } | { soort: 'tik_mathijs'; code: string; variantId: string } | { soort: 'gekoppeld'; code: string; variantId: string } | { soort: 'leeg'; reden: string };

/** Bekende koppeling: klaar. Eerste koppeling: één tik van Mathijs. Alleen op de factuur: het vak blijft leeg. */
export function koppelBarcode(s: { code: string; bron: 'scan' | 'factuur'; variantId: string; bekend: Map<string, string>; tikMathijs?: boolean }): Barcode {
    if (s.bron !== 'scan') return { soort: 'leeg', reden: 'een barcode komt alleen uit een scan' };
    const bij = s.bekend.get(s.code);
    if (bij === s.variantId) return { soort: 'klaar', variantId: bij };
    if (bij && bij !== s.variantId) return { soort: 'leeg', reden: 'deze barcode hoort al bij een ander product' };
    return s.tikMathijs ? { soort: 'gekoppeld', code: s.code, variantId: s.variantId } : { soort: 'tik_mathijs', code: s.code, variantId: s.variantId };
}

/* ---------- VERSCHIL-01 Verschilberekenaar ---------- */

export function verschil(r: { verwacht: number; aanwezig: number; kapot: number }): { nietGeleverd: number; afgekeurd: number; melding: string | null } {
    eisAantal(r.verwacht, r.aanwezig, r.kapot);
    const nietGeleverd = Math.max(0, r.verwacht - r.aanwezig);
    const afgekeurd = r.kapot;
    const melding = nietGeleverd || afgekeurd ? `verwacht ${r.verwacht}, aanwezig ${r.aanwezig}: ${nietGeleverd} niet geleverd, ${afgekeurd} afgekeurd` : null;
    return { nietGeleverd, afgekeurd, melding };
}

/* ---------- VERSCHIL-02 Herteller ---------- */

/** Twee gelijke tellingen: het verschil staat vast. Verschillen ze: geen voorstel, een derde telling door een ander. */
export function hertelling(tellingen: { aantal: number; door: string }[], verwachtAantal: number): { vast: number; verschil: number } | { derdeTelling: true; nietDoor: string[] } | { nogEens: true } {
    eisAantal(verwachtAantal, ...tellingen.map((t) => t.aantal));
    const [a, b] = tellingen;
    if (!b) return { nogEens: true };
    if (a.aantal === b.aantal) return { vast: a.aantal, verschil: verwachtAantal - a.aantal };
    return { derdeTelling: true, nietDoor: [...new Set(tellingen.map((t) => t.door))] };
}
