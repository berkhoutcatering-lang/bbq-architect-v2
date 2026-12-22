/**
 * Besluiten (T01 Secretariaat): BESLUIT-01 t/m 08 en 51. Zuiver, geen AI.
 *
 * Eén regel per dossier op jouw lijst, met de losse besluiten erin. Een tik
 * geldt voor precies één actie, één bestemming en één versie. Uitvoeren doet
 * daarna de bevoegde uitvoerder per besluit, met bewijs en teruglezen.
 * De lijst op je telefoon is kantoor_keuzes (besluit Mathijs 21-12-2026).
 */

export type Besluitstatus = 'open' | 'akkoord' | 'afgewezen' | 'teruggestuurd' | 'verouderd' | 'uitgevoerd' | 'onzeker' | 'dicht';

export interface Besluit {
    id: string;
    dossierId: string;
    /** Wat er gebeurt, bijvoorbeeld 'boek', 'claim', 'barcode'. */
    actie: string;
    /** Waar het landt, bijvoorbeeld 'voorraad:Schoonoorder Blond'. */
    bestemming: string;
    versie: number;
    /** Team en taak die het voorstel maakten; daar gaat een afwijzing heen. */
    gemaaktDoor: { team: string; taakId: string };
    voorstel: string;
    waarschuwing: string | null;
    status: Besluitstatus;
    soort: Urgentie;
    akkoordVersie: number | null;
    reden: string | null;
    bewijs: unknown;
    uiterlijk: string | null;
}

/* ---------- BESLUIT-01 Dossierbundelaar ---------- */

export interface Dossierregel { dossierId: string; besluiten: Besluit[] }

/** Eén regel per dossier; elke keuze blijft een eigen besluit. */
export function bundel(besluiten: Besluit[]): Dossierregel[] {
    const m = new Map<string, Besluit[]>();
    for (const b of besluiten) {
        if (b.status === 'verouderd' || b.status === 'dicht') continue;
        m.set(b.dossierId, [...(m.get(b.dossierId) ?? []), b]);
    }
    return [...m.entries()].map(([dossierId, besluiten]) => ({ dossierId, besluiten }));
}

/* ---------- BESLUIT-02 Prioriteitenbeheerder ---------- */

export type Urgentie = 'voedselveiligheid' | 'kassa_plat' | 'geld' | 'klant_wacht' | 'vandaag' | 'later';
const KAN_NIET_WACHTEN: Urgentie[] = ['voedselveiligheid', 'kassa_plat', 'geld', 'klant_wacht'];
const RANG: Record<Urgentie, number> = { voedselveiligheid: 0, kassa_plat: 0, geld: 0, klant_wacht: 0, vandaag: 1, later: 2 };

export function kanNietWachten(u: Urgentie): boolean {
    return KAN_NIET_WACHTEN.includes(u);
}

/** Sorteert: kan niet wachten, vandaag, later. Tijdens winkeluren gaat er alleen een melding uit bij kan niet wachten. */
export function sorteer<T extends { soort: Urgentie }>(items: T[], inWinkeluren: boolean): { volgorde: T[]; melden: T[] } {
    const volgorde = [...items].sort((a, b) => RANG[a.soort] - RANG[b.soort]);
    const melden = inWinkeluren ? volgorde.filter((i) => kanNietWachten(i.soort)) : volgorde.filter((i) => i.soort !== 'later');
    return { volgorde, melden };
}

/* ---------- BESLUIT-03 Briefingschrijver ---------- */

export interface Uitkomst { bron: string | null; verwacht?: number; geteld?: number; product?: string }

/** Vast sjabloon, hooguit 3 zinnen, getallen uit de uitkomst. Zonder bron geen voorstel. */
export function briefing(u: Uitkomst): string | null {
    if (!u.bron || u.verwacht === undefined || u.geteld === undefined) return null;
    const verschil = u.verwacht - u.geteld;
    const wat = u.product ? ` van ${u.product}` : '';
    if (verschil === 0) return `Er zijn ${u.geteld} stuks${wat} geteld, zoals verwacht. Er is niets te kiezen. Bron: ${u.bron}.`;
    return `Verwacht ${u.verwacht}, geteld ${u.geteld}${wat}: ${Math.abs(verschil)} ${verschil > 0 ? 'te weinig' : 'te veel'}. `
        + `Voorstel: boek ${u.geteld} en zet ${Math.abs(verschil)} open. Bron: ${u.bron}.`;
}

/* ---------- BESLUIT-04 Gevolgencontroleur ---------- */

export interface Gevolg { gegeven: string; voor: string; na: string }

/** Toont voor en na per gegeven, en zegt erbij als een open bestelling geraakt wordt. Niets weglaten. */
export function gevolgen(w: { gegeven: string; voor: number; na: number; openOrders?: { id: string; aantal: number }[] }): Gevolg[] {
    const uit: Gevolg[] = [{ gegeven: w.gegeven, voor: String(w.voor), na: String(w.na) }];
    for (const o of w.openOrders ?? []) uit.push({ gegeven: `open bestelling ${o.id}`, voor: `${o.aantal} gereserveerd`, na: `${o.aantal} gereserveerd, vrij wordt ${w.na - o.aantal}` });
    return uit;
}

/* ---------- BESLUIT-05 Besluitregistrator ---------- */

export type Keuze = 'goedkeuren' | 'aanpassen' | 'afwijzen' | 'terugsturen';
export interface Tik { besluitId: string; versie: number; keuze: Keuze; reden?: string; door: 'mathijs' }
export type Registratie = { telt: true; besluit: Besluit } | { telt: false; reden: string; actueel?: Besluit };

/** De tik geldt voor precies deze versie. Een verouderde tik telt niet. Afwijzen en terugsturen vragen een reden. */
export function registreer(b: Besluit, t: Tik): Registratie {
    if (t.besluitId !== b.id) return { telt: false, reden: 'ander besluit' };
    if (b.status !== 'open') return { telt: false, reden: `besluit is al ${b.status}`, actueel: b };
    if (t.versie !== b.versie) return { telt: false, reden: 'het voorstel is intussen veranderd', actueel: b };
    if ((t.keuze === 'afwijzen' || t.keuze === 'terugsturen') && !t.reden?.trim()) return { telt: false, reden: 'geef een reden' };
    const status: Besluitstatus = t.keuze === 'goedkeuren' ? 'akkoord' : t.keuze === 'afwijzen' ? 'afgewezen' : 'teruggestuurd';
    return { telt: true, besluit: { ...b, status, akkoordVersie: t.keuze === 'goedkeuren' ? t.versie : null, reden: t.reden?.trim() || null } };
}

/**
 * Het voorstel verandert (nieuwe bronversie): een open besluit krijgt een nieuwe versie; een akkoord vervalt.
 * Is de uitvoering onzeker of al gedaan, dan wijzigt er niets: anders hoort het bewijs bij een ander voorstel.
 */
export function wijzigVoorstel(b: Besluit, voorstel: string): Besluit {
    if (b.status === 'onzeker') throw new Error(`besluit ${b.id} is onzeker uitgevoerd: eerst teruglezen, dan pas wijzigen`);
    if (b.status === 'uitgevoerd' || b.status === 'dicht') throw new Error(`besluit ${b.id} is al uitgevoerd: maak een nieuw besluit`);
    return { ...b, versie: b.versie + 1, voorstel, status: b.status === 'akkoord' ? 'open' : b.status, akkoordVersie: null, bewijs: null };
}

/* ---------- BESLUIT-06 Terugstuurder ---------- */

export interface Hersteltaak { team: string; taakId: string; dossierId: string; reden: string }

/** Alleen het geraakte onderdeel gaat terug, naar de taak die het maakte. */
export function terugsturen(b: Besluit): { taak: Hersteltaak } | { vraag: string } {
    if (b.status !== 'afgewezen' && b.status !== 'teruggestuurd') return { vraag: 'dit besluit is niet afgewezen' };
    if (!b.reden) return { vraag: 'geef een reden' };
    return { taak: { team: b.gemaaktDoor.team, taakId: b.gemaaktDoor.taakId, dossierId: b.dossierId, reden: b.reden } };
}

/* ---------- BESLUIT-07 Resultaatbewaker ---------- */

/** Pas dicht met bewijs. Geen bewijs na de afgesproken tijd: open en een melding. */
export function bewaak(b: Besluit, nu: Date): { besluit: Besluit; melding: string | null } {
    if (b.bewijs !== null && b.bewijs !== undefined && (b.status === 'uitgevoerd' || b.status === 'akkoord')) return { besluit: { ...b, status: 'dicht' }, melding: null };
    const te_laat = b.uiterlijk !== null && nu.getTime() > new Date(b.uiterlijk).getTime();
    return { besluit: b, melding: te_laat && b.status !== 'dicht' ? `geen bewijs voor "${b.actie}" (${b.bestemming})` : null };
}

/* ---------- BESLUIT-08 Dagrapporteur ---------- */

export interface Dagstart { bovenaan: Dossierregel[]; rest: number; geregeld: string[]; tekst: string }

/** Eén scherm: hooguit 3 dossiers bovenaan; niets open zegt dat en somt op wat geregeld is. */
export function dagstart(regels: Dossierregel[], geregeld: string[]): Dagstart {
    const open = regels.filter((r) => r.besluiten.some((b) => b.status === 'open'));
    const gesorteerd = open.sort((a, b) => Math.min(...a.besluiten.map((x) => RANG[x.soort])) - Math.min(...b.besluiten.map((x) => RANG[x.soort])));
    const bovenaan = gesorteerd.slice(0, 3);
    const tekst = open.length === 0
        ? `Niets wacht op jou. Geregeld: ${geregeld.length ? geregeld.join(', ') : 'nog niets vandaag'}.`
        : `${open.length} ${open.length === 1 ? 'dossier wacht' : 'dossiers wachten'} op jou.`;
    return { bovenaan, rest: Math.max(0, open.length - 3), geregeld, tekst };
}

/* ---------- BESLUIT-51 Alles zoals voorgesteld ---------- */

export interface Lijstvoorstel { besluitId: string; versie: number }

/** De software stelt alleen de lijst samen: alle open besluiten zonder waarschuwing, met hun versie op dat moment. */
export function stelLijstSamen(regel: Dossierregel): Lijstvoorstel[] {
    return regel.besluiten.filter((b) => b.status === 'open' && !b.waarschuwing).map((b) => ({ besluitId: b.id, versie: b.versie }));
}

/**
 * Na één tik krijgt elk besluit uit de getoonde lijst een eigen akkoord, voor
 * de versie die Mathijs zag. Is een versie intussen veranderd, dan wordt dat
 * besluit tegengehouden.
 */
export function allesZoalsVoorgesteld(getoond: Lijstvoorstel[], actueel: Besluit[]): { akkoord: Besluit[]; tegengehouden: { besluit: Besluit; reden: string }[] } {
    const akkoord: Besluit[] = [];
    const tegengehouden: { besluit: Besluit; reden: string }[] = [];
    for (const g of getoond) {
        const b = actueel.find((x) => x.id === g.besluitId);
        if (!b) continue;
        if (b.waarschuwing) { tegengehouden.push({ besluit: b, reden: 'heeft een waarschuwing' }); continue; }
        const r = registreer(b, { besluitId: b.id, versie: g.versie, keuze: 'goedkeuren', door: 'mathijs' });
        if (r.telt) akkoord.push(r.besluit);
        else tegengehouden.push({ besluit: b, reden: 'reden' in r ? r.reden : 'niet geteld' });
    }
    return { akkoord, tegengehouden };
}

/* ---------- Uitvoeren per besluit (met SYNC-06: eerst teruglezen) ---------- */

export type Uitvoering = 'gelukt' | 'geen_antwoord' | 'fout';
export interface Uitvoerder { voerUit(b: Besluit): Uitvoering; leesTerug(b: Besluit): 'gebeurd' | 'niet_gebeurd' }

/**
 * Voert een geaccordeerd besluit precies één keer uit.
 * - Al uitgevoerd of dicht: niets herhalen.
 * - Onzeker: eerst teruglezen. Gebeurd → uitgevoerd. Niet gebeurd → nog één poging.
 * - Een akkoord voor een oude versie wordt nooit uitgevoerd.
 */
export function voerBesluitUit(b: Besluit, u: Uitvoerder): Besluit {
    if (b.status === 'uitgevoerd' || b.status === 'dicht') return b;
    if (b.status === 'onzeker') {
        // Hoort het akkoord bij een andere versie, dan zegt teruglezen niets over dit voorstel: het blijft onzeker.
        if (b.akkoordVersie !== b.versie) return b;
        if (u.leesTerug(b) === 'gebeurd') return { ...b, status: 'uitgevoerd', bewijs: { teruggelezen: true } };
        b = { ...b, status: 'akkoord' };
    }
    if (b.status !== 'akkoord' || b.akkoordVersie !== b.versie) return b;
    const uit = u.voerUit(b);
    if (uit === 'gelukt') return { ...b, status: 'uitgevoerd', bewijs: { uitgevoerd: true } };
    if (uit === 'geen_antwoord') return { ...b, status: 'onzeker' };
    return b;
}
