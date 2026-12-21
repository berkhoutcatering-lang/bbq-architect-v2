/**
 * Partij en productie (T08): BATCH-01 t/m 07 en 51. Zuiver.
 * Een partij komt pas in de verkoopbare voorraad na het besluit van Mathijs.
 */
import { som } from './basis';
import { isVerkoopbaar, type Kwaliteitspartij } from './kwaliteit';
import type { Boekopdracht, Mutatie } from './voorraad';

/* ---------- BATCH-01 Partijmaker ---------- */

export interface Batch { nummer: string; product: string; dag: string; receptId: string; receptversie: number }
/** Eén batch per product en dag. Het nummer volgt het patroon dat de app al gebruikt: PP-20270112-01. */
export class Batchboek {
    readonly batches: Batch[] = [];
    start(o: { product: string; dag: string; receptId: string; receptversie: number | null; dagVrijgegeven: boolean }): { batch: Batch; nieuw: boolean } | { wacht: string } {
        if (!o.dagVrijgegeven) return { wacht: 'vrijgegeven productiedag' };
        if (o.receptversie === null) return { wacht: 'receptversie' };
        const er = this.batches.find((b) => b.product === o.product && b.dag === o.dag);
        if (er) return { batch: er, nieuw: false };
        const nr = this.batches.filter((b) => b.dag === o.dag).length + 1;
        const batch: Batch = { nummer: `PP-${o.dag.replaceAll('-', '')}-${String(nr).padStart(2, '0')}`, product: o.product, dag: o.dag, receptId: o.receptId, receptversie: o.receptversie };
        this.batches.push(batch);
        return { batch, nieuw: true };
    }
}

/* ---------- BATCH-02 Grondstoffenuitgever ---------- */

export interface Verbruik { batch: string; grondstof: string; gram: number; /** Overgenomen van het etiket. null = de medewerker wist het niet. */ partij: string | null; door: string }
export function legVerbruikVast(i: { batch: string; grondstof: string; gram: number | null; partij: string | null | 'weet ik niet'; door: string }): { verbruik: Verbruik; melding: string | null } | { nietOpgeslagen: string } {
    if (!i.gram || i.gram <= 0) return { nietOpgeslagen: 'hoeveel is er echt gebruikt?' };
    const partij = i.partij === 'weet ik niet' ? null : i.partij?.trim() || null;
    return { verbruik: { batch: i.batch, grondstof: i.grondstof, gram: i.gram, partij, door: i.door }, melding: partij ? null : `${i.batch}: van ${i.grondstof} is de partij onbekend, dus de batch is niet te herleiden` };
}
export const teHerleiden = (v: Verbruik[]) => v.length > 0 && v.every((x) => x.partij !== null);

/* ---------- BATCH-03 Keukenschermbeheerder ---------- */

export interface Keukenstap { id: string; naam: string; na: string[] }
export function volgendeStap(stappen: Keukenstap[], klaar: string[], vrijgegeven: boolean): { stap: Keukenstap | null; wachtOp: string[] } {
    if (!vrijgegeven) return { stap: null, wachtOp: ['vrijgave van de dag'] };
    const open = stappen.filter((s) => !klaar.includes(s.id)), kan = open.find((s) => s.na.every((n) => klaar.includes(n)));
    return { stap: kan ?? null, wachtOp: kan ? [] : [...new Set(open.flatMap((s) => s.na.filter((n) => !klaar.includes(n))))] };
}
export const magStarten = (s: Keukenstap, klaar: string[]) => s.na.every((n) => klaar.includes(n));

/* ---------- BATCH-04 Procesregistrator ---------- */

export interface Staplog { stapId: string; start: string; klaar: string | null; afwijking: string | null; door: string }
export class Uitvoeringslog {
    readonly regels: Staplog[] = [];
    start(s: Keukenstap, op: string, door: string): Staplog {
        const klaar = this.regels.filter((r) => r.klaar).map((r) => r.stapId);
        if (!magStarten(s, klaar)) throw new Error(`wacht op ${s.na.filter((n) => !klaar.includes(n)).join(', ')}`);
        const er = this.regels.find((r) => r.stapId === s.id);
        if (er) return er;
        const r: Staplog = { stapId: s.id, start: op, klaar: null, afwijking: null, door };
        this.regels.push(r);
        return r;
    }
    klaar(stapId: string, op: string, afwijking: string | null = null): Staplog | { vraag: string } {
        const r = this.regels.find((x) => x.stapId === stapId);
        if (!r) return { vraag: 'hoe laat is deze stap gestart?' };
        if (r.klaar) return r;
        if (op < r.start) return { vraag: 'de eindtijd ligt voor de starttijd' };
        r.klaar = op; r.afwijking = afwijking?.trim() || null;
        return r;
    }
}

/* ---------- BATCH-05 Verpakkingsmedewerker ---------- */

export interface Verpakkingsstaat { batch: string; verpakt: number; afgekeurd: number; reden: string | null; verpakking: string; door: string }
export function maakVerpakkingsstaat(i: { batch: string; verpakt: number; afgekeurd: number; reden?: string | null; verpakking: string; sealGecontroleerd: boolean; door: string }): Verpakkingsstaat {
    if (![i.verpakt, i.afgekeurd].every((n) => Number.isInteger(n) && n >= 0)) throw new Error('vul hele aantallen in');
    if (!i.verpakking.trim()) throw new Error('welke verpakking is gebruikt?');
    if (!i.sealGecontroleerd) throw new Error('controleer eerst de seal');
    if (i.afgekeurd > 0 && !i.reden?.trim()) throw new Error('geef een reden bij afkeur');
    return { batch: i.batch, verpakt: i.verpakt, afgekeurd: i.afgekeurd, reden: i.afgekeurd ? i.reden!.trim() : null, verpakking: i.verpakking.trim(), door: i.door };
}

/* ---------- BATCH-06 Opbrengstteller ---------- */

export interface Opbrengst { batch: string; bruikbaarGram: number; porties: number; restGram: number; door: string; op: string }
export function telOpbrengst(i: { batch: string } & ({ weetIkNiet: true } | { bruikbaarGram: number; porties: number; restGram?: number }), door: string, op: string): Opbrengst | { geenOpbrengst: string } {
    if ('weetIkNiet' in i) return { geenOpbrengst: 'niet gewogen' };
    if (!(i.bruikbaarGram > 0) || !Number.isInteger(i.porties) || i.porties < 0) return { geenOpbrengst: 'gewicht of aantal klopt niet' };
    return { batch: i.batch, bruikbaarGram: i.bruikbaarGram, porties: i.porties, restGram: i.restGram ?? 0, door, op };
}

/* ---------- BATCH-07 Productieboeker ---------- */

/** Eén boeking met beide kanten: grondstof eraf, eindproduct erbij. Uitvoeren gaat via V-G (uitvoer.ts). */
export function productieopdracht(o: { batch: Batch; verbruik: Verbruik[]; opbrengst: ReturnType<typeof telOpbrengst>; verpakking: Verpakkingsstaat | null; partij: Kwaliteitspartij; standNu: Record<string, number>; op: string }): Boekopdracht | { wacht: string } {
    if (!o.verbruik.length) return { wacht: 'verbruik' };
    if ('geenOpbrengst' in o.opbrengst) return { wacht: 'opbrengst' };
    if (o.partij.id !== o.batch.nummer) throw new Error('dit kwaliteitsbesluit hoort bij een andere partij');
    if (!isVerkoopbaar(o.partij)) return { wacht: 'kwaliteitsbesluit: de partij staat apart' };
    if (o.verpakking && o.verpakking.verpakt !== o.opbrengst.porties) return { wacht: `verpakt ${o.verpakking.verpakt}, geteld ${o.opbrengst.porties}: wat klopt?` };
    const b = { op: o.op, door: 'Mathijs', reden: `productie ${o.batch.nummer}` };
    const mutaties: Omit<Mutatie, 'id'>[] = [
        ...o.verbruik.map((v) => ({ ...b, artikelId: v.grondstof, plek: 'makerij', partij: v.partij, delta: -v.gram, soort: 'verbruik' as const })),
        { ...b, artikelId: o.batch.product, plek: 'makerij', partij: o.batch.nummer, delta: o.opbrengst.porties, soort: 'productie' as const },
    ];
    return { sleutel: `productie:${o.batch.nummer}`, actie: 'boek productie', bestemming: `voorraad:${o.batch.nummer}`, versie: 1, wijziging: { mutaties, standBijVoorstel: o.standNu } };
}
/** Klopt de boeking met de batch? Voor het teruglezen door een andere rol. */
export const productieGeboekt = (m: Mutatie[], b: Batch, porties: number) => som(m.filter((x) => x.partij === b.nummer && x.artikelId === b.product && x.soort === 'productie').map((x) => x.delta)) === porties;

/* ---------- BATCH-51 Temperatuurverloop ---------- */

export interface Temperatuur { op: string; graden: number }
export interface Verloop { batch: string; punten: Temperatuur[]; gaten: { van: string; tot: string }[]; openMeettaak: string | null }
/** Een gat blijft een gat: er wordt niets tussen gerekend. Hoe lang stil mag zijn stelt Mathijs in. */
export function legVerloopVast(batch: string, waarden: Temperatuur[], o: { van: string; tot: string; stilMinuten: number | null; verbonden: boolean }): Verloop {
    const punten = [...new Map(waarden.filter((w) => Number.isFinite(w.graden) && w.op >= o.van && w.op <= o.tot).map((w) => [w.op, w])).values()].sort((a, b) => a.op.localeCompare(b.op));
    const tijden = [o.van, ...punten.map((p) => p.op), o.tot], gaten: Verloop['gaten'] = [], duur = (a: string, b: string) => (Date.parse(`${b}:00Z`) - Date.parse(`${a}:00Z`)) / 60_000;
    if (!punten.length) gaten.push({ van: o.van, tot: o.tot });
    else if (o.stilMinuten !== null) for (let i = 1; i < tijden.length; i++) if (duur(tijden[i - 1], tijden[i]) > o.stilMinuten) gaten.push({ van: tijden[i - 1], tot: tijden[i] });
    if (!o.verbonden && !gaten.length) gaten.push({ van: punten.at(-1)!.op, tot: o.tot });
    return { batch, punten, gaten, openMeettaak: gaten.length ? `meet ${batch} met de hand: er mist verloop van ${gaten.map((g) => `${g.van.slice(11)} tot ${g.tot.slice(11)}`).join(', ')}` : null };
}
