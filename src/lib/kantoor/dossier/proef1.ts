/**
 * Proef 1 (masterplan H7), onderdeel 1: van factuur tot telling, in schaduw.
 *
 * Eén fictieve factuur F-TEST-001 (pdf + UBL) wordt één dossier met gelezen
 * regels, een gecontroleerde som, een telscherm, het voorstel "boek 46,
 * claim 2" en de tik van Mathijs. In schaduw verandert er niets buiten het
 * kantoor: de voorraad hieronder is een schaduwstand, niet de echte.
 *
 * Zuiver en deterministisch: draait in tests én in de browser (testversie).
 */
import { parseUbl } from '@/lib/ublIngress';
import { Register, LAMPJE, type Lampje } from './register';
import { Postkamer, verdeel, type Bron, type Dossier } from './post';
import { keurLezing, natel, ublNaarLezing, vergelijkVarianten, type Lezing } from './lees';
import { koppel } from './plek';
import { Bonnenkistje } from './bon';
import { regelsoort, werkbonnen, WORDT_GETELD } from './regel';
import { rekenOm, vergelijkNaam } from './artikel';
import { hertelling, isAantal, kiesPlafond, koppelBarcode, tel, verschil, vergelijkOntvangst, type Telling } from './ontvangst';
import { allesZoalsVoorgesteld, briefing, bundel, gevolgen, registreer, stelLijstSamen, voerBesluitUit, type Besluit, type Uitvoerder } from './besluit';
import { Logboek } from './onderhoud';
import { F_TEST_001_AI, F_TEST_001_PDF_TEKST, F_TEST_001_UBL, LEVERANCIER_TEST, ORG_TEST } from './proef';

export type Kamerstand = 'klaar' | 'let_op' | 'bezig' | 'wacht' | 'nog_niet';
export interface Route { kamer: string; stand: Kamerstand; tijd: string; tekst: string }

export interface Besliskaart {
    besluit: Besluit;
    probleem: string;
    bewijs: string[];
    gevolg: { gegeven: string; voor: string; na: string }[];
    advies: string;
    alternatieven: string[];
    knoppen: { label: string; verandert: string }[];
}

export class Proef1 {
    readonly modus = 'schaduw' as const;
    readonly log = new Logboek();
    readonly reg = new Register((r) => this.log.schrijf({ wie: r.wie, wat: `${r.van} → ${r.naar}`, taak: r.taak, versie: null, wanneer: this.klok(), uitkomst: '' }));
    readonly post = new Postkamer(ORG_TEST);
    readonly kist = new Bonnenkistje();
    /** Schaduwstand per product. De echte voorraad wordt nooit aangeraakt. */
    readonly schaduwvoorraad = new Map<string, number>();
    readonly meldingen: string[] = [];
    dossier: Dossier | null = null;
    lezing: Lezing | null = null;
    tellingen: { aantal: number; door: string; kapot: number }[] = [];
    besluiten: Besluit[] = [];
    barcode: string | null = null;
    private tijd = 0;
    private gedaan = new Set<string>();
    /** De schaduwstand op het moment van het voorstel: het gevolg verandert niet meer na de uitvoering. */
    private standBijVoorstel = 0;

    private klok(): string {
        const t = new Date(Date.UTC(2026, 11, 21, 7, 12) + this.tijd * 60_000);
        return t.toISOString();
    }

    /** POST-01 t/m 06, LEES, BON, REGEL, ART: de mail met pdf en UBL komt binnen. */
    biedAan(berichtId = 'mail-F-TEST-001'): { dossier: Dossier; nieuweTaken: number } {
        const bronnen = this.post.ontvang({
            berichtId, kanaal: 'mail', afzender: 'facturen@brouwerij-test.nl', onderwerp: 'Factuur F-TEST-001', aankomst: this.klok(),
            bijlagen: [
                { naam: 'F-TEST-001.pdf', mime: 'application/pdf', grootte: 80_000, hash: 'sha-pdf-F-TEST-001' },
                { naam: 'F-TEST-001.xml', mime: 'application/xml', grootte: 9_000, hash: 'sha-ubl-F-TEST-001' },
            ],
        });
        // LEES-05 (pdf, AI-lezing uit de testfactuur) en de UBL (software).
        const pdf = keurLezing(F_TEST_001_AI, F_TEST_001_PDF_TEKST);
        const ubl = ublNaarLezing(parseUbl(F_TEST_001_UBL, { leveranciers: [], inventory: [] }))!;
        const lev = koppel(pdf.kop, [LEVERANCIER_TEST], {});
        const leverancierId = lev.soort === 'gekoppeld' ? lev.id : null;
        let nieuweTaken = 0;
        let dossier: Dossier | null = null;
        for (const b of bronnen) {
            const p = this.post.plaats(b as Bron, { leverancierId, factuurnummer: (b.soort === 'ubl' ? ubl : pdf).kop.factuurnummer, orderref: pdf.kop.orderref }, 'inkoopfactuur');
            nieuweTaken += verdeel(this.reg, p.dossier, p.nieuw);
            dossier = p.dossier;
            this.kist.leg({ dossierId: p.dossier.id, bronId: b.id, hash: b.hash, leverancierId, datum: pdf.kop.datum });
        }
        this.dossier = dossier!;
        if (this.lezing) return { dossier: this.dossier, nieuweTaken };

        this.tijd += 1;
        this.lezing = pdf;
        const natelling = natel(pdf);
        const verschillen = vergelijkVarianten(pdf, ubl);
        if (!natelling.sluit || verschillen.length) {
            this.dossier.status = 'gestopt';
            this.dossier.stopreden = !natelling.sluit ? `som sluit niet: ${'waar' in natelling ? natelling.waar.join('; ') : ''}` : `pdf en UBL verschillen: ${verschillen.join('; ')}`;
            return { dossier: this.dossier, nieuweTaken };
        }
        for (const bon of this.kist.bonnen) { this.kist.lees(bon.id, pdf); this.kist.archiveer(bon.id, natelling); }
        this.rondAf(['LEES-02', 'BON-01', 'LEES-05', 'LEES-04', 'LEES-07', 'BON-02', 'BON-05', 'BON-06'], { regels: pdf.regels.length, totaalCents: 12480 });
        // REGEL-01, ART-02 t/m 04, REGEL-02 → verwachte levering.
        this.rondAf(['REGEL-01', 'REGEL-08', 'ART-02', 'ART-03', 'ART-04', 'REGEL-02'], { verwacht: this.verwacht() });
        this.rondAf(['ONTV-01', 'ONTV-02'], { verwacht: this.verwacht(), plek: 'winkel' });
        return { dossier: this.dossier, nieuweTaken };
    }

    private rondAf(taken: string[], resultaat: unknown): void {
        for (const t of this.reg.vanDossier(this.dossier!.id).filter((x) => taken.includes(x.taakId) && x.status === 'gereed')) this.reg.rond(t.sleutel, resultaat);
    }

    /** Wat er verwacht wordt, in stuks, met het plafond uit de beste bron. */
    verwacht(): number {
        const r = this.lezing!.regels[0];
        const soort = regelsoort(r, new Map(), null);
        if ('soort' in soort && soort.soort && !WORDT_GETELD.includes(soort.soort)) return 0;
        const om = rekenOm(r.aantal ?? 0, r.eenheid, { koppeling: null, factuurInhoud: r.inhoud });
        const plafond = kiesPlafond({ factuur: 'stuks' in om ? om.stuks : null });
        return 'aantal' in plafond ? plafond.aantal : 0;
    }

    product(): { naam: string; verpakking: string; nieuw: boolean; werkbonnen: string[] } {
        const r = this.lezing!.regels[0];
        const naam = vergelijkNaam(r.omschrijving, []);
        const wb = werkbonnen({ varianten: 1, nieuwArtikel: naam.soort === 'nieuw', prijsAnders: true, heeftGoedgekeurdeFoto: false, kaartAnders: true });
        return { naam: 'Schoonoorder Blond', verpakking: 'fles 33cl, doos van 24', nieuw: naam.soort === 'nieuw', werkbonnen: Array.isArray(wb) ? wb : [] };
    }

    /** ONTV-03, 05, VERSCHIL-02: een telling van het telscherm. */
    telIn(t: Telling & { kapot?: number; door: string; foto?: boolean }): { totaal: number | null; hertellen: boolean; weetIkNiet: boolean } {
        this.tijd += 5;
        const uit = tel(t, this.verwacht());
        if ('weetIkNiet' in uit) {
            this.meldingen.push(`${t.door} weet het niet bij ${this.product().naam}: er verandert niets`);
            return { totaal: null, hertellen: false, weetIkNiet: true };
        }
        // Een onmogelijk aantal: niets noteren, deze regel opnieuw tellen.
        if ('fout' in uit || !isAantal(t.kapot ?? 0)) return { totaal: null, hertellen: true, weetIkNiet: false };
        this.tellingen.push({ aantal: uit.totaal, door: t.door, kapot: t.kapot ?? 0 });
        const vast = this.tellingen.length >= 2 ? hertelling(this.tellingen.slice(-2), this.verwacht()) : null;
        const hertellen = uit.hertellen && (this.tellingen.length < 2 || (vast !== null && 'derdeTelling' in vast));
        if (!hertellen) this.maakVoorstel();
        return { totaal: uit.totaal, hertellen, weetIkNiet: false };
    }

    /** ONTV-06, VERSCHIL-01, BESLUIT-01/03/04: het voorstel en de besliskaarten. */
    private maakVoorstel(): void {
        const geteld = this.tellingen[this.tellingen.length - 1];
        const v = vergelijkOntvangst({ tellingId: `T-${this.tellingen.length}`, verwacht: this.verwacht(), heel: geteld.aantal }, this.gedaan);
        const vs = verschil({ verwacht: this.verwacht(), aanwezig: geteld.aantal + geteld.kapot, kapot: geteld.kapot });
        this.standBijVoorstel = this.schaduwvoorraad.get('blond') ?? 0;
        const d = this.dossier!.id;
        const basis = { dossierId: d, versie: this.tellingen.length, status: 'open' as const, akkoordVersie: null, reden: null, bewijs: null, uiterlijk: null, waarschuwing: null };
        this.besluiten = [
            { ...basis, id: `${d}-boek`, actie: 'boek', bestemming: 'voorraad:Schoonoorder Blond', gemaaktDoor: { team: 'T04', taakId: 'ONTV-06' }, voorstel: `boek ${v.boek}`, soort: 'vandaag' },
            ...(vs.nietGeleverd > 0 ? [{ ...basis, id: `${d}-claim`, actie: 'claim', bestemming: 'leverancier:Brouwerij Test', gemaaktDoor: { team: 'T04', taakId: 'VERSCHIL-01' }, voorstel: `claim ${vs.nietGeleverd}`, soort: 'vandaag' as const }] : []),
        ];
        if (!v.naarMathijs) this.besluiten[0] = { ...this.besluiten[0], waarschuwing: null };
    }

    /** ONTV-51: scan bij het uitpakken. Een eerste koppeling vraagt één tik van Mathijs. */
    scan(code: string): void {
        const b = koppelBarcode({ code, bron: 'scan', variantId: 'v-blond', bekend: new Map() });
        if (b.soort === 'tik_mathijs') {
            const d = this.dossier!.id;
            this.besluiten = this.besluiten.filter((x) => x.actie !== 'barcode');
            this.besluiten.push({ id: `${d}-barcode`, dossierId: d, actie: 'barcode', bestemming: 'artikel:Schoonoorder Blond', versie: 1, gemaaktDoor: { team: 'T04', taakId: 'ONTV-51' },
                voorstel: `koppel ${code}`, waarschuwing: null, status: 'open', soort: 'vandaag', akkoordVersie: null, reden: null, bewijs: null, uiterlijk: null });
        }
    }

    kaarten(): Besliskaart[] {
        const geteld = this.tellingen[this.tellingen.length - 1];
        return this.besluiten.filter((b) => b.status !== 'verouderd').map((b) => {
            if (b.actie === 'boek') return {
                besluit: b,
                probleem: briefing({ bron: `telling ${this.tellingen.length} en factuur F-TEST-001`, verwacht: this.verwacht(), geteld: geteld.aantal, product: 'Schoonoorder Blond' }) ?? '',
                bewijs: this.tellingen.map((t, i) => `telling ${i + 1}: ${t.aantal} heel, ${t.kapot} kapot (${t.door})`).concat('factuur F-TEST-001: 2 dozen van 24'),
                gevolg: gevolgen({ gegeven: 'voorraad Schoonoorder Blond (schaduw)', voor: this.standBijVoorstel, na: this.standBijVoorstel + geteld.aantal }),
                advies: `Boek ${geteld.aantal}. De factuur blijft ${this.verwacht()}.`,
                alternatieven: ['Opnieuw laten tellen', 'Niets boeken tot de nalevering'],
                knoppen: [{ label: `Boek ${geteld.aantal}`, verandert: `voorraad +${geteld.aantal} (in schaduw: niets echt)` }, { label: 'Terugsturen', verandert: 'nieuwe telling, met reden' }],
            };
            if (b.actie === 'claim') {
                const n = this.verwacht() - geteld.aantal;
                return {
                    besluit: b, probleem: `${n} flessen niet geleverd.`, bewijs: [`verwacht ${this.verwacht()}, geteld ${geteld.aantal}`],
                    gevolg: [{ gegeven: 'open claim bij Brouwerij Test', voor: '0', na: `${n} flessen, € ${(n * 2.6).toFixed(2).replace('.', ',')} ex btw` }],
                    advies: 'Zet de claim open: nalevering of credit kies je later. Een conceptmail verstuur je zelf.',
                    alternatieven: ['Geen claim'], knoppen: [{ label: `Claim ${n}`, verandert: 'claim vastgelegd, er wordt niets verstuurd' }],
                };
            }
            return {
                besluit: b, probleem: 'Eerste koppeling van een barcode.', bewijs: [b.voorstel.replace('koppel ', 'gescand: ')],
                gevolg: [{ gegeven: 'barcode Schoonoorder Blond', voor: 'leeg', na: b.voorstel.replace('koppel ', '') }],
                advies: 'Koppelen: de code komt uit de scan bij het uitpakken.', alternatieven: ['Niet koppelen'],
                knoppen: [{ label: 'Koppel', verandert: 'barcode aan het artikel (in schaduw: niets echt)' }],
            };
        });
    }

    /** BESLUIT-05: één losse tik. */
    tik(besluitId: string, versie: number): boolean {
        const i = this.besluiten.findIndex((b) => b.id === besluitId);
        if (i < 0) return false;
        const r = registreer(this.besluiten[i], { besluitId, versie, keuze: 'goedkeuren', door: 'mathijs' });
        if (!r.telt) return false;
        this.besluiten[i] = r.besluit;
        this.voerUit();
        return true;
    }

    /** BESLUIT-51: alles zoals voorgesteld (alleen besluiten zonder waarschuwing). */
    allesZoalsVoorgesteld(getoond = stelLijstSamen({ dossierId: this.dossier!.id, besluiten: this.besluiten })): { akkoord: number; tegengehouden: number } {
        const r = allesZoalsVoorgesteld(getoond, this.besluiten);
        for (const a of r.akkoord) this.besluiten = this.besluiten.map((b) => (b.id === a.id ? a : b));
        this.voerUit();
        return { akkoord: r.akkoord.length, tegengehouden: r.tegengehouden.length };
    }

    /** ONTV-07/08 in schaduw: de schaduwstand verandert, er gaat niets naar buiten. */
    private voerUit(): void {
        const uitvoerder: Uitvoerder = {
            voerUit: (b) => {
                if (b.actie === 'boek') {
                    const n = Number(b.voorstel.replace('boek ', ''));
                    const voor = this.schaduwvoorraad.get('blond') ?? 0;
                    this.schaduwvoorraad.set('blond', voor + n);
                    this.log.schrijf({ wie: 'Boeker (schaduw)', wat: `zou boeken: ${n}`, taak: b.id, versie: b.versie, wanneer: this.klok(), uitkomst: `schaduwstand ${voor} → ${voor + n}` });
                } else {
                    this.log.schrijf({ wie: 'Besluitbewaker (schaduw)', wat: `zou vastleggen: ${b.voorstel}`, taak: b.id, versie: b.versie, wanneer: this.klok(), uitkomst: 'niets verstuurd' });
                }
                if (b.actie === 'barcode') this.barcode = b.voorstel.replace('koppel ', '');
                return 'gelukt';
            },
            leesTerug: () => 'gebeurd',
        };
        this.besluiten = this.besluiten.map((b) => voerBesluitUit(b, uitvoerder));
    }

    /** De penthouse-regel: één regel per dossier met de losse besluiten. */
    regel(): { titel: string; besluiten: number; open: number; alsJeNietsDoet: string } {
        const r = bundel(this.besluiten)[0];
        const open = (r?.besluiten ?? []).filter((b) => b.status === 'open').length;
        return {
            titel: 'Levering Schoonoorder Blond', besluiten: r?.besluiten.length ?? 0, open,
            alsJeNietsDoet: !this.tellingen.length
                ? `De levering wordt niet geteld. Er wordt niets geboekt; ${this.verwacht()} flessen blijven buiten de voorraad.`
                : open ? `Er gaat niets naar buiten. ${this.tellingen.at(-1)!.aantal} flessen worden niet geboekt.` : 'Er wacht niets op jou.',
        };
    }

    route(): Route[] {
        const taken = this.dossier ? this.reg.vanDossier(this.dossier.id) : [];
        const team = (t: string) => taken.filter((x) => x.team === t);
        const klaar = (t: string) => team(t).length > 0 && team(t).every((x) => LAMPJE[x.status] === 'klaar');
        const open = this.besluiten.some((b) => b.status === 'open');
        return [
            { kamer: 'Secretariaat', stand: this.dossier ? 'klaar' : 'nog_niet', tijd: '08:12', tekst: 'twee bestanden, één factuur' },
            { kamer: 'Factuur & prijs', stand: klaar('T03') ? 'klaar' : this.dossier?.status === 'gestopt' ? 'let_op' : 'bezig', tijd: '08:13', tekst: this.dossier?.stopreden ?? 'gelezen, klopt op de cent' },
            { kamer: 'Ontvangst', stand: !this.tellingen.length ? 'wacht' : open ? 'let_op' : 'klaar', tijd: '10:47',
              tekst: !this.tellingen.length ? 'wacht op de telling' : `${this.tellingen.at(-1)!.aantal} van ${this.verwacht()}${open ? ', wacht op jou' : ', geboekt (schaduw)'}` },
            { kamer: 'Penthouse', stand: open ? 'let_op' : this.besluiten.length ? 'klaar' : 'nog_niet', tijd: '', tekst: open ? `${this.besluiten.filter((b) => b.status === 'open').length} besluiten` : '' },
        ];
    }

    lampjes(): Record<string, number> {
        const uit: Record<string, number> = {};
        for (const t of this.reg.taken.values()) { const l: Lampje = LAMPJE[t.status]; if (l) uit[l] = (uit[l] ?? 0) + 1; }
        return uit;
    }
}
