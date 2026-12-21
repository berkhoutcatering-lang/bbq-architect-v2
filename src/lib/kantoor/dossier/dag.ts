/**
 * Dag en geld op een plek (T10): DAG-01 t/m 05, 51, 52 en 53. Zuiver.
 *
 * De dagstaat zelf maakt de kassa (toonbank_dagstaten); het kantoor leest en
 * vergelijkt. Een verplaatsing van geld is nooit omzet. Onbekend is null.
 */
import type { KassaRegel } from '@/lib/financeAnalytics';
import { dagTotalen, type BonRij, type DagTotalen } from '../../toonbank/overzicht';
import { dagenTussen, eisCenten, Eenmalig, som, VEILIGE_KEUZES, type Geldplek, type Keuzes, type Persoon, type Wacht } from './basis';
import type { Bestemming, Bewijs, Uitvoeropdracht } from './uitvoer';

/* ---------- DAG-01 Dagverzamelaar ---------- */

export type Kassabon = BonRij & { dag: string; test: boolean };
export interface Verzendbak { apparaat: string; /** null = niet te lezen, dus niet leeg. */ wachtend: number | null }
export interface Dagomzet { dag: string; stand: 'definitief' | 'voorlopig'; waarom: string[]; totalen: DagTotalen; buiten: { id: string; reden: string }[] }

export function verzamelDag(o: { dag: string; bonnen: Kassabon[]; uitgeslotenDagen?: string[]; verzendbakken: Verzendbak[] }): Dagomzet {
    const buiten: Dagomzet['buiten'] = [], tel = new Map<string, Kassabon>(), waarom: string[] = [];
    for (const b of o.bonnen.filter((x) => x.dag === o.dag)) {
        if (o.uitgeslotenDagen?.includes(o.dag)) buiten.push({ id: b.id, reden: 'uitgesloten dag' });
        else if (b.test) buiten.push({ id: b.id, reden: 'testbon' });
        else if (tel.has(b.id)) buiten.push({ id: b.id, reden: 'stond er al' });
        else if (b.soort === 'tegenbon' && b.totaal_cents > 0) { buiten.push({ id: b.id, reden: 'tegenbon met een plus-bedrag' }); waarom.push(`tegenbon ${b.id} klopt niet`); }
        else tel.set(b.id, b);
    }
    if (!o.verzendbakken.length) waarom.push('geen enkele kassa gelezen');
    for (const v of o.verzendbakken) if (v.wachtend !== 0) waarom.push(v.wachtend === null ? `${v.apparaat}: verzendbak niet te lezen` : `${v.apparaat}: ${v.wachtend} bonnen in de verzendbak`);
    return { dag: o.dag, stand: waarom.length ? 'voorlopig' : 'definitief', waarom, totalen: dagTotalen([...tel.values()]), buiten };
}

/* ---------- DAG-52 Geld verplaatsen vastleggen ---------- */

export const REDENEN = ['afromen naar de kluis', 'storten', 'wisselgeld halen', 'uitgave met bon', 'privé', 'ontvangen voor een kadobon'] as const;
export type Geldreden = (typeof REDENEN)[number];
/** "buiten" is geen plek: daar gaat een uitgave of privé heen, en daar komt kadobongeld vandaan. */
export type Kant = Geldplek | 'buiten';
export interface Verplaatsing {
    nr: string; sleutel: string; van: Kant; naar: Kant; cents: number; reden: Geldreden; bonId: string | null; op: string; door: string;
    /** Bewijs aan beide kanten. Bij de bank komt dat later, van de bankregel. */
    gaf: string | null; nam: string | null; draaitTerug: string | null;
}
export interface Verplaatsinvoer { sleutel: string; van: Kant; naar: Kant; cents: number | null; reden: string | null; bonId?: string | null; op: string; gaf?: string | null; nam?: string | null }

const ROUTES: Record<Geldreden, (van: Kant, naar: Kant) => boolean> = {
    'afromen naar de kluis': (v, n) => v === 'lade' && n === 'kluis',
    storten: (v, n) => (v === 'lade' || v === 'kluis') && n === 'onderweg',
    'wisselgeld halen': (v, n) => (v === 'bank' || v === 'kluis' || v === 'onderweg') && (n === 'lade' || n === 'kluis' || n === 'onderweg') && v !== n,
    'uitgave met bon': (v, n) => (v === 'lade' || v === 'kluis') && n === 'buiten',
    privé: (v, n) => (v === 'lade' || v === 'kluis') && n === 'buiten',
    'ontvangen voor een kadobon': (v, n) => v === 'buiten' && n === 'lade',
};

export class Geldboek {
    private rijen = new Eenmalig<Verplaatsing>();
    constructor(private keuzes: Keuzes = VEILIGE_KEUZES) {}
    get alles() { return this.rijen.alles; }

    /** Eén nummer per verplaatsing. Naar de bank heet onderweg, tot de bankregel er is. */
    leg(i: Verplaatsinvoer, door: Persoon): Verplaatsing {
        const naar = i.naar === 'bank' ? 'onderweg' : i.naar;
        if (i.cents === null || !(eisCenten(i.cents, 'het bedrag') > 0)) throw new Error('vul het bedrag in');
        if (!i.reden || !(REDENEN as readonly string[]).includes(i.reden)) throw new Error('kies een reden');
        const reden = i.reden as Geldreden;
        if (!ROUTES[reden](i.van, naar)) throw new Error(`"${reden}" past niet bij ${i.van} naar ${i.naar}`);
        if (reden === 'uitgave met bon' && !i.bonId) throw new Error('een uitgave vraagt een bon');
        if (door.rol !== 'mathijs') {
            if (!door.ingewerkt) throw new Error('eerst inwerken, dan geld verplaatsen');
            if (!this.keuzes.medewerkerMagVerplaatsen.some((r) => r.van === i.van && r.naar === naar)) throw new Error('deze verplaatsing legt alleen Mathijs vast');
        }
        if (i.van !== 'bank' && i.van !== 'buiten' && !i.gaf?.trim()) throw new Error('wie gaf het geld?');
        if ((naar === 'kluis' || naar === 'lade' || naar === 'onderweg') && !i.nam?.trim()) throw new Error('wie nam het geld aan?');
        const { nieuw, uit } = this.rijen.doe(i.sleutel, () => ({
            nr: `V-${String(this.rijen.alles.length + 1).padStart(4, '0')}`, sleutel: i.sleutel, van: i.van, naar, cents: i.cents!, reden, bonId: i.bonId ?? null, op: i.op, door: door.naam,
            gaf: i.gaf?.trim() || null, nam: i.nam?.trim() || null, draaitTerug: null,
        }));
        if (!nieuw && (uit.van !== i.van || uit.naar !== naar || uit.cents !== i.cents || uit.reden !== reden)) throw new Error(`${uit.nr} bestaat al met andere gegevens`);
        return uit;
    }

    /** Een fout herstel je met een tegenboeking; de eerste regel blijft staan. */
    draaiTerug(nr: string, door: Persoon, op: string): Verplaatsing {
        if (door.rol !== 'mathijs') throw new Error('terugdraaien doet alleen Mathijs');
        const v = this.alles.find((x) => x.nr === nr);
        if (!v || v.draaitTerug) throw new Error('die verplaatsing is niet terug te draaien');
        return this.rijen.doe(`terug:${nr}`, () => ({ ...v, nr: `V-${String(this.rijen.alles.length + 1).padStart(4, '0')}`, sleutel: `terug:${nr}`, van: v.naar, naar: v.van, op, door: door.naam, draaitTerug: nr })).uit;
    }
}
/** Alleen een uitgave met bon telt als kosten. Omzet zit er nooit in. */
export const kostenUitGeldboek = (v: Verplaatsing[]) => som(v.filter((x) => x.reden === 'uitgave met bon').map((x) => (x.draaitTerug ? -x.cents : x.cents)));

/* ---------- DAG-02 Kasrekenaar ---------- */

export interface Kaspost { naam: string; cents: number; nr?: string }
/** Elke post apart. Zonder beginkas geen verwachting, en ook geen nul. */
export function verwachtKasgeld(o: { beginkasCents: number | null; contantVerkochtCents: number; contantTerugCents: number; verplaatsingen: Verplaatsing[] }): { cents: number; posten: Kaspost[] } | Wacht {
    if (o.beginkasCents === null) return { wacht: 'beginkas' };
    if (o.contantVerkochtCents < 0 || o.contantTerugCents < 0) throw new Error('verkocht en terugbetaald zijn plus-bedragen');
    const posten: Kaspost[] = [
        { naam: 'beginkas', cents: eisCenten(o.beginkasCents, 'beginkas') }, { naam: 'contant verkocht', cents: eisCenten(o.contantVerkochtCents, 'contant verkocht') },
        { naam: 'contant terugbetaald', cents: -eisCenten(o.contantTerugCents, 'contant terugbetaald') },
        ...o.verplaatsingen.filter((v) => v.van === 'lade' || v.naar === 'lade').map((v) => ({ naam: v.reden, cents: v.naar === 'lade' ? v.cents : -v.cents, nr: v.nr })),
    ];
    return { cents: som(posten.map((p) => p.cents)), posten };
}

/* ---------- DAG-03 Kasteller ---------- */

const COUPURES = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000];
export type Kasinvoer = { weetIkNiet: true } | { totaalCents: number } | { coupures: Record<number, number> };
export type Kastelling = { cents: number; door: string; op: string } | { open: true; melding: string };

export function telKas(i: Kasinvoer, door: string, op: string): Kastelling {
    if ('weetIkNiet' in i) return { open: true, melding: 'de kas is nog niet geteld' };
    let cents: number;
    if ('coupures' in i) {
        for (const [c, n] of Object.entries(i.coupures)) if (!COUPURES.includes(Number(c)) || !Number.isInteger(n) || n < 0) throw new Error(`${c} bestaat niet als munt of briefje, of het aantal klopt niet`);
        cents = som(Object.entries(i.coupures).map(([c, n]) => Number(c) * n));
    } else cents = eisCenten(i.totaalCents, 'de telling');
    if (cents < 0) throw new Error('een kas kan niet onder nul zijn');
    if (!door.trim()) throw new Error('wie telde?');
    return { cents, door, op };
}
/** De teller ziet de verwachting pas als zijn telling er staat. */
export function kasscherm(verwachtCents: number | null, telling: Kastelling | null): { verwacht: number | null; verschil: number | null; redenNodig: boolean } {
    if (!telling || 'open' in telling) return { verwacht: null, verschil: null, redenNodig: false };
    const verschil = verwachtCents === null ? null : telling.cents - verwachtCents;
    return { verwacht: verwachtCents, verschil, redenNodig: verschil !== null && verschil !== 0 };
}

/* ---------- DAG-04 Dagvergelijker ---------- */

export interface Verschillenstaat { kasverschil: number | null; pinverschil: number | null; inVerzendbak: number | null; onbekend: string[] }
export function vergelijkDag(o: { geteldCents: number | null; verwachtCents: number | null; pinKassaCents: number | null; pinAutomaatCents: number | null; verzendbakken: Verzendbak[] }): Verschillenstaat {
    const onbekend: string[] = [];
    const min = (a: number | null, b: number | null, wat: string) => { if (a === null || b === null) { onbekend.push(wat); return null; } return a - b; };
    const kasverschil = min(o.geteldCents, o.verwachtCents, 'kasverschil'), pinverschil = min(o.pinKassaCents, o.pinAutomaatCents, 'pinverschil');
    const weet = o.verzendbakken.length > 0 && o.verzendbakken.every((v) => v.wachtend !== null);
    if (!weet) onbekend.push('verzendbak');
    return { kasverschil, pinverschil, inVerzendbak: weet ? som(o.verzendbakken.map((v) => v.wachtend!)) : null, onbekend };
}

/* ---------- DAG-05 Dagafsluiter ---------- */

export interface Dagstaat { dag: string; versie: number; stand: 'vastgelegd' | 'aangevuld'; omzetCents: number; bonIds: string[]; geteldCents: number; verschillen: Verschillenstaat; reden: string | null; door: string }
export type Dagwijziging = Omit<Dagstaat, 'versie' | 'stand'>;

/** Mag deze dag dicht? Geen telling, of een verschil zonder reden: nee. */
export function maakDagstaat(o: { dag: string; telling: Kastelling | null; verschillen: Verschillenstaat; reden: string | null; omzetCents: number; bonIds: string[] }): Dagwijziging | Wacht {
    if (!o.telling || 'open' in o.telling) return { wacht: 'telling' };
    if (o.verschillen.kasverschil === null) return { wacht: 'kasverschil' };
    if ((o.verschillen.kasverschil !== 0 || (o.verschillen.pinverschil ?? 0) !== 0) && !o.reden?.trim()) return { wacht: 'reden van het verschil' };
    return { dag: o.dag, omzetCents: o.omzetCents, bonIds: [...o.bonIds], geteldCents: o.telling.cents, verschillen: o.verschillen, reden: o.reden?.trim() || null, door: o.telling.door };
}

/** Bestemming voor V-G. Een dag kent één dagstaat; later komt er alleen een versie bij. */
export class Dagstaatboek implements Bestemming<Dagwijziging, Dagstaat | null> {
    readonly versies: Dagstaat[] = [];
    private bewijzen = new Map<string, Bewijs<Dagstaat | null>>();
    zoek(s: string) { return this.bewijzen.get(s) ?? null; }
    lees() { return this.versies.at(-1) ?? null; }
    van(dag: string) { return this.versies.filter((v) => v.dag === dag); }
    schrijf(o: Uitvoeropdracht<Dagwijziging>, besluitId: string) {
        if (this.van(o.wijziging.dag).length) return null;
        const na: Dagstaat = { ...o.wijziging, versie: 1, stand: 'vastgelegd' };
        this.versies.push(na);
        const bewijs = { sleutel: o.sleutel, besluitId, versie: o.versie, voor: null, na };
        this.bewijzen.set(o.sleutel, bewijs);
        return bewijs;
    }
    /** Komen er later bonnen bij, dan heet hij aangevuld. De eerste versie blijft; dezelfde bon telt één keer. */
    vulAan(dag: string, bonnen: { id: string; cents: number }[]): Dagstaat | null {
        const nu = this.van(dag).at(-1);
        const nieuw = bonnen.filter((b, i) => !nu?.bonIds.includes(b.id) && bonnen.findIndex((x) => x.id === b.id) === i);
        if (!nu || !nieuw.length) return null;
        const v: Dagstaat = { ...nu, versie: nu.versie + 1, stand: 'aangevuld', omzetCents: nu.omzetCents + som(nieuw.map((b) => b.cents)), bonIds: [...nu.bonIds, ...nieuw.map((b) => b.id)] };
        this.versies.push(v);
        return v;
    }
}

/* ---------- DAG-51 Omzetteller ---------- */

export interface Kanaalomzet { kanaal: 'kassa' | 'online'; pct: number | null; inclCents: number; btwCents: number }
/**
 * Leest de regels die de btw-aangifte al gebruikt (webshopRegels en
 * toonbankRegels), zodat er geen tweede rekenwijze komt. Een order komt daar
 * alleen als webshop uit; de rest aan de kassa is ontvangst, geen omzet.
 */
export function telOmzet(regels: KassaRegel[], dag: string, testReferenties: string[] = []): { dag: string; regels: Kanaalomzet[]; perKanaal: { kassa: number; online: number }; totaalCents: number; buiten: string[] } {
    const m = new Map<string, Kanaalomzet>(), gezien = new Set<string>(), buiten: string[] = [];
    for (const r of regels) {
        if (r.datum !== dag) continue;
        if (r.referentie && testReferenties.includes(r.referentie)) { buiten.push(r.referentie); continue; }
        const eigen = `${r.referentie ?? ''}|${r.btw_pct}|${r.omzet}|${r.btw}`;
        if (r.referentie && gezien.has(eigen)) { buiten.push(`${r.referentie} (stond er al)`); continue; }
        gezien.add(eigen);
        const kanaal = r.bron === 'webshop' ? 'online' : 'kassa', k = `${kanaal}|${r.btw_pct}`;
        const t = m.get(k) ?? { kanaal, pct: r.btw_pct, inclCents: 0, btwCents: 0 } as Kanaalomzet;
        t.btwCents += Math.round(r.btw * 100);
        t.inclCents += Math.round(r.omzet * 100) + Math.round(r.btw * 100);
        m.set(k, t);
    }
    const rijen = [...m.values()], van = (k: string) => som(rijen.filter((x) => x.kanaal === k).map((x) => x.inclCents));
    return { dag, regels: rijen, perKanaal: { kassa: van('kassa'), online: van('online') }, totaalCents: som(rijen.map((x) => x.inclCents)), buiten };
}

/* ---------- DAG-53 Geldstand per plek ---------- */

export interface Bijschrijving { bankregelId: string; cents: number; verplaatsingNr: string }
export interface Geldstand { lade: number | null; kluis: number | null; onderweg: number; verschillen: { nr: string; cents: number }[]; meldingen: string[] }

/** Een bijschrijving sluit het geld onderweg af. Hij maakt geen verkoop en raakt de lade niet nog een keer. */
export function geldstand(o: { begin: { lade: number | null; kluis: number | null }; contantNettoCents: number; verplaatsingen: Verplaatsing[]; bijschrijvingen: Bijschrijving[]; vandaag: string; termijnDagen: number | null }): Geldstand {
    const saldo = (plek: Geldplek) => som(o.verplaatsingen.map((v) => (v.naar === plek ? v.cents : 0) - (v.van === plek ? v.cents : 0)));
    const uniek = o.bijschrijvingen.filter((b, i) => o.bijschrijvingen.findIndex((x) => x.bankregelId === b.bankregelId) === i);
    const meldingen: string[] = [], verschillen: Geldstand['verschillen'] = [];
    const teruggedraaid = new Set(o.verplaatsingen.flatMap((v) => (v.draaitTerug ? [v.draaitTerug, v.nr] : [])));
    const stortingen = o.verplaatsingen.filter((v) => v.naar === 'onderweg' && !teruggedraaid.has(v.nr));
    for (const b of uniek) if (!stortingen.some((s) => s.nr === b.verplaatsingNr)) meldingen.push(`bankregel ${b.bankregelId} hoort bij geen storting`);
    let binnen = 0;
    for (const s of stortingen) {
        const bij = uniek.filter((b) => b.verplaatsingNr === s.nr), cents = som(bij.map((b) => b.cents));
        binnen += cents;
        if (bij.length && cents !== s.cents) { verschillen.push({ nr: s.nr, cents: s.cents - cents }); continue; }
        if (bij.length) continue;
        const dagen = dagenTussen(s.op, o.vandaag);
        if (o.termijnDagen === null) meldingen.push(`${s.nr} is onderweg; er is geen termijn ingesteld`);
        else if (dagen > o.termijnDagen) meldingen.push(`${s.nr} is al ${dagen} dagen onderweg`);
    }
    const lade = o.begin.lade === null ? null : o.begin.lade + o.contantNettoCents + saldo('lade');
    const kluis = o.begin.kluis === null ? null : o.begin.kluis + saldo('kluis');
    if (lade === null) meldingen.push('beginkas van de lade is onbekend');
    if (kluis === null) meldingen.push('beginstand van de kluis is onbekend');
    if (lade !== null && lade < 0) meldingen.push('de lade zou onder nul staan: er mist een verplaatsing');
    if (kluis !== null && kluis < 0) meldingen.push('de kluis zou onder nul staan: er mist een verplaatsing');
    return { lade, kluis, onderweg: saldo('onderweg') - binnen, verschillen, meldingen };
}
