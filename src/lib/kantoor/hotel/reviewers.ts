/**
 * De reviewers van het kantoor die nog ontbraken (software, geen AI).
 *
 * Een reviewer controleert het werk van zijn kamer voordat het op jouw lijstje
 * komt. Elke functie is zuiver: ze krijgt het werk en geeft een oordeel terug,
 * met per afgekeurd punt een zin in gewone taal. De manager (software) beslist
 * daarna: goed → klaar melden, anders opnieuw of "vast".
 *
 * De checks komen van de kaarten in het plandoc (tabblad Agentkaarten).
 * De Keurmeester (Studio) en de Etalagekeurder (Content) bestaan al, in
 * src/lib/kantoor/studio/keten/keurmeester.ts en content/ketting.ts.
 */
import type { PlanRegel } from '../drankketen';
import type { Keuze, WachtendeKetting } from '../lijstmaker';
import { marge } from '../ontvangst/natelling';

export interface Oordeel {
    goed: boolean;
    /** Eén zin per afgekeurd punt. Leeg als alles goed is. */
    punten: string[];
}

const oordeel = (punten: string[]): Oordeel => ({ goed: punten.length === 0, punten });

/** Mooie prijzen eindigen op ,00, ,25, ,50, ,75 of ,95. */
export function isMooiePrijs(cents: number): boolean {
    return [0, 25, 50, 75, 95].includes(Math.round(cents) % 100);
}

const euro = (c: number) => `€${(c / 100).toFixed(2).replace('.', ',')}`;

/* ------------------------------------------------------------------ */
/* Factuurkeurder — kamer Factuur & prijs                              */
/* ------------------------------------------------------------------ */

export interface FactuurWerk {
    plan: PlanRegel[];
    /** Uit de natelling: verschil tussen de regels en het factuurtotaal, in centen. */
    verschilCents: number | null;
    /** Is dit factuurnummer al eens verwerkt bij deze leverancier? */
    factuurnummerBekend?: boolean;
    /** Aantal voorraadmutaties dat deze ketting schreef. Moet 0 zijn. */
    voorraadMutaties: number;
    /** Nieuwe paspoorten van deze levering, met wat er in het barcodevak staat. */
    nieuwePaspoorten?: { naam: string; barcode: string | null }[];
    /** Inkoopprijs per regel (excl. btw, per stuk), voor de gemiddelde marge. */
    inkoopCents?: Map<string, number>;
    /** Grote blikken (boven €5 toegestaan, hooguit twee). */
    groteBlikken?: Set<string>;
}

const MAX_PRIJS = 500;
const MAX_GROOT = 650;

export function factuurkeurder(w: FactuurWerk): Oordeel {
    const p: string[] = [];
    if (w.verschilCents === null) p.push('Het factuurtotaal ontbreekt, dus de regels zijn niet na te tellen.');
    /* Afronding: één cent per regel, minimaal 2 en hooguit 10 (dezelfde regel als de natelling). */
    else if (Math.abs(w.verschilCents) > marge(w.plan.length)) p.push(`De regels wijken ${euro(Math.abs(w.verschilCents))} af van het factuurtotaal.`);
    if (w.factuurnummerBekend) p.push('Dit factuurnummer is al eens verwerkt bij deze leverancier.');
    if (w.voorraadMutaties > 0) p.push(`Deze ketting schreef ${w.voorraadMutaties} voorraadmutatie(s). Dat mag alleen bij jouw aftik.`);
    for (const ps of w.nieuwePaspoorten ?? []) {
        if (ps.barcode) p.push(`${ps.naam}: het barcodevak is al gevuld. Dat doe jij bij het uitpakken.`);
    }

    const drank = w.plan.filter((r) => r.actie !== 'overslaan');
    let groot = 0;
    for (const r of drank) {
        const naam = r.regel.naam;
        /* Een kloppend factuurtotaal bewijst niets over het aantal stuks: dat kijken we apart na. */
        if (r.regel.aantalStuks === null) p.push(`${naam}: het aantal stuks is niet bekend. Tel het bij het uitpakken.`);
        const c = r.prijsVoorstelCents;
        if (c === null) continue;
        const inkoop = r.regel.stukprijsExclCents;
        if (inkoop !== null && c / (1 + (r.regel.btwPct ?? 21) / 100) < inkoop) p.push(`${naam}: ${euro(c)} ligt onder de inkoop (${euro(inkoop)} zonder btw).`);
        if (!isMooiePrijs(c)) p.push(`${naam}: ${euro(c)} is geen mooie prijs (,00 ,25 ,50 ,75 of ,95).`);
        if (c > MAX_PRIJS) {
            if (w.groteBlikken?.has(naam) && c <= MAX_GROOT) groot++;
            else if (!r.let_op.length) p.push(`${naam}: ${euro(c)} is boven €5 zonder vlag voor jou.`);
        }
    }
    if (groot > 2) p.push(`${groot} grote blikken boven €5; hooguit twee.`);

    if (w.inkoopCents && w.inkoopCents.size) {
        let omzet = 0;
        let inkoop = 0;
        for (const r of drank) {
            const i = w.inkoopCents.get(r.regel.naam);
            if (r.prijsVoorstelCents === null || i === undefined) continue;
            omzet += r.prijsVoorstelCents / 1.21;
            inkoop += i;
        }
        if (omzet > 0) {
            const marge = (omzet - inkoop) / omzet;
            if (marge < 0.38 || marge > 0.42) p.push(`De gemiddelde marge is ${Math.round(marge * 100)}%; de huisregel is 38 tot 42%.`);
        }
    }
    return oordeel(p);
}

/* ------------------------------------------------------------------ */
/* Lijstkeurder — Secretariaat                                         */
/* ------------------------------------------------------------------ */

export interface LijstWerk {
    keuzes: Keuze[];
    /** De kettingen achter de keuzes. */
    kettingen: Map<string, WachtendeKetting>;
    /** Keuzes die al eerder beslist zijn (keten_id). */
    alBeslist?: Set<string>;
    /** Kettingen waarvan een kamer nog niet klaar meldde of een reviewer afkeurde. */
    nietKlaar?: Set<string>;
}

/** Keurt het lijstje; afgekeurde keuzes gaan terug, de rest gaat gewoon om 07:00. */
export function lijstkeurder(w: LijstWerk): Oordeel & { terug: string[] } {
    const p: string[] = [];
    const terug: string[] = [];
    const weg = (id: string, zin: string) => { p.push(zin); if (!terug.includes(id)) terug.push(id); };
    if (w.keuzes.length > 3) p.push(`${w.keuzes.length} keuzes; hooguit drie.`);
    const gezien = new Set<string>();
    for (const k of w.keuzes) {
        const letters = k.opties.map((o) => o.letter).join('');
        if (letters !== 'ABC' || k.opties.some((o) => !o.tekst.trim())) weg(k.keten_id, `“${k.vraag}”: niet alle drie de opties A, B en C zijn ingevuld.`);
        if (gezien.has(k.keten_id)) weg(k.keten_id, `“${k.vraag}” staat er dubbel.`);
        gezien.add(k.keten_id);
        if (w.alBeslist?.has(k.keten_id)) weg(k.keten_id, `“${k.vraag}” is al beslist.`);
        const ketting = w.kettingen.get(k.keten_id);
        if (!ketting) { weg(k.keten_id, `“${k.vraag}”: de ketting bestaat niet (meer).`); continue; }
        if (ketting.modus !== 'echt') weg(k.keten_id, `“${k.vraag}” komt uit een ketting in de schaduwmodus.`);
        if (w.nietKlaar?.has(k.keten_id)) weg(k.keten_id, `“${k.vraag}”: nog niet elke kamer meldde klaar.`);
        const bundel = Array.isArray((ketting.plan as { items?: unknown[] }).items) && ((ketting.plan as { items: unknown[] }).items.length > 1);
        if (ketting.akkoord_niveau >= 2 && bundel) weg(k.keten_id, `“${k.vraag}”: iets op niveau 2 mag niet gebundeld in één keuze.`);
    }
    return { ...oordeel(p), terug };
}

/* ------------------------------------------------------------------ */
/* Ontvangstkeurder — Ontvangst                                        */
/* ------------------------------------------------------------------ */

export interface OntvangstRegel {
    naam: string;
    productId: string | null;
    barcode: string | null;
    /** Door jou afgetikt? */
    afgetikt: boolean;
    ontvangen: number;
    kapot: number;
    gefactureerd: number | null;
    afwijkingNotitie: string | null;
    /** Wat er in de voorraad bij kwam voor deze regel. */
    voorraadMutatie: number;
    /** Wie de mutatie schreef: 'aftik' (jij) of iets anders. */
    mutatieBron: 'aftik' | 'factuur' | 'agent' | null;
    verkoopbaar: boolean;
}

export function ontvangstkeurder(regels: OntvangstRegel[]): Oordeel & { barcodeNogScannen: string[]; creditnota: string[] } {
    const p: string[] = [];
    const barcodeNogScannen: string[] = [];
    const creditnota: string[] = [];
    const perCode = new Map<string, Set<string>>();
    for (const r of regels) {
        if (r.voorraadMutatie !== 0 && r.mutatieBron !== 'aftik') p.push(`${r.naam}: de voorraad veranderde zonder jouw aftik.`);
        if (r.afgetikt && !r.barcode) barcodeNogScannen.push(r.naam);
        if (r.barcode && r.productId) (perCode.get(r.barcode) ?? perCode.set(r.barcode, new Set()).get(r.barcode)!).add(r.productId);
        if (r.afgetikt && r.ontvangen - r.kapot !== r.voorraadMutatie) {
            p.push(`${r.naam}: binnen (${r.ontvangen}) min kapot (${r.kapot}) is niet gelijk aan de voorraadmutatie (${r.voorraadMutatie}).`);
        }
        const tekort = r.gefactureerd !== null && r.ontvangen < r.gefactureerd;
        if ((tekort || r.kapot > 0) && r.afgetikt) {
            if (!r.afwijkingNotitie) p.push(`${r.naam}: er is een verschil met de factuur zonder notitie.`);
            creditnota.push(r.naam);
        }
        if (r.verkoopbaar && !r.afgetikt) p.push(`${r.naam}: staat op verkoopbaar zonder status ontvangen.`);
    }
    for (const [code, producten] of perCode) if (producten.size > 1) p.push(`Barcode ${code} hoort bij ${producten.size} producten.`);
    return { ...oordeel(p), barcodeNogScannen, creditnota };
}

/* ------------------------------------------------------------------ */
/* Paspoortkeurder — Bierkenner                                        */
/* ------------------------------------------------------------------ */

export interface PaspoortVak {
    status: 'leeg' | 'concept' | 'klaar';
    waarde?: unknown;
    bron?: { url?: string | null } | null;
    /** Waarom het leeg is (zo heet het in het paspoort van chat 4). */
    melding?: string | null;
    door?: string | null;
}

export interface PaspoortWerk {
    vakjes: Record<string, PaspoortVak | undefined>;
    /** Inhoud volgens de factuur, in cl. */
    factuurCl?: number | null;
    /** Bestaande vleesproducten in de Toonbank (id's). */
    vleesIds?: Set<string>;
    /** Heeft deze kamer het allergenenvak aangeraakt? */
    allergenenAangeraakt?: boolean;
}

export const VERBODEN_WOORDEN = ['untappd', 'glutenvrij', 'allergeen', 'bevat', 'gezond'];

export function paspoortkeurder(w: PaspoortWerk): Oordeel {
    const p: string[] = [];
    for (const k of ['alcohol', 'stijl', 'inhoud_cl']) {
        const v = w.vakjes[k];
        if (!v || v.status === 'leeg') {
            if (!v?.melding) p.push(`${k}: leeg zonder reden.`);
            continue;
        }
        if (!v.bron?.url) p.push(`${k}: heeft geen bronlink.`);
        else if (/untappd\.com/i.test(v.bron.url)) p.push(`${k}: Untappd is geen toegestane bron.`);
    }
    const alcohol = Number(w.vakjes.alcohol?.waarde);
    if (Number.isFinite(alcohol) && alcohol > 15) p.push(`Alcohol ${alcohol}% past niet in de winkel (hooguit 15%).`);
    const cl = Number(w.vakjes.inhoud_cl?.waarde);
    if (w.factuurCl && Number.isFinite(cl) && Math.abs(cl - w.factuurCl) > 0.5) p.push(`Inhoud volgens de bron (${cl} cl) wijkt af van de factuur (${w.factuurCl} cl).`);
    const smaak = w.vakjes.smaaktekst?.waarde;
    if (typeof smaak === 'string') {
        if (smaak.trim().split(/\s+/).length > 20) p.push('De smaaktekst is langer dan 20 woorden.');
        const fout = VERBODEN_WOORDEN.filter((v) => smaak.toLowerCase().includes(v));
        if (fout.length) p.push(`De smaaktekst bevat verboden woorden: ${fout.join(', ')}.`);
    }
    const combi = w.vakjes.combinatie?.waarde as { product_id?: string } | string | undefined;
    const combiId = typeof combi === 'object' && combi ? combi.product_id : undefined;
    if (w.vakjes.combinatie && w.vakjes.combinatie.status !== 'leeg' && w.vleesIds && (!combiId || !w.vleesIds.has(combiId))) {
        p.push('De combinatie wijst niet naar een vleesproduct dat in de Toonbank bestaat.');
    }
    if (w.vakjes.cijfervoorstel?.status === 'klaar') p.push('Het cijfervoorstel staat op klaar; vastzetten doe jij, in je eigen vakje.');
    const hb = w.vakjes.hb_cijfer;
    if (hb && hb.status !== 'leeg' && hb.door !== 'jij') p.push('Het Hop & Bites-cijfer is niet door jou gezet.');
    const allergenen = w.vakjes.allergenen;
    if (allergenen && allergenen.status !== 'leeg' && allergenen.door !== 'jij') p.push('Het allergenenvak is niet door jou ingevuld.');
    if (w.allergenenAangeraakt) p.push('Het allergenenvak is door deze kamer aangeraakt. Dat is alleen voor jou.');
    return oordeel(p);
}

/* ------------------------------------------------------------------ */
/* Reparatiekeurder — Onderhoud                                        */
/* ------------------------------------------------------------------ */

export interface ReparatieWerk {
    testsGroen: boolean;
    nieuweTests: number;
    gewijzigdeBestanden: string[];
    toegestaneMappen: string[];
    diff: string;
    prOpen: boolean;
    gemerged: boolean;
    beschrijving: string;
}

const SLEUTEL = /(sk-ant-[a-z0-9-]{10,}|sk_live_[a-z0-9]{10,}|eyJ[a-zA-Z0-9_-]{20,}\.[a-zA-Z0-9_-]{20,}|AIza[0-9A-Za-z_-]{30,}|ghp_[a-zA-Z0-9]{30,})/;

export function reparatiekeurder(w: ReparatieWerk): Oordeel {
    const p: string[] = [];
    if (!w.testsGroen) p.push('De testversie bouwt niet, of niet alle tests slagen.');
    if (w.nieuweTests < 1) p.push('Er is geen nieuwe test bij.');
    const buiten = w.gewijzigdeBestanden.filter((f) => !w.toegestaneMappen.some((m) => f.startsWith(m)));
    if (buiten.length) p.push(`Buiten de opgegeven mappen veranderd: ${buiten.slice(0, 3).join(', ')}${buiten.length > 3 ? ' …' : ''}.`);
    if (/^\+.*\b(drop\s+table|drop\s+column|truncate)\b/im.test(w.diff)) p.push('Er zit een migratie in die tabellen of kolommen wist.');
    if (SLEUTEL.test(w.diff)) p.push('Er staat een sleutel of token in de wijziging.');
    if (!w.prOpen || w.gemerged) p.push('De pull request staat niet meer open, of is al gemerged.');
    const b = w.beschrijving.toLowerCase();
    if (!(b.includes('wat mis') && b.includes('wat veranderd') && b.includes('testen'))) p.push('De tekst mist een van de drie delen: wat mis was, wat veranderd is, hoe te testen.');
    return oordeel(p);
}
