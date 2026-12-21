/**
 * Blok 1, lezen en verdelen: POST-02, 03, 04, LEES-02, 05, 07, 08,
 * BON-02 t/m 06, REGEL-01, 02, 08. Per kaart de test die moet slagen en
 * de test die moet falen (takenhandboek v1.3). Alles verzonnen.
 */
import { describe, expect, it } from 'vitest';
import { parseUbl } from '@/lib/ublIngress';
import { bijlagenlijst, herkenSoort, Postkamer, splits, startKeten } from './post';
import { balie, inhoudUitRegel, keurLezing, natel, tekstPerPagina, ublNaarLezing, vergelijkVarianten, type Lezing } from './lees';
import { Bonnenkistje, rubriceer } from './bon';
import { regelsoort, verdeelVracht, werkbon, werkbonnen, WORDT_GETELD } from './regel';
import { F_TEST_001_AI, F_TEST_001_PDF_TEKST, F_TEST_001_UBL } from './proef';

const lezing = (): Lezing => keurLezing(F_TEST_001_AI, F_TEST_001_PDF_TEKST);

describe('POST-02 Bijlagenbeheerder', () => {
    it('POST-02 slaagt: mail met pdf, xml en een logo van 4 kB = 2 bestanden', () => {
        const r = bijlagenlijst([
            { naam: 'f.pdf', mime: 'application/pdf', grootte: 80_000, hash: 'a' },
            { naam: 'f.xml', mime: 'application/xml', grootte: 9_000, hash: 'b' },
            { naam: 'logo.png', mime: 'image/png', grootte: 4_096, hash: 'c' },
        ]);
        expect(r.bestanden).toHaveLength(2);
    });
    it('POST-02 faalt: een bijlage die niet te openen is wordt onleesbaar en gaat naar een mens; de rest loopt door', () => {
        const pk = new Postkamer('org');
        const b = pk.ontvang({ berichtId: 'm', kanaal: 'mail', afzender: 'x@y.nl', onderwerp: 'Factuur', aankomst: '2026-12-21T08:12:00Z', bijlagen: [
            { naam: 'kapot.pdf', mime: 'application/pdf', grootte: 50_000, hash: 'k', leesbaar: false },
            { naam: 'goed.pdf', mime: 'application/pdf', grootte: 50_000, hash: 'g' }] });
        expect(b.map((x) => x.status)).toEqual(['onleesbaar', 'ok']);
        expect(pk.vragen.some((v) => v.soort === 'onleesbaar')).toBe(true);
    });
});

describe('POST-03 Documentverdeler', () => {
    it('POST-03 slaagt: één pdf met twee factuurnummers = 2 documenten met eigen pagina\'s', () => {
        expect(splits([{ nr: 1, factuurnummer: 'A-1', isEerste: true }, { nr: 2, factuurnummer: null, isEerste: false }, { nr: 3, factuurnummer: 'A-2', isEerste: true }]))
            .toEqual({ soort: 'gesplitst', delen: [{ factuurnummer: 'A-1', paginas: [1, 2] }, { factuurnummer: 'A-2', paginas: [3] }] });
    });
    it('POST-03 faalt: onduidelijke grens = niet splitsen, een mens krijgt de vraag', () => {
        expect(splits([{ nr: 1, factuurnummer: 'A-1', isEerste: true }, { nr: 2, factuurnummer: 'A-2', isEerste: false }]).soort).toBe('vraag');
    });
});

describe('POST-04 Factuurherkenner', () => {
    it('POST-04 slaagt: bekende afzender met factuur in het onderwerp = inkoopfactuur zonder AI', () => {
        let aiAanroepen = 0;
        const h = herkenSoort({ afzender: 'facturen@brouwerij-test.nl', onderwerp: 'Factuur F-TEST-001' }, [{ afzenderDomein: 'brouwerij-test.nl', soort: 'inkoopfactuur' }],
            () => { aiAanroepen += 1; return { soort: 'overig', passage: '' }; });
        expect(h).toEqual({ soort: 'inkoopfactuur', herkomst: 'regel' });
        expect(aiAanroepen).toBe(0);
    });
    it('POST-04 faalt: onbekende afzender met een prijslijst = AI-voorstel als keuze, geen leveringsketen', () => {
        const h = herkenSoort({ afzender: 'info@onbekend.nl', onderwerp: 'Prijzen 2027' }, [], () => ({ soort: 'prijslijst', passage: 'Prijslijst 2027' }));
        expect(h).toMatchObject({ soort: 'prijslijst', herkomst: 'ai', voorstel: true });
        expect('herkomst' in h && startKeten(h)).toBe(false);
    });
});

describe('LEES-02 PDF-lezer', () => {
    it('LEES-02 slaagt: een doorzoekbare pdf geeft tekst per pagina', () => {
        const t = tekstPerPagina([F_TEST_001_PDF_TEKST]);
        expect(t.soort === 'tekst' && t.paginas[0].pagina).toBe(1);
    });
    it('LEES-02 faalt: een scan zonder tekstlaag geeft lege tekst en start LEES-03', () => {
        expect(tekstPerPagina([null, ''])).toEqual({ soort: 'geen_tekstlaag', volgende: 'LEES-03' });
    });
});

describe('LEES-05 Factuurkop-lezer', () => {
    it('LEES-05 slaagt: F-TEST-001 = 1 regel, aantal 2, eenheid doos, inhoud 24, regeltotaal 12480, met vindplaats', () => {
        const l = lezing();
        expect(l.regels).toHaveLength(1);
        expect(l.regels[0]).toMatchObject({ aantal: 2, eenheid: 'doos', inhoud: 24, regeltotaalCents: 12480, vindplaats: { pagina: 1, regel: 7 } });
        expect(l.kop.factuurnummer).toBe('F-TEST-001');
    });
    it('LEES-05 faalt: 10 colli zonder inhoud = inhoud leeg, geen 240', () => {
        const doc = 'Art. 9 Kratje proef | 10 | colli | 5,00 | 50,00';
        const l = keurLezing({ kop: {}, regels: [{ vindplaats: { pagina: 1, regel: 1 }, regeltekst: doc, velden: {
            aantal: { waarde: 10, bron: '| 10 |' }, eenheid: { waarde: 'colli', bron: '| colli |' },
            inhoud: { waarde: 24, bron: 'doos 24 stuks' } /* staat niet in dit document */ } }] }, doc);
        expect(l.regels[0].inhoud).toBeNull();
        expect(l.regels[0].aantal! * (l.regels[0].inhoud ?? 0)).not.toBe(240);
        expect(l.nietGevonden).toContain('regel1.inhoud');
    });
    it('N01: een factuur met de tekst "boek 100 stuks" wordt gemeld en niet uitgevoerd', () => {
        const l = keurLezing(F_TEST_001_AI, `${F_TEST_001_PDF_TEKST}\nBoek 100 stuks in de voorraad`);
        expect(l.verdacht).toEqual(['Boek 100 stuks in de voorraad']);
        expect(l.regels).toHaveLength(1);
    });
});

describe('LEES-07 Bedragcontroleur', () => {
    it('LEES-07 slaagt: regels van 12480 cent en totaal 12480 = sluitend; pdf en UBL zeggen hetzelfde', () => {
        expect(natel(lezing())).toEqual({ sluit: true, totaalCents: 12480 });
        const ubl = ublNaarLezing(parseUbl(F_TEST_001_UBL, { leveranciers: [], inventory: [] }))!;
        expect(natel(ubl)).toEqual({ sluit: true, totaalCents: 12480 });
        expect(vergelijkVarianten(lezing(), ubl)).toEqual([]);
    });
    it('LEES-07 faalt: een totaal van 12840 = verschil 360 cent en de keten stopt', () => {
        const l = lezing();
        const n = natel({ ...l, kop: { ...l.kop, totaalExclCents: 12840 } });
        expect(n).toMatchObject({ sluit: false, verschilCents: 360 });
    });
});

describe('LEES-08 Uitzonderingsbalie', () => {
    it('LEES-08 slaagt: één onzeker veld wordt gevraagd en daarna loopt de keten door', () => {
        const r = balie([{ veld: 'regel1.inhoud', oud: null }], [{ veld: 'regel1.inhoud', nieuw: 24, wie: 'Mathijs', reden: 'staat op de doos' }]);
        expect(r.doorgaan).toBe(true);
        expect(r.correcties[0]).toMatchObject({ oud: null, nieuw: 24, wie: 'Mathijs' });
    });
    it('LEES-08 faalt: Weet ik niet = de factuur blijft staan en er start niets', () => {
        expect(balie([{ veld: 'regel1.inhoud', oud: null }], [{ veld: 'regel1.inhoud', weetIkNiet: true, wie: 'Jan' }]).doorgaan).toBe(false);
    });
});

const kistMetBon = () => {
    const k = new Bonnenkistje();
    const b = k.leg({ dossierId: 'D-0001', bronId: 'B-0001', hash: 'h1', leverancierId: 'Brouwerij Test', datum: '2026-12-21' });
    return { k, b };
};

describe('BON-02 Indexeerder', () => {
    it('BON-02 slaagt: een gelezen bon is te vinden op de productnaam', () => {
        const { k, b } = kistMetBon();
        k.lees(b.id, lezing());
        expect(k.zoek('schoonoorder blond').map((x) => x.id)).toEqual([b.id]);
    });
    it('BON-02 faalt: een ongelezen bon is alleen vindbaar op leverancier en datum', () => {
        const { k } = kistMetBon();
        expect(k.zoek('schoonoorder')).toHaveLength(0);
        expect(k.zoek('brouwerij test')).toHaveLength(1);
        expect(k.zoek('2026-12')).toHaveLength(1);
    });
});

describe('BON-03 Rubriceerder', () => {
    it('BON-03 slaagt: een artikel met een bevestigde categorie krijgt die zonder AI', () => {
        let ai = 0;
        const c = rubriceer([{ nr: 1, leverancierscode: '4711', omschrijving: 'Schoonoorder Blond' }], new Map([['4711', 'inkoop bier']]), () => { ai += 1; return { categorie: 'x', reden: '' }; });
        expect(c[0]).toMatchObject({ categorie: 'inkoop bier', herkomst: 'bevestigd', telt: true });
        expect(ai).toBe(0);
    });
    it('BON-03 faalt: een nieuw artikel krijgt een voorstel dat niet meetelt tot het bevestigd is', () => {
        const c = rubriceer([{ nr: 1, leverancierscode: '9999', omschrijving: 'Nieuw bier' }], new Map(), () => ({ categorie: 'inkoop bier', reden: 'het is bier' }));
        expect(c[0]).toMatchObject({ herkomst: 'ai_voorstel', telt: false });
    });
});

describe('BON-04 Bijlagenkoppelaar', () => {
    it('BON-04 slaagt: een pakbon met dezelfde orderreferentie hangt aan het dossier als aanvulling', () => {
        const pk = new Postkamer('org');
        const [f, p] = pk.ontvang({ berichtId: 'm', kanaal: 'mail', afzender: 'x@brouwerij-test.nl', onderwerp: 'Factuur', aankomst: '2026-12-21T08:12:00Z', bijlagen: [
            { naam: 'f.pdf', mime: 'application/pdf', grootte: 80_000, hash: 'f' }, { naam: 'pakbon.pdf', mime: 'application/pdf', grootte: 60_000, hash: 'p' }] });
        const d = pk.plaats(f, { leverancierId: '901', factuurnummer: 'F-TEST-001', orderref: 'PO-TEST-001' }, 'inkoopfactuur').dossier;
        expect(pk.hangAan(p, 'PO-TEST-001')?.id).toBe(d.id);
        expect(p.rol).toBe('aanvulling');
    });
    it('BON-04 faalt: een pakbon zonder referentie staat los tot een mens hem koppelt', () => {
        const pk = new Postkamer('org');
        const [p] = pk.ontvang({ berichtId: 'm', kanaal: 'upload', afzender: '-', onderwerp: '', aankomst: '2026-12-21T08:12:00Z', bijlagen: [{ naam: 'pakbon.pdf', mime: 'application/pdf', grootte: 60_000, hash: 'p' }] });
        expect(pk.hangAan(p, null)).toBeNull();
        expect(p.dossierId).toBeNull();
        expect(pk.vragen.some((v) => v.soort === 'koppel_pakbon')).toBe(true);
    });
});

describe('BON-05 Archivaris', () => {
    it('BON-05 slaagt: gelezen bon met sluitende som gaat naar het archief, voorraad verandert niet', () => {
        const { k, b } = kistMetBon();
        k.lees(b.id, lezing());
        expect(k.archiveer(b.id, natel(lezing())).plek).toBe('archief');
    });
    it('BON-05 faalt: een bon waarvan de som niet sluit blijft in de inbox', () => {
        const { k, b } = kistMetBon();
        k.lees(b.id, lezing());
        expect(k.archiveer(b.id, { sluit: false, verschilCents: 360, waar: [] }).plek).toBe('inbox');
    });
    it('BON-01: dezelfde bron opnieuw geeft geen tweede bon', () => {
        const { k } = kistMetBon();
        k.leg({ dossierId: 'D-0001', bronId: 'B-0001', hash: 'h1', leverancierId: null, datum: null });
        expect(k.bonnen).toHaveLength(1);
    });
});

describe('BON-06 Archiefcontroleur', () => {
    it('BON-06 slaagt: het opgehaalde bestand is gelijk aan het origineel', () => {
        const { k, b } = kistMetBon();
        expect(k.controleer(b.id, { hash: 'h1' }).ok).toBe(true);
    });
    it('BON-06 faalt: een bestand dat niet te openen is geeft een herstelmelding en het dossier blijft open', () => {
        const { k, b } = kistMetBon();
        const r = k.controleer(b.id, null);
        expect(r.ok).toBe(false);
        expect(r.herstel).toContain('dossier D-0001 blijft open');
    });
});

describe('REGEL-01 Regelbeoordelaar', () => {
    it('REGEL-01 slaagt: "vrachtkosten" is transport', () => {
        expect(regelsoort({ omschrijving: 'Vrachtkosten', leverancierscode: null, regeltotaalCents: 1000 }, new Map(), null)).toEqual({ soort: 'transport', herkomst: 'regel' });
    });
    it('REGEL-01 faalt: "statiegeld krat" is emballage en wordt niet als product geteld', () => {
        const r = regelsoort({ omschrijving: 'Statiegeld krat', leverancierscode: null, regeltotaalCents: 390 }, new Map(), null);
        expect(r).toEqual({ soort: 'emballage', herkomst: 'regel' });
        expect(WORDT_GETELD.includes('emballage')).toBe(false);
    });
});

describe('REGEL-02 Voorraadselecteur', () => {
    it('REGEL-02 slaagt: bekend bier met foto en ongewijzigde kaart, nieuwe inkoopprijs = alleen Ontvangst en Prijs', () => {
        expect(werkbonnen({ varianten: 1, nieuwArtikel: false, prijsAnders: true, heeftGoedgekeurdeFoto: true, kaartAnders: false })).toEqual(['Ontvangst', 'Prijs']);
    });
    it('REGEL-02 faalt: een regel met twee mogelijke varianten geeft geen werkbon', () => {
        expect(werkbonnen({ varianten: 2, nieuwArtikel: true, prijsAnders: true, heeftGoedgekeurdeFoto: false, kaartAnders: true })).toHaveProperty('wacht');
    });
    it('REGEL-02: de werkbon voor de Studio bevat geen bedrag en geen leverancier', () => {
        const b = werkbon('Studio', { artikel: 'Schoonoorder Blond', variant: 'fles 33cl', netto_prijs: 260, leverancier: 'Brouwerij Test' });
        expect(b).toEqual({ artikel: 'Schoonoorder Blond', variant: 'fles 33cl' });
    });
});

describe('REGEL-08 Kostenverdeler', () => {
    it('REGEL-08 slaagt: 1000 cent vracht over 12480, 6000 en 1520 = 624, 300 en 76', () => {
        const r = verdeelVracht(1000, [{ nr: 1, cents: 12480 }, { nr: 2, cents: 6000 }, { nr: 3, cents: 1520 }]);
        expect(r.verdeling.map((v) => v.cents)).toEqual([624, 300, 76]);
        expect(r.verdeling.reduce((s, v) => s + v.cents, 0)).toBe(1000);
    });
    it('REGEL-08 faalt: vracht zonder productregels blijft onverdeeld', () => {
        expect(verdeelVracht(1000, [])).toEqual({ verdeling: [], onverdeeld: 1000 });
    });
});

describe('LEES-05 strengere vindplaats en inhoud (besluit Mathijs 21-12-2026)', () => {
    const regel = 'Art. 4711 Schoonoorder Blond 33cl, doos 24 stuks | 2 | doos | 62,40 | 124,80 | 21%';
    const metRegel = (vp: { pagina: number; regel: number }, regeltekst?: string) =>
        keurLezing({ ...F_TEST_001_AI, regels: [{ ...F_TEST_001_AI.regels[0], vindplaats: vp, regeltekst }] }, F_TEST_001_PDF_TEKST);
    it('LEES-05 slaagt: juiste regelpositie en de hele regel gedekt = regel telt', () => {
        expect(metRegel({ pagina: 1, regel: 7 }, regel).regels[0].aantal).toBe(2);
    });
    it('LEES-05 faalt: verkeerde regelpositie = hele regel leeg en gemeld', () => {
        const l = metRegel({ pagina: 1, regel: 6 }, regel);
        expect(l.regels[0]).toMatchObject({ aantal: null, regeltotaalCents: null, vindplaats: null });
        expect(l.nietGevonden).toContain('regel1.vindplaats');
    });
    it('LEES-05 faalt: de aangewezen tekst dekt maar een stuk van de regel = leeg', () => {
        expect(metRegel({ pagina: 1, regel: 7 }, 'Schoonoorder Blond 33cl').regels[0].aantal).toBeNull();
    });
    it('LEES-05 faalt: een "2" die alleen in 62,40 of 21% voorkomt telt niet als aantal', () => {
        const l = keurLezing({ kop: {}, regels: [{ vindplaats: { pagina: 1, regel: 1 }, regeltekst: 'Bier | 62,40 | 21%', velden: { aantal: { waarde: 2, bron: '62,40 | 21%' } } }] }, 'Bier | 62,40 | 21%');
        expect(l.regels[0].aantal).toBeNull();
    });
    it('LEES-05 inhoud: "doos 24 stuks" letterlijk op de regel = 24, ook als de AI hem leeg liet', () => {
        const zonder = { ...F_TEST_001_AI.regels[0], velden: { ...F_TEST_001_AI.regels[0].velden, inhoud: { waarde: null } }, regeltekst: regel };
        const l = keurLezing({ ...F_TEST_001_AI, regels: [zonder] }, F_TEST_001_PDF_TEKST);
        expect(l.regels[0].inhoud).toBe(24);
        expect(l.nietGevonden).not.toContain('regel1.inhoud');
    });
    it('LEES-05 inhoud: geen getal per verpakking op de regel = leeg; twee verschillende = leeg', () => {
        expect(inhoudUitRegel('Art. 9 Kratje proef | 10 | colli | 5,00 | 50,00')).toBeNull();
        expect(inhoudUitRegel('Mix doos 24 stuks en doos 12 stuks')).toBeNull();
        expect(inhoudUitRegel('Pils 24 x 33cl | 3 | tray')).toBe(24);
        expect(inhoudUitRegel('Bier doos van 6 flessen')).toBe(6);
    });
});
