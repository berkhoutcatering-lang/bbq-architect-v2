/**
 * Speedy System — al het rekenwerk. Deterministisch, geen AI (regel D/A/H).
 *
 * Kostprijs per stuk = grondstof (prijs per kg × gram rauw)
 *                    + bouwstenen (kosten per stuk × aantal)
 *                    + verpakking.
 * Prijzen in centen; de verkoopprijs is incl. btw, kosten zijn ex btw.
 * Arbeid zit niet in de kostprijs maar telt apart (seconden per stuk).
 */

export type Tak = 'basis' | 'plus' | 'smoker' | 'inkoop';
export type Status = 'idee' | 'test' | 'actief' | 'gestopt';
export type BouwsteenSoort = 'smaak' | 'vulling' | 'wikkel' | 'pekel' | 'rub' | 'korst' | 'overig';

export const TAKKEN: { id: Tak; label: string; uitleg: string }[] = [
    { id: 'basis', label: 'Basis', uitleg: 'Rauw met een smaak, elke dag. Rond € 1,50–1,95.' },
    { id: 'plus', label: 'Plus', uitleg: 'Gevuld of gewikkeld, weekend en buffet. Rond € 2,50–2,95.' },
    { id: 'smoker', label: 'Smoker', uitleg: 'Voorgegaard van de smoker, alleen warm maken.' },
    { id: 'inkoop', label: 'Inkoop', uitleg: 'Kant-en-klaar ingekocht, alleen verpakken.' },
];

export const STATUSSEN: { id: Status; label: string }[] = [
    { id: 'idee', label: 'Idee' },
    { id: 'test', label: 'Test' },
    { id: 'actief', label: 'In de toonbank' },
    { id: 'gestopt', label: 'Gestopt' },
];

export const SOORTEN: { id: BouwsteenSoort; label: string }[] = [
    { id: 'smaak', label: 'Smaak' },
    { id: 'vulling', label: 'Vulling' },
    { id: 'wikkel', label: 'Wikkel' },
    { id: 'pekel', label: 'Pekel' },
    { id: 'rub', label: 'Rub' },
    { id: 'korst', label: 'Korst' },
    { id: 'overig', label: 'Overig' },
];

export interface Grondstof {
    id: string;
    naam: string;
    leverancier: string | null;
    prijs_per_kg_cents: number;
    prijs_datum: string | null;
    notitie: string | null;
    actief: boolean;
}

export interface Bouwsteen {
    id: string;
    naam: string;
    soort: BouwsteenSoort;
    kosten_per_stuk_cents: number;
    herkomst: 'zelf' | 'inkoop';
    notitie: string | null;
    actief: boolean;
}

export interface ProductBouwsteen { bouwsteen_id: string; aantal: number }

export interface Product {
    id: string;
    naam: string;
    tak: Tak;
    status: Status;
    grondstof_id: string | null;
    gram_rauw: number;
    verpakking_cents: number;
    prijs_incl_cents: number;
    btw_pct: number;
    seconden_per_stuk: number;
    thuis_bereiden: string | null;
    notitie: string | null;
    bron: 'zelf' | 'souschef';
    /** Het artikel op de Toonbank waar dit product aan hangt; null = nog niet op de Toonbank. */
    artikel_id: string | null;
    bouwstenen: ProductBouwsteen[];
}

export interface Kostprijs {
    grondstof_cents: number;
    bouwstenen_cents: number;
    verpakking_cents: number;
    totaal_cents: number;
    prijs_ex_cents: number;
    winst_cents: number;
    /** 0..1, null als de prijs 0 is. */
    marge: number | null;
    /** Arbeid per stuk bij het gegeven uurloon. */
    arbeid_cents: number;
    /** Winst na arbeid. */
    winst_na_arbeid_cents: number;
}

/** Kostprijs, marge en winst van één stuk. Onbekende grondstof of bouwsteen telt als 0 (en wordt elders gemeld). */
export function kostprijs(
    p: Pick<Product, 'grondstof_id' | 'gram_rauw' | 'verpakking_cents' | 'prijs_incl_cents' | 'btw_pct' | 'seconden_per_stuk' | 'bouwstenen'>,
    grondstoffen: Map<string, Pick<Grondstof, 'prijs_per_kg_cents'>>,
    bouwstenen: Map<string, Pick<Bouwsteen, 'kosten_per_stuk_cents'>>,
    uurloonCents = 1500,
): Kostprijs {
    const g = p.grondstof_id ? grondstoffen.get(p.grondstof_id) : undefined;
    const grondstof_cents = g ? (g.prijs_per_kg_cents * p.gram_rauw) / 1000 : 0;
    const bouwstenen_cents = p.bouwstenen.reduce((som, b) => som + (bouwstenen.get(b.bouwsteen_id)?.kosten_per_stuk_cents ?? 0) * b.aantal, 0);
    const totaal_cents = grondstof_cents + bouwstenen_cents + p.verpakking_cents;
    const prijs_ex_cents = p.prijs_incl_cents / (1 + p.btw_pct / 100);
    const winst_cents = prijs_ex_cents - totaal_cents;
    const arbeid_cents = (p.seconden_per_stuk / 3600) * uurloonCents;
    return {
        grondstof_cents,
        bouwstenen_cents,
        verpakking_cents: p.verpakking_cents,
        totaal_cents,
        prijs_ex_cents,
        winst_cents,
        marge: prijs_ex_cents > 0 ? winst_cents / prijs_ex_cents : null,
        arbeid_cents,
        winst_na_arbeid_cents: winst_cents - arbeid_cents,
    };
}

/** De prijs incl. btw die bij een doelmarge hoort, afgerond op 5 cent naar boven. */
export function prijsVoorMarge(kostCents: number, doelMarge: number, btwPct = 9): number {
    if (doelMarge >= 1) return 0;
    const ex = kostCents / (1 - doelMarge);
    const incl = ex * (1 + btwPct / 100);
    return Math.ceil(incl / 5) * 5;
}

export interface Regels {
    /** Minimale marge (0..1) per tak. */
    minMarge: Record<Tak, number>;
    /** Hoogste aantal seconden per stuk. */
    maxSeconden: number;
    /** Grammen per stuk voor basis (rauw, incl. verlies). */
    gramBasis: { min: number; max: number };
}

export const STANDAARD_REGELS: Regels = {
    minMarge: { basis: 0.5, plus: 0.55, smoker: 0.5, inkoop: 0.5 },
    maxSeconden: 60,
    gramBasis: { min: 80, max: 140 },
};

export interface Toets { ok: boolean; melding: string }

/**
 * De regels van het systeem: één grondstof, alleen bestaande bouwstenen,
 * hooguit een minuut per stuk en genoeg marge. Een nieuw product moet hier
 * doorheen voordat het in de toonbank mag.
 */
export function toets(p: Product, k: Kostprijs, bekendeGrondstoffen: Set<string>, bekendeBouwstenen: Set<string>, regels: Regels = STANDAARD_REGELS): Toets[] {
    const uit: Toets[] = [];
    if (p.tak !== 'inkoop' || p.grondstof_id) {
        const heeft = !!p.grondstof_id && bekendeGrondstoffen.has(p.grondstof_id);
        uit.push({ ok: heeft, melding: heeft ? 'Eén grondstof uit de vriezer' : 'Kies een grondstof' });
    }
    const onbekend = p.bouwstenen.filter((b) => !bekendeBouwstenen.has(b.bouwsteen_id)).length;
    uit.push({ ok: onbekend === 0, melding: onbekend === 0 ? 'Alleen bestaande bouwstenen' : `${onbekend} bouwsteen bestaat niet (meer)` });
    const snel = p.seconden_per_stuk <= regels.maxSeconden;
    uit.push({ ok: snel, melding: snel ? `Snel: ${p.seconden_per_stuk} sec per stuk` : `Te traag: ${p.seconden_per_stuk} sec (max ${regels.maxSeconden})` });
    const min = regels.minMarge[p.tak];
    const genoeg = k.marge != null && k.marge >= min;
    uit.push({
        ok: genoeg,
        melding: genoeg
            ? `Marge ${pct(k.marge)} (minimaal ${pct(min)})`
            : `Marge ${pct(k.marge)} is te laag (minimaal ${pct(min)}). Vanaf ${euro(prijsVoorMarge(k.totaal_cents, min, p.btw_pct))} klopt het.`,
    });
    if (p.tak === 'basis') {
        const goed = p.gram_rauw >= regels.gramBasis.min && p.gram_rauw <= regels.gramBasis.max;
        uit.push({ ok: goed, melding: goed ? `${p.gram_rauw} g rauw` : `${p.gram_rauw} g rauw: basis hoort rond 100 g` });
    }
    return uit;
}

export interface PlanRegel { product_id: string; stuks: number }

export interface PlanUitkomst {
    stuks: number;
    /** Per grondstof hoeveel kg er uit de vriezer moet (de dag ervoor ontdooien). */
    uitVriezer: { grondstof_id: string; naam: string; kg: number }[];
    /** Per bouwsteen hoeveel porties. */
    bouwstenen: { bouwsteen_id: string; naam: string; porties: number }[];
    minuten: number;
    omzet_incl_cents: number;
    omzet_ex_cents: number;
    kosten_cents: number;
    winst_cents: number;
    arbeid_cents: number;
}

/** Kilo's per grondstof voor een aantal stuks per product, grootste bovenaan. Op 10 g afgerond. */
export function uitDeVriezer(
    plan: PlanRegel[],
    producten: Map<string, Pick<Product, 'grondstof_id' | 'gram_rauw'>>,
    grondstoffen: Map<string, Pick<Grondstof, 'naam'>>,
): { grondstof_id: string; naam: string; kg: number }[] {
    const kg = new Map<string, number>();
    for (const r of plan) {
        const p = producten.get(r.product_id);
        if (!p || !p.grondstof_id || r.stuks <= 0) continue;
        kg.set(p.grondstof_id, (kg.get(p.grondstof_id) ?? 0) + (p.gram_rauw * r.stuks) / 1000);
    }
    return [...kg].map(([id, v]) => ({ grondstof_id: id, naam: grondstoffen.get(id)?.naam ?? 'Onbekend', kg: Math.round(v * 100) / 100 }))
        .sort((a, b) => b.kg - a.kg);
}

/** Wat een dagplan vraagt: kilo's uit de vriezer, bouwstenen, tijd en wat het oplevert. */
export function rekenPlan(
    plan: PlanRegel[],
    producten: Map<string, Product>,
    grondstoffen: Map<string, Grondstof>,
    bouwstenen: Map<string, Bouwsteen>,
    uurloonCents = 1500,
): PlanUitkomst {
    const porties = new Map<string, number>();
    let stuks = 0, seconden = 0, incl = 0, ex = 0, kosten = 0;
    for (const r of plan) {
        const p = producten.get(r.product_id);
        if (!p || r.stuks <= 0) continue;
        const k = kostprijs(p, grondstoffen, bouwstenen, uurloonCents);
        stuks += r.stuks;
        seconden += p.seconden_per_stuk * r.stuks;
        incl += p.prijs_incl_cents * r.stuks;
        ex += k.prijs_ex_cents * r.stuks;
        kosten += k.totaal_cents * r.stuks;
        for (const b of p.bouwstenen) porties.set(b.bouwsteen_id, (porties.get(b.bouwsteen_id) ?? 0) + b.aantal * r.stuks);
    }
    const arbeid = (seconden / 3600) * uurloonCents;
    return {
        stuks,
        uitVriezer: uitDeVriezer(plan, producten, grondstoffen),
        bouwstenen: [...porties].map(([id, v]) => ({ bouwsteen_id: id, naam: bouwstenen.get(id)?.naam ?? 'Onbekend', porties: Math.round(v * 10) / 10 }))
            .sort((a, b) => b.porties - a.porties),
        minuten: Math.round(seconden / 60),
        omzet_incl_cents: Math.round(incl),
        omzet_ex_cents: Math.round(ex),
        kosten_cents: Math.round(kosten),
        winst_cents: Math.round(ex - kosten),
        arbeid_cents: Math.round(arbeid),
    };
}

export interface DagRegel { plan_id: string; product_id: string; naam: string; tak: Tak; stuks: number; gemaakt: number; klaar: boolean }

export interface DagOverzicht {
    /** Wat er vandaag gemaakt wordt; wat nog niet klaar is staat bovenaan. */
    maken: DagRegel[];
    makenStuks: number;
    /** Hoeveel daarvan al gemaakt is (per product hooguit het geplande aantal). */
    makenGemaakt: number;
    /** Wat er vandaag uit de vriezer moet voor het plan van morgen. */
    uitVriezer: { grondstof_id: string; naam: string; kg: number }[];
    morgenStuks: number;
}

/**
 * Het dagplan zoals Vandaag en het keukenscherm het tonen: vandaag maken
 * (met wat al is afgetikt) en uit de vriezer voor morgen.
 */
export function dagOverzicht(
    plan: { id: string; datum: string; product_id: string; stuks: number; gemaakt: number }[],
    producten: Map<string, Pick<Product, 'naam' | 'tak' | 'grondstof_id' | 'gram_rauw'>>,
    grondstoffen: Map<string, Pick<Grondstof, 'naam'>>,
    vandaag: string,
    morgen: string,
): DagOverzicht {
    const maken: DagRegel[] = [];
    for (const r of plan) {
        const p = producten.get(r.product_id);
        if (r.datum !== vandaag || !p || r.stuks <= 0) continue;
        const gemaakt = Math.max(0, r.gemaakt);
        maken.push({ plan_id: r.id, product_id: r.product_id, naam: p.naam, tak: p.tak, stuks: r.stuks, gemaakt, klaar: gemaakt >= r.stuks });
    }
    maken.sort((a, b) => Number(a.klaar) - Number(b.klaar) || a.naam.localeCompare(b.naam, 'nl'));
    const voorMorgen = plan.filter((r) => r.datum === morgen && r.stuks > 0 && producten.has(r.product_id));
    return {
        maken,
        makenStuks: maken.reduce((s, r) => s + r.stuks, 0),
        makenGemaakt: maken.reduce((s, r) => s + Math.min(r.gemaakt, r.stuks), 0),
        uitVriezer: uitDeVriezer(voorMorgen, producten, grondstoffen),
        morgenStuks: voorMorgen.reduce((s, r) => s + r.stuks, 0),
    };
}

/** Kilo's zoals je ze zegt: "2,4 kg", onder de kilo "800 g". */
export function kiloTekst(kg: number): string {
    return kg < 1 ? `${Math.round(kg * 1000)} g` : `${kg.toFixed(1).replace('.', ',')} kg`;
}

/** Eén regel op het wandscherm: een kop en wat eronder staat. */
export interface SchermRegel { kop: string; detail: string | null }

/**
 * Het dagplan als twee regels tekst voor het wandscherm (dat zelf niets
 * rekent of opmaakt). Null = die regel is er vandaag niet.
 */
export function schermRegels(o: DagOverzicht, maxNamen = 4): { maken: SchermRegel | null; uitVriezer: SchermRegel | null } {
    const open = o.maken.filter((r) => !r.klaar);
    const namen = open.slice(0, maxNamen).map((r) => `${r.naam} ${r.stuks - r.gemaakt}`).join(' · ');
    const rest = open.length > maxNamen ? ` · en nog ${open.length - maxNamen}` : '';
    const maken: SchermRegel | null = o.maken.length === 0 ? null
        : open.length === 0 ? { kop: `Vandaag maken: alle ${o.makenStuks} stuks zijn klaar`, detail: null }
        : { kop: `Vandaag maken: nog ${o.makenStuks - o.makenGemaakt} van ${o.makenStuks} stuks`, detail: `${namen}${rest}` };
    const uitVriezer: SchermRegel | null = o.uitVriezer.length === 0 ? null
        : { kop: `Uit de vriezer voor morgen (${o.morgenStuks} stuks)`, detail: o.uitVriezer.map((v) => `${kiloTekst(v.kg)} ${v.naam.toLowerCase()}`).join(' · ') };
    return { maken, uitVriezer };
}

/** De stuks van dezelfde weekdag een week eerder, alleen voor producten die nog meedoen. */
export function vorigeWeek(
    plan: { datum: string; product_id: string; stuks: number }[],
    datumVorigeWeek: string,
    doetMee: Set<string>,
): Record<string, number> {
    const uit: Record<string, number> = {};
    for (const r of plan) {
        if (r.datum === datumVorigeWeek && r.stuks > 0 && doetMee.has(r.product_id)) uit[r.product_id] = r.stuks;
    }
    return uit;
}

/** Tak-gemiddelden over actieve (of anders alle) producten: gemiddelde prijs ex btw en kostprijs per stuk. */
export function gemiddeldPerTak(
    producten: Product[],
    grondstoffen: Map<string, Grondstof>,
    bouwstenen: Map<string, Bouwsteen>,
): Record<Tak, { aantal: number; prijs_ex_cents: number; kost_cents: number; marge: number | null }> {
    const leeg = () => ({ aantal: 0, prijs_ex_cents: 0, kost_cents: 0, marge: null as number | null });
    const uit: Record<Tak, ReturnType<typeof leeg>> = { basis: leeg(), plus: leeg(), smoker: leeg(), inkoop: leeg() };
    const actief = producten.filter((p) => p.status === 'actief');
    const bron = actief.length > 0 ? actief : producten.filter((p) => p.status !== 'gestopt');
    for (const p of bron) {
        const k = kostprijs(p, grondstoffen, bouwstenen);
        const t = uit[p.tak];
        t.aantal += 1;
        t.prijs_ex_cents += k.prijs_ex_cents;
        t.kost_cents += k.totaal_cents;
    }
    for (const t of Object.values(uit)) {
        if (t.aantal > 0) {
            t.prijs_ex_cents /= t.aantal;
            t.kost_cents /= t.aantal;
            t.marge = t.prijs_ex_cents > 0 ? (t.prijs_ex_cents - t.kost_cents) / t.prijs_ex_cents : null;
        }
    }
    return uit;
}

/**
 * Verkochte stuks per Toonbank-artikel uit bonregels. Een tegenbon heeft een
 * negatief aantal en gaat er dus vanzelf af. Regels zonder artikel tellen niet.
 */
export function telVerkocht(regels: { artikel_id: string | null; aantal: number | string | null }[]): Map<string, number> {
    const uit = new Map<string, number>();
    for (const r of regels) {
        const n = Number(r.aantal);
        if (!r.artikel_id || !Number.isFinite(n)) continue;
        uit.set(r.artikel_id, (uit.get(r.artikel_id) ?? 0) + n);
    }
    for (const [id, n] of uit) uit.set(id, Math.round(n * 100) / 100);
    return uit;
}

export function euro(cents: number): string {
    return `€ ${(cents / 100).toFixed(2).replace('.', ',')}`;
}

export function pct(v: number | null): string {
    return v == null ? '—' : `${Math.round(v * 100)}%`;
}
