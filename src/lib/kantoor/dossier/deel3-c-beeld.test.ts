/** Onderdeel 3, blok C: beeld, site en mensen. Per kaart: slaagt en faalt. Vaste testantwoorden, geen AI, geen Google. */
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { describe, expect, it } from 'vitest';
import { MATHIJS, type Persoon } from './basis';
import { bewerkFoto, controleerActie, keurContentplan, keurInvalshoek, keurPosttekst, kiesBeeld, leesPlaatsing, maakBevindingen, opdrachtContentplan, opdrachtInvalshoek, opdrachtSitewacht, planMomenten, type Actie, type Campagnebeeld } from './campagne';
import { Inwerkboek, planOnderhoud } from './mensen';
import { getallenIn, keurTekst } from './schrijf';
import { controleerPaginas, keurSeo, leesPagina, maakZoekoverzicht, opdrachtSeo, vergelijkProfiel, type Pagina } from './vindbaar';

const JAN: Persoon = { naam: 'Jan', rol: 'medewerker' }, j = (o: unknown) => JSON.stringify(o);
const pork = { id: 'pp', naam: 'Pulled pork', vrij: 23 }, op = { id: 'w', naam: 'Droge worst', vrij: 0 }, vaag = { id: 'k', naam: 'Kaas', vrij: null };

describe('Schrijfkeuring', () => {
    it('leest Nederlandse getallen als heel getal', () => expect(getallenIn('€ 1.500,00 voor 50 om 9:30, 5,5%')).toEqual(['09:30', '1500', '50', '5.5']));
    it('een getal telt alleen als het in de feiten staat', () => { expect(keurTekst('Voor 5 mensen', { feiten: ['50 personen'], maxWoorden: 9 })).toEqual(['het getal 5 staat niet in de feiten']); expect(keurTekst('Voor 50 mensen', { feiten: ['50 personen'], maxWoorden: 9 })).toEqual([]); });
});

describe('Schrijfkeuring, elke regel los', () => {
    it('een prijs mag niet, ook niet als hij in de feiten staat', () => expect(keurTekst('Voor € 8,95', { feiten: ['€ 8,95'], maxWoorden: 9, geenPrijs: true })).toHaveLength(1));
    it('te veel woorden is een punt', () => expect(keurTekst('een twee drie', { feiten: [], maxWoorden: 2 })).toHaveLength(1));
});
describe('CAMP-01 Campagneplanner', () => {
    const d = (dag: string, o = {}) => ({ dag, open: true, gepland: false, moment: null as string | null, ...o });
    it('slaagt: voorraad en een open dag geven een voorstel zonder prijs', () => { const v = planMomenten([d('2027-06-19', { moment: 'Vaderdag' })], [pork]); expect(v).toMatchObject([{ dag: '2027-06-19', productId: 'pp' }]); expect(v[0].tekst).not.toMatch(/€|\d/); });
    it('faalt: op, niet bijgehouden, dicht of al gepland geeft geen voorstel', () => { expect(planMomenten([d('a')], [op, vaag])).toEqual([]); expect(planMomenten([d('a', { open: false }), d('b', { gepland: true })], [pork])).toEqual([]); });
});
describe('CAMP-02 Invalshoekredacteur', () => {
    const e = [{ tekst: '9 uur op de Yoder', bevestigd: true }, { tekst: 'recept van opa', bevestigd: false }];
    it('slaagt: één voorstel met de bron', () => { expect((opdrachtInvalshoek(e, 'gezinnen') as { stukken: string[] }).stukken.join()).not.toContain('opa'); expect(keurInvalshoek(e, j({ soort: 'ambacht', eigenschap: { w: '9 uur', bron: 'eigenschappen', p: 1, r: 1 } }))).toEqual({ soort: 'ambacht', eigenschap: '9 uur op de Yoder', bron: 'eigenschappen p1 r1' }); });
    it('faalt: zonder bevestigde eigenschap, of met een verzonnen verhaal, geen voorstel', () => { expect(opdrachtInvalshoek([e[1]], 'x')).toHaveProperty('geenVoorstel'); expect(keurInvalshoek([e[1]], '{}')).toHaveProperty('geenVoorstel'); expect(keurInvalshoek(e, j({ soort: 'ambacht', eigenschap: { w: 'recept van opa', bron: 'eigenschappen', p: 1, r: 1 } }))).toHaveProperty('geenVoorstel'); expect(keurInvalshoek(e, j({ soort: 'actie', eigenschap: { w: '9 uur', bron: 'eigenschappen', p: 1, r: 1 } }))).toHaveProperty('geenVoorstel'); });
});
describe('CAMP-03 Tekstschrijver', () => {
    const f = ['Pulled pork, 9 uur op de Yoder', 'Schoonoord'];
    it('slaagt: een concept met header', () => expect(keurPosttekst('instagram', f, j({ header: 'Negen uur geduld', tekst: 'Onze pulled pork ging 9 uur op de Yoder.' }))).toMatchObject({ status: 'concept', header: 'Negen uur geduld' }));
    it('faalt: een poster met prijs of openingsdag, geen header, of een verzonnen getal', () => {
        for (const [k, a] of [['poster', { header: 'Pulled pork', tekst: 'Nu voor € 8,95' }], ['poster', { header: 'Pulled pork', tekst: 'Elke zaterdag geopend' }], ['instagram', { header: '', tekst: 'Pulled pork' }], ['instagram', { header: 'Pork', tekst: '12 uur op de Yoder' }], ['facebook', { header: 'Pork', tekst: 'Heerlijk!' }], ['poster', { header: 'Pork', tekst: 'Gegarandeerd mals' }]] as const) expect(keurPosttekst(k, f, j(a))).toHaveProperty('afgekeurd');
        expect(keurPosttekst('instagram', [], j({ header: 'a', tekst: 'b' }))).toHaveProperty('afgekeurd');
    });
});
describe('CAMP-04 Beeldselecteur', () => {
    const b: Campagnebeeld = { beeldId: 'B-17', artikelId: 'blond', verpakkingsversie: 2, versie: 1, status: 'goedgekeurd', rechten: true, formaten: ['sociaal'] };
    it('slaagt: goedgekeurd beeld in het juiste formaat', () => expect(kiesBeeld([b], 'blond', 2, 'sociaal')).toEqual({ beeldId: 'B-17', formaat: 'sociaal' }));
    it('faalt: oude verpakking, geen rechten of ander formaat wordt een fototaak', () => { expect(kiesBeeld([{ ...b, verpakkingsversie: 1 }], 'blond', 2, 'sociaal')).toEqual({ fototaak: 'er is alleen een foto van een andere verpakkingsversie' }); expect(kiesBeeld([{ ...b, rechten: false }], 'blond', 2, 'sociaal')).toEqual({ fototaak: 'we mogen dit beeld niet gebruiken' }); expect(kiesBeeld([b], 'blond', 2, 'web')).toEqual({ fototaak: 'het formaat web ontbreekt' }); });
});
describe('CAMP-05 Actiecontroleur', () => {
    const a: Actie = { id: 'a', versie: 1, productId: 'pp', prijsCents: 895, moment: '2027-01-15T16:30', nodig: 10 }, nu = { tijd: '2027-01-15T16:00', vrij: 23 as number | null, prijsCents: 895 as number | null, doelgroepGekozen: true };
    it('slaagt: gelijke prijs en genoeg voorraad geeft een vrijgavevraag', () => expect(controleerActie(a, nu)).toEqual({ soort: 'vrijgavevraag', vraag: 'Mag deze post op 2027-01-15 om 16:30 worden geplaatst?' }));
    it('faalt: voorraad 0, onbekend, andere prijs of te laat is een waarschuwing', () => { for (const o of [{ vrij: 0 }, { vrij: 9 }, { vrij: null }, { prijsCents: 995 }, { prijsCents: null }, { tijd: '2027-01-15T17:00' }, { doelgroepGekozen: false }]) expect(controleerActie(a, { ...nu, ...o })).toMatchObject({ soort: 'waarschuwing', punten: [expect.any(String)] }); expect(controleerActie(a, { ...nu, vrij: 0 })).toMatchObject({ punten: [expect.stringMatching(/op/)] }); });
});
describe('CAMP-06 Campagneuitvoerder', () => {
    const p = { postId: 'p1', versie: 2 }, m = { postId: 'p1', versie: 2, goedgekeurdDoor: 'Mathijs', goedgekeurdOp: '2027-01-15', link: 'https://voorbeeld.test/p1' };
    it('slaagt: goedgekeurd in Metricool, de link staat bij het dossier', () => expect(leesPlaatsing(p, m)).toMatchObject({ status: 'geplaatst', bewijs: { link: m.link } }));
    it('faalt: geen goedkeuring of een oude versie is niet geplaatst; zonder link onzeker', () => { expect(leesPlaatsing(p, null).status).toBe('niet geplaatst'); expect(leesPlaatsing(p, { ...m, goedgekeurdDoor: null }).status).toBe('niet geplaatst'); expect(leesPlaatsing(p, { ...m, versie: 1 }).status).toBe('niet geplaatst'); expect(leesPlaatsing(p, { ...m, link: null }).status).toBe('uitvoering_onzeker'); });
});
describe('CAMP-51 Contentplanner', () => {
    const shot = { wat: 'schouder op het rooster', hoek: 'van opzij', licht: 'raam links' }, s = (o = {}) => ({ titel: 'Pulled pork van rauw tot bakje', plek: 'makerij', minuten: 90, shots: [shot], ...o });
    it('slaagt: twee shoots met opnames', () => { expect(opdrachtContentplan('juni', [pork], [])).toHaveProperty('systeem'); expect(keurContentplan('juni', [pork], j({ shoots: [s(), s({ titel: 'De winkel' })] }))).toMatchObject({ status: 'voorstel', plan: { shoots: [{}, {}] } }); });
    it('faalt: niets op voorraad geeft geen plan; gezicht, stem, uitverkocht of één shoot ook niet', () => {
        expect(opdrachtContentplan('juni', [op, vaag], [])).toHaveProperty('geenPlan');
        for (const shoots of [[s()], [s(), s({ shots: [{ ...shot, wat: 'portret van de slager' }] })], [s(), s({ shots: [{ ...shot, wat: 'Mathijs vertelt over rook' }] })], [s(), s({ titel: 'Droge worst' })], [s(), s({ shots: [] })]]) expect(keurContentplan('juni', [pork, op], j({ shoots }))).toHaveProperty('geenPlan');
    });
});
/** Een verzonnen beeld: vlakken met harde randen, geen echte foto. */
function testfoto(scherp = true): Buffer {
    const c = createCanvas(1400, 1700), x = c.getContext('2d');
    x.fillStyle = '#8a6a4a'; x.fillRect(0, 0, 1400, 1700);
    if (scherp) for (let i = 0; i < 40; i++) { x.fillStyle = i % 2 ? '#d9b27c' : '#4a2f1c'; x.fillRect(100 + (i % 8) * 150, 600 + Math.floor(i / 8) * 180, 120, 140); }
    return c.toBuffer('image/png');
}
const grenzen = { helderheidMin: 40, scherpteMin: 20 };
describe('CAMP-52 Beeldbewerker', () => {
    it('slaagt: 1080 x 1350 met header en logo; onder de kop verandert er niets', async () => {
        const o = testfoto(), u = await bewerkFoto(o, 'Negen uur geduld', grenzen);
        if (!('png' in u)) throw new Error(JSON.stringify(u));
        expect([u.breedte, u.hoogte, u.meldingen]).toEqual([1080, 1350, []]);
        if (process.env.BEELD_UIT) (await import('node:fs')).writeFileSync(process.env.BEELD_UIT, u.png);
        const kleur = async (b: Buffer, sx: number, sy: number, s: number) => { const i = await loadImage(b), c = createCanvas(1, 1), x = c.getContext('2d'); x.drawImage(i, -sx * s, -sy * s, i.width * s, i.height * s); return [...x.getImageData(0, 0, 1, 1).data.slice(0, 3)]; };
        /* Schaal 1350/1700; midden van een vlak ver onder de kop. */
        const sch = 1350 / 1700, x0 = (1400 * sch - 1080) / 2, a = await kleur(u.png, 310 * sch - x0, 1200 * sch, 1);
        expect(a.every((v, i) => Math.abs(v - [0xd9, 0xb2, 0x7c][i]) <= 2 || Math.abs(v - [0x4a, 0x2f, 0x1c][i]) <= 2)).toBe(true);
    });
    it('faalt: onscherp vraagt een nieuwe foto; zonder header of grens beslist Mathijs', async () => { expect(await bewerkFoto(testfoto(false), 'Kop', grenzen)).toEqual({ nieuweFoto: expect.stringContaining('niet scherp') }); expect(await bewerkFoto(testfoto(), ' ', grenzen)).toHaveProperty('naarMathijs'); expect(await bewerkFoto(testfoto(), 'Kop', null)).toHaveProperty('naarMathijs'); expect(await bewerkFoto(testfoto(), 'Een kop die veel en veel te lang is om nog op dit beeld te passen', grenzen)).toHaveProperty('naarMathijs'); });
});
describe('CAMP-53 Sitewachter', () => {
    const b = [{ url: 'https://voorbeeld.test/a', status: 200, beeld: 'a.png', tekst: 'Pulled pork\nPrijs volgt' }, { url: 'https://voorbeeld.test/b', status: null, beeld: null, tekst: null }];
    it('slaagt: een kapotte link staat op de lijst met de link; een punt van de AI heeft bewijs', () => { expect(opdrachtSitewacht(b)!.systeem).not.toContain('/b'); expect(maakBevindingen(b, [{ op: b[0].url, link: '/weg' }], j({ bevindingen: [{ url: b[0].url, wat: 'er staat geen prijs', p: 1, r: 2 }] })).slice(1)).toEqual([{ url: b[0].url, wat: 'kapotte link naar /weg', bewijs: '/weg', bron: 'software' }, { url: b[0].url, wat: 'er staat geen prijs', bewijs: 'a.png: "Prijs volgt"', bron: 'ai' }]); });
    it('faalt: een pagina die niet laadt is een bevinding, zonder gok over de inhoud', () => { expect(maakBevindingen(b, [], j({ bevindingen: [{ url: b[1].url, wat: 'lelijke foto', p: 1, r: 1 }, { url: b[0].url, wat: 'iets', p: 4, r: 9 }] }))).toEqual([{ url: b[1].url, wat: 'de pagina laadt niet', bewijs: expect.any(String), bron: 'software' }]); expect(opdrachtSitewacht([b[1]])).toBeNull(); });
});

const html = (o: { titel?: string; oms?: string; h1?: string; body?: string } = {}) => `<html><head><title>${o.titel ?? 'Pulled pork'}</title>${o.oms === '' ? '' : `<meta content="${o.oms ?? 'Uit Schoonoord'}" name='description'>`}</head><body>${o.h1 ?? '<h1>Pulled pork</h1>'}${o.body ?? ''}<!-- <h1>nee</h1> --><script>var a='<h1>x</h1>'</script></body></html>`;
const pag = (u: string, h: string | null = html(), o: Partial<Pagina> = {}): Pagina => ({ url: `https://voorbeeld.test/${u}`, status: h === null ? null : 200, html: h, laadtijdMs: 900, ...o });
describe('SEO-51 SEO-wachter', () => {
    it('slaagt: zonder omschrijving staat de pagina op de lijst met de link; een goede pagina niet', () => {
        expect(controleerPaginas([pag('a', html({ oms: '' }))], {}, 3000).punten).toEqual([{ url: 'https://voorbeeld.test/a', punt: 'geen omschrijving' }]);
        expect(controleerPaginas([pag('a')], {}, 3000)).toMatchObject({ punten: [], nagelopen: 1 });
    });
    it('slaagt: dubbele titel, hoofdkop, plaatje, link en snelheid', () => {
        const p = controleerPaginas([pag('a', html({ h1: '<h1>1</h1><h1 class="x">2</h1>', body: '<img src="x.jpg"><img src="y.jpg" alt=""><a href="/weg">w</a><a href="tel:06">b</a>' }), { laadtijdMs: 5000 }), pag('b', html(), { laadtijdMs: null })], { 'https://voorbeeld.test/weg': 404 }, 3000).punten.map((x) => x.punt);
        expect(p).toEqual(['2 hoofdkoppen', 'plaatje zonder tekst: x.jpg', 'kapotte link: /weg', 'trage pagina: 5000 ms', 'snelheid niet gemeten', 'dezelfde titel als https://voorbeeld.test/b', 'dezelfde titel als https://voorbeeld.test/a']);
        expect(leesPagina('<h1>a</h1>')).toMatchObject({ titel: '', koppen: 1 });
    });
    it('faalt: een pagina die niet laadt is een punt, en de rest wordt wel nagelopen', () => expect(controleerPaginas([pag('a', null), pag('b')], {}, 3000)).toEqual({ punten: [{ url: 'https://voorbeeld.test/a', punt: 'de pagina laadt niet' }], nagelopen: 1, nietBekeken: ['https://voorbeeld.test/a'] }));
});
describe('SEO-52 Zoeklezer', () => {
    const w = (positie: number) => ({ van: '2027-01-04', tot: '2027-01-10', regels: [{ woord: 'slagerij Schoonoord', vertoningen: 80, klikken: 9, positie }], nietOpgenomen: [{ url: '/x', waarom: 'niet gevonden' }] });
    it('slaagt: de cijfers van Google met datum en het verschil', () => expect(maakZoekoverzicht('werkt', w(4), w(6))).toMatchObject({ overzicht: { van: '2027-01-04', regels: [{ positie: 4, verschil: 'van plek 6 naar plek 4' }], nietOpgenomen: [{}] } }));
    it('faalt: verlopen koppeling is een storing, geen overzicht en geen schatting', () => { expect(maakZoekoverzicht('verlopen', w(4), w(6))).toEqual({ storing: 'de koppeling met Google Search Console is verlopen' }); expect(maakZoekoverzicht('werkt', null, w(6))).toHaveProperty('storing'); });
});
describe('SEO-53 SEO-schrijver', () => {
    const o = { url: '/pulled-pork', veld: 'titel' as const, oud: 'Product 12', feiten: ['Pulled pork van varkensschouder', 'Hop & Bites, Schoonoord'] };
    it('slaagt: één voorstel met oud en nieuw naast elkaar, niet live', () => { expect(opdrachtSeo({ ...o, aanleiding: 'geen duidelijke titel' })).toHaveProperty('systeem'); expect(keurSeo(o, j({ nieuw: 'Pulled pork uit Schoonoord | Hop & Bites' }))).toMatchObject({ status: 'concept', oud: 'Product 12', nieuw: 'Pulled pork uit Schoonoord | Hop & Bites', live: false }); });
    it('faalt: zonder feiten, met prijs, belofte, gezondheid of te lang geen voorstel', () => { expect(opdrachtSeo({ ...o, feiten: [], aanleiding: 'x' })).toHaveProperty('geenVoorstel'); for (const nieuw of ['Pulled pork voor € 8,95', 'Gezonde pulled pork', 'Pulled pork, altijd mals', 'Pulled pork '.repeat(8), '']) expect(keurSeo(o, j({ nieuw }))).toHaveProperty('geenVoorstel'); expect(keurSeo({ ...o, oud: 'Pulled pork' }, j({ nieuw: 'Pulled pork' }))).toHaveProperty('geenVoorstel'); });
});
describe('SEO-54 Google-profielwachter', () => {
    const p = (za: string) => ({ adres: 'Voorbeeldstraat 1, Schoonoord', telefoon: '0591-000000', openingstijden: { zaterdag: za } }), o = { toegang: true, google: p('09:00 - 17:00'), site: p('09:00-16:00'), app: { ...p('09:00–16:00'), telefoon: '+31 591 000000' }, reviews: [{ id: 'r1', tekst: 'oud' }, { id: 'r2', tekst: 'nieuw' }], gezien: ['r1'] };
    it('slaagt: andere tijd op zaterdag is één verschil, en één nieuwe review', () => expect(vergelijkProfiel(o)).toMatchObject({ uitkomst: 'gecontroleerd', verschillen: [{ wat: 'zaterdag', google: '09:00 - 17:00', site: '09:00-16:00' }], nieuweReviews: [{ id: 'r2' }] }));
    it('faalt: zonder toegang is het niet gecontroleerd, en niet alles goed', () => { expect(vergelijkProfiel({ ...o, toegang: false })).toMatchObject({ uitkomst: 'niet gecontroleerd', verschillen: [], reden: expect.any(String) }); expect(vergelijkProfiel({ ...o, google: null }).uitkomst).toBe('niet gecontroleerd'); });
});

describe('KENNIS-54 Medewerker inwerken', () => {
    const begin = () => { const b = new Inwerkboek(); b.begin({ medewerker: 'Hulp', rechten: ['tellen', 'afronden', 'blokkeren'], schermen: ['tellen'], door: MATHIJS, vanaf: '2027-01-04' }); return b; };
    it('slaagt: rechten staan vast en de proeftelling is gedaan, zonder boeking', () => { const b = begin(); b.legUit('Hulp', 'tellen', '2027-01-04'); expect(b.telProef('Hulp', { dozen: 2, los: 0, inhoud: 24 }, 48, '2027-01-04')).toEqual({ geboekt: false, klaar: true }); expect(b.magAfronden('Hulp')).toBe(true); expect(b.rechten.mag('Hulp', 'prijzen_zien')).toBe(false); expect(b.alsPersoon('Hulp').ingewerkt).toBe(true); });
    it('faalt: zonder (goede) proeftelling mag hij geen levering afronden; Jan geeft geen rechten', () => {
        const b = begin(); b.legUit('Hulp', 'tellen', '1');
        expect(b.magAfronden('Hulp')).toBe(false);
        expect(b.telProef('Hulp', { weetIkNiet: true }, 48, '1').klaar).toBe(false);
        b.telProef('Hulp', { dozen: 1, los: 0, inhoud: 24 }, 48, '1');
        expect(b.magAfronden('Hulp')).toBe(false);
        const c = begin(); c.telProef('Hulp', { dozen: 2, los: 0, inhoud: 24 }, 48, '1');
        expect(c.magAfronden('Hulp')).toBe(false);
        expect(() => new Inwerkboek().begin({ medewerker: 'X', rechten: [], schermen: [], door: JAN, vanaf: '1' })).toThrow('Mathijs');
    });
});
describe('RIT-06 Onderhoudsplanner', () => {
    const m = { id: 'm1', apparaat: 'vacuümmachine', soort: 'storing' as const, tekst: 'trekt niet vacuüm', op: '2027-01-10', opgelost: false };
    it('slaagt: storing en geplande inzet geven een taak met eigenaar en datum', () => expect(planOnderhoud([m], [{ apparaat: 'vacuümmachine', dag: '2027-01-14', opdracht: 'later' }, { apparaat: 'vacuümmachine', dag: '2027-01-12', opdracht: 'productie' }], { 'vacuümmachine': 'Mathijs' }, '2027-01-11')).toMatchObject([{ eigenaar: 'Mathijs', voor: '2027-01-12', haast: true, vraag: null }]));
    it('faalt: zonder inzet geen haast; opgelost geen taak; zonder eigenaar een vraag', () => { expect(planOnderhoud([m], [{ apparaat: 'vacuümmachine', dag: '2027-01-02', opdracht: 'geweest' }], {}, '2027-01-11')).toMatchObject([{ haast: false, voor: null, vraag: expect.any(String) }]); expect(planOnderhoud([{ ...m, opgelost: true }], [], {}, '2027-01-11')).toEqual([]); });
});
