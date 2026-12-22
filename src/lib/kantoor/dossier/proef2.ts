/**
 * Proef 2, onderdeel 2: van telling tot een voorstel voor prijs, kassakaart,
 * schapkaartje en sitepagina, op de verzonnen factuur F-TEST-001. In schaduw.
 *
 * Bouwt verder op Proef1 (zelfde dossier, zelfde register). AI-taken krijgen
 * een vast testantwoord. Elk voorstel hangt aan de sleutel van zijn taak, dus
 * dezelfde invoer geeft één set. Een prijs met een waarschuwing gaat niet mee
 * met "alles zoals voorgesteld": Mathijs kiest hem los.
 */
import type { Modus } from '../poortwachterServer';
import { allesZoalsVoorgesteld, registreer, stelLijstSamen, type Besluit } from './besluit';
import { controleerVariant, keurCombinaties, keurFeitenkaart, keurSmaaktekst, maakBelevingskaart, verzamelBronnen, type Bierbron } from './bier';
import { controleerCode, controleerKassaprijs, maakKassakaart, magNaarCatalogus, proefscan, Proefcatalogus, verkoopmodus, voorwaarden, type Kassakaart } from './kassa';
import { adviseer, kostprijs, margeVan, normaliseer, Prijsboek, statiegeld, vergelijkPrijs, type Kostprijs, type Prijsadvies, type Prijsversie } from './prijs';
import { AI_COMBINATIE, AI_FEITEN, AI_SMAAK, AI_WEBTEKST, BRONNEN, GERECHTEN } from './proef-bier';
import type { Proef1 } from './proef1';
import { sleutel, uitvoerbaar, type Status } from './register';
import { maakSchapkaart, type Schapkaart } from './schapkaart';
import { voerUit, type Akkoord } from './uitvoer';
import { controleerPublicatie, keurWebtekst, plaatsBeeld, Proefsite, type Fotoversie, type Publicatie } from './web';
import { zoekFoto } from './foto';

/** Het vervolg na de telling: taak, team en voorgangers. */
export const RECEPT_NA_TELLING: { taakId: string; team: string; voorgangers: string[] }[] = [
    { taakId: 'PRIJS-01', team: 'T03', voorgangers: ['REGEL-02', 'ART-04'] }, { taakId: 'PRIJS-03', team: 'T03', voorgangers: ['PRIJS-01', 'REGEL-08'] },
    { taakId: 'PRIJS-04', team: 'T03', voorgangers: ['PRIJS-03'] }, { taakId: 'PRIJS-52', team: 'T03', voorgangers: [] }, { taakId: 'PRIJS-06', team: 'T03', voorgangers: ['PRIJS-03'] },
    { taakId: 'BIER-01', team: 'T05', voorgangers: [] }, { taakId: 'BIER-02', team: 'T05', voorgangers: ['BIER-01'] }, { taakId: 'BIER-03', team: 'T05', voorgangers: ['BIER-02'] },
    { taakId: 'BIER-04', team: 'T05', voorgangers: ['BIER-03'] }, { taakId: 'BIER-05', team: 'T05', voorgangers: ['BIER-04'] }, { taakId: 'FOTO-01', team: 'T06', voorgangers: [] },
    { taakId: 'KASSA-01', team: 'T07', voorgangers: [] }, { taakId: 'KASSA-02', team: 'T07', voorgangers: [] }, { taakId: 'KASSA-03', team: 'T07', voorgangers: [] }, { taakId: 'KASSA-05', team: 'T07', voorgangers: ['BIER-02'] },
    { taakId: 'WEB-01', team: 'T07', voorgangers: ['BIER-05'] }, { taakId: 'WEB-02', team: 'T07', voorgangers: ['FOTO-01'] }, { taakId: 'BELEEF-51', team: 'T07', voorgangers: ['BIER-04'] },
];

/** Deze wachten tot Mathijs de prijs koos. */
export const RECEPT_NA_PRIJS: typeof RECEPT_NA_TELLING = [
    { taakId: 'PRIJS-07', team: 'T03', voorgangers: ['PRIJS-06'] }, { taakId: 'KASSA-04', team: 'T07', voorgangers: ['PRIJS-06', 'PRIJS-52'] }, { taakId: 'KASSA-06', team: 'T07', voorgangers: ['KASSA-01', 'KASSA-04', 'KASSA-05'] },
    { taakId: 'ETIKET-04', team: 'T07', voorgangers: ['PRIJS-06'] }, { taakId: 'WEB-04', team: 'T07', voorgangers: ['WEB-01', 'WEB-02', 'PRIJS-06'] },
];

export interface Proefinvoer { modi: Map<string, Modus>; statiegeldCents: number | null; foto: Fotoversie | null; barcode: string | null; vorigePrijs: { cents: number; bron: string } | null; vandaag: string }
export type Voorstelsoort = 'prijs' | 'kassa' | 'schapkaart' | 'site';
export interface Voorstel { soort: Voorstelsoort; stand: 'voorstel' | 'wacht'; tekst: string; openPunten: string[]; inhoud: unknown }

const SOORT = 'drank';
const euro = (c: number) => `€ ${(c / 100).toFixed(2).replace('.', ',')}`;

export class Proef2 {
    readonly voorstellen = new Map<string, Voorstel>();
    besluiten: Besluit[] = [];
    readonly prijsboek = new Prijsboek();
    readonly catalogus = new Proefcatalogus();
    readonly site = new Proefsite();
    advies: Prijsadvies | null = null;
    kost: Kostprijs | null = null;
    /** De prijs die Mathijs koos. In schaduw staat hij alleen hier, niet in het prijsboek. */
    gekozen: Prijsversie | null = null;
    schapkaart: Schapkaart | null = null;
    publicatie: Publicatie | null = null;
    /** Wat er in de echte stand gebeurd zou zijn. */
    readonly zou: string[] = [];

    constructor(private p1: Proef1, private inv: Proefinvoer) {}

    private get dossier() { return this.p1.dossier!; }
    private key(taakId: string, versie = 1) { return sleutel({ orgId: this.dossier.orgId, dossierId: this.dossier.id, object: 'artikel:blond', taakId, versie }); }
    /** Rondt een taak af, maar alleen als zijn voorgangers klaar zijn (SYNC-03). */
    private rond(taakId: string, resultaat: unknown) {
        const t = this.p1.reg.taken.get(this.key(taakId));
        if (t?.status !== 'gereed') return;
        const van = (id: string) => this.p1.reg.vanDossier(this.dossier.id).find((x) => x.taakId === id)?.status;
        if (!uitvoerbaar(t, van)) throw new Error(`${taakId} mag nog niet starten: ${t.voorgangers.filter((v) => van(v) !== 'bevestigd').join(', ')} is niet klaar`);
        this.p1.reg.rond(t.sleutel, resultaat);
    }
    /** Een taak die op de prijs wachtte, met een goede uitkomst. Ontbreekt er iets, dan blijft hij wachten op bron. */
    private rondNaPrijs(taakId: string, goed: boolean, resultaat: unknown) {
        const t = this.p1.reg.taken.get(this.key(taakId));
        if (!this.gekozen || !goed || t?.status !== 'wacht_op_bron') return;
        this.p1.reg.zet(t.sleutel, 'gereed', 'manager');
        this.rond(taakId, resultaat);
    }

    /** Na de telling. Dezelfde invoer een tweede keer: de sleutels bestaan al, er komt niets bij. */
    start(): { nieuweTaken: number; voorstellen: number } {
        if (!this.p1.dossier || !this.p1.lezing || !this.p1.tellingen.length || !this.p1.besluiten.some((b) => b.actie === 'boek')) return { nieuweTaken: 0, voorstellen: this.voorstellen.size };
        let nieuweTaken = 0;
        for (const r of RECEPT_NA_TELLING) if (this.p1.reg.bied({ orgId: this.dossier.orgId, dossierId: this.dossier.id, object: 'artikel:blond', versie: 1, ...r }).nieuw) nieuweTaken++;
        for (const r of RECEPT_NA_PRIJS) if (this.p1.reg.bied({ orgId: this.dossier.orgId, dossierId: this.dossier.id, object: 'artikel:blond', versie: 1, ...r, gereed: false }).nieuw) nieuweTaken++;
        if (!nieuweTaken) return { nieuweTaken, voorstellen: this.voorstellen.size };

        const r = this.p1.lezing.regels[0], stuks = this.p1.verwacht();
        const per = normaliseer({ nettoCents: r.prijsCents, basis: 'eenheid', per: 'stuk', factor: r.inhoud });
        this.rond('PRIJS-01', per);
        const kost = kostprijs({ regelCents: r.regeltotaalCents, stuks, posten: [] });
        if ('wacht' in per || 'wacht' in kost) return { nieuweTaken, voorstellen: this.voorstellen.size };
        this.kost = kost;
        this.rond('PRIJS-03', kost);
        this.rond('PRIJS-04', vergelijkPrijs(kost.cents, this.inv.vorigePrijs));
        this.rond('PRIJS-52', statiegeld(this.inv.statiegeldCents));
        const advies = adviseer({ kostprijs: kost, btwPct: r.btwPct, groep: 'bier' });
        if ('wacht' in advies) return { nieuweTaken, voorstellen: this.voorstellen.size };
        this.advies = advies;
        this.rond('PRIJS-06', advies);
        this.besluiten = [{
            id: `${this.dossier.id}-prijs`, dossierId: this.dossier.id, actie: 'prijs', bestemming: 'prijsboek:blond', versie: 1, gemaaktDoor: { team: 'T03', taakId: 'PRIJS-06' },
            voorstel: `prijs ${advies.prijsCents}`, waarschuwing: advies.waarschuwingen.join('; ') || null, status: 'open', soort: 'vandaag', akkoordVersie: null, reden: null, bewijs: null, uiterlijk: null,
        }];
        this.zet('prijs', 'PRIJS-06', { stand: 'voorstel', tekst: advies.opties.map((o) => `${euro(o.prijsCents)} (marge ${o.margePct}%)`).join(' of '), openPunten: advies.waarschuwingen, inhoud: advies });
        this.werkUit();
        return { nieuweTaken, voorstellen: this.voorstellen.size };
    }

    private zet(soort: Voorstelsoort, taakId: string, v: Omit<Voorstel, 'soort'>) { this.voorstellen.set(this.key(taakId), { soort, ...v }); }

    /** Bier, foto, kassa, schap en site. Loopt opnieuw na een prijsbesluit, op dezelfde sleutels. */
    private werkUit(): void {
        const bronnen: Bierbron[] = BRONNEN.map((b) => ({ id: b.id, variantId: 'blond-fles', soort: b.id === 'etiket' ? 'etiketfoto' : 'fiche', datum: '2026-12-21', vindplaats: `proef/${b.id}` }));
        this.rond('BIER-01', verzamelBronnen('blond-fles', bronnen));
        const { feiten } = keurFeitenkaart(BRONNEN, AI_FEITEN);
        this.rond('BIER-02', feiten);
        const variant = controleerVariant({ inhoudCl: feiten.inhoud_cl.waarde as number | null, verpakking: 'fles', jaargang: null }, { inhoudCl: 33, verpakking: 'fles', jaargang: null });
        this.rond('BIER-03', variant);
        if (variant.stop) return;
        const smaak = keurSmaaktekst(BRONNEN, null, AI_SMAAK), combi = keurCombinaties(GERECHTEN, AI_COMBINATIE);
        this.rond('BIER-04', smaak); this.rond('BIER-05', combi);
        this.rond('BELEEF-51', maakBelevingskaart({ naam: 'Schoonoorder Blond', feiten, bevestigd: true, smaak: smaak.tekst, cijfer: null }));
        this.rond('FOTO-01', zoekFoto(this.inv.foto ? [{ beeldId: this.inv.foto.beeldId, artikelId: 'blond', verpakkingsversie: 1, versie: this.inv.foto.versie, status: this.inv.foto.goedgekeurd ? 'goedgekeurd' : 'concept' }] : [], 'blond', 1));

        // Kassa
        const btw = this.p1.lezing!.regels[0].btwPct, s = statiegeld(this.inv.statiegeldCents), alcoholPct = feiten.alcohol_pct.waarde as number | null;
        const kaart = maakKassakaart({ artikelId: 'blond', versie: 1, bevestigd: true, merk: 'Schoonoorder', naam: 'Blond', groep: 'Bier', zoekwoorden: ['blond'], verpakking: 'fles' }) as Kassakaart;
        const houders = this.inv.barcode ? [{ variantId: 'blond-fles', naam: kaart.naam, codes: [this.inv.barcode] }] : [];
        const code = controleerCode(this.inv.barcode, houders), vw = voorwaarden({ groep: 'Bier', alcoholPct, maxKortingAlcoholPct: 25, voorraadregel: 'volgt de voorraad' });
        this.rond('KASSA-01', kaart); this.rond('KASSA-02', code); this.rond('KASSA-03', verkoopmodus('stuk')); this.rond('KASSA-05', vw);
        const prijs = this.gekozen, vol = { ...kaart, prijsCents: prijs?.prijsCents ?? null, btwPct: btw, statiegeldCents: s.cents };
        const controle = controleerKassaprijs(prijs, btw, s, vol);
        const proefbon = proefscan({ kaart: vol, goedgekeurd: prijs && btw !== null ? { naam: 'Schoonoorder Blond', prijsCents: prijs.prijsCents, btwPct: btw } : null, houders, onbekendeCode: '0000000000000' });
        this.rondNaPrijs('KASSA-04', controle.gelijk, controle);
        this.rondNaPrijs('KASSA-06', controle.gelijk && proefbon.geslaagd, proefbon);
        const kassaOpen = [...new Set([...magNaarCatalogus({ proefbon, prijsversie: prijs, ontvangen: this.p1.schaduwvoorraad.get('blond') ?? 0, statiegeld: s, openPunten: [...kaart.openPunten, ...(code.soort === 'geblokkeerd' ? ['de barcode hoort bij twee varianten'] : [])] })])];
        this.zet('kassa', 'KASSA-01', { stand: kassaOpen.length ? 'wacht' : 'voorstel', tekst: `${kaart.naam} · ${prijs ? `${euro(prijs.prijsCents)}, bon ${controle.bonbedragCents === null ? 'onbekend' : euro(controle.bonbedragCents)}` : 'wacht op de prijs'}`, openPunten: kassaOpen, inhoud: { kaart: vol, voorwaarden: vw, proefbon } });

        // Schap
        const schap = maakSchapkaart({ artikelId: 'blond', naam: kaart.naam, eenheid: `fles ${feiten.inhoud_cl.waarde} cl`, prijs });
        this.schapkaart = 'wacht' in schap ? null : schap;
        this.zet('schapkaart', 'ETIKET-04', 'wacht' in schap ? { stand: 'wacht', tekst: 'nog geen kaartje', openPunten: [schap.wacht], inhoud: null } : { stand: 'voorstel', tekst: `${schap.naam}, ${schap.eenheid}, ${schap.prijsTekst}`, openPunten: schap.meldingen, inhoud: schap });

        this.rondNaPrijs('ETIKET-04', this.schapkaart !== null, schap);

        // Site
        const tekst = keurWebtekst({ naam: 'Schoonoorder Blond', feiten, smaak: smaak.tekst, eetadvies: 'keuze' in combi ? combi.keuze.naam : null }, AI_WEBTEKST), beeld = plaatsBeeld(this.inv.foto);
        this.rond('WEB-01', tekst); this.rond('WEB-02', beeld);
        this.publicatie = controleerPublicatie({ artikelId: 'blond', artikelversie: 1, naam: 'Schoonoorder Blond', prijs, btwPct: btw, beeld, tekst: tekst.tekst, groep: 'Bier', alcohol: 'wacht' in vw ? null : vw.alcohol }, prijs, this.inv.vandaag);
        this.rondNaPrijs('WEB-04', this.publicatie.soort === 'voorstel', this.publicatie);
        this.zet('site', 'WEB-04', this.publicatie.soort === 'voorstel' ? { stand: 'voorstel', tekst: tekst.tekst!, openPunten: [], inhoud: this.publicatie } : { stand: 'wacht', tekst: tekst.tekst ?? 'geen tekst', openPunten: this.publicatie.punten, inhoud: null });
    }

    /** Alles zoals voorgesteld: een prijs met een waarschuwing wordt overgeslagen. */
    allesZoalsVoorgesteld(): number {
        const r = allesZoalsVoorgesteld(stelLijstSamen({ dossierId: this.dossier.id, besluiten: this.besluiten }), this.besluiten);
        return r.akkoord.filter((b) => this.kiesPrijs(this.advies!.prijsCents, b.versie)).length;
    }

    /** De losse tik van Mathijs op één prijs, voor de versie die hij zag. */
    kiesPrijs(prijsCents: number, versie: number): boolean {
        const b = this.besluiten[0];
        if (!b) return false;
        const r = registreer(b, { besluitId: b.id, versie, keuze: 'goedkeuren', door: 'mathijs' });
        if (!r.telt) return false;
        this.besluiten = [r.besluit];
        const wijziging = { prijsCents, kanalen: ['toonbank' as const, 'webshop' as const], vanaf: this.inv.vandaag };
        this.gekozen = { versie: 1, ...wijziging, tot: null, besluitId: b.id };
        this.werkUit();
        const akkoord = (actie: string, bestemming: string): Akkoord => ({ besluitId: b.id, actie, bestemming, versie, door: 'mathijs' });
        const uit = voerUit({ sleutel: this.key('PRIJS-07'), actie: 'prijs', bestemming: 'prijsboek:blond', versie, wijziging }, akkoord('prijs', 'prijsboek:blond'), this.prijsboek, { modi: this.inv.modi, soort: SOORT });
        if (uit.status === 'schaduw') this.zou.push(uit.zou);
        return true;
    }

    marge(): number | null { return this.gekozen && this.kost ? margeVan({ prijsInclCents: this.gekozen.prijsCents, kostprijsCents: this.kost.exact, btwPct: 21, groep: 'bier' })?.pct ?? null : null; }
    /** Schrijfacties buiten het kantoor. In schaduw altijd 0. */
    get buitenKantoor(): number { return this.prijsboek.versies.length + this.catalogus.stand.versie + Object.keys(this.site.stand).length + this.p1.log.buitenKantoor; }
    statussen(): Record<string, Status> { return Object.fromEntries([...RECEPT_NA_TELLING, ...RECEPT_NA_PRIJS].map((r) => [r.taakId, this.p1.reg.taken.get(this.key(r.taakId))?.status ?? 'wacht_op_bron'])); }
    lijst(): Voorstel[] { return [...this.voorstellen.values()]; }
}
