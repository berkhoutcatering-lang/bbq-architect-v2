/**
 * Bank (T10): BANK-01, 02, 03 en 05. Zuiver. Mathijs zet het afschrift zelf
 * klaar; het systeem logt nergens in, betaalt niets en koppelt niets zelf.
 *
 * Lezen doet de bestaande lib/bankStatement (CAMT.053 en MT940). Die gooit
 * bij het opslaan twee gelijke betalingen zonder nummer op één hoop; hier niet.
 */
import { XMLParser } from 'fast-xml-parser';
import { parseBankStatement, type BankTransactie } from '../../bankStatement';
import { dagenTussen, som, type Persoon, type Wacht } from './basis';
import type { Verplaatsing } from './dag';
import { normId, zoekId } from './plek';
import type { Bestemming, Bewijs, Uitvoeropdracht } from './uitvoer';

/* ---------- BANK-01 Banklezer ---------- */

export interface Bankregel { id: string; rekening: string; datum: string; cents: number; tegenrekening: string | null; naam: string | null; omschrijving: string; nummer: string | null; bestand: string; status: 'uniek' | 'mogelijk_dubbel'; lijktOp: string[] }
export interface Afschrift { hash: string; rekening: string; regels: BankTransactie[]; ongelezen: number }

/** Leest het bestand met de bestaande lezer en haalt de eigen rekening erbij. Wat niet te lezen was, wordt geteld. */
export function leesBestand(inhoud: string, hash: string): Afschrift | Wacht {
    const xml = inhoud.trimStart().startsWith('<');
    let rekening = '', aantal = 0;
    if (xml) {
        const doc = new XMLParser({ ignoreAttributes: true, removeNSPrefix: true, parseTagValue: false, isArray: (n) => n === 'Stmt' || n === 'Ntry' }).parse(inhoud);
        const st = (doc?.Document?.BkToCstmrStmt?.Stmt ?? []) as { Acct?: { Id?: { IBAN?: string; Othr?: { Id?: string } } }; Ntry?: unknown[] }[];
        const nrs = [...new Set(st.map((s) => normId(s.Acct?.Id?.IBAN ?? s.Acct?.Id?.Othr?.Id)))];
        if (nrs.length > 1) return { wacht: 'één rekening per bestand' };
        rekening = nrs[0] ?? '';
        aantal = som(st.map((s) => s.Ntry?.length ?? 0));
    } else {
        const nrs = [...new Set([...inhoud.matchAll(/^:25:(\S+)/gm)].map((m) => normId(m[1]).replace(/[A-Z]{3}$/, '')))];
        if (nrs.length > 1) return { wacht: 'één rekening per bestand' };
        rekening = nrs[0] ?? '';
        aantal = [...inhoud.matchAll(/:61:/g)].length;
    }
    if (!rekening) return { wacht: 'eigen rekeningnummer' };
    const regels = parseBankStatement(inhoud).filter((r) => r.bedrag !== 0 && r.datum);
    return { hash, rekening, regels, ongelezen: aantal - regels.length };
}

const afdruk = (r: Pick<Bankregel, 'rekening' | 'datum' | 'cents' | 'tegenrekening' | 'omschrijving'>) => [r.rekening, r.datum, r.cents, normId(r.tegenrekening), r.omschrijving.trim().replace(/\s+/g, ' ').toLowerCase()].join('|');

export class Bankboek {
    readonly regels: Bankregel[] = [];
    private bestanden = new Set<string>();

    /**
     * Het nummer van de bank beslist. Zonder nummer is een gelijke regel in
     * hetzelfde bestand een tweede betaling, en in een ander bestand een vraag.
     */
    lees(a: Afschrift): { nieuw: number; overgeslagen: number; vragen: string[] } {
        if (this.bestanden.has(a.hash)) return { nieuw: 0, overgeslagen: a.regels.length, vragen: [] };
        this.bestanden.add(a.hash);
        const eerder = [...this.regels], vragen: string[] = [];
        let nieuw = 0, overgeslagen = 0;
        if (a.ongelezen > 0) vragen.push(`${a.ongelezen} regels van dit bestand zijn niet gelezen`);
        for (const t of a.regels) {
            const r: Bankregel = { id: `B-${String(this.regels.length + 1).padStart(4, '0')}`, rekening: normId(a.rekening), datum: t.datum, cents: Math.round(t.bedrag * 100), tegenrekening: t.tegenrekening ?? null, naam: t.tegennaam ?? null, omschrijving: t.omschrijving, nummer: t.bank_ref?.trim() || null, bestand: a.hash, status: 'uniek', lijktOp: [] };
            const zelfdeNr = r.nummer ? this.regels.filter((x) => x.nummer === r.nummer && x.rekening === r.rekening) : [];
            if (zelfdeNr.some((x) => x.bestand !== a.hash && afdruk(x) === afdruk(r))) { overgeslagen++; continue; }
            /* Zelfde nummer maar iets anders, of twee keer in één bestand: het nummer is niet te vertrouwen. */
            const lijkt = zelfdeNr.length ? zelfdeNr : eerder.filter((x) => afdruk(x) === afdruk(r) && (!x.nummer || !r.nummer));
            if (lijkt.length) {
                r.status = 'mogelijk_dubbel'; r.lijktOp = lijkt.map((x) => x.id);
                for (const x of lijkt) { x.status = 'mogelijk_dubbel'; x.lijktOp = [...new Set([...x.lijktOp, r.id])]; }
                vragen.push(`${r.id} lijkt op ${r.lijktOp.join(', ')}: is dit dezelfde betaling?`);
            }
            this.regels.push(r);
            nieuw++;
        }
        return { nieuw, overgeslagen, vragen };
    }

    /** Mathijs beantwoordt de vraag. Weghalen kan alleen bij een regel waar de vraag over ging. */
    beslis(id: string, keuze: 'dubbel' | 'aparte betaling', door: Persoon): void {
        if (door.rol !== 'mathijs') throw new Error('dit beslist alleen Mathijs');
        const r = this.regels.find((x) => x.id === id);
        if (!r || r.status !== 'mogelijk_dubbel') throw new Error('over deze regel staat geen vraag open');
        const anderen = this.regels.filter((x) => r.lijktOp.includes(x.id));
        if (keuze === 'dubbel') this.regels.splice(this.regels.indexOf(r), 1);
        else { r.status = 'uniek'; r.lijktOp = []; }
        for (const x of anderen) { x.lijktOp = x.lijktOp.filter((y) => y !== id); if (!x.lijktOp.length) x.status = 'uniek'; }
    }
}

/* ---------- BANK-02 Afletteraar ---------- */

export interface OpenDocument { id: string; nummer: string; openCents: number; /** in = klant betaalt ons, uit = wij betalen. */ richting: 'in' | 'uit'; naam?: string | null }
export type Toewijzing = { doel: 'document' | 'storting'; id: string; cents: number; via: string };
export type Aflettersoort = 'document' | 'storting' | 'intern' | 'onbekend';
export interface Matchregel { regelId: string; soort: Aflettersoort; toewijzingen: Toewijzing[]; nietToegewezenCents: number; status: 'voorstel' | 'open'; /** De andere kant van een interne overboeking. */ tegenkant: string | null; steun: string[]; vraag: string | null }

export function letterAf(o: { regels: Bankregel[]; documenten: OpenDocument[]; verplaatsingen: Verplaatsing[]; eigenRekeningen: string[]; /** Zoveel dagen mogen de twee kanten uit elkaar liggen. */ interneMargeDagen: number }): Matchregel[] {
    const eigen = new Set([...o.eigenRekeningen.map(normId), ...o.regels.map((r) => normId(r.rekening))]);
    const over = new Map(o.documenten.map((d) => [d.id, d.openCents]));
    const storting = o.verplaatsingen.filter((v) => v.naar === 'onderweg' && !v.draaitTerug && !o.verplaatsingen.some((x) => x.draaitTerug === v.nr));
    const gebruikt = new Set<string>(), paar = new Map<string, string>();
    const intern = (r: Bankregel) => !!r.tegenrekening && eigen.has(normId(r.tegenrekening)) && normId(r.tegenrekening) !== normId(r.rekening);
    /* Eerst de interne paren, dichtstbijzijnde datum eerst; elke kant telt één keer. */
    const paren = o.regels.filter((a) => a.cents < 0 && intern(a)).flatMap((a) => o.regels.filter((b) => b.cents === -a.cents && intern(b) && normId(a.tegenrekening) === normId(b.rekening) && normId(b.tegenrekening) === normId(a.rekening) && Math.abs(dagenTussen(a.datum, b.datum)) <= o.interneMargeDagen).map((b) => ({ a, b, d: Math.abs(dagenTussen(a.datum, b.datum)) })));
    for (const p of paren.sort((x, y) => x.d - y.d)) if (!paar.has(p.a.id) && !paar.has(p.b.id)) { paar.set(p.a.id, p.b.id); paar.set(p.b.id, p.a.id); }

    return o.regels.map((r): Matchregel => {
        const basis = { regelId: r.id, toewijzingen: [] as Toewijzing[], nietToegewezenCents: Math.abs(r.cents), tegenkant: null as string | null, steun: [] as string[], vraag: null as string | null };
        if (r.status === 'mogelijk_dubbel') return { ...basis, soort: 'onbekend', status: 'open', vraag: 'eerst beslissen of deze regel dubbel is' };
        if (intern(r)) {
            const t = paar.get(r.id) ?? null;
            return { ...basis, soort: 'intern', tegenkant: t, nietToegewezenCents: t ? 0 : Math.abs(r.cents), status: t ? 'voorstel' : 'open', vraag: t ? null : 'de andere kant van deze overboeking ontbreekt' };
        }
        const richting = r.cents > 0 ? 'in' : 'uit', bedrag = Math.abs(r.cents);
        const genoemd = o.documenten.filter((d) => d.richting === richting && (over.get(d.id) ?? 0) > 0 && zoekId(r.omschrijving, d.nummer) !== null);
        if (genoemd.length) {
            const open = som(genoemd.map((d) => over.get(d.id)!));
            if (genoemd.length > 1 && bedrag < open) return { ...basis, soort: 'document', status: 'open', steun: genoemd.map((d) => `noemt ${d.nummer}`), vraag: 'te weinig voor alle genoemde facturen: hoe verdelen?' };
            let rest = bedrag;
            for (const d of genoemd) { const cents = Math.min(rest, over.get(d.id)!); basis.toewijzingen.push({ doel: 'document', id: d.id, cents, via: `nummer ${d.nummer}` }); over.set(d.id, over.get(d.id)! - cents); rest -= cents; }
            if (bedrag === open) basis.steun.push('bedrag is gelijk');
            for (const d of genoemd) if (d.naam && r.naam && normId(d.naam) === normId(r.naam)) basis.steun.push(`naam ${d.naam}`);
            return { ...basis, soort: 'document', nietToegewezenCents: rest, status: 'voorstel', vraag: rest > 0 ? 'er blijft geld over' : null };
        }
        if (r.cents > 0) {
            const vrij = storting.filter((v) => !gebruikt.has(v.nr));
            const opNummer = vrij.filter((v) => zoekId(r.omschrijving, v.nr) !== null);
            const kandidaten = opNummer.length ? opNummer : /\bstort/i.test(r.omschrijving) ? (vrij.filter((v) => v.cents === r.cents).length ? vrij.filter((v) => v.cents === r.cents) : vrij) : [];
            if (kandidaten.length === 1) {
                const v = kandidaten[0], cents = Math.min(v.cents, r.cents);
                gebruikt.add(v.nr);
                return { ...basis, soort: 'storting', toewijzingen: [{ doel: 'storting', id: v.nr, cents, via: opNummer.length ? `nummer ${v.nr}` : 'enige storting onderweg' }], nietToegewezenCents: r.cents - cents, status: 'voorstel', vraag: v.cents === r.cents ? null : `verschil met ${v.nr}` };
            }
            if (kandidaten.length > 1) return { ...basis, soort: 'storting', status: 'open', vraag: `past bij ${kandidaten.map((v) => v.nr).join(' en ')}` };
        }
        const zelfde = o.documenten.filter((d) => d.richting === richting && over.get(d.id) === bedrag);
        return { ...basis, soort: 'onbekend', status: 'open', steun: zelfde.map((d) => `alleen het bedrag past bij ${d.nummer}`), vraag: 'geen nummer gevonden' };
    });
}

export interface Koppeling { regelId: string; soort: Aflettersoort; toewijzingen: Toewijzing[]; tegenkant: string | null; door: string; op: string }
/** Pas na de tik van Mathijs bestaat een koppeling. Beide kanten van een interne overboeking gaan samen. */
export class Afletterboek {
    readonly koppelingen = new Map<string, Koppeling>();
    bevestig(m: Matchregel, door: Persoon, op: string): Koppeling {
        if (door.rol !== 'mathijs') throw new Error('koppelen bevestigt alleen Mathijs');
        if (m.status !== 'voorstel') throw new Error(m.vraag ?? 'hier is geen voorstel');
        const er = this.koppelingen.get(m.regelId);
        if (er) return er;
        const k: Koppeling = { regelId: m.regelId, soort: m.soort, toewijzingen: m.toewijzingen, tegenkant: m.tegenkant, door: door.naam, op };
        this.koppelingen.set(m.regelId, k);
        if (m.tegenkant) this.koppelingen.set(m.tegenkant, { ...k, regelId: m.tegenkant, tegenkant: m.regelId });
        return k;
    }
}

/* ---------- BANK-03 Pinvergelijker ---------- */

export interface Pintransactie { id: string; dag: string; cents: number; soort: 'verkoop' | 'terug'; /** Rest op een webshoporder: ontvangst, geen tweede verkoop. */ orderId?: string | null }
export interface Afrekening { id: string; dagen: string[]; /** Als de afrekening de transacties noemt, gaan die vóór de dagen. */ transactieIds?: string[]; kostenCents: number | null }
export type Pinuitslag =
    | { stand: 'niet_gestart'; reden: string }
    | { stand: 'voorlopig'; reden: string; onverklaardCents: null }
    | { stand: 'vergeleken'; verwachtCents: number; bankCents: number; onverklaardCents: number; verkoopPerMaand: Record<string, number>; ontvangstOpOrders: { orderId: string; cents: number }[]; ontbreekt: string[] };

export function vergelijkPin(o: { veldenBevestigd: boolean; transacties: Pintransactie[]; afrekening: Afrekening | null; bankCents: number | null }): Pinuitslag {
    if (!o.veldenBevestigd) return { stand: 'niet_gestart', reden: 'eerst bevestigen welke velden de afrekening levert' };
    const a = o.afrekening;
    if (!a) return { stand: 'voorlopig', reden: 'er is geen afrekening', onverklaardCents: null };
    if (a.kostenCents === null) return { stand: 'voorlopig', reden: 'de kosten staan niet op de afrekening', onverklaardCents: null };
    if (o.bankCents === null) return { stand: 'voorlopig', reden: 'de bankregel is er nog niet', onverklaardCents: null };
    const uniek = o.transacties.filter((t, i) => o.transacties.findIndex((x) => x.id === t.id) === i);
    const mee = uniek.filter((t) => (a.transactieIds ? a.transactieIds.includes(t.id) : a.dagen.includes(t.dag)));
    if (mee.some((t) => t.cents < 0)) throw new Error('bedragen zijn plus; de soort zegt of het terug is');
    const teken = (t: Pintransactie) => (t.soort === 'terug' ? -t.cents : t.cents);
    const verwachtCents = som(mee.map(teken)) - a.kostenCents, verkoopPerMaand: Record<string, number> = {};
    for (const t of mee) if (!t.orderId) verkoopPerMaand[t.dag.slice(0, 7)] = (verkoopPerMaand[t.dag.slice(0, 7)] ?? 0) + teken(t);
    return {
        stand: 'vergeleken', verwachtCents, bankCents: o.bankCents, onverklaardCents: o.bankCents - verwachtCents, verkoopPerMaand,
        ontvangstOpOrders: mee.filter((t) => t.orderId).map((t) => ({ orderId: t.orderId!, cents: teken(t) })), ontbreekt: (a.transactieIds ?? []).filter((id) => !mee.some((t) => t.id === id)),
    };
}

/* ---------- BANK-05 Boekhoudkoppelaar (fase 3, alleen logica) ---------- */

export interface Boeking { referentie: string; regelId: string; soort: Aflettersoort }
/** Bestemming voor V-G: één boeking per bevestigde koppeling. Echt aansluiten is een latere keuze van Mathijs. */
export class Boekhoudproef implements Bestemming<Koppeling, Boeking | null> {
    readonly boekingen: Boeking[] = [];
    private bewijzen = new Map<string, Bewijs<Boeking | null>>();
    zoek(s: string) { return this.bewijzen.get(s) ?? null; }
    lees() { return this.boekingen.at(-1) ?? null; }
    schrijf(o: Uitvoeropdracht<Koppeling>, besluitId: string) {
        const voor = this.lees(), na: Boeking = { referentie: `BK-${String(this.boekingen.length + 1).padStart(4, '0')}`, regelId: o.wijziging.regelId, soort: o.wijziging.soort };
        this.boekingen.push(na);
        const bewijs = { sleutel: o.sleutel, besluitId, versie: o.versie, voor, na };
        this.bewijzen.set(o.sleutel, bewijs);
        return bewijs;
    }
}
/** De sleutel hoort bij de bankregel, dus dezelfde koppeling geeft nooit een tweede boeking. */
export const boekopdracht = (k: Koppeling): Uitvoeropdracht<Koppeling> => ({ sleutel: `boeking:${k.regelId}`, actie: 'boek', bestemming: 'boekhouding', versie: 1, wijziging: k });
