/**
 * Secretariaat (T01): van binnenkomend bericht naar één dossier met bronnen
 * en de eerste taken (POST-01 t/m 06). Zuiver; de opslag zit in de Postkamer.
 */
import { isCreditfactuur } from './lees';
import type { Register } from './register';

export type Kanaal = 'mail' | 'upload' | 'scan';
export type BronSoort = 'pdf' | 'ubl' | 'foto' | 'pakbon' | 'overig';
export type Docsoort = 'inkoopfactuur' | 'bon' | 'pakbon' | 'creditnota' | 'prijslijst' | 'overig';

export interface Bijlage { naam: string; mime: string; grootte: number; hash: string; leesbaar?: boolean }
export interface Bericht { berichtId: string; kanaal: Kanaal; afzender: string; onderwerp: string; aankomst: string; bijlagen: Bijlage[] }

export interface Bron {
    id: string;
    orgId: string;
    berichtId: string;
    kanaal: Kanaal;
    afzender: string;
    aankomst: string;
    naam: string;
    soort: BronSoort;
    hash: string;
    status: 'ok' | 'onleesbaar';
    rol: 'origineel' | 'aanvulling' | null;
    dossierId: string | null;
}

export interface Dossier {
    id: string;
    orgId: string;
    soort: Docsoort;
    leverancierId: string | null;
    factuurnummer: string | null;
    orderref: string | null;
    bronIds: string[];
    status: 'voorlopig' | 'wacht_op_leverancier' | 'open' | 'gestopt' | 'dicht';
    stopreden: string | null;
    vraag: string | null;
}

/** Alleen spaties en hoofdletters gelijktrekken (besluit Mathijs 21-12-2026). */
export function normNummer(nr: string | null | undefined): string | null {
    const n = (nr ?? '').replace(/\s/g, '').toUpperCase();
    return n || null;
}
/** Grof gelijk (leestekens en voorloopnullen weg): alleen om te vragen, nooit om samen te voegen. */
export function grofNummer(nr: string | null | undefined): string | null {
    const n = (nr ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^0+/, '');
    return n || null;
}

/* ---------- POST-02 Bijlagenbeheerder ---------- */

export const KLEIN_PLAATJE = 20 * 1024; // voorstel 20 kB, bij te stellen

/** Word en Excel heten "openxmlformats", maar zijn geen e-factuur. */
export const isXml = (mime: string) => /xml/i.test(mime) && !/openxml/i.test(mime);

export function bronSoort(b: Bijlage): BronSoort {
    const m = b.mime.toLowerCase();
    if (m.includes('pdf')) return 'pdf';
    if (isXml(m)) return 'ubl';
    if (m.startsWith('image/')) return 'foto';
    return 'overig';
}

/** Per bijlage een regel; handtekeningplaatjes en logo's vallen weg. */
export function bijlagenlijst(bijlagen: Bijlage[]): { bestanden: Bijlage[]; overgeslagen: Bijlage[] } {
    const bestanden: Bijlage[] = [];
    const overgeslagen: Bijlage[] = [];
    for (const b of bijlagen) {
        const s = bronSoort(b);
        if (s !== 'pdf' && s !== 'ubl' && b.grootte < KLEIN_PLAATJE) overgeslagen.push(b);
        else bestanden.push(b);
    }
    return { bestanden, overgeslagen };
}

/* ---------- POST-03 Documentverdeler ---------- */

export interface Pagina { nr: number; factuurnummer: string | null; isEerste: boolean }
export type Splitsing = { soort: 'een'; paginas: number[] } | { soort: 'gesplitst'; delen: { factuurnummer: string; paginas: number[] }[] } | { soort: 'vraag'; reden: string };

/** Splits alleen als elk deel een eigen nummer heeft en op een pagina 1 begint. */
export function splits(paginas: Pagina[]): Splitsing {
    const nummers = [...new Set(paginas.map((p) => p.factuurnummer).filter((x): x is string => !!x))];
    if (nummers.length <= 1) {
        if (paginas.length > 1 && paginas.filter((p) => p.isEerste).length > 1) return { soort: 'vraag', reden: 'meer dan één pagina 1, maar niet twee nummers' };
        return { soort: 'een', paginas: paginas.map((p) => p.nr) };
    }
    const delen: { factuurnummer: string; paginas: number[] }[] = [];
    for (const p of paginas) {
        if (p.isEerste) {
            if (!p.factuurnummer) return { soort: 'vraag', reden: `pagina ${p.nr} begint zonder factuurnummer` };
            delen.push({ factuurnummer: p.factuurnummer, paginas: [p.nr] });
        } else {
            const laatst = delen[delen.length - 1];
            if (!laatst || (p.factuurnummer && p.factuurnummer !== laatst.factuurnummer)) return { soort: 'vraag', reden: `grens bij pagina ${p.nr} is onduidelijk` };
            laatst.paginas.push(p.nr);
        }
    }
    return { soort: 'gesplitst', delen };
}

/* ---------- POST-04 Factuurherkenner ---------- */

export interface Herkenregel { afzenderDomein: string; soort: Docsoort }
export type Herkenning = { soort: Docsoort; herkomst: 'regel' } | { soort: Docsoort; herkomst: 'ai'; passage: string; voorstel: true };
export type AiHerkenner = (b: { afzender: string; onderwerp: string; eersteRegels: string }) => { soort: Docsoort; passage: string };

export function herkenSoort(b: Pick<Bericht, 'afzender' | 'onderwerp'> & { eersteRegels?: string; bijlage?: BronSoort }, regels: Herkenregel[], ai: AiHerkenner | null): Herkenning | { soort: null; reden: string } {
    const domein = b.afzender.split('@')[1]?.toLowerCase() ?? '';
    const bekend = regels.find((r) => r.afzenderDomein.toLowerCase() === domein);
    // Eerst credit: in "Creditfactuur" staat ook "factuur".
    if (bekend && (isCreditfactuur(b.onderwerp) || isCreditfactuur(b.eersteRegels ?? ''))) return { soort: 'creditnota', herkomst: 'regel' };
    if (bekend && /factuur|invoice/i.test(b.onderwerp)) return { soort: 'inkoopfactuur', herkomst: 'regel' };
    if (bekend && b.bijlage === 'ubl') return { soort: 'inkoopfactuur', herkomst: 'regel' };
    if (!ai) return { soort: null, reden: 'geen regel en geen AI beschikbaar: wacht' };
    const v = ai({ afzender: b.afzender, onderwerp: b.onderwerp, eersteRegels: b.eersteRegels ?? '' });
    return { soort: v.soort, herkomst: 'ai', passage: v.passage, voorstel: true };
}

/** Alleen een door een regel herkende inkoopfactuur start de leveringsketen. Een AI-voorstel wordt eerst een keuze. */
export function startKeten(h: Herkenning): boolean {
    return h.herkomst === 'regel' && h.soort === 'inkoopfactuur';
}

/* ---------- De postkamer: POST-01, 05 en 06 ---------- */

export interface Documentkop { leverancierId: string | null; factuurnummer: string | null; orderref?: string | null; totaalCents?: number | null; datum?: string | null }

export class Postkamer {
    bronnen: Bron[] = [];
    dossiers: Dossier[] = [];
    vragen: { soort: string; tekst: string; bronId?: string }[] = [];

    constructor(public orgId: string) {}

    /** POST-01: één bron per bijlage; dezelfde mail opnieuw geeft niets nieuws. */
    ontvang(m: Bericht): Bron[] {
        const { bestanden } = bijlagenlijst(m.bijlagen);
        const uit: Bron[] = [];
        for (const b of bestanden) {
            const er = this.bronnen.find((x) => x.berichtId === m.berichtId && x.hash === b.hash);
            if (er) { uit.push(er); continue; }
            const bron: Bron = {
                id: `B-${String(this.bronnen.length + 1).padStart(4, '0')}`,
                orgId: this.orgId, berichtId: m.berichtId, kanaal: m.kanaal, afzender: m.afzender, aankomst: m.aankomst,
                naam: b.naam, soort: bronSoort(b), hash: b.hash, status: b.leesbaar === false ? 'onleesbaar' : 'ok', rol: null, dossierId: null,
            };
            if (bron.status === 'onleesbaar') this.vragen.push({ soort: 'onleesbaar', tekst: `${b.naam} is niet te openen`, bronId: bron.id });
            this.bronnen.push(bron);
            uit.push(bron);
        }
        return uit;
    }

    /**
     * POST-05: zelfde leverancier + zelfde factuurnummer = zelfde dossier.
     * Gelijk bedrag en datum zonder gelijk nummer is nooit genoeg.
     */
    /**
     * POST-05, zelfde regels als kantoor_dossier_plaats in de database.
     * kop.leverancierId moet een BEVESTIGDE leverancier zijn, niet de naam die AI las.
     */
    plaats(bron: Bron, kop: Documentkop, soort: Docsoort): { dossier: Dossier; nieuw: boolean } {
        if (bron.dossierId) return { dossier: this.dossiers.find((d) => d.id === bron.dossierId)!, nieuw: false };
        const norm = normNummer(kop.factuurnummer);
        const er = norm && kop.leverancierId
            ? this.dossiers.find((d) => d.status !== 'voorlopig' && d.leverancierId === kop.leverancierId && normNummer(d.factuurnummer) === norm)
            : undefined;
        if (er) {
            bron.dossierId = er.id;
            bron.rol = 'aanvulling';
            er.bronIds.push(bron.id);
            return { dossier: er, nieuw: false };
        }
        let status: Dossier['status'] = 'open';
        let vraag: string | null = null;
        if (!norm) { status = 'voorlopig'; vraag = 'geen factuurnummer: voorlopig dossier, koppelen doet Mathijs'; }
        else if (!kop.leverancierId) status = 'wacht_op_leverancier';
        else {
            const lijkt = this.dossiers.find((d) => d.status !== 'voorlopig' && d.leverancierId === kop.leverancierId && grofNummer(d.factuurnummer) === grofNummer(kop.factuurnummer));
            if (lijkt) { status = 'voorlopig'; vraag = `factuurnummer ${kop.factuurnummer} lijkt op ${lijkt.factuurnummer}: is dit dezelfde factuur?`; }
        }
        if (vraag) this.vragen.push({ soort: 'dossier', tekst: vraag, bronId: bron.id });
        const d: Dossier = {
            id: `D-${String(this.dossiers.length + 1).padStart(4, '0')}`, orgId: this.orgId, soort,
            leverancierId: kop.leverancierId, factuurnummer: kop.factuurnummer, orderref: kop.orderref ?? null,
            bronIds: [bron.id], status, stopreden: null, vraag,
        };
        bron.dossierId = d.id;
        bron.rol = 'origineel';
        this.dossiers.push(d);
        return { dossier: d, nieuw: true };
    }

    /** BON-04: een pakbon met dezelfde orderreferentie hangt als aanvulling aan het dossier. */
    hangAan(bron: Bron, orderref: string | null): Dossier | null {
        const d = orderref ? this.dossiers.find((x) => x.orderref === orderref) : undefined;
        if (!d) { this.vragen.push({ soort: 'koppel_pakbon', tekst: `${bron.naam} heeft geen referentie: koppel hem zelf`, bronId: bron.id }); return null; }
        bron.dossierId = d.id;
        bron.rol = 'aanvulling';
        d.bronIds.push(bron.id);
        return d;
    }
}

/* ---------- POST-06 Postverdeler ---------- */

/** Het recept van de leveringsketen in onderdeel 1: taak, team, voorgangers. */
export const RECEPT_INKOOPFACTUUR: { taakId: string; team: string; voorgangers: string[] }[] = [
    { taakId: 'LEES-02', team: 'T03', voorgangers: [] },
    { taakId: 'BON-01', team: 'T03', voorgangers: [] },
    { taakId: 'LEES-05', team: 'T03', voorgangers: ['LEES-02'] },
    { taakId: 'LEES-04', team: 'T03', voorgangers: ['LEES-05'] },
    { taakId: 'LEES-07', team: 'T03', voorgangers: ['LEES-05'] },
    { taakId: 'BON-02', team: 'T03', voorgangers: ['LEES-05'] },
    { taakId: 'BON-05', team: 'T03', voorgangers: ['LEES-07'] },
    { taakId: 'BON-06', team: 'T03', voorgangers: ['BON-05'] },
    { taakId: 'REGEL-01', team: 'T03', voorgangers: ['LEES-07'] },
    { taakId: 'REGEL-08', team: 'T03', voorgangers: ['REGEL-01'] },
    { taakId: 'ART-02', team: 'T03', voorgangers: ['REGEL-01'] },
    { taakId: 'ART-03', team: 'T03', voorgangers: ['ART-02'] },
    { taakId: 'ART-04', team: 'T03', voorgangers: ['ART-03'] },
    { taakId: 'REGEL-02', team: 'T03', voorgangers: ['ART-04'] },
    { taakId: 'ONTV-01', team: 'T04', voorgangers: ['REGEL-02'] },
    { taakId: 'ONTV-02', team: 'T04', voorgangers: ['ONTV-01'] },
];

export function verdeel(reg: Register, d: Dossier, nieuw: boolean, versie = 1): number {
    // Alleen een open dossier (bevestigde leverancier + nummer) krijgt taken.
    if (!nieuw || d.status !== 'open') return 0;
    let n = 0;
    for (const r of RECEPT_INKOOPFACTUUR) {
        const { nieuw: isNieuw } = reg.bied({ orgId: d.orgId, dossierId: d.id, object: `factuur:${d.factuurnummer ?? d.id}`, taakId: r.taakId, versie, team: r.team, voorgangers: r.voorgangers });
        if (isNieuw) n++;
    }
    return n;
}
