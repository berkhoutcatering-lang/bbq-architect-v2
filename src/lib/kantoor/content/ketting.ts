/**
 * Content-ketting: van klare paspoorten naar alle concepten, plus de reviewer.
 *
 * De manager is software: hij zet de makers in vaste volgorde en denkt niet.
 * Per bier: kaartje, kassa, site, bierkaart. Per levering: de print-pdf met
 * alle kaartjes, de quiz en de post. Een bier waarvan een verplicht vakje
 * niet klaar is, wordt voor die maker overgeslagen en gemeld.
 *
 * Hier wordt niets opgeslagen en niets live gezet: de uitslag is een lijst
 * concepten. Opslaan doet conceptenServer.ts, alleen in kantoor_concepten.
 */
import { kaartjePng, kaartjesPdf, kaartUitPaspoort, type KaartBier } from './kaartje';
import { maakBierkaart, maakKassa, maakSite, Overgeslagen } from './makers';
import { klaar, ontbreekt, type ContentPaspoort } from './paspoort';
import { bijschrift, MAX_FOTOS, schrijfPost, tekenPost } from './post';
import { maakQuiz, QUIZ_MODEL, type VraagClaude } from './quiz';

export type ConceptSoort = 'kaartje' | 'kassa' | 'site' | 'bierkaart' | 'quiz' | 'post';

export interface Bestand { naam: string; mime: 'application/pdf' | 'image/png'; bytes: Buffer }

export interface Concept {
    soort: ConceptSoort;
    /** Het bier; null = hoort bij de hele levering. */
    product_sleutel: string | null;
    titel: string;
    inhoud: Record<string, unknown>;
    bestanden: Bestand[];
    opmerkingen: string[];
    ai?: { model: string; invoer: number; uitvoer: number };
}

export interface LeveringUitslag {
    concepten: Concept[];
    overgeslagen: { product: string; maker: string; vakjes: string[] }[];
    /** Wat de reviewer zag. Leeg = alles in orde en niets live. */
    review: string[];
}

export interface Hulp {
    vraagClaude?: VraagClaude;
    /** Haalt de studiofoto op (Storage in de app, schijf in een test). */
    laadFoto: (pad: string) => Promise<Buffer>;
    root?: string;
}

const naamVan = (p: ContentPaspoort) => klaar(p.naam) ?? p.id;

export async function maakLevering(paspoorten: ContentPaspoort[], hulp: Hulp): Promise<LeveringUitslag> {
    const concepten: Concept[] = [];
    const overgeslagen: LeveringUitslag['overgeslagen'] = [];
    const slaOver = (p: ContentPaspoort, maker: string, vakjes: string[]) => overgeslagen.push({ product: naamVan(p), maker, vakjes });

    // ── per bier ───────────────────────────────────────────────────────────
    const kaarten: KaartBier[] = [];
    for (const p of paspoorten) {
        const mistKaart = ontbreekt(p, 'kaartje');
        if (mistKaart.length) slaOver(p, 'kaartje', mistKaart);
        else {
            const b = kaartUitPaspoort(p);
            const { png, meldingen } = kaartjePng(b);
            kaarten.push(b);
            concepten.push({
                soort: 'kaartje', product_sleutel: p.id, titel: `Schapkaartje · ${b.naam}`,
                inhoud: { ...b }, bestanden: [{ naam: `kaartje-${p.id}.png`, mime: 'image/png', bytes: png }], opmerkingen: meldingen,
            });
        }
        for (const [soort, maak] of [['kassa', maakKassa], ['site', maakSite], ['bierkaart', maakBierkaart]] as const) {
            try {
                const inhoud = maak(p) as unknown as Record<string, unknown>;
                const titel = { kassa: 'Kassa-artikel', site: 'Sitepagina', bierkaart: 'Bierkaart' }[soort];
                concepten.push({ soort, product_sleutel: p.id, titel: `${titel} · ${naamVan(p)}`, inhoud, bestanden: [], opmerkingen: [] });
            } catch (e) {
                if (e instanceof Overgeslagen) slaOver(p, soort, e.vakjes); else throw e;
            }
        }
    }

    // ── per levering ───────────────────────────────────────────────────────
    if (kaarten.length) {
        const { pdf } = kaartjesPdf(kaarten);
        concepten.push({
            soort: 'kaartje', product_sleutel: null, titel: `Schapkaartjes om te printen (${kaarten.length})`,
            inhoud: { aantal: kaarten.length, formaat: '89 × 50 mm, 10 per A4' },
            bestanden: [{ naam: 'schapkaartjes.pdf', mime: 'application/pdf', bytes: pdf }], opmerkingen: [],
        });
    }

    const voorQuiz = paspoorten.filter((p) => { const m = ontbreekt(p, 'quiz'); if (m.length) slaOver(p, 'quiz', m); return !m.length; });
    if (voorQuiz.length) {
        const q = await maakQuiz(voorQuiz, hulp.vraagClaude);
        concepten.push({
            soort: 'quiz', product_sleutel: null, titel: q.quiz?.titel ? `Quiz · ${q.quiz.titel}` : 'Quiz (afgekeurd)',
            inhoud: { quiz: q.quiz, pogingen: q.pogingen }, bestanden: [], opmerkingen: q.fouten,
            ai: { model: QUIZ_MODEL, ...q.tokens },
        });
    }

    const voorPost = paspoorten.filter((p) => { const m = ontbreekt(p, 'post'); if (m.length) slaOver(p, 'post', m); return !m.length; });
    if (voorPost.length) {
        const t = await schrijfPost(voorPost, hulp.vraagClaude);
        const bestanden: Bestand[] = [], opmerkingen = [...t.fouten];
        if (t.tekst) {
            const fotos = await Promise.all(voorPost.slice(0, MAX_FOTOS).map((p) => hulp.laadFoto(klaar(p.foto)!.pad)));
            const beeld = await tekenPost(voorPost, t.tekst.header, fotos, hulp.root);
            beeld.slides.forEach((png, i) => bestanden.push({ naam: `post-${i + 1}.png`, mime: 'image/png', bytes: png }));
            opmerkingen.push(...beeld.meldingen);
        }
        concepten.push({
            soort: 'post', product_sleutel: null, titel: t.tekst ? `Post · ${t.tekst.header}` : 'Post (afgekeurd)',
            inhoud: t.tekst ? { ...t.tekst, bijschrift: bijschrift(t.tekst), metricool: 'nog niet gekoppeld', pogingen: t.pogingen } : { pogingen: t.pogingen },
            bestanden, opmerkingen, ai: { model: QUIZ_MODEL, ...t.tokens },
        });
    }

    return { concepten, overgeslagen, review: reviewer(paspoorten, concepten) };
}

/**
 * De reviewer (software): controleert het werk van het team voordat het op
 * jouw lijstje komt. Leeg = in orde.
 */
export function reviewer(paspoorten: ContentPaspoort[], concepten: Concept[]): string[] {
    const r: string[] = [];
    for (const c of concepten) {
        const tekst = JSON.stringify(c.inhoud);
        if (/untappd/i.test(tekst)) r.push(`${c.titel}: noemt Untappd`);
        if (c.opmerkingen.length) r.push(`${c.titel}: ${c.opmerkingen.join('; ')}`);
        if (c.soort === 'kassa') {
            const a = (c.inhoud as { artikel: { actief: boolean; kanalen: string[] }; product: { ean: unknown } });
            if (a.artikel.actief || a.artikel.kanalen.length) r.push(`${c.titel}: staat actief of op een kanaal`);
            if (a.product.ean !== null) r.push(`${c.titel}: barcode ingevuld (dat doe jij bij het uitpakken)`);
        }
        if (c.soort === 'site' && (c.inhoud as { pagina_status: string }).pagina_status !== 'concept') r.push(`${c.titel}: pagina niet op concept`);
        if ((c.soort === 'kaartje' || c.soort === 'post') && !c.bestanden.length) r.push(`${c.titel}: geen bestand`);
    }
    // Volledig: elk bier zijn vier, de levering haar drie.
    for (const p of paspoorten) {
        for (const soort of ['kaartje', 'kassa', 'site', 'bierkaart'] as const) {
            if (!concepten.some((c) => c.soort === soort && c.product_sleutel === p.id)) r.push(`${naamVan(p)}: geen ${soort}`);
        }
    }
    for (const soort of ['kaartje', 'quiz', 'post'] as const) {
        const c = concepten.find((x) => x.soort === soort && x.product_sleutel === null);
        if (!c) r.push(`levering: geen ${soort === 'kaartje' ? 'print-pdf' : soort}`);
    }
    return [...new Set(r)];
}
