import { describe, expect, it } from 'vitest';
import { kaartjePng, kaartjesPdf, kaartUitPaspoort } from './kaartje';
import { maakBierkaart, maakKassa, maakSite, Overgeslagen, sterksteSmaak } from './makers';
import { maakSlug, type ContentPaspoort } from './paspoort';
import { antwoordKlopt, controleerQuiz, leesJson, maakQuiz, MAX_POGINGEN, type VraagClaude } from './quiz';
import { controleerPost, bijschrift, POST_H, POST_W, tekenPost, type PostTekst } from './post';
import { maakLevering, reviewer } from './ketting';
import { bewaarLevering } from './conceptenServer';
import { OPGENOMEN_POST, OPGENOMEN_QUIZ, opgenomenClaude } from './opgenomen';
import { TESTLEVERING } from './testlevering';
import { testfoto } from './testfoto';

const [kessemus, haze] = TESTLEVERING;
const metVak = (p: ContentPaspoort, vak: keyof ContentPaspoort, status: 'leeg' | 'concept'): ContentPaspoort =>
    ({ ...p, [vak]: { ...(p[vak] as object), status } });
const pngMaat = (b: Buffer) => ({ w: b.readUInt32BE(16), h: b.readUInt32BE(20) });
const hulp = { vraagClaude: opgenomenClaude, laadFoto: async (pad: string) => testfoto(pad, 'blik') };

describe('Kaartjesmaker', () => {
    it('tekent 89 × 50 mm en altijd hetzelfde', () => {
        const a = kaartjePng(kaartUitPaspoort(kessemus)), b = kaartjePng(kaartUitPaspoort(kessemus));
        expect(pngMaat(a.png)).toEqual({ w: 1068, h: 600 });
        expect(a.png.equals(b.png)).toBe(true);
        expect(a.meldingen).toEqual([]);
    });
    it('weigert als een verplicht vakje niet klaar is', () => {
        expect(() => kaartUitPaspoort(metVak(kessemus, 'prijsCents', 'concept'))).toThrow(/prijsCents/);
    });
    it('meldt een verhaal dat niet in drie regels past', () => {
        const lang = { ...kessemus, verhaal: { waarde: 'Heel lang verhaal '.repeat(20), status: 'klaar' as const } };
        expect(kaartjePng(kaartUitPaspoort(lang)).meldingen).toContain('verhaal past niet in drie regels: afgekapt');
    });
    it('maakt een A4-pdf, 10 per vel', () => {
        const kaarten = Array.from({ length: 11 }, () => kaartUitPaspoort(haze));
        const { pdf, vellen } = kaartjesPdf(kaarten, 4);
        expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
        expect(vellen).toHaveLength(2);
    });
});

describe('Kassamaker, Sitemaker, Bierkaartmaker', () => {
    it('kassa: niet actief, geen kanaal, geen barcode', () => {
        const k = maakKassa(kessemus);
        expect(k.artikel).toMatchObject({ actief: false, kanalen: [], prijs_cents: 450, btw_pct: 21 });
        expect(k.product).toMatchObject({ ean: null, naam: 'De Meteoor · Kessemus', statiegeld_cents: 15, alcohol: true });
    });
    it('site: concept, proefkaart leeg, nette slug', () => {
        const s = maakSite(haze);
        expect(s.pagina_status).toBe('concept');
        expect(s.kenmerken.proefkaart).toBeNull();
        expect(s.slug).toBe('de-meteoor-shepards-haze');
        expect(s.kenmerken.verpakking).toEqual({ soort: 'blik', cl: 44 });
    });
    it('bierkaart: proefopdracht volgt de sterkste smaak', () => {
        expect(sterksteSmaak(haze.smaak.waarde!)).toBe('fruitig');
        expect(sterksteSmaak(kessemus.smaak.waarde!)).toBe('fruitig'); // gelijk met zoet: eerste as wint
        expect(maakBierkaart(haze).proefopdracht).toMatch(/fruit/);
    });
    it('bierkaart zonder vastgezet cijfer wordt overgeslagen', () => {
        expect(() => maakBierkaart(metVak(haze, 'cijfer', 'concept'))).toThrow(Overgeslagen);
    });
    it('slug: accenten en & netjes', () => {
        expect(maakSlug('Brasserie des Légendes', 'La Corne & Co')).toBe('brasserie-des-legendes-la-corne-en-co');
    });
});

describe('Quizmaker', () => {
    it('de opgenomen quiz komt door de keuring', () => {
        expect(controleerQuiz(leesJson(OPGENOMEN_QUIZ), TESTLEVERING)).toEqual([]);
    });
    it('vangt een fout antwoord, Untappd en te weinig vragen', () => {
        const q = JSON.parse(OPGENOMEN_QUIZ);
        q.vragen[2].juist = 0; // 6% in plaats van 10%
        q.vragen[0].uitleg = 'Ook hoog op Untappd.';
        q.vragen.pop();
        const f = controleerQuiz(q, TESTLEVERING);
        expect(f).toContain('5 vragen in plaats van 6');
        expect(f).toContain('Untappd genoemd');
        expect(f.some((x) => x.startsWith('vraag 3: het goede antwoord'))).toBe(true);
    });
    it('geen vraag uit een vakje dat niet klaar is', () => {
        const pp = [metVak(kessemus, 'stijl', 'concept'), haze];
        expect(controleerQuiz(leesJson(OPGENOMEN_QUIZ), pp)).toContain('vraag 2: vakje stijl is niet klaar');
    });
    it('antwoordKlopt: getal en tekst', () => {
        expect(antwoordKlopt('9,4%', 9.4)).toBe(true);
        expect(antwoordKlopt('8,5%', 10)).toBe(false);
        expect(antwoordKlopt('Vriezenveen', 'Uit Vriezenveen. Jan Reekers …')).toBe(true);
    });
    it('hooguit twee pogingen, dan stopt hij', () => {
        let n = 0;
        const slecht: VraagClaude = async () => { n++; return { tekst: '{"vragen": []}', invoer: 10, uitvoer: 5 }; };
        return maakQuiz(TESTLEVERING, slecht).then((u) => {
            expect(n).toBe(MAX_POGINGEN);
            expect(u.quiz).toBeNull();
            expect(u.tokens).toEqual({ invoer: 20, uitvoer: 10 });
        });
    });
});

describe('Postschrijver', () => {
    const goed = JSON.parse(OPGENOMEN_POST) as PostTekst;
    it('de opgenomen post komt door de keuring', () => {
        expect(controleerPost(goed, TESTLEVERING)).toEqual([]);
    });
    it('vangt prijs, Untappd, ontbrekend bier en een te lange header', () => {
        const f = controleerPost({ ...goed, header: 'Een veel te lange header voor op de foto', tekst: 'Kessemus voor € 4,50, hoog op Untappd.' }, TESTLEVERING);
        expect(f).toEqual(expect.arrayContaining(['prijs genoemd', 'Untappd genoemd', `"Shepard's Haze" niet genoemd`]));
        expect(f.some((x) => x.startsWith('header is'))).toBe(true);
    });
    it('bijschrift eindigt met slotzin en hashtags', () => {
        expect(bijschrift(goed)).toMatch(/Geniet, maar drink met mate\. Niet onder de 18\.\n\n#hopandbites/);
    });
    it('carrousel: één slide per bier, 1080 × 1350', async () => {
        const f = await testfoto('x', 'blik');
        const { slides, meldingen } = await tekenPost(TESTLEVERING, goed.header, [f, f]);
        expect(slides).toHaveLength(2);
        expect(slides.map(pngMaat)).toEqual([{ w: POST_W, h: POST_H }, { w: POST_W, h: POST_H }]);
        expect(meldingen).toEqual([]);
    });
});

describe('Content-ketting', () => {
    it('één test-levering: alle concepten, reviewer in orde', async () => {
        const u = await maakLevering(TESTLEVERING, hulp);
        expect(u.review).toEqual([]);
        expect(u.overgeslagen).toEqual([]);
        expect(u.concepten.map((c) => `${c.soort}:${c.product_sleutel ?? '-'}`).sort()).toEqual([
            'bierkaart:test-kessemus', 'bierkaart:test-shepards-haze', 'kaartje:-', 'kaartje:test-kessemus', 'kaartje:test-shepards-haze',
            'kassa:test-kessemus', 'kassa:test-shepards-haze', 'post:-', 'quiz:-', 'site:test-kessemus', 'site:test-shepards-haze',
        ]);
    });
    it('ontbrekend vakje: overgeslagen en door de reviewer gemeld', async () => {
        const u = await maakLevering([kessemus, metVak(haze, 'cijfer', 'leeg')], hulp);
        expect(u.overgeslagen).toEqual([{ product: "Shepard's Haze", maker: 'bierkaart', vakjes: ['cijfer'] }]);
        expect(u.review).toContain("Shepard's Haze: geen bierkaart");
    });
    it('reviewer: kassa die actief staat is fout', async () => {
        const u = await maakLevering([kessemus], hulp);
        const kassa = u.concepten.find((c) => c.soort === 'kassa')!;
        (kassa.inhoud as { artikel: { actief: boolean } }).artikel.actief = true;
        expect(reviewer([kessemus], u.concepten)).toContain('Kassa-artikel · Kessemus: staat actief of op een kanaal');
    });
});

describe('Opslaan', () => {
    /** Nep-Supabase die bijhoudt welke tabellen en buckets geraakt worden. */
    function nep(rijen: { id: string; soort: string; product_sleutel: string | null; status: string }[] = [], tussendoor = false) {
        const tabellen = new Set<string>(), buckets = new Set<string>(), log: string[] = [];
        const sb = {
            from(t: string) {
                tabellen.add(t);
                return {
                    select: () => ({ eq: () => ({ eq: async () => ({ data: rijen, error: null }) }) }),
                    insert: async (r: { soort: string }) => { log.push(`insert ${r.soort}`); return { error: null }; },
                    update: (r: { soort: string }) => {
                        const q = { eq: () => q, select: async () => { log.push(`update ${r.soort}`); return { data: tussendoor ? [] : [{ id: '2' }], error: null }; } };
                        return q;
                    },
                };
            },
            storage: { from(b: string) { buckets.add(b); return { upload: async () => ({ error: null }) }; } },
        };
        return { sb: sb as never, tabellen, buckets, log };
    }
    it('schrijft alleen in kantoor_concepten en de eigen bucket', async () => {
        const u = await maakLevering(TESTLEVERING, hulp);
        const n = nep();
        const r = await bewaarLevering(n.sb, { organizationId: 'org', leveringSleutel: 'proef' }, u);
        expect(r).toEqual({ nieuw: 11, bijgewerkt: 0, vastgezet: 0 });
        expect([...n.tabellen]).toEqual(['kantoor_concepten']);
        expect([...n.buckets]).toEqual(['kantoor-concepten']);
    });
    it('nog eens opslaan werkt bij; goedgekeurd blijft staan', async () => {
        const u = await maakLevering(TESTLEVERING, hulp);
        const n = nep([
            { id: '1', soort: 'post', product_sleutel: null, status: 'goedgekeurd' },
            { id: '2', soort: 'quiz', product_sleutel: null, status: 'concept' },
        ]);
        const r = await bewaarLevering(n.sb, { organizationId: 'org', leveringSleutel: 'proef' }, u);
        expect(r).toEqual({ nieuw: 9, bijgewerkt: 1, vastgezet: 1 });
        expect(n.log).toContain('update quiz');
        expect(n.log).not.toContain('update post');
    });
    it('keurt Mathijs goed terwijl het bestand omhoog gaat, dan telt het niet als bijgewerkt', async () => {
        const u = await maakLevering(TESTLEVERING, hulp);
        const n = nep([{ id: '2', soort: 'quiz', product_sleutel: null, status: 'concept' }], true);
        expect(await bewaarLevering(n.sb, { organizationId: 'org', leveringSleutel: 'proef' }, u)).toEqual({ nieuw: 10, bijgewerkt: 0, vastgezet: 1 });
    });
});
