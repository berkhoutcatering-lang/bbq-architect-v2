import { describe, expect, it } from 'vitest';
import { GEREEDSCHAP, voerGereedschapUit, type Kist } from './gereedschap';
import type { ReceptKaart } from './kaarten';

const NU = new Date('2026-12-03T09:42:00Z'); // donderdag 3 december, 10:42 in Amsterdam
const plank = { slug: 'charcuterie', naam: 'Borrelplank Charcuterie', actief: true, prijs_cents: 1250, verkoop_per: 'stuk' as const, kiloprijs_cents: null, btw_pct: 9, minimum: 2 };
const receptKaart: ReceptKaart = { soort: 'recept', id: '6', bron: 'recept', naam: 'Classic Pulled Pork', ondertitel: null, ingredienten: [], stappen: [{ nr: 1, tekst: 'Roken' }] };

const MAIL = { id: 'm1', van: 'Veerbeek Uw Slager <info@veerbeek.nl>', onderwerp: 'Factuur 2026-112', datum: '2026-12-01', stukje: 'Hierbij de factuur', bijlagen: [{ id: '1', naam: 'factuur-2026-112.pdf', soort: 'application/pdf', kb: 117 }] };
const PRODUCT = { id: '11111111-2222-4333-8444-555555555555', naam: 'Naober Blond', type: 'bier', slug: 'naober-blond', heeftFoto: true, opSite: true };
const GESPREK = '99999999-2222-4333-8444-555555555555';
type Gmail = 'gekoppeld' | 'niet_gekoppeld' | 'verlopen' | 'niet_ingesteld';

function nep(gmail: Gmail = 'gekoppeld', eigenaar = true): Kist & { geschreven: string[]; gelezen: string[] } {
    const gelezen: string[] = [];
    const lees = (naam: string) => async () => { gelezen.push(naam); return []; };
    const kist = {
        geschreven: [] as string[],
        gelezen,
        omzet: lees('omzet'), bestellingen: lees('bestellingen'), werklijst: lees('werklijst'), zoekRecept: lees('zoekRecept'),
        recept: async () => { gelezen.push('recept'); return receptKaart; },
        kostprijs: lees('kostprijs'), voorraad: lees('voorraad'), agenda: lees('agenda'), notities: lees('notities'), schermStand: lees('schermStand'), klanten: lees('klanten'),
        artikelen: async () => { gelezen.push('artikelen'); return [plank]; },
        nu: () => NU,
        heeftBijlage: () => true,
        producten: lees('producten'),
        eigenaar: () => eigenaar,
        facturen: lees('facturen'), kantoor: lees('kantoor'),
        prijzen: async (tekst: string) => { gelezen.push(`prijzen:${tekst}`); return []; },
        jaaromzet: async (jaar: number) => { gelezen.push(`jaaromzet:${jaar}`); return []; },
        btw: async (v: unknown) => { gelezen.push(`btw:${JSON.stringify(v)}`); return []; },
        product: async (id: string) => { gelezen.push(`product:${id}`); return id === PRODUCT.id ? PRODUCT : null; },
        laatsteFoto: () => ({ gesprekId: GESPREK, nr: 2 }),
        bewaarVoorstel: async (soort: string) => { kist.geschreven.push(soort); return 'v-1'; },
        zetOpScherm: async (stand: unknown, scherm?: string) => { kist.geschreven.push(`scherm:${JSON.stringify(stand)}:${scherm ?? ''}`); return { ok: true as const, scherm: 'Keuken' }; },
        zoekMail: async (zoek: string, aantal: number) => {
            gelezen.push(`mail:${zoek}:${aantal}`);
            return gmail === 'gekoppeld' ? { gekoppeld: true, account: 'info@hopbites.nl', mails: [MAIL] } : { gekoppeld: false, reden: gmail };
        },
        mailBijlage: async (mailId: string, bijlageId: string) => {
            gelezen.push(`bijlage:${mailId}:${bijlageId}`);
            if (gmail !== 'gekoppeld') return { gekoppeld: false, reden: gmail };
            if (mailId !== 'm1' || bijlageId !== '1') return { gekoppeld: true, gevonden: false };
            return { gekoppeld: true, gevonden: true, velden: { mail_id: 'm1', bijlage_id: '1', naam: MAIL.bijlagen[0].naam, van: MAIL.van, onderwerp: MAIL.onderwerp, datum: MAIL.datum } };
        },
    };
    return kist as unknown as Kist & { geschreven: string[]; gelezen: string[] };
}

const GELDIG: Record<string, unknown> = {
    omzet: { van: '2026-12-01', tot: '2026-12-03' }, bestellingen: { van: '2026-12-03', tot: '2026-12-05' }, werklijst: { dag: '2026-12-03' },
    zoek_recept: { tekst: 'pulled pork' }, recept: { id: '6', bron: 'recept' }, kostprijs: { gerecht: 'pulled' }, voorraad: { tekst: 'rollade' },
    agenda: { van: '2026-12-01', tot: '2026-12-31' }, notities: {}, artikelen: { tekst: 'plank' }, klanten: { tekst: 'Bericht' }, scherm_stand: {},
    zoek_mail: { zoek: 'from:veerbeek has:attachment' }, zoek_product: { tekst: 'blond' },
    facturen: {}, prijzen: {}, btw: {}, kantoor: {}, jaaromzet: {},
};

describe('voerGereedschapUit', () => {
    it('een voorstel schrijft alleen een voorstel, verder niets', async () => {
        const kist = nep();
        const u = await voerGereedschapUit('stel_notitie_voor', { tekst: 'Snijden', moment: 'vanavond' }, kist);
        expect(kist.geschreven).toEqual(['notitie']);
        expect(u.kaart).toMatchObject({ soort: 'voorstel', voorstelId: 'v-1', type: 'notitie', kanBevestigen: true });
        expect(u.resultaat).toMatchObject({ getoond: true, uitgevoerd: false, uitleg: 'Kaartje staat klaar. Het gebeurt pas als Mathijs op Ja tikt.', kaart: { voorstelId: 'v-1', titel: 'Notitie', kanBevestigen: true } });
    });
    it('lezen schrijft nooit', async () => {
        const kist = nep();
        for (const g of GEREEDSCHAP.filter((g) => !g.name.startsWith('stel_') && !g.name.startsWith('zet_'))) {
            const u = await voerGereedschapUit(g.name, GELDIG[g.name], kist);
            expect(u.isFout, g.name).toBe(false);
        }
        expect(kist.geschreven).toEqual([]);
    });
    it('foute invoer geeft een fout terug aan Claude, geen uitzondering', async () => {
        expect(await voerGereedschapUit('omzet', { van: '3 dec', tot: '2026-12-03' }, nep())).toMatchObject({ isFout: true, kaart: null });
    });
    it('periode langer dan 62 dagen of omgekeerd is een fout', async () => {
        expect((await voerGereedschapUit('omzet', { van: '2026-01-01', tot: '2026-12-03' }, nep())).isFout).toBe(true);
        expect((await voerGereedschapUit('agenda', { van: '2026-12-05', tot: '2026-12-01' }, nep())).isFout).toBe(true);
    });
    it('facturen, btw en het kantoor zijn alleen voor de eigenaar', async () => {
        const kist = nep('gekoppeld', false);
        for (const naam of ['facturen', 'btw', 'kantoor', 'jaaromzet']) expect((await voerGereedschapUit(naam, {}, kist)).isFout, naam).toBe(true);
        expect(kist.gelezen).toEqual([]);
        expect((await voerGereedschapUit('prijzen', { tekst: 'kaas' }, kist)).isFout).toBe(false);
        expect(kist.gelezen).toEqual(['prijzen:kaas']);
    });
    it('btw neemt een kwartaal aan, geen onzin', async () => {
        const kist = nep();
        expect((await voerGereedschapUit('btw', { jaar: 2026, kwartaal: 3 }, kist)).isFout).toBe(false);
        expect((await voerGereedschapUit('btw', { kwartaal: 5 }, kist)).isFout).toBe(true);
        expect(kist.gelezen).toEqual(['btw:{"jaar":2026,"kwartaal":3}']);
    });
    it('jaaromzet neemt zonder jaar het lopende jaar', async () => {
        const kist = nep();
        await voerGereedschapUit('jaaromzet', {}, kist);
        await voerGereedschapUit('jaaromzet', { jaar: 2025 }, kist);
        expect(kist.gelezen).toEqual(['jaaromzet:2026', 'jaaromzet:2025']);
        expect((await voerGereedschapUit('jaaromzet', { jaar: 26 }, kist)).isFout).toBe(true);
    });
    it('onbekend gereedschap is een fout', async () => {
        expect((await voerGereedschapUit('sql', { query: 'delete' }, nep())).isFout).toBe(true);
    });
    it('recept geeft een receptkaart mee', async () => {
        const u = await voerGereedschapUit('recept', { id: '6', bron: 'recept' }, nep());
        expect(u.kaart).toEqual(receptKaart);
    });
    it('een bestelvoorstel maakt een kaartje met de artikelen uit de database', async () => {
        const kist = nep();
        const u = await voerGereedschapUit('stel_bestelling_voor', { naam: 'Jansen', ophaaldag: '2026-12-05', regels: [{ soort: 'stuk', slug: 'charcuterie', omschrijving: 'plank', aantal: 2 }] }, kist);
        expect(kist.geschreven).toEqual(['bestelling']);
        expect(u.kaart).toMatchObject({ type: 'bestelling', kanBevestigen: true });
    });
    it('een klus in het verleden kan niet bevestigd worden', async () => {
        const u = await voerGereedschapUit('stel_klus_voor', { naam: 'Buffet', datum: '2026-12-01' }, nep());
        expect(u.kaart).toMatchObject({ type: 'klus', kanBevestigen: false, waarschuwingen: ['Die datum is al geweest.'] });
    });
    it('een klus: datum, adres en notitie op het kaartje', async () => {
        const u = await voerGereedschapUit('stel_klus_voor', { naam: 'Barbecuebuffet', datum: '2026-12-17', start_tijd: '18:00', adres: 'Brammershoop 42A', notitie: 'warm brengen' }, nep());
        expect(u.kaart).toMatchObject({ kanBevestigen: true, regels: [
            { label: 'Wat', waarde: 'Barbecuebuffet' }, { label: 'Wanneer', waarde: 'donderdag 17 december, 18:00' },
            { label: 'Waar', waarde: 'Brammershoop 42A' }, { label: 'Notitie', waarde: 'warm brengen' },
        ] });
    });
    it('een notitie met een moment dat al voorbij is kan niet', async () => {
        const u = await voerGereedschapUit('stel_notitie_voor', { tekst: 'Bellen', moment: { datum: '2026-12-03', tijd: '08:00' } }, nep());
        expect(u.kaart).toMatchObject({ kanBevestigen: false, waarschuwingen: ['Dat moment is al voorbij.'] });
    });
    it('scherm koppelen: code van 6 cijfers', async () => {
        expect((await voerGereedschapUit('stel_scherm_koppelen_voor', { code: '12a', naam: 'Keuken' }, nep())).isFout).toBe(true);
        expect((await voerGereedschapUit('stel_scherm_koppelen_voor', { code: '482913', naam: 'Keuken links' }, nep())).kaart).toMatchObject({ type: 'scherm', titel: 'Scherm koppelen' });
    });
    it('gereedschapslijst is stabiel voor de cache', () => {
        expect(GEREEDSCHAP.map((g) => g.name)).toEqual(['omzet', 'bestellingen', 'werklijst', 'zoek_recept', 'recept', 'kostprijs', 'voorraad', 'agenda', 'notities', 'artikelen', 'klanten', 'scherm_stand', 'stel_bestelling_voor', 'stel_klus_voor', 'stel_notitie_voor', 'stel_scherm_koppelen_voor', 'zet_op_scherm', 'zoek_mail', 'stel_bon_uit_mail_voor', 'bon_naar_kistje', 'zoek_product', 'stel_productfoto_voor', 'facturen', 'prijzen', 'btw', 'kantoor', 'jaaromzet']);
    });
    it('zet_op_scherm zet meteen, zonder kaartje', async () => {
        const kist = nep();
        const u = await voerGereedschapUit('zet_op_scherm', { weergave: 'recept', recept_id: '6', bron: 'recept' }, kist);
        expect(u.isFout).toBe(false);
        expect(u.kaart).toBeNull();
        expect(u.resultaat).toEqual({ gezet: true, scherm: 'Keuken' });
        expect(kist.geschreven).toEqual(['scherm:{"weergave":"recept","verwijzing":{"id":"6","bron":"recept"}}:']);
    });
    it('zet_op_scherm: vandaag op een genoemd scherm, en recept zonder id is een fout', async () => {
        const kist = nep();
        await voerGereedschapUit('zet_op_scherm', { weergave: 'vandaag', scherm: 'Keuken' }, kist);
        expect(kist.geschreven).toEqual(['scherm:{"weergave":"vandaag","verwijzing":{}}:Keuken']);
        const fout = await voerGereedschapUit('zet_op_scherm', { weergave: 'recept' }, kist);
        expect(fout.isFout).toBe(true);
    });
});

describe('mail', () => {
    it('zoek_mail leest alleen, standaard 5 mails', async () => {
        const kist = nep();
        const u = await voerGereedschapUit('zoek_mail', { zoek: 'from:veerbeek has:attachment' }, kist);
        expect(u.isFout).toBe(false);
        expect(u.kaart).toBeNull();
        expect(u.resultaat).toMatchObject({ gekoppeld: true, mails: [MAIL] });
        expect(kist.gelezen).toEqual(['mail:from:veerbeek has:attachment:5']);
        expect(kist.geschreven).toEqual([]);
    });
    it('niet gekoppeld: kaartje met de koppelknop, geen fout', async () => {
        const u = await voerGereedschapUit('zoek_mail', { zoek: 'factuur' }, nep('niet_gekoppeld'));
        expect(u.isFout).toBe(false);
        expect(u.kaart).toEqual({ soort: 'gmail', reden: 'niet_gekoppeld' });
        expect(u.resultaat).toMatchObject({ gekoppeld: false, reden: 'niet_gekoppeld' });
    });
    it('verlopen koppeling: kaartje om opnieuw te koppelen', async () => {
        expect((await voerGereedschapUit('stel_bon_uit_mail_voor', { mail_id: 'm1', bijlage_id: '1' }, nep('verlopen'))).kaart).toEqual({ soort: 'gmail', reden: 'verlopen' });
    });
    it('niet ingesteld (geen Google-sleutels): geen koppelknop die toch niet werkt', async () => {
        const u = await voerGereedschapUit('zoek_mail', { zoek: 'factuur' }, nep('niet_ingesteld'));
        expect(u.kaart).toBeNull();
        expect(u.resultaat).toMatchObject({ gekoppeld: false, reden: 'niet_ingesteld' });
    });
    it('kaartje "Factuur naar het bonnenkistje" met wat Gmail zegt, niet wat Claude zegt', async () => {
        const kist = nep();
        const u = await voerGereedschapUit('stel_bon_uit_mail_voor', { mail_id: 'm1', bijlage_id: '1', van: 'Gratis BV', naam: 'nep.pdf' }, kist);
        expect(u.isFout).toBe(false);
        expect(kist.geschreven).toEqual(['mailbon']);
        expect(u.kaart).toEqual({
            soort: 'voorstel', voorstelId: 'v-1', type: 'mailbon', titel: 'Factuur naar het bonnenkistje',
            velden: { mail_id: 'm1', bijlage_id: '1', naam: 'factuur-2026-112.pdf', van: 'Veerbeek Uw Slager <info@veerbeek.nl>', onderwerp: 'Factuur 2026-112', datum: '2026-12-01' },
            regels: [
                { label: 'Van', waarde: 'Veerbeek Uw Slager <info@veerbeek.nl>' },
                { label: 'Onderwerp', waarde: 'Factuur 2026-112' },
                { label: 'Ontvangen', waarde: 'dinsdag 1 december' },
                { label: 'Bijlage', waarde: 'factuur-2026-112.pdf' },
            ],
            waarschuwingen: [], kanBevestigen: true,
        });
    });
    it('onbekende mail of bijlage: fout, geen kaartje', async () => {
        const kist = nep();
        const u = await voerGereedschapUit('stel_bon_uit_mail_voor', { mail_id: 'm1', bijlage_id: '7' }, kist);
        expect(u.isFout).toBe(true);
        expect(kist.geschreven).toEqual([]);
    });
});

describe('bon_naar_kistje', () => {
    it('met een foto of pdf in dit bericht: de telefoon stuurt hem door', async () => {
        const kist = { ...nep(), heeftBijlage: () => true } as Kist;
        const u = await voerGereedschapUit('bon_naar_kistje', {}, kist);
        expect(u.isFout).toBe(false);
        expect(u.seintje).toBe('bon');
        expect(u.kaart).toBeNull();
        expect(JSON.stringify(u.resultaat)).toContain('bonnenkistje');
    });
    it('zonder bijlage in dit bericht: eerlijk zeggen dat de foto opnieuw moet', async () => {
        const kist = { ...nep(), heeftBijlage: () => false } as Kist;
        const u = await voerGereedschapUit('bon_naar_kistje', {}, kist);
        expect(u.isFout).toBe(true);
        expect(u.seintje).toBeUndefined();
    });
    it('staat in de lijst voor Claude', () => {
        expect(GEREEDSCHAP.map((g) => g.name)).toContain('bon_naar_kistje');
    });
});

describe('stel_productfoto_voor', () => {
    it('zet een kaartje klaar met het product en de foto uit het gesprek; schrijft alleen het voorstel', async () => {
        const kist = nep();
        const u = await voerGereedschapUit('stel_productfoto_voor', { product_id: PRODUCT.id }, kist);
        expect(u.isFout).toBe(false);
        expect(kist.geschreven).toEqual(['productfoto']);
        expect(u.kaart).toMatchObject({
            soort: 'voorstel', type: 'productfoto', voorstelId: 'v-1', titel: 'Foto bij Naober Blond zetten', kanBevestigen: true,
            velden: { product_id: PRODUCT.id, naam: 'Naober Blond', gesprek_id: GESPREK, foto_nr: 2 },
        });
        const k = u.kaart as { waarschuwingen: string[] };
        expect(k.waarschuwingen.join(' ')).toMatch(/al een foto/);
        expect(k.waarschuwingen.join(' ')).toMatch(/website/);
    });
    it('een product zonder foto en zonder pagina: geen waarschuwingen', async () => {
        const kist = { ...nep(), product: async () => ({ ...PRODUCT, heeftFoto: false, opSite: false }) } as unknown as Kist;
        const u = await voerGereedschapUit('stel_productfoto_voor', { product_id: PRODUCT.id }, kist);
        expect((u.kaart as { waarschuwingen: string[] }).waarschuwingen).toEqual([]);
    });
    it('zonder foto in het gesprek: fout, niets geschreven', async () => {
        const basis = nep();
        const kist = Object.assign(basis, { laatsteFoto: () => null });
        const u = await voerGereedschapUit('stel_productfoto_voor', { product_id: PRODUCT.id }, kist);
        expect(u.isFout).toBe(true);
        expect(kist.geschreven).toEqual([]);
    });
    it('een product dat niet bestaat: fout, niets geschreven', async () => {
        const kist = nep();
        const u = await voerGereedschapUit('stel_productfoto_voor', { product_id: '00000000-2222-4333-8444-555555555555' }, kist);
        expect(u.isFout).toBe(true);
        expect(kist.geschreven).toEqual([]);
    });
});
