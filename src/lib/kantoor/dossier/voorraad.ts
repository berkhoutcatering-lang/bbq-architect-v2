/**
 * Voorraad (T04): STAND-01 t/m 07 en 51, ONTV-52 en BESLUIT-52. Zuiver.
 *
 * Het echte logboek is winkel_voorraad_mutaties; het kantoor leest het. Hier
 * draait boeken op een logboek in het geheugen. Historie wordt nooit gewist.
 */
import { beschikbaar } from '../../winkel/voorraad';
import { Eenmalig, isDag, som, type Persoon } from './basis';
import type { Bestemming, Bewijs, Uitvoeropdracht } from './uitvoer';

/* ---------- STAND-01 Standbeheerder ---------- */

export type Mutatiesoort = 'telling' | 'ontvangst' | 'verkoop' | 'retour' | 'productie' | 'verbruik' | 'verplaatsing' | 'derving' | 'correctie' | 'retour leverancier';
export interface Mutatie { id: string; artikelId: string; plek: string; partij: string | null; /** Verandering, ook bij een telling. */ delta: number; soort: Mutatiesoort; reden: string | null; op: string; door: string }
export interface Standregel { artikelId: string; plek: string; partij: string | null; stand: number }
export interface Voorraadbeeld { artikelId: string; stand: number | 'niet bijgehouden'; per: Standregel[] }

/** De stand is de som van het logboek. Zonder eerste telling heet een artikel niet bijgehouden, niet nul. */
export function voorraadbeeld(artikelId: string, logboek: Mutatie[]): Voorraadbeeld {
    const uniek = logboek.filter((m, i) => m.artikelId === artikelId && logboek.findIndex((x) => x.id === m.id) === i);
    if (!uniek.some((m) => m.soort === 'telling')) return { artikelId, stand: 'niet bijgehouden', per: [] };
    const per = new Map<string, Standregel>();
    for (const m of uniek) { const k = `${m.plek}|${m.partij ?? ''}`, r = per.get(k) ?? { artikelId, plek: m.plek, partij: m.partij, stand: 0 }; r.stand += m.delta; per.set(k, r); }
    return { artikelId, stand: som(uniek.map((m) => m.delta)), per: [...per.values()] };
}

/* ---------- STAND-02 Vrijevoorraadbeheerder ---------- */

/** Rekent via de bestaande functie van de winkel, zodat er één antwoord is. */
export function vrijeVoorraad(ligt: number | null, gereserveerd: number): { vrij: number | null; tekort: number; melding: string | null } {
    const b = beschikbaar({ voorraad: ligt, voorraad_bezet: gereserveerd });
    if (b === null) return { vrij: null, tekort: 0, melding: 'niet bijgehouden' };
    return b < 0 ? { vrij: 0, tekort: -b, melding: `${-b} meer gereserveerd dan er ligt` } : { vrij: b, tekort: 0, melding: null };
}

/* ---------- STAND-03 Houdbaarheidsplanner ---------- */

export interface Datumpartij { id: string; vrijgegeven: boolean; /** Alleen wat een mens van het etiket overnam. */ datum: string | null; bevestigdDoor: string | null }
export function pakvolgorde(partijen: Datumpartij[]): { volgorde: Datumpartij[]; datumOnbekend: Datumpartij[]; nietVrij: Datumpartij[] } {
    const vrij = partijen.filter((p) => p.vrijgegeven), heeft = (p: Datumpartij) => isDag(p.datum) && !!p.bevestigdDoor?.trim();
    return { volgorde: vrij.filter(heeft).sort((a, b) => a.datum!.localeCompare(b.datum!)), datumOnbekend: vrij.filter((p) => !heeft(p)), nietVrij: partijen.filter((p) => !p.vrijgegeven) };
}

/* ---------- STAND-04 Tekortmelder ---------- */

/** Vraag = bevestigde vraag die nog niet gereserveerd is. Geen minimum ingesteld: geen melding. */
export function nettoTekort(o: { vrij: number | null; minimum: number | null; vraag?: { datum: string; aantal: number }[]; totEnMet?: string }): { tekort: number } | { geenMelding: string } {
    if (o.minimum === null) return { geenMelding: 'geen minimum ingesteld' };
    if (o.vrij === null) return { geenMelding: 'niet bijgehouden' };
    const vraag = som((o.vraag ?? []).filter((v) => !o.totEnMet || v.datum <= o.totEnMet).map((v) => v.aantal));
    return { tekort: Math.max(0, o.minimum + vraag - o.vrij) };
}

/* ---------- STAND-05 Voorraadteller ---------- */

export interface Telstaat { plek: string; status: 'open' | 'klaar'; start: string; einde: string | null; door: string; regels: { artikelId: string; aantal: number | null }[]; onderbrekingen: { artikelId: string; delta: number; op: string }[] }
export const begintelling = (plek: string, artikelen: string[], door: string, op: string): Telstaat => ({ plek, status: 'open', start: op, einde: null, door, regels: artikelen.map((a) => ({ artikelId: a, aantal: null })), onderbrekingen: [] });
export function vulTelling(t: Telstaat, artikelId: string, aantal: number): Telstaat {
    if (t.status !== 'open') throw new Error('deze telling is al klaar');
    if (!Number.isFinite(aantal) || aantal < 0) throw new Error('vul een aantal in van nul of meer');
    if (!t.regels.some((r) => r.artikelId === artikelId)) throw new Error('dit artikel staat niet op de lijst');
    return { ...t, regels: t.regels.map((r) => (r.artikelId === artikelId ? { ...r, aantal } : r)) };
}
/** Verkoop tijdens het tellen staat erbij, zodat hij later niet als verschil telt. */
export const onderbreek = (t: Telstaat, artikelId: string, delta: number, op: string): Telstaat => ({ ...t, onderbrekingen: [...t.onderbrekingen, { artikelId, delta, op }] });
export function rondTellingAf(t: Telstaat, op: string): { staat: Telstaat; mist: string[] } {
    const mist = t.regels.filter((r) => r.aantal === null).map((r) => r.artikelId);
    return mist.length ? { staat: t, mist } : { staat: { ...t, status: 'klaar', einde: op }, mist };
}

/* ---------- STAND-06 Voorraadonderzoeker ---------- */

export interface Onderzoek { verwacht: number; verschil: number; verklaard: number; onverklaard: number; naarMathijs: boolean }
/** Meldingen zijn dingen die iemand noemde maar die nog niet in het logboek staan, zoals breuk. */
export function onderzoekVerschil(o: { standBijStart: number; bewegingen: { delta: number; op: string }[]; start: string; telmoment: string; geteld: number; meldingen: { delta: number; tekst: string }[] }): Onderzoek {
    const verwacht = o.standBijStart + som(o.bewegingen.filter((b) => b.op > o.start && b.op <= o.telmoment).map((b) => b.delta));
    const verschil = o.geteld - verwacht, gemeld = som(o.meldingen.map((m) => m.delta));
    /* Een melding verklaart nooit meer dan het verschil, en alleen in dezelfde richting. */
    const verklaard = Math.sign(gemeld) === Math.sign(verschil) ? Math.sign(verschil) * Math.min(Math.abs(verschil), Math.abs(gemeld)) : 0;
    const onverklaard = verschil - verklaard;
    return { verwacht, verschil, verklaard: verklaard || 0, onverklaard, naarMathijs: onverklaard !== 0 };
}

/* ---------- STAND-07 Correctieboeker en CREDIT-04 Retourboeker ---------- */

/** Bestemming voor V-G. De versie van het logboek zegt of de stand intussen veranderde. */
export class Voorraadlogboek implements Bestemming<{ mutaties: Omit<Mutatie, 'id'>[]; standBijVoorstel: Record<string, number> }, Mutatie[]> {
    readonly mutaties: Mutatie[] = [];
    private bewijzen = new Map<string, Bewijs<Mutatie[]>>();
    constructor(begin: Mutatie[] = []) { this.mutaties.push(...begin); }
    zoek(s: string) { return this.bewijzen.get(s) ?? null; }
    lees() { return this.mutaties; }
    stand(artikelId: string, plek?: string) { return som(this.mutaties.filter((m) => m.artikelId === artikelId && (!plek || m.plek === plek)).map((m) => m.delta)); }
    schrijf(o: Uitvoeropdracht<{ mutaties: Omit<Mutatie, 'id'>[]; standBijVoorstel: Record<string, number> }>, besluitId: string) {
        const nieuw = o.wijziging.mutaties.map((m, i) => ({ ...m, id: `${o.sleutel}#${i + 1}` })), voor = [...this.mutaties];
        this.mutaties.push(...nieuw);
        const bewijs = { sleutel: o.sleutel, besluitId, versie: o.versie, voor, na: nieuw };
        this.bewijzen.set(o.sleutel, bewijs);
        return bewijs;
    }
    /** Is de stand sinds het voorstel veranderd? Dan is het voorstel verouderd en wordt er niet geboekt. */
    verouderd(o: Uitvoeropdracht<{ standBijVoorstel: Record<string, number> }>): string | null {
        if (this.zoek(o.sleutel)) return null;
        const a = Object.entries(o.wijziging.standBijVoorstel).find(([id, s]) => this.stand(id) !== s);
        return a ? `de stand van ${a[0]} is nu ${this.stand(a[0])}, bij het voorstel ${a[1]}` : null;
    }
}
export type Boekopdracht = Uitvoeropdracht<{ mutaties: Omit<Mutatie, 'id'>[]; standBijVoorstel: Record<string, number> }>;
export function correctieopdracht(c: { id: string; artikelId: string; plek: string; delta: number; reden: string; standNu: number; op: string }): Boekopdracht {
    if (!c.reden.trim()) throw new Error('geef een reden');
    if (!c.delta) throw new Error('er is niets te corrigeren');
    return { sleutel: `correctie:${c.id}`, actie: 'corrigeer', bestemming: `voorraad:${c.artikelId}`, versie: 1, wijziging: { mutaties: [{ artikelId: c.artikelId, plek: c.plek, partij: null, delta: c.delta, soort: 'correctie', reden: c.reden.trim(), op: c.op, door: 'Mathijs' }], standBijVoorstel: { [c.artikelId]: c.standNu } } };
}
/** CREDIT-04: alleen wat aantoonbaar terugging, vanaf de aparte plek. Niets terug: geen opdracht. */
export function retouropdracht(r: { id: string; artikelId: string; aantal: number; partij: string | null; standNu: number; op: string }): Boekopdracht | null {
    if (r.aantal <= 0) return null;
    return { sleutel: `retour:${r.id}`, actie: 'boek retour', bestemming: `voorraad:${r.artikelId}`, versie: 1, wijziging: { mutaties: [{ artikelId: r.artikelId, plek: 'apart', partij: r.partij, delta: -r.aantal, soort: 'retour leverancier', reden: 'terug naar de leverancier', op: r.op, door: 'Mathijs' }], standBijVoorstel: { [r.artikelId]: r.standNu } } };
}

/* ---------- STAND-51 Derving registreren ---------- */

export const DERVING = ['weggooien', 'zakelijk gebruik', 'privé'] as const;
export type Dervingreden = (typeof DERVING)[number];
export class Dervinglijst {
    private rijen = new Eenmalig<Mutatie>();
    get alles() { return this.rijen.alles; }
    /** Eén mutatie met reden per tik. Dezelfde tik opnieuw geeft er geen tweede. */
    leg(d: { tikId: string; artikelId: string; plek: string; aantal: number; reden: string | null; door: string; op: string }): Mutatie {
        if (!d.reden || !(DERVING as readonly string[]).includes(d.reden)) throw new Error('kies een reden: weggooien, zakelijk gebruik of privé');
        if (!(d.aantal > 0)) throw new Error('vul een aantal in');
        return this.rijen.doe(d.tikId, () => ({ id: `derving:${d.tikId}`, artikelId: d.artikelId, plek: d.plek, partij: null, delta: -d.aantal, soort: 'derving', reden: d.reden, op: d.op, door: d.door })).uit;
    }
    /** Privé gaat apart naar de cijfers. */
    get prive() { return this.alles.filter((m) => m.reden === 'privé'); }
}

/* ---------- BESLUIT-52 Vaste regel aan- of uitzetten ---------- */

/** Dit mag nooit vanzelf (H5, beslismatrix: verboden of alleen zelf doen). */
const NOOIT_VANZELF = /betal|verstu|mail|indien|allerg|etiket|houdbaar|vrijgev|barcode|verschil/i;
export interface VasteRegel { soort: string; versie: number; reden: string; vanaf: string; tot: string; uitOp: string | null }
export class Regelschakelaar {
    readonly regels: VasteRegel[] = [];
    readonly log: { soort: string; versie: number; dossierId: string; op: string }[] = [];
    zetAan(r: { soort: string; reden: string; vanaf: string; tot: string | null }, door: Persoon): VasteRegel {
        if (door.rol !== 'mathijs') throw new Error('een vaste regel zet alleen Mathijs aan');
        if (NOOIT_VANZELF.test(r.soort)) throw new Error(`"${r.soort}" mag nooit vanzelf`);
        if (!r.reden.trim()) throw new Error('geef een reden');
        if (!isDag(r.tot)) throw new Error('een vaste regel heeft een einddatum nodig');
        if (!isDag(r.vanaf) || r.tot < r.vanaf) throw new Error('de einddatum ligt voor de begindatum');
        for (const x of this.regels) if (x.soort === r.soort && !x.uitOp) x.uitOp = r.vanaf;
        const v: VasteRegel = { soort: r.soort, versie: this.regels.filter((x) => x.soort === r.soort).length + 1, reden: r.reden.trim(), vanaf: r.vanaf, tot: r.tot, uitOp: null };
        this.regels.push(v);
        return v;
    }
    zetUit(soort: string, op: string): void { for (const x of this.regels) if (x.soort === soort && !x.uitOp) x.uitOp = op; }
    geldt(soort: string, dag: string): VasteRegel | null { return this.regels.find((r) => r.soort === soort && !r.uitOp && r.vanaf <= dag && dag <= r.tot) ?? null; }
    /** Past de regel toe en schrijft dat op. Geldt hij niet, dan gaat het dossier naar Mathijs. */
    pasToe(soort: string, dossierId: string, dag: string): VasteRegel | null {
        const r = this.geldt(soort, dag);
        if (r && !this.log.some((l) => l.soort === soort && l.dossierId === dossierId)) this.log.push({ soort, versie: r.versie, dossierId, op: dag });
        return r;
    }
}

/* ---------- ONTV-52 Vaste regel: bekend bier meteen verkoopbaar (B6) ---------- */

export const REGEL_BEKEND_BIER = 'bekend bier na de telling verkoopbaar';
export interface Leveringskenmerk { variantId: string; verpakking: string; inkoopprijsCents: number | null }
export function naDeTelling(o: { nu: Leveringskenmerk; vorige: Leveringskenmerk | null; telling: { afgerond: boolean; verschil: number }; regels: Regelschakelaar; dossierId: string; dag: string }): { route: 'verkoopbaar'; regelversie: number } | { route: 'gewoon'; redenen: string[]; prijsbesluit: boolean } {
    const redenen: string[] = [], { nu, vorige } = o;
    if (!o.telling.afgerond) redenen.push('nog niet geteld');
    if (o.telling.verschil !== 0) redenen.push('er is een telverschil');
    if (!vorige) redenen.push('eerste levering');
    else {
        if (nu.variantId !== vorige.variantId) redenen.push('andere variant');
        if (nu.verpakking !== vorige.verpakking) redenen.push('andere verpakking');
        if (nu.inkoopprijsCents === null || vorige.inkoopprijsCents === null) redenen.push('inkoopprijs onbekend');
        else if (nu.inkoopprijsCents !== vorige.inkoopprijsCents) redenen.push('andere inkoopprijs');
    }
    const prijsbesluit = !vorige || nu.inkoopprijsCents === null || nu.inkoopprijsCents !== vorige.inkoopprijsCents;
    if (redenen.length) return { route: 'gewoon', redenen, prijsbesluit };
    const r = o.regels.pasToe(REGEL_BEKEND_BIER, o.dossierId, o.dag);
    return r ? { route: 'verkoopbaar', regelversie: r.versie } : { route: 'gewoon', redenen: ['de vaste regel staat uit'], prijsbesluit: false };
}
