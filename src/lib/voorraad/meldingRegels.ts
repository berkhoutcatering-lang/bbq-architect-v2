/**
 * Welke voorraadmeldingen er nu "aan" horen te staan (W4) — puur, zonder
 * database. meldingen.ts vergelijkt dit met wat al aan stond en maakt alleen
 * van nieuwe een melding: één keer per keer dat iets onder de grens zakt.
 *
 * Plan: docs/voorraad-bouwplan.md §3 W4.
 */
import type { Product, Slot } from '@/lib/winkel/rekenen';
import { beperkendProduct, beschikbaar, geldendeDrempel, hoeveelheidKort, pakkettenTeMaken } from '@/lib/winkel/voorraad';
import { bestelVoorstel } from '@/lib/winkel/bestellen';

export type Meldingsoort = 'voorraad_laag' | 'voorraad_op' | 'artikel_dicht' | 'voorraad_tekort_vooruit' | 'voorraad_tellen' | 'tht_bijna' | 'tht_verlopen' | 'verkocht_zonder_voorraad';
export type Meldingbron = 'winkel' | 'keuken' | 'artikel';

export const MELDINGSOORTEN: Meldingsoort[] = ['voorraad_laag', 'voorraad_op', 'artikel_dicht', 'voorraad_tekort_vooruit', 'voorraad_tellen', 'tht_bijna', 'tht_verlopen', 'verkocht_zonder_voorraad'];

/** Direct mailen; de rest gaat mee in het overzicht van 8:00 (besluit Mathijs, 26 sep). */
export const DIRECT_MAILEN: Meldingsoort[] = ['voorraad_op', 'artikel_dicht'];

export interface Melding {
    bron: Meldingbron;
    item_id: string;
    soort: Meldingsoort;
    titel: string;
    tekst: string;
    link: string;
    metadata: Record<string, unknown>;
}

export type WinkelProduct = Pick<Product, 'id' | 'naam' | 'eenheid' | 'voorraad' | 'voorraad_bezet' | 'actief'> & {
    drempel: number | null;
    /* Bestelgegevens (docs/voorraad-bouwplan.md "Winkel bestellen"); leeg = alleen de melding. */
    par_niveau?: number | null;
    bestel_hoeveelheid?: number | null;
    bestel_eenheid_naam?: string | null;
};
export interface ArtikelKort { id: string; naam: string; actief: boolean }

/** Wat er besteld staat en nog ingepakt moet worden, per product per ophaaldag. */
export interface Vraag { product_id: string; klaar_op: string; hoeveelheid: number; pakketten: number }

const WINKEL_LINK = (id: string) => `/voorraad/winkel?product=${id}`;

function dagKort(iso: string): string {
    const d = new Date(`${iso}T12:00:00Z`);
    return d.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Amsterdam' });
}

/** Bijna op en op, per winkelproduct dat wordt bijgehouden. */
export function winkelProductMeldingen(producten: WinkelProduct[], slots: Slot[], actieveArtikelIds: Set<string>): Melding[] {
    const uit: Melding[] = [];
    for (const p of producten) {
        if (!p.actief) continue;
        const b = beschikbaar(p);
        if (b == null) continue;
        const { waarde: drempel } = geldendeDrempel(p, slots, actieveArtikelIds);
        const aanwezig = p.voorraad ?? 0;
        const besteld = p.voorraad_bezet ?? 0;
        const stand = `Er is ${hoeveelheidKort(aanwezig, p.eenheid)}, besteld en nog niet ingepakt ${hoeveelheidKort(besteld, p.eenheid)}.`;
        const meta = { aanwezig, besteld, beschikbaar: b, drempel };
        if (b <= 0) {
            uit.push({
                bron: 'winkel', item_id: p.id, soort: 'voorraad_op',
                titel: b < 0 ? `${p.naam}: ${hoeveelheidKort(-b, p.eenheid)} te kort` : `${p.naam} is op`,
                tekst: stand, link: WINKEL_LINK(p.id), metadata: meta,
            });
        } else if (drempel != null && b <= drempel) {
            /* "Tijd om bij te bestellen" — met wat er op de bestellijst komt. */
            const best = bestelVoorstel({
                id: p.id, naam: p.naam, eenheid: p.eenheid, voorraad: p.voorraad, voorraad_bezet: p.voorraad_bezet,
                minimum: drempel, par_niveau: p.par_niveau ?? null, bestel_hoeveelheid: p.bestel_hoeveelheid ?? null,
                bestel_eenheid_naam: p.bestel_eenheid_naam ?? null, bestel_prijs_cents: null,
            });
            uit.push({
                bron: 'winkel', item_id: p.id, soort: 'voorraad_laag',
                titel: `Tijd om bij te bestellen: ${p.naam} — nog ${hoeveelheidKort(b, p.eenheid)}`,
                tekst: `${stand} Minimum: ${hoeveelheidKort(drempel, p.eenheid)}.${best ? ` Op de bestellijst: ${best.eenheid_label ?? hoeveelheidKort(best.besteld, p.eenheid)}.` : ''}`,
                link: best ? '/winkel/bestellijst' : WINKEL_LINK(p.id), metadata: { ...meta, bestellen: best?.eenheid_label ?? null },
            });
        }
    }
    return uit;
}

/** "Bierpakket € 35 kan niet meer besteld worden: Mr. Hop is op." */
export function artikelDichtMeldingen(artikelen: ArtikelKort[], producten: WinkelProduct[], slots: Slot[]): Melding[] {
    const uit: Melding[] = [];
    for (const a of artikelen) {
        if (!a.actief) continue;
        const n = pakkettenTeMaken(a.id, slots, producten);
        if (n !== 0) continue;
        const oorzaak = beperkendProduct(a.id, slots, producten);
        const zonderProduct = slots.some((s) => s.artikel_id === a.id && !s.standaard_product_id);
        const reden = oorzaak ? `${oorzaak.naam} is op` : zonderProduct ? 'er staat een onderdeel zonder product in' : 'een onderdeel is op';
        uit.push({
            bron: 'artikel', item_id: a.id, soort: 'artikel_dicht',
            titel: `${a.naam} kan niet meer besteld worden: ${reden}`,
            tekst: oorzaak ? `Vul ${oorzaak.naam} aan (ontvangst of overboeken), of kies een ander product in het pakket.` : 'Kies in het pakket voor elk onderdeel een product.',
            link: oorzaak ? WINKEL_LINK(oorzaak.id) : '/verkoop/webshop#artikelen',
            metadata: { oorzaak_product_id: oorzaak?.id ?? null },
        });
    }
    return uit;
}

/**
 * Vooruitkijken: loop de ophaaldagen af en tel op wat er nodig is. De eerste
 * dag waarop de optelling meer is dan er ligt, is het tekort — "Voor zaterdag
 * staan 6 pakketten besteld; daar zijn 30 bier voor nodig, er zijn er 24."
 */
export function tekortVooruitMeldingen(producten: WinkelProduct[], vraag: Vraag[]): Melding[] {
    const uit: Melding[] = [];
    for (const p of producten) {
        if (!p.actief || p.voorraad == null) continue;
        const perDag = new Map<string, { hoeveelheid: number; pakketten: number }>();
        for (const v of vraag) {
            if (v.product_id !== p.id) continue;
            const d = perDag.get(v.klaar_op) ?? { hoeveelheid: 0, pakketten: 0 };
            d.hoeveelheid += v.hoeveelheid;
            d.pakketten += v.pakketten;
            perDag.set(v.klaar_op, d);
        }
        let nodig = 0;
        let pakketten = 0;
        for (const dag of [...perDag.keys()].sort()) {
            const d = perDag.get(dag)!;
            nodig = Math.round((nodig + d.hoeveelheid) * 1000) / 1000;
            pakketten += d.pakketten;
            if (nodig > p.voorraad) {
                uit.push({
                    bron: 'winkel', item_id: p.id, soort: 'voorraad_tekort_vooruit',
                    titel: `Tekort ${p.naam} voor ${dagKort(dag)}`,
                    tekst: `Tot en met ${dagKort(dag)} ${pakketten === 1 ? 'staat 1 pakket' : `staan ${pakketten} pakketten`} besteld dat nog ingepakt moet worden; daar is ${hoeveelheidKort(nodig, p.eenheid)} ${p.naam} voor nodig, er is ${hoeveelheidKort(p.voorraad, p.eenheid)}.`,
                    link: WINKEL_LINK(p.id),
                    metadata: { dag, nodig, aanwezig: p.voorraad, pakketten },
                });
                break;
            }
        }
    }
    return uit;
}

/** Een regel uit het winkellogboek, zoals tellenMeldingen hem nodig heeft. */
export interface TelMutatie { winkel_product_id: string; type: string; hoeveelheid: number; created_at: string }

/**
 * Per product: hoeveel er met tekort_correctie is rechtgezet sinds de laatste
 * telling (de Toonbank verkocht meer dan het systeem had). De mutaties in
 * willekeurige volgorde; op boektijd (created_at). Nul of geen = niets.
 */
export function tekortenSindsTelling(mutaties: readonly TelMutatie[]): Map<string, { tekort: number; sinds: string }> {
    const perProduct = new Map<string, TelMutatie[]>();
    for (const m of mutaties) {
        const lijst = perProduct.get(m.winkel_product_id) ?? [];
        lijst.push(m);
        perProduct.set(m.winkel_product_id, lijst);
    }
    const uit = new Map<string, { tekort: number; sinds: string }>();
    for (const [id, lijst] of perProduct) {
        let tekort = 0;
        let sinds = '';
        for (const m of [...lijst].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
            if (m.type === 'telling') break;
            if (m.type === 'tekort_correctie') {
                tekort = Math.round((tekort + Number(m.hoeveelheid)) * 1000) / 1000;
                sinds = m.created_at;
            }
        }
        if (tekort > 0) uit.set(id, { tekort, sinds });
    }
    return uit;
}

/**
 * "Tel {product}" (contract §4.2 stap 8, review M2 klein 4): aan de Toonbank is
 * meer verkocht dan het systeem had, en sindsdien is het product niet geteld.
 * Weg zodra er een telling is.
 */
export function tellenMeldingen(producten: WinkelProduct[], mutaties: readonly TelMutatie[]): Melding[] {
    const tekorten = tekortenSindsTelling(mutaties);
    const uit: Melding[] = [];
    for (const p of producten) {
        const t = tekorten.get(p.id);
        if (!t || !p.actief || p.voorraad == null) continue;
        uit.push({
            bron: 'winkel', item_id: p.id, soort: 'voorraad_tellen',
            titel: `Tel ${p.naam}`,
            tekst: `Aan de Toonbank is meer ${p.naam} verkocht dan het systeem had (${hoeveelheidKort(t.tekort, p.eenheid)} rechtgezet). Tel het schap, dan klopt de voorraad weer.`,
            link: WINKEL_LINK(p.id),
            metadata: { tekort: t.tekort, sinds: t.sinds, aanwezig: p.voorraad },
        });
    }
    return uit;
}

/** Een gestickerd stuk dat nog in de winkel ligt (winkel_stuks, status op_voorraad). */
export interface ThtStuk { product_id: string; tht: string }

/**
 * THT per product (migratie 20261103120000): "over de datum" (THT vóór
 * vandaag) en "bijna" (vandaag t/m over twee dagen). Eén melding per product
 * en soort; weg zodra die stuks verkocht of afgeboekt zijn.
 */
export function thtMeldingen(producten: Pick<WinkelProduct, 'id' | 'naam'>[], stuks: readonly ThtStuk[], vandaag: string): Melding[] {
    const naam = new Map(producten.map((p) => [p.id, p.naam]));
    const per = new Map<string, { over: string[]; bijna: string[] }>();
    const dagen = (tht: string) => Math.round((Date.parse(`${tht}T12:00:00Z`) - Date.parse(`${vandaag}T12:00:00Z`)) / 86_400_000);
    for (const s of stuks) {
        const d = dagen(s.tht);
        if (d > 2) continue;
        const r = per.get(s.product_id) ?? { over: [], bijna: [] };
        (d < 0 ? r.over : r.bijna).push(s.tht);
        per.set(s.product_id, r);
    }
    const kort = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/Amsterdam' });
    const uit: Melding[] = [];
    for (const [pid, r] of per) {
        const n = naam.get(pid) ?? 'Product';
        if (r.over.length) {
            uit.push({
                bron: 'winkel', item_id: pid, soort: 'tht_verlopen',
                titel: `${r.over.length} × ${n} over de datum`,
                tekst: `De THT is voorbij (${kort(r.over.sort()[0]!)}). Haal ${r.over.length === 1 ? 'het' : 'ze'} uit de winkel en gooi ${r.over.length === 1 ? 'het' : 'ze'} weg.`,
                link: '/winkel/leveringen', metadata: { stuks: r.over.length, tht: r.over[0] },
            });
        }
        if (r.bijna.length) {
            const eerste = r.bijna.sort()[0]!;
            uit.push({
                bron: 'winkel', item_id: pid, soort: 'tht_bijna',
                titel: `${r.bijna.length} × ${n}: THT ${kort(eerste)}`,
                tekst: dagen(eerste) === 0 ? 'Vandaag de laatste dag.' : `Nog ${dagen(eerste)} ${dagen(eerste) === 1 ? 'dag' : 'dagen'}. Zet ${r.bijna.length === 1 ? 'het' : 'ze'} vooraan of gebruik ${r.bijna.length === 1 ? 'het' : 'ze'} in de keuken.`,
                link: '/winkel/leveringen', metadata: { stuks: r.bijna.length, tht: eerste },
            });
        }
    }
    return uit;
}

/**
 * Eén verkoopregel van een Toonbank-bon, zoals verkochtZonderVoorraadMeldingen
 * hem nodig heeft (toonbank_bon_regels + de tijd van de bon).
 */
export interface VerkoopRegel {
    gebeurd_at: string;
    naam: string;
    aantal: number;
    bedrag_cents: number;
    artikel_id: string | null;
    open_prijs_groep: string | null;
    prijs_bron: string | null;
    voorraad_status: string | null;
    /** De producten uit de onderdelen; leeg = niets om af te boeken. */
    product_ids: string[];
}

/** Hoe ver "Verkocht zonder voorraad" terugkijkt. Wat langer stil is, valt weg; komt het terug, dan meldt hij opnieuw. */
export const ZONDER_VOORRAAD_DAGEN = 14;

/**
 * "Verkocht zonder voorraad" (opdracht Voorraad aan, V1): aan de Toonbank
 * verkocht, maar er ging niets van de voorraad af. Nooit stil, maar ook geen
 * melding per bon: één per product, per artikel of per groep met open prijs.
 *
 *   - Alleen bonnen vanaf `aanSinds` (de eerste boeking in het winkellogboek:
 *     dan staat de voorraad aan). Daarvoor is alles "niet bijgehouden".
 *   - Product nog nooit binnen gescand of geteld (`niet_bijgehouden`): per
 *     product, weg zodra het bijgehouden wordt.
 *   - Geen onderdelen: per artikel (hangt aan geen voorraadproduct) of per
 *     groep met open prijs (welk product het was, weet niemand).
 *   - Een Veerbeek-pakje (prijscode) niet: dat telt per pakje in winkel_stuks.
 *   - Een tegenbon (aantal < 0) niet: die verkoopt niets.
 */
export function verkochtZonderVoorraadMeldingen(
    producten: Pick<WinkelProduct, 'id' | 'naam' | 'voorraad' | 'actief'>[],
    regels: readonly VerkoopRegel[],
    aanSinds: string | null,
): Melding[] {
    if (!aanSinds) return [];
    const product = new Map(producten.map((p) => [p.id, p]));
    type Groep = { naam: string; regels: number; aantal: number; centen: number; eerste: string };
    const perProduct = new Map<string, Groep>();
    const perArtikel = new Map<string, Groep>();
    const perOpen = new Map<string, Groep>();
    const tel = (m: Map<string, Groep>, sleutel: string, naam: string, r: VerkoopRegel) => {
        const g = m.get(sleutel) ?? { naam, regels: 0, aantal: 0, centen: 0, eerste: r.gebeurd_at };
        g.regels += 1;
        g.aantal += r.aantal;
        g.centen += r.bedrag_cents;
        if (r.gebeurd_at < g.eerste) g.eerste = r.gebeurd_at;
        m.set(sleutel, g);
    };

    for (const r of regels) {
        if (r.gebeurd_at < aanSinds || !(r.aantal > 0)) continue;
        if (r.product_ids.length) {
            if (r.voorraad_status !== 'niet_bijgehouden') continue;
            for (const id of new Set(r.product_ids)) {
                const p = product.get(id);
                /* Inmiddels bijgehouden (gescand of geteld): dan gaat het er voortaan af, de melding mag weg. */
                if (!p || p.voorraad != null) continue;
                tel(perProduct, id, p.naam, r);
            }
        } else if (r.prijs_bron === 'prijscode') {
            continue;
        } else if (r.artikel_id) {
            tel(perArtikel, r.artikel_id, r.naam, r);
        } else {
            const groep = (r.open_prijs_groep ?? '').trim() || 'zonder groep';
            tel(perOpen, groep.toLowerCase(), groep, r);
        }
    }

    const dag = (iso: string) => new Date(iso).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/Amsterdam' });
    const euro = (c: number) => (c / 100).toLocaleString('nl-NL', { style: 'currency', currency: 'EUR' });
    const keer = (g: Groep) => `${g.aantal.toLocaleString('nl-NL', { maximumFractionDigits: 2 })}× verkocht aan de Toonbank sinds ${dag(g.eerste)}`;
    const uit: Melding[] = [];
    for (const [id, g] of perProduct) {
        uit.push({
            bron: 'winkel', item_id: id, soort: 'verkocht_zonder_voorraad',
            titel: `Verkocht zonder voorraad: ${g.naam}`,
            tekst: `${keer(g)}, maar ${g.naam} is nog nooit binnen gescand. Scan het bij binnenkomst (levering of sticker) of tel het, dan gaat het er voortaan vanaf.`,
            link: WINKEL_LINK(id),
            metadata: { reden: 'niet_bijgehouden', regels: g.regels, aantal: g.aantal, sinds: g.eerste },
        });
    }
    for (const [id, g] of perArtikel) {
        uit.push({
            bron: 'artikel', item_id: id, soort: 'verkocht_zonder_voorraad',
            titel: `Verkocht zonder voorraad: ${g.naam}`,
            tekst: `${keer(g)}, maar dit artikel hangt aan geen voorraadproduct. Kies het product in zijn vak, dan gaat het er voortaan vanaf.`,
            link: '/verkoop/webshop#artikelen',
            metadata: { reden: 'geen_product', regels: g.regels, aantal: g.aantal, sinds: g.eerste },
        });
    }
    for (const [sleutel, g] of perOpen) {
        uit.push({
            bron: 'artikel', item_id: `open:${sleutel}`, soort: 'verkocht_zonder_voorraad',
            titel: `Verkocht zonder voorraad: open prijs ${g.naam}`,
            tekst: `${g.regels} ${g.regels === 1 ? 'regel' : 'regels'} met open prijs (${euro(g.centen)}) sinds ${dag(g.eerste)}. Daar is niet te zien welk product het was, dus er gaat niets van de voorraad af. Scan of kies het artikel, dan klopt de voorraad.`,
            link: '/verkoop/toonbank',
            metadata: { reden: 'open_prijs', regels: g.regels, centen: g.centen, sinds: g.eerste },
        });
    }
    return uit;
}

export interface KeukenItem { id: number; naam: string; unit: string | null; current_stock: number | null; min_stock: number | null }

/** De keuken in dezelfde vorm: onder min_stock = bijna op, 0 = op. Zonder min_stock geen melding. */
export function keukenMeldingen(items: KeukenItem[]): Melding[] {
    const uit: Melding[] = [];
    for (const i of items) {
        if (i.current_stock == null || i.min_stock == null || i.min_stock <= 0) continue;
        const eenheid = i.unit ?? '';
        const meta = { aanwezig: i.current_stock, drempel: i.min_stock };
        if (i.current_stock <= 0) {
            uit.push({ bron: 'keuken', item_id: String(i.id), soort: 'voorraad_op', titel: `${i.naam} is op (keuken)`, tekst: `Grens: ${i.min_stock} ${eenheid}.`, link: `/voorraad/historie/${i.id}`, metadata: meta });
        } else if (i.current_stock <= i.min_stock) {
            uit.push({ bron: 'keuken', item_id: String(i.id), soort: 'voorraad_laag', titel: `${i.naam} is bijna op: nog ${i.current_stock} ${eenheid}`, tekst: `Grens: ${i.min_stock} ${eenheid}.`, link: `/voorraad/historie/${i.id}`, metadata: meta });
        }
    }
    return uit;
}

export const sleutelVan = (m: Pick<Melding, 'bron' | 'item_id' | 'soort'>) => `${m.bron}:${m.item_id}:${m.soort}`;

/**
 * Wat moet er bij, wat moet er weg. `bekeken` = de items die opnieuw bekeken
 * zijn: alleen daarvan mag een staat verdwijnen (anders wist een evaluatie van
 * één product de meldingen van de rest).
 */
export function verschil(
    aan: Pick<Melding, 'bron' | 'item_id' | 'soort'>[],
    gewenst: Melding[],
    bekeken: (m: Pick<Melding, 'bron' | 'item_id' | 'soort'>) => boolean,
): { nieuw: Melding[]; weg: Pick<Melding, 'bron' | 'item_id' | 'soort'>[] } {
    const aanSet = new Set(aan.map(sleutelVan));
    const gewenstSet = new Set(gewenst.map(sleutelVan));
    return {
        nieuw: gewenst.filter((m) => !aanSet.has(sleutelVan(m))),
        weg: aan.filter((m) => bekeken(m) && !gewenstSet.has(sleutelVan(m))),
    };
}
