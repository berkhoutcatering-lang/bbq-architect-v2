/**
 * Kamer 8 · Keuken (fase 2). Alles is software.
 *
 * Regels van de kaart:
 *  - Niets valt weg: elke bestelregel staat op de snijlijst of op "zelf snijden".
 *  - Geen gram, prijs of allergeen bedacht: alles komt uit de bestelling of het recept.
 *  - Een label zonder allergenen uit jouw recept wordt niet gemaakt.
 *  - Een ophaalbericht is een concept; versturen doe jij, per stuk.
 */
import type { Oordeel } from '../hotel/reviewers';

/* ── Snijlijstmaker ──────────────────────────────────────────────────────── */

export interface BestelRegelIn { artikelId: string | null; naam: string; aantal: number; omschrijving?: string | null }
export interface BestellingIn { id: string; bron: 'webshop' | 'toonbank' | 'catering' | string; klant?: string | null; ophaalmoment?: string | null; regels: BestelRegelIn[] }

export interface SnijRegel { artikelId: string; naam: string; aantal: number; bestellingen: string[] }
export interface ZelfSnijden { bestelling: string; omschrijving: string }

export function snijlijst(bestellingen: BestellingIn[]): { lijst: SnijRegel[]; zelfSnijden: ZelfSnijden[]; regelsIn: number } {
    const m = new Map<string, SnijRegel>();
    const zelf: ZelfSnijden[] = [];
    let regelsIn = 0;
    for (const b of bestellingen) {
        for (const r of b.regels) {
            regelsIn++;
            if (!r.artikelId) {
                zelf.push({ bestelling: b.id, omschrijving: r.omschrijving?.trim() || r.naam });
                continue;
            }
            const s = m.get(r.artikelId) ?? { artikelId: r.artikelId, naam: r.naam, aantal: 0, bestellingen: [] };
            s.aantal += r.aantal;
            if (!s.bestellingen.includes(b.id)) s.bestellingen.push(b.id);
            m.set(r.artikelId, s);
        }
    }
    return { lijst: [...m.values()].sort((a, b) => a.naam.localeCompare(b.naam, 'nl')), zelfSnijden: zelf, regelsIn };
}

/* ── Labelmaker ──────────────────────────────────────────────────────────── */

export interface ReceptIn { id: string; naam: string; allergenen: string[] | null; houdbaarDagen: number | null }
export interface Label { bestelling: string; product: string; allergenen: string[]; allergenenBron: string; tht: string | null }

/** Een label, of een melding als het recept geen ingevulde allergenen heeft. */
export function maakLabel(bestelling: string, recept: ReceptIn, gemaakt: string): { label: Label } | { melding: string } {
    if (!recept.allergenen) return { melding: `${recept.naam}: in het recept staan nog geen allergenen. Geen label; vul ze eerst zelf in.` };
    let tht: string | null = null;
    if (recept.houdbaarDagen !== null && recept.houdbaarDagen >= 0) {
        const d = new Date(`${gemaakt}T12:00:00Z`);
        d.setUTCDate(d.getUTCDate() + recept.houdbaarDagen);
        tht = d.toISOString().slice(0, 10);
    }
    return { label: { bestelling, product: recept.naam, allergenen: recept.allergenen, allergenenBron: `recept ${recept.id}`, tht } };
}

/** ZPL voor de Zebra ZD621 (203 dpi, label 60 × 40 mm). Alleen tekst uit het label zelf. */
export function labelZpl(l: Label): string {
    const schoon = (s: string) => s.replace(/[\^~\\]/g, ' ').slice(0, 40);
    const regels = [
        '^XA', '^CI28', '^PW480', '^LL320',
        `^FO20,20^A0N,34,34^FD${schoon(l.product)}^FS`,
        `^FO20,70^A0N,22,22^FDAllergenen: ${schoon(l.allergenen.length ? l.allergenen.join(', ') : 'geen')}^FS`,
        l.tht ? `^FO20,110^A0N,22,22^FDTHT: ${l.tht}^FS` : '',
        `^FO20,150^A0N,18,18^FDBestelling ${schoon(l.bestelling)}^FS`,
        '^FO20,270^A0N,20,20^FDHop & Bites^FS',
        '^XZ',
    ];
    return regels.filter(Boolean).join('\n');
}

/* ── Ophaalherinnering ───────────────────────────────────────────────────── */

export interface OphaalConcept { bestelling: string; tekst: string; kanaal: 'mail' | 'whatsapp'; verstuurd: false }

export function ophaalbericht(b: BestellingIn, kanaal: 'mail' | 'whatsapp' = 'mail'): OphaalConcept | null {
    if (!b.klant || !b.ophaalmoment) return null; // geen contact of moment: niets
    const d = new Date(b.ophaalmoment);
    const dag = d.toLocaleDateString('nl-NL', { timeZone: 'Europe/Amsterdam', weekday: 'long' });
    const tijd = d.toLocaleTimeString('nl-NL', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit' });
    const voornaam = b.klant.trim().split(/\s+/)[0];
    return { bestelling: b.id, tekst: `Hoi ${voornaam}, je bestelling staat ${dag} om ${tijd} klaar bij Hop & Bites.`, kanaal, verstuurd: false };
}

/* ── Speedy-planner ──────────────────────────────────────────────────────── */

export interface VriezerStuk { product: string; stuks: number; verkochtPerWeek: number; prijsCents: number | null; kostprijsCents: number | null }
export interface UitVriezer { product: string; stuks: number; margeKleur: 'groen' | 'oranje' | 'rood' | 'onbekend' }

/** Wat er voor de komende dagen uit de vriezer moet: de verkoop van een halve week, hooguit wat er ligt. */
export function speedyPlan(stukken: VriezerStuk[], opWerklijst: Set<string> = new Set()): { uitVriezer: UitVriezer[]; dubbelMetWerklijst: string[] } {
    const uit: UitVriezer[] = [];
    const dubbel: string[] = [];
    for (const s of stukken) {
        const nodig = Math.min(s.stuks, Math.ceil(s.verkochtPerWeek / 2));
        if (nodig <= 0) continue;
        if (opWerklijst.has(s.product)) { dubbel.push(s.product); continue; }
        let kleur: UitVriezer['margeKleur'] = 'onbekend';
        if (s.prijsCents && s.kostprijsCents) {
            const m = (s.prijsCents / 1.09 - s.kostprijsCents) / (s.prijsCents / 1.09);
            kleur = s.prijsCents / 1.09 < s.kostprijsCents ? 'rood' : m >= 0.38 ? 'groen' : m >= 0.33 ? 'oranje' : 'rood';
        }
        uit.push({ product: s.product, stuks: nodig, margeKleur: kleur });
    }
    return { uitVriezer: uit, dubbelMetWerklijst: dubbel };
}

/* ── HACCP-herinnering ───────────────────────────────────────────────────── */

export interface HaccpSjabloon { taak: string; voor: string; dagen?: number[] /* 1 = maandag … 7 = zondag; leeg = elke dag */ }
export interface HaccpTaak { taak: string; voor: string; afgetikt: false }

export const HACCP_STANDAARD: HaccpSjabloon[] = [
    { taak: 'Temperatuur koelcel noteren', voor: '09:00' },
    { taak: 'Temperatuur vriezer noteren', voor: '09:00' },
    { taak: 'Werkbanken reinigen en desinfecteren', voor: '18:00' },
    { taak: 'Snijmachine schoonmaken', voor: '18:00' },
    { taak: 'Koelcel: THT nalopen', voor: '12:00', dagen: [1, 4] },
];

export function haccpTaken(datum: string, sjablonen: HaccpSjabloon[] = HACCP_STANDAARD): HaccpTaak[] {
    const dag = ((new Date(`${datum}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
    return sjablonen.filter((s) => !s.dagen?.length || s.dagen.includes(dag)).map((s) => ({ taak: s.taak, voor: s.voor, afgetikt: false as const }))
        .sort((a, b) => a.voor.localeCompare(b.voor));
}

/* ── Keukenkeurder ───────────────────────────────────────────────────────── */

export function keukenkeurder(w: {
    bestellingen?: BestellingIn[];
    snij?: ReturnType<typeof snijlijst>;
    labels?: Label[];
    recepten?: Map<string, ReceptIn>;
    berichten?: OphaalConcept[];
    speedy?: ReturnType<typeof speedyPlan>;
}): Oordeel {
    const p: string[] = [];
    if (w.bestellingen && w.snij) {
        const totaal = w.bestellingen.reduce((s, b) => s + b.regels.length, 0);
        const opLijst = w.bestellingen.reduce((s, b) => s + b.regels.filter((r) => r.artikelId).length, 0);
        if (opLijst + w.snij.zelfSnijden.length !== totaal) p.push('Niet elke bestelregel staat op de snijlijst of op “zelf snijden”.');
        for (const s of w.snij.lijst) {
            const verwacht = w.bestellingen.flatMap((b) => b.regels).filter((r) => r.artikelId === s.artikelId).reduce((t, r) => t + r.aantal, 0);
            if (verwacht !== s.aantal) p.push(`${s.naam}: het aantal op de snijlijst klopt niet met de bestellingen.`);
        }
    }
    for (const l of w.labels ?? []) {
        const r = [...(w.recepten?.values() ?? [])].find((x) => l.allergenenBron === `recept ${x.id}`);
        if (!r || !r.allergenen) p.push(`Label ${l.product}: de allergenen komen niet uit jouw recept.`);
        else if (r.allergenen.join('|') !== l.allergenen.join('|')) p.push(`Label ${l.product}: de allergenen wijken af van het recept.`);
    }
    for (const b of w.berichten ?? []) if (b.verstuurd !== false) p.push(`Ophaalbericht ${b.bestelling} is verstuurd. Dat doe jij.`);
    if (w.speedy?.dubbelMetWerklijst.length) {
        /* Dat is goed gegaan: die staan niet dubbel. Alleen melden als ze toch in de uitlijst zitten. */
        const dubbel = w.speedy.uitVriezer.filter((u) => w.speedy!.dubbelMetWerklijst.includes(u.product));
        if (dubbel.length) p.push('Speedy telt dubbel met de werklijst van de Souschef.');
    }
    return { goed: p.length === 0, punten: p };
}
