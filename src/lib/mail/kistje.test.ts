import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { nepSupabase } from '@/lib/kantoor/nepSupabase.test-helper';
import type { Uitlezing } from '@/lib/souschef/bon';
import { draaiKistje, type Bestand, type KistjeHulp, type KistjeStand } from './kistje';

const NU = new Date('2026-12-28T05:10:00Z');
const u = (over: Partial<Uitlezing['bon_preview']> = {}, hash = 'h:factuur'): Uitlezing => ({
    bon_preview: { leverancier_naam: 'Testslager', leverancier_id: 4, datum: '2026-12-20', totaal_bedrag: 109, netto_bedrag: 100, btw_laag_bedrag: 9, btw_hoog_bedrag: 0, ...over },
    items_with_suggestions: [], image_hash: hash, mime_type: 'application/pdf', source_type: 'pdf',
});
const mail = (over: Record<string, unknown> = {}) => ({
    id: 'm1', gmail_id: 'g1', user_id: 'u1', organization_id: 'o1', onderwerp: 'Factuur 1', van_naam: 'Testslager', van_email: 'a@test.test', map: 'facturen', status: 'open',
    heeft_bijlage: true, van_mij: false, leverancier_id: null, ontvangen_at: '2026-12-20T08:00:00Z', factuur_gelezen_at: null, factuur_uitlezing: null, factuur_bedrag_cents: null, ...over,
});
const pdf = (tekst: string, naam = 'factuur.pdf'): Bestand => ({ naam, soort: 'application/pdf', bytes: Buffer.from(tekst) });

function opzet(mails: Record<string, unknown>[], bestanden: Record<string, Bestand[]>, o: { bedrijfsnaam?: string; bonnen?: Record<string, unknown>[]; lees?: KistjeHulp['lees']; magLezen?: string | null } = {}) {
    const { client, db } = nepSupabase({ mail_berichten: mails, bonnen: o.bonnen ?? [], settings: [{ organization_id: 'o2', bedrijfsnaam: 'Testslager' }, { organization_id: 'o1', bedrijfsnaam: o.bedrijfsnaam ?? 'Testkeuken & Zoon' }] });
    const hulp = {
        bestanden: vi.fn(async (id: string) => bestanden[id] ?? []),
        tekst: vi.fn(async (b: Buffer) => b.toString()),
        hash: (b: Buffer) => `h:${b.toString().split('\n')[0]}`,
        lees: vi.fn(o.lees ?? (async () => ({ soort: 'lees' as const, extract: u() }))),
        bewaar: vi.fn(async (x: Uitlezing) => {
            const id = 100 + db.bonnen.length;
            db.bonnen.push({ id, organization_id: 'o1', image_hash: x.image_hash, datum: x.bon_preview.datum, totaal_bedrag: x.bon_preview.totaal_bedrag });
            return { soort: 'klaar' as const, kaart: { soort: 'bon' as const, bonId: id, winkel: null, datum: null, totaal: null, staat: 'bewaard' as const, nakijken: [] } };
        }),
        magLezen: vi.fn(async () => o.magLezen ?? null),
    } satisfies KistjeHulp;
    const draai = (extra = {}) => draaiKistje(client, hulp, { userId: 'u1', orgId: 'o1', nu: NU, ...extra });
    const stand = (i = 0) => (db.mail_berichten[i].factuur_uitlezing as { kistje?: KistjeStand } | null)?.kistje;
    return { db, hulp, draai, stand };
}

describe('draaiKistje', () => {
    it('leest een nieuwe factuur, zet hem klaar en laat de mail open; de tweede ronde doet niets meer', async () => {
        const t = opzet([mail()], { g1: [pdf('factuur')] });
        expect(await t.draai()).toMatchObject({ inKistje: 1, gelezen: 1, fout: 0 });
        expect(t.stand()).toMatchObject({ uitslag: 'in_kistje', bonIds: [100] });
        expect(t.db.mail_berichten[0]).toMatchObject({ status: 'open', factuur_bedrag_cents: 10900, factuur_datum: '2026-12-20' });
        expect(await t.draai()).toMatchObject({ bekeken: 0 });
        expect(t.db.bonnen).toHaveLength(1);
    });
    it('al gelezen in het mailscherm: gebruikt die lezing, zonder nieuwe kosten', async () => {
        const t = opzet([mail({ factuur_uitlezing: u(), factuur_gelezen_at: '2026-12-20T09:00:00Z' })], { g1: [pdf('factuur')] });
        expect(await t.draai()).toMatchObject({ inKistje: 1, gelezen: 0 });
        expect(t.hulp.lees).not.toHaveBeenCalled();
    });
    it('hetzelfde bestand staat er al: geen tweede bon en geen kosten', async () => {
        const t = opzet([mail()], { g1: [pdf('factuur')] }, { bonnen: [{ id: 7, organization_id: 'o1', image_hash: 'h:factuur' }] });
        expect(await t.draai()).toMatchObject({ inKistje: 1, gelezen: 0 });
        expect(t.stand()?.bonIds).toEqual([7]);
        expect(t.db.bonnen).toHaveLength(1);
    });
    it('zelfde dag en zelfde bedrag, ander bestand: niet dubbel erin, wel zeggen waarom', async () => {
        const t = opzet([mail()], { g1: [pdf('factuur')] }, { bonnen: [{ id: 7, organization_id: 'o1', image_hash: 'foto', datum: '2026-12-20', totaal_bedrag: 109 }] });
        expect(await t.draai()).toMatchObject({ niet: 1, inKistje: 0 });
        expect(t.stand()?.reden).toMatch(/staat al een bon/);
        expect(t.hulp.bewaar).not.toHaveBeenCalled();
    });
    it('een bon van een andere organisatie telt niet als dubbel', async () => {
        const t = opzet([mail()], { g1: [pdf('factuur')] }, { bonnen: [{ id: 7, organization_id: 'o2', image_hash: 'h:factuur', datum: '2026-12-20', totaal_bedrag: 109 }] });
        expect(await t.draai()).toMatchObject({ inKistje: 1 });
    });
    it('herinnering en bestelling worden niet gelezen en komen er niet in', async () => {
        const t = opzet([mail(), mail({ id: 'm2', gmail_id: 'g2' })], { g1: [pdf('HERINNERING\nfactuur 1')], g2: [pdf('Orderbevestiging\nfactuur')] });
        expect(await t.draai()).toMatchObject({ niet: 2, gelezen: 0 });
        expect(t.stand(0)?.reden).toMatch(/herinnering/);
        expect(t.stand(1)?.reden).toMatch(/bestelling/);
        expect(t.db.mail_berichten[0].factuur_gelezen_at).toBeNull();
    });
    it('geen bedrag of geen datum gelezen: niet bewaren, nooit gokken', async () => {
        for (const p of [{ totaal_bedrag: 0 }, { datum: null }]) {
            const t = opzet([mail()], { g1: [pdf('factuur')] }, { lees: async () => ({ soort: 'lees', extract: u(p) }) });
            expect(await t.draai()).toMatchObject({ niet: 1 });
            expect(t.db.bonnen).toHaveLength(0);
        }
    });
    it('een storing krijgt één nieuwe kans en stopt daarna', async () => {
        const t = opzet([mail()], { g1: [pdf('factuur')] }, { lees: async () => ({ soort: 'fout', fout: 'even weg' }) });
        expect(await t.draai()).toMatchObject({ fout: 1 });
        expect(await t.draai()).toMatchObject({ fout: 1 });
        expect(await t.draai()).toMatchObject({ bekeken: 0 });
        expect(t.hulp.lees).toHaveBeenCalledTimes(2);
    });
    it('gelezen en het is geen factuur: zelf nakijken, geen storing en niet nog eens betaald', async () => {
        const t = opzet([mail()], { g1: [pdf('factuur')] }, { lees: async () => ({ soort: 'fout', fout: 'Dit is een reclameplaatje.', geenBon: true }) });
        expect(await t.draai()).toMatchObject({ niet: 1, fout: 0, fouten: [] });
        expect(t.stand()).toMatchObject({ uitslag: 'niet', reden: 'Dit is een reclameplaatje.' });
        expect(await t.draai()).toMatchObject({ bekeken: 0 });
        expect(t.hulp.lees).toHaveBeenCalledTimes(1);
    });
    it('een factuur met een reclameplaatje ernaast: de factuur staat erin, het plaatje houdt niets tegen', async () => {
        let n = 0;
        const t = opzet([mail()], { g1: [pdf('factuur a'), pdf('factuur b')] }, { lees: async () => (n++ ? { soort: 'fout', fout: 'Dit is een reclameplaatje.', geenBon: true } : { soort: 'lees', extract: u() }) });
        expect(await t.draai()).toMatchObject({ inKistje: 1, fout: 0 });
        expect(t.stand()).toMatchObject({ uitslag: 'in_kistje', bonIds: [100], reden: 'Dit is een reclameplaatje.' });
    });
    it('bij een storing staat erbij welke mail en waarom', async () => {
        const t = opzet([mail()], { g1: [pdf('factuur')] }, { lees: async () => ({ soort: 'fout', fout: 'even weg' }) });
        expect(await t.draai()).toMatchObject({ fout: 1, fouten: ['mail m1: even weg'] });
    });
    it('boven het maximum of zonder budget: wachten, niets vastleggen, en wat al gelezen is gaat wel door', async () => {
        const drie = [mail(), mail({ id: 'm2', gmail_id: 'g2', ontvangen_at: '2026-12-21T08:00:00Z', factuur_uitlezing: u({ totaal_bedrag: 50 }, 'h:tweede') })];
        const t = opzet(drie, { g1: [pdf('factuur')], g2: [pdf('tweede\nfactuur')] }, { magLezen: 'budget op' });
        expect(await t.draai()).toMatchObject({ wacht: 1, inKistje: 1, gelezen: 0, gestopt: 'budget op' });
        expect(t.stand(0)).toBeUndefined();
        const m = opzet([mail()], { g1: [pdf('factuur')] });
        expect(await m.draai({ maxLezingen: 0 })).toMatchObject({ wacht: 1, gelezen: 0 });
    });
    it('twee facturen in één mail worden twee bonnen', async () => {
        let n = 0;
        const t = opzet([mail()], { g1: [pdf('factuur a'), pdf('factuur b')] }, { lees: async () => ({ soort: 'lees', extract: u({ totaal_bedrag: 10 + n }, `x${n++}`) }) });
        await t.draai();
        expect(t.stand()?.bonIds).toEqual([100, 101]);
        expect(t.db.mail_berichten[0].factuur_bedrag_cents).toBe(1000);
    });
    it('slaat testwerk, eigen mail en onbekende afzenders buiten het mapje facturen over', async () => {
        const t = opzet([mail({ onderwerp: 'TEST kantoor factuur (niet echt)' }), mail({ id: 'm2', van_mij: true }), mail({ id: 'm3', map: 'vragen', onderwerp: 'Vraag over jullie factuur' })], { g1: [pdf('factuur')] });
        expect(await t.draai()).toMatchObject({ bekeken: 0 });
    });

    /* ── Terugkijken tot het begin van het kwartaal ── */
    const oud = (over: Record<string, unknown> = {}) => mail({ status: 'afgehandeld', afgehandeld_hoe: 'voor_start', afgehandeld_at: '2026-12-28T04:31:00Z', ontvangen_at: '2026-10-05T08:00:00Z', created_at: '2026-12-28T04:31:00Z', ...over });

    it('een factuur van begin oktober doet eind december nog mee, en in januari ook; van september niet', async () => {
        const t = opzet([oud(), oud({ id: 'm2', gmail_id: 'g2', ontvangen_at: '2026-09-29T08:00:00Z' })], { g1: [pdf('factuur')], g2: [pdf('factuur b')] });
        expect(await t.draai()).toMatchObject({ bekeken: 1, inKistje: 1 });
        const jan = opzet([oud()], { g1: [pdf('factuur')] });
        expect(await jan.draai({ nu: new Date('2027-01-31T05:10:00Z') })).toMatchObject({ inKistje: 1 });
    });
    it('gaat het goed, dan blijft oude mail afgehandeld: hij komt niet in de lijst met wachtende mail', async () => {
        const t = opzet([oud()], { g1: [pdf('factuur')] });
        await t.draai();
        expect(t.db.mail_berichten[0]).toMatchObject({ status: 'afgehandeld', afgehandeld_hoe: 'voor_start' });
    });
    it('nieuwe facturen gaan voor: de oude vullen op wat er die ochtend nog aan lezingen over is', async () => {
        const t = opzet([oud(), mail({ id: 'm2', gmail_id: 'g2', created_at: '2026-12-20T08:01:00Z' })], { g1: [pdf('factuur oud')], g2: [pdf('factuur b')] });
        expect(await t.draai({ maxLezingen: 1 })).toMatchObject({ inKistje: 1, wacht: 1 });
        expect(t.stand(0)).toBeUndefined();
        expect(t.stand(1)).toMatchObject({ uitslag: 'in_kistje' });
    });
    it('lukt een oude factuur niet, dan verdwijnt hij niet stil: de mail gaat open staan met de reden erbij', async () => {
        const gevallen: [string, Bestand[], KistjeHulp['lees']?][] = [
            ['bedrag', [pdf('factuur')], async () => ({ soort: 'lees', extract: u({ totaal_bedrag: 0 }) })],
            ['datum', [pdf('factuur')], async () => ({ soort: 'lees', extract: u({ datum: null }) })],
            ['credit', [pdf('Creditfactuur 3\nfactuurnummer 1')]],
            ['niet zien of', [pdf('', 'scan.pdf')]],
            ['niet zien of', [pdf('Beste klant\nTotaal te betalen 12,50', 'stuk.pdf')]],
            ['te groot', [{ naam: 'factuur.pdf', soort: 'application/pdf', bytes: null }]],
        ];
        for (const [reden, bestanden, lees] of gevallen) {
            const t = opzet([oud({ onderwerp: 'Stuk' })], { g1: bestanden }, { lees });
            expect(await t.draai()).toMatchObject({ niet: 1 });
            expect(t.stand()?.reden).toMatch(reden);
            expect(t.db.mail_berichten[0]).toMatchObject({ status: 'open', afgehandeld_at: null, afgehandeld_hoe: null });
        }
    });
    it('een storing bij een oude factuur: pas na de laatste poging gaat de mail open', async () => {
        const t = opzet([oud()], { g1: [pdf('factuur')] }, { lees: async () => ({ soort: 'fout', fout: 'even weg' }) });
        await t.draai();
        expect(t.db.mail_berichten[0].status).toBe('afgehandeld');
        await t.draai();
        expect(t.db.mail_berichten[0].status).toBe('open');
    });
    it('een oude herinnering, bestelling of factuur die er al in staat vraagt niets van hem en blijft dicht', async () => {
        const t = opzet([oud(), oud({ id: 'm2', gmail_id: 'g2' }), oud({ id: 'm3', gmail_id: 'g3' })], { g1: [pdf('HERINNERING\nfactuur 1\nTotaal te betalen 5,00')], g2: [pdf('Orderbevestiging\nfactuur\nTotaal 5,00')], g3: [pdf('factuur')] },
            { bonnen: [{ id: 7, organization_id: 'o1', image_hash: 'foto', datum: '2026-12-20', totaal_bedrag: 109 }] });
        expect(await t.draai()).toMatchObject({ niet: 3 });
        expect(t.db.mail_berichten.map((m) => m.status)).toEqual(['afgehandeld', 'afgehandeld', 'afgehandeld']);
    });
    it('gewone mail die hij zelf al afhandelde gaat niet weer open', async () => {
        const t = opzet([mail({ status: 'afgehandeld', afgehandeld_hoe: 'klaar', created_at: '2026-12-20T08:01:00Z' })], { g1: [pdf('factuur')] }, { lees: async () => ({ soort: 'lees', extract: u({ totaal_bedrag: 0 }) }) });
        await t.draai();
        expect(t.db.mail_berichten[0]).toMatchObject({ status: 'afgehandeld', afgehandeld_hoe: 'klaar' });
    });

    /* ── Dubbel tegenhouden ── */
    it('zelfde bedrag met een datum vlakbij: misschien een proforma of bestelling van dezelfde aankoop, dus niet vanzelf erin', async () => {
        const t = opzet([oud()], { g1: [pdf('factuur')] }, { bonnen: [{ id: 7, organization_id: 'o1', image_hash: 'foto', datum: '2026-12-08', totaal_bedrag: 109 }] });
        expect(await t.draai()).toMatchObject({ niet: 1, inKistje: 0 });
        expect(t.stand()?.reden).toMatch(/109.*8 december/);
        expect(t.hulp.bewaar).not.toHaveBeenCalled();
        expect(t.db.mail_berichten[0].status).toBe('open');
    });
    it('staat er een bon met dat bedrag zonder datum, dan weten we het ook niet zeker', async () => {
        const t = opzet([mail()], { g1: [pdf('factuur')] }, { bonnen: [{ id: 7, organization_id: 'o1', image_hash: 'foto', datum: null, totaal_bedrag: 109 }] });
        expect(await t.draai()).toMatchObject({ niet: 1 });
        expect(t.stand()?.reden).toMatch(/zonder datum/);
    });
    it('misschien dubbel is een vraag die alleen hij kan beantwoorden: ook een mail die hij al afhandelde gaat daarvoor open', async () => {
        const t = opzet([mail({ status: 'afgehandeld', afgehandeld_hoe: 'klaar' })], { g1: [pdf('factuur')] }, { bonnen: [{ id: 7, organization_id: 'o1', image_hash: 'foto', datum: '2026-12-18', totaal_bedrag: 109 }] });
        await t.draai();
        expect(t.db.mail_berichten[0]).toMatchObject({ status: 'open', afgehandeld_hoe: null });
    });
    it('een oude folder van een leverancier is te lezen en heeft niets van een factuur: die blijft dicht', async () => {
        const t = opzet([oud({ onderwerp: 'Folder week 42' })], { g1: [pdf('Aanbiedingen van deze week', 'folder.pdf')] });
        expect(await t.draai()).toMatchObject({ niet: 1 });
        expect(t.db.mail_berichten[0].status).toBe('afgehandeld');
    });
    it('oude mail met een factuur en een los papier erbij: de factuur staat erin, dus hij blijft dicht; een creditfactuur erbij niet', async () => {
        const los = opzet([oud({ onderwerp: 'Stuk' })], { g1: [pdf('factuur a'), pdf('', 'info.pdf')] });
        expect(await los.draai()).toMatchObject({ inKistje: 1 });
        expect(los.db.mail_berichten[0].status).toBe('afgehandeld');
        const credit = opzet([oud()], { g1: [pdf('factuur a'), pdf('Creditfactuur 3\nfactuurnummer 1')] });
        expect(await credit.draai()).toMatchObject({ inKistje: 1 });
        expect(credit.db.mail_berichten[0].status).toBe('open');
    });
    it('zelfde bedrag, maar meer dan veertien dagen ertussen, is een andere aankoop of een abonnement', async () => {
        const t = opzet([mail()], { g1: [pdf('factuur')] }, { bonnen: [{ id: 7, organization_id: 'o1', image_hash: 'foto', datum: '2026-12-05', totaal_bedrag: 109 }] });
        expect(await t.draai()).toMatchObject({ inKistje: 1 });
    });
    it('twee facturen met hetzelfde bedrag in één mail zijn twee aankopen', async () => {
        let n = 0;
        const t = opzet([mail()], { g1: [pdf('factuur a'), pdf('factuur b')] }, { lees: async () => ({ soort: 'lees', extract: u({ datum: `2026-12-1${n}` }, `x${n++}`) }) });
        await t.draai();
        expect(t.stand()?.bonIds).toEqual([100, 101]);
    });
    it('zelfde dag en bedrag maar een andere leverancier: dat kunnen twee aankopen zijn, dus dat vraagt hij', async () => {
        const bon = (leverancier_id: number | null) => ({ bonnen: [{ id: 7, organization_id: 'o1', image_hash: 'foto', datum: '2026-12-20', totaal_bedrag: 109, leverancier_id }] });
        const anders = opzet([oud()], { g1: [pdf('factuur')] }, bon(9));
        await anders.draai();
        expect(anders.stand()?.reden).toMatch(/andere leverancier/);
        expect(anders.db.mail_berichten[0].status).toBe('open');
        for (const id of [4, null]) {
            const zelfde = opzet([oud()], { g1: [pdf('factuur')] }, bon(id));
            await zelfde.draai();
            expect(zelfde.db.mail_berichten[0].status).toBe('afgehandeld');
        }
    });
    it('wacht er een bestand op zijn keuze, dan onthoudt hij dat, ook als de andere factuur er al in staat', async () => {
        let n = 0;
        const t = opzet([mail()], { g1: [pdf('factuur a'), pdf('factuur b')] }, { lees: async () => ({ soort: 'lees', extract: u({ totaal_bedrag: n ? 109 : 55 }, `x${n++}`) }), bonnen: [{ id: 7, organization_id: 'o1', image_hash: 'foto', datum: '2026-12-18', totaal_bedrag: 109 }] });
        await t.draai();
        expect(t.stand()).toMatchObject({ uitslag: 'in_kistje', keuze: true });
        const klaar = opzet([mail()], { g1: [pdf('factuur')] });
        await klaar.draai();
        expect(klaar.stand()).not.toHaveProperty('keuze');
    });
    it('een creditfactuur krijgt een merkje en het mailscherm hoeft hem niet betaald te lezen', async () => {
        const t = opzet([mail()], { g1: [pdf('Testslager BV CREDITNOTA 3\nfactuurnummer 1')] });
        expect(await t.draai()).toMatchObject({ niet: 1, gelezen: 0 });
        expect(t.stand()).toMatchObject({ credit: true });
        expect(t.db.mail_berichten[0]).toMatchObject({ factuur_gelezen_at: NU.toISOString(), factuur_bedrag_cents: null });
    });
    it('staat zijn eigen bedrijfsnaam als afzender op de factuur, dan is het zijn verkoopfactuur of verkeerd gelezen: niet als uitgave', async () => {
        for (const naam of ['Testkeuken & Zoon', 'TESTKEUKEN EN ZOON', 'testkeuken & zoon B.V.', 'Testkeuken and Zoon', 'Testkeuken & Zoon Catering', 'Testkeuken']) {
            const t = opzet([oud()], { g1: [pdf('factuur')] }, { lees: async () => ({ soort: 'lees', extract: u({ leverancier_naam: naam }) }) });
            expect(await t.draai()).toMatchObject({ niet: 1, inKistje: 0 });
            expect(t.stand()?.reden).toMatch(/eigen bedrijf/);
            expect(t.db.mail_berichten[0].status).toBe('open');
        }
        for (const [bedrijfsnaam, leverancier_naam] of [['', 'Testslager'], ['Testkeuken & Zoon', 'Zoon'], ['Testkeuken & Zoon', '']]) {
            const t = opzet([mail()], { g1: [pdf('factuur')] }, { bedrijfsnaam, lees: async () => ({ soort: 'lees', extract: u({ leverancier_naam }) }) });
            expect(await t.draai()).toMatchObject({ inKistje: 1 });
        }
    });

    /* ── Teruggehaalde mail die niet als factuur herkend werd ── */
    const overig = (over: Record<string, unknown> = {}) => oud({ map: 'overig', map_reden: 'In Overig', onderwerp: 'Uw bestelling 4411', prio: 9, ...over });
    it('is de pdf zelf wel een factuur, dan gaat hij alsnog mee en krijgt hij het goede mapje', async () => {
        const t = opzet([overig()], { g1: [pdf('Testslager\nFactuurnummer 12', '4411.pdf')] });
        expect(await t.draai()).toMatchObject({ inKistje: 1 });
        expect(t.db.mail_berichten[0]).toMatchObject({ map: 'facturen', prio: 2, status: 'afgehandeld' });
    });
    it('lukt zo\'n factuur niet, dan staat hij open bij de facturen', async () => {
        const t = opzet([overig()], { g1: [pdf('Creditfactuur 12', '4411.pdf')] });
        await t.draai();
        expect(t.db.mail_berichten[0]).toMatchObject({ map: 'facturen', status: 'open' });
    });
    it('een contract, scan of folder kost niets, blijft in Overig en komt niet terug op de lijst', async () => {
        const t = opzet([overig(), overig({ id: 'm2', gmail_id: 'g2' })], { g1: [pdf('Huurovereenkomst\nBetaling na ontvangst van de factuur door huurder', 'contract.pdf')], g2: [pdf('', 'scan.pdf')] });
        expect(await t.draai()).toMatchObject({ niet: 2, gelezen: 0 });
        expect(t.db.mail_berichten.map((m) => [m.map, m.status])).toEqual([['overig', 'afgehandeld'], ['overig', 'afgehandeld']]);
        expect(await t.draai()).toMatchObject({ bekeken: 0 });
    });
    it('gewone mail in Overig blijft met rust', async () => {
        const t = opzet([
            mail({ map: 'overig', onderwerp: 'Uw bestelling', created_at: '2026-12-20T08:01:00Z' }),
            overig({ id: 'm2', ontvangen_at: '2026-11-25T08:00:00Z', created_at: '2026-12-08T12:00:00Z' }), // sorteerde de AI zelf
            overig({ id: 'm3', afgehandeld_hoe: 'klaar' }), // handelde hij zelf af
        ], { g1: [pdf('factuur')] });
        expect(await t.draai()).toMatchObject({ bekeken: 0 });
    });

    /* ── Grenzen ── */
    it('oude mail die hij via zoeken vond ging ook vanzelf dicht: lukt die factuur niet, dan gaat hij ook open', async () => {
        const t = opzet([mail({ status: 'afgehandeld', afgehandeld_hoe: 'voor_start', ontvangen_at: '2026-11-20T09:00:00Z', created_at: '2026-12-15T09:00:00Z' })], { g1: [pdf('factuur')] }, { lees: async () => ({ soort: 'lees', extract: u({ totaal_bedrag: 0 }) }) });
        await t.draai();
        expect(t.db.mail_berichten[0].status).toBe('open');
    });
    it('zijn de lezingen van vandaag op, dan haalt hij de rest niet eerst nog uit Gmail', async () => {
        const t = opzet([mail(), mail({ id: 'm2', gmail_id: 'g2', ontvangen_at: '2026-12-21T08:00:00Z' })], { g1: [pdf('factuur')], g2: [pdf('factuur b')] });
        expect(await t.draai({ maxLezingen: 1 })).toMatchObject({ inKistje: 1, wacht: 1 });
        expect(t.hulp.bestanden).toHaveBeenCalledTimes(1);
    });
    it('meer dan duizend mails: ook de laatste bladzijde telt mee', async () => {
        const gedaan = Array.from({ length: 1000 }, (_, i) => mail({ id: `a${String(i).padStart(4, '0')}`, factuur_uitlezing: { kistje: { uitslag: 'in_kistje', op: '', pogingen: 1, bonIds: [], reden: null } } }));
        const t = opzet([...gedaan, mail({ id: 'z' })], { g1: [pdf('factuur')] });
        expect(await t.draai()).toMatchObject({ bekeken: 1, inKistje: 1 });
    });
    it('in Overig, geen duidelijke factuur maar er staat wel een bedrag om te betalen: hij kijkt zelf, en het kost niets', async () => {
        const t = opzet([overig()], { g1: [pdf('Jaarafrekening\nTotaal te betalen 80,00', '4411.pdf')] });
        expect(await t.draai()).toMatchObject({ niet: 1, gelezen: 0 });
        expect(t.db.mail_berichten[0]).toMatchObject({ map: 'facturen', status: 'open' });
    });
    it('in Overig vraagt een te grote brochure of een oude offerte met een totaal niets van hem', async () => {
        const t = opzet([overig(), overig({ id: 'm2', gmail_id: 'g2' })], { g1: [{ naam: 'brochure.pdf', soort: 'application/pdf', bytes: null }], g2: [pdf('Offerte 3\nTotaal 80,00', 'o.pdf')] });
        await t.draai();
        expect(t.db.mail_berichten.map((m) => [m.map, m.status])).toEqual([['overig', 'afgehandeld'], ['overig', 'afgehandeld']]);
        const groot = opzet([overig()], { g1: [{ naam: 'factuur 12.pdf', soort: 'application/pdf', bytes: null }] });
        await groot.draai();
        expect(groot.db.mail_berichten[0]).toMatchObject({ map: 'facturen', status: 'open' });
    });
    it('misschien een creditfactuur: niet vanzelf erin en niet betaald gelezen, maar hij mag hem er zelf bij zetten', async () => {
        const t = opzet([oud()], { g1: [pdf('Factuur 12\nCreditnota 9 verrekend -10,00')] });
        expect(await t.draai()).toMatchObject({ niet: 1, gelezen: 0 });
        expect(t.stand()).toMatchObject({ keuze: true });
        expect(t.stand()).not.toHaveProperty('credit');
        expect(t.db.mail_berichten[0].status).toBe('open');
    });
    it('las het mailscherm een creditfactuur al als gewoon bedrag, dan gaat dat bedrag eraf', async () => {
        const t = opzet([mail({ factuur_bedrag_cents: 5000, factuur_datum: '2026-12-20', factuur_gelezen_at: '2026-12-20T09:00:00Z' })], { g1: [pdf('Creditnota 3')] });
        await t.draai();
        expect(t.db.mail_berichten[0]).toMatchObject({ factuur_bedrag_cents: null, factuur_datum: null });
    });
    it('ook een tweede factuur zonder datum wacht op hem, terwijl de eerste er al in staat', async () => {
        let n = 0;
        const t = opzet([mail()], { g1: [pdf('factuur a'), pdf('factuur b')] }, { lees: async () => ({ soort: 'lees', extract: u(n ? { totaal_bedrag: 5, datum: null } : {}, `x${n++}`) }) });
        await t.draai();
        expect(t.stand()).toMatchObject({ uitslag: 'in_kistje', keuze: true });
    });
    it('zegt de lezer bij een oude factuur dat het geen bon is, dan kijkt hij zelf', async () => {
        const t = opzet([oud()], { g1: [pdf('factuur')] }, { lees: async () => ({ soort: 'fout', fout: 'Dit is een reclameplaatje.', geenBon: true }) });
        await t.draai();
        expect(t.db.mail_berichten[0].status).toBe('open');
    });
    it('moet er nog een bestand wachten, dan blijft de mail dicht tot alles bekeken is', async () => {
        const t = opzet([oud()], { g1: [pdf('Creditfactuur 3'), pdf('factuur b')] });
        expect(await t.draai({ maxLezingen: 0 })).toMatchObject({ wacht: 1 });
        expect(t.db.mail_berichten[0].status).toBe('afgehandeld');
        expect(t.stand()).toBeUndefined();
    });
    it('is de tijd op, dan begint hij niet meer aan een mail', async () => {
        const t = opzet([mail()], { g1: [pdf('factuur')] });
        expect(await t.draai({ tijdOp: () => true })).toMatchObject({ bekeken: 0, wacht: 1, gestopt: expect.stringMatching(/tijd/) });
        expect(t.hulp.bestanden).not.toHaveBeenCalled();
    });
    it('is de leverancier van deze factuur niet bekend, dan geldt zelfde dag en bedrag als dezelfde bon', async () => {
        const t = opzet([oud()], { g1: [pdf('factuur')] }, { lees: async () => ({ soort: 'lees', extract: u({ leverancier_id: null }) }), bonnen: [{ id: 7, organization_id: 'o1', image_hash: 'foto', datum: '2026-12-20', totaal_bedrag: 109, leverancier_id: 9 }] });
        await t.draai();
        expect(t.db.mail_berichten[0].status).toBe('afgehandeld');
    });
});
