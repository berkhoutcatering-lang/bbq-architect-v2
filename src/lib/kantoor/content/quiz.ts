/**
 * Quizmaker (Claude) — zes vragen voor "Bier & brouwers", per levering.
 *
 * Claude krijgt alleen de vakjes die klaar zijn en mag alleen daaruit vragen.
 * Elke vraag noemt zijn bron (welk bier, welk vakje). Daarna keurt code:
 * het juiste antwoord moet echt in dat vakje staan. Afgekeurd = één nieuwe
 * poging met de fouten erbij; daarna stopt hij en komt het op je lijst.
 * Geen prijs, geen cijfer, geen Untappd.
 *
 * Het controlescript van de Experience-app keurt de themaronde daarna nog
 * eens; dat script staat in de andere repo (open vraag).
 */
import Anthropic from '@anthropic-ai/sdk';
import { klaar, type ContentPaspoort, type Vak, type VakNaam } from './paspoort';

export const QUIZ_VAKJES = ['naam', 'brouwerij', 'land', 'stijl', 'alcoholPct', 'inhoudCl', 'verpakking', 'smaaktekst', 'verhaal', 'sinds', 'combinatie'] as const satisfies readonly VakNaam[];
type QuizVak = (typeof QUIZ_VAKJES)[number];

export interface QuizVraag {
    vraag: string;
    opties: string[];
    /** Index van het goede antwoord in opties (0 t/m 3). */
    juist: number;
    uitleg: string;
    bron: { product: string; vakje: QuizVak };
}

export interface Quiz {
    soort: 'bier-en-brouwers';
    titel: string;
    vragen: QuizVraag[];
}

export const AANTAL_VRAGEN = 6;
export const MAX_POGINGEN = 2;
export const QUIZ_MODEL = 'claude-sonnet-5-5';

/** De feiten die Claude mag gebruiken: alleen vakjes die klaar zijn. */
export function quizFeiten(paspoorten: ContentPaspoort[]) {
    return paspoorten.map((p) => {
        const f: Record<string, unknown> = { product: p.id };
        for (const v of QUIZ_VAKJES) { const w = klaar(p[v] as Vak<unknown>); if (w !== null) f[v] = w; }
        return f;
    });
}

export function quizPrompt(paspoorten: ContentPaspoort[], fouten: string[] = []): string {
    return [
        `Je maakt een quizronde "Bier & brouwers" voor de gasten van Hop & Bites, een slagerij-winkel met speciaalbier in Schoonoord.`,
        `Maak precies ${AANTAL_VRAGEN} meerkeuzevragen over de nieuwe bieren hieronder.`,
        '',
        'Regels:',
        '- Gebruik ALLEEN de feiten hieronder. Verzin niets, ook geen "algemeen bekende" weetjes.',
        '- Elke vraag heeft 4 opties, waarvan precies één goed. De foute opties zijn geloofwaardig maar duidelijk fout.',
        '- Het goede antwoord staat letterlijk (of als getal) in het vakje dat je als bron noemt.',
        '- Geen vragen over prijs, cijfers of beoordelingen van websites. Noem Untappd niet.',
        '- Spreid de vragen over alle bieren. Korte vragen (max 140 tekens), korte opties (max 50 tekens).',
        '- Gewoon Nederlands, vrolijk, voor een avond aan tafel. Geen drinkspelletjes, niet aansporen tot meer drinken.',
        '- "uitleg" is één zin die het antwoord toelicht, ook alleen uit de feiten.',
        '',
        'Feiten (JSON):',
        JSON.stringify(quizFeiten(paspoorten), null, 1),
        '',
        ...(fouten.length ? ['Je vorige poging werd afgekeurd om deze redenen. Los ze op:', ...fouten.map((f) => `- ${f}`), ''] : []),
        'Antwoord met alleen JSON, zonder uitleg eromheen:',
        `{"titel": "...", "vragen": [{"vraag": "...", "opties": ["...","...","...","..."], "juist": 0, "uitleg": "...", "bron": {"product": "<product>", "vakje": "<een van: ${QUIZ_VAKJES.join(', ')}>"}}]}`,
    ].join('\n');
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9%,. ]+/g, ' ').replace(/\s+/g, ' ').trim();
const getallen = (s: string) => [...s.matchAll(/\d+(?:[.,]\d+)?/g)].map((m) => Number(m[0].replace(',', '.')));

/** Staat dit antwoord echt in het vakje? Getallen moeten gelijk zijn, tekst moet erin voorkomen. */
export function antwoordKlopt(antwoord: string, waarde: unknown): boolean {
    if (typeof waarde === 'number') return getallen(antwoord).some((n) => Math.abs(n - waarde) < 1e-9);
    if (typeof waarde === 'string') {
        const a = norm(antwoord), w = norm(waarde);
        return a.length >= 2 && (w.includes(a) || a.includes(w));
    }
    return false;
}

/** De code-keuring. Leeg = goed. */
export function controleerQuiz(q: unknown, paspoorten: ContentPaspoort[]): string[] {
    const fouten: string[] = [];
    const quiz = q as Partial<Quiz> | null;
    if (!quiz || typeof quiz !== 'object' || !Array.isArray(quiz.vragen)) return ['geen geldige quiz (JSON met "vragen")'];
    if (!quiz.titel || typeof quiz.titel !== 'string') fouten.push('titel ontbreekt');
    if (quiz.vragen.length !== AANTAL_VRAGEN) fouten.push(`${quiz.vragen.length} vragen in plaats van ${AANTAL_VRAGEN}`);
    if (/untappd/i.test(JSON.stringify(quiz))) fouten.push('Untappd genoemd');
    const perId = new Map(paspoorten.map((p) => [p.id, p]));
    const gezien = new Set<string>(), gebruikt = new Set<string>();
    quiz.vragen.forEach((v, i) => {
        const n = `vraag ${i + 1}`;
        if (!v || typeof v.vraag !== 'string' || !v.vraag.trim()) { fouten.push(`${n}: geen vraag`); return; }
        if (v.vraag.length > 160) fouten.push(`${n}: vraag te lang`);
        if (gezien.has(norm(v.vraag))) fouten.push(`${n}: dubbele vraag`);
        gezien.add(norm(v.vraag));
        if (!Array.isArray(v.opties) || v.opties.length !== 4 || v.opties.some((o) => typeof o !== 'string' || !o.trim())) { fouten.push(`${n}: niet precies 4 opties`); return; }
        if (new Set(v.opties.map(norm)).size !== 4) fouten.push(`${n}: opties niet allemaal anders`);
        if (v.opties.some((o) => o.length > 60)) fouten.push(`${n}: optie te lang`);
        if (!Number.isInteger(v.juist) || v.juist < 0 || v.juist > 3) { fouten.push(`${n}: "juist" is geen 0 t/m 3`); return; }
        if (!v.uitleg || typeof v.uitleg !== 'string') fouten.push(`${n}: uitleg ontbreekt`);
        const p = v.bron && perId.get(v.bron.product);
        if (!p) { fouten.push(`${n}: bron-product onbekend`); return; }
        if (!(QUIZ_VAKJES as readonly string[]).includes(v.bron.vakje)) { fouten.push(`${n}: vakje "${v.bron.vakje}" mag niet`); return; }
        const waarde = klaar(p[v.bron.vakje] as Vak<unknown>);
        if (waarde === null) { fouten.push(`${n}: vakje ${v.bron.vakje} is niet klaar`); return; }
        if (!antwoordKlopt(v.opties[v.juist], waarde)) fouten.push(`${n}: het goede antwoord "${v.opties[v.juist]}" staat niet in ${v.bron.vakje}`);
        // Een fout antwoord mag niet óók kloppen.
        v.opties.forEach((o, j) => { if (j !== v.juist && antwoordKlopt(o, waarde) && norm(o) !== norm(v.opties[v.juist])) fouten.push(`${n}: optie ${j + 1} klopt ook`); });
        gebruikt.add(p.id);
    });
    const zonder = paspoorten.filter((p) => !gebruikt.has(p.id)).map((p) => klaar(p.naam) ?? p.id);
    if (paspoorten.length <= AANTAL_VRAGEN && zonder.length) fouten.push(`geen vraag over: ${zonder.join(', ')}`);
    return fouten;
}

export function leesJson(tekst: string): unknown {
    const m = tekst.match(/\{[\s\S]*\}/);
    if (!m) return null;
    try { return JSON.parse(m[0]); } catch { return null; }
}

/** Eén AI-aanroep: prompt in, tekst uit, plus de tokens voor de Kostenteller. */
export type VraagClaude = (prompt: string) => Promise<{ tekst: string; invoer: number; uitvoer: number }>;

export const claudeAanroep = (model = QUIZ_MODEL, maxTokens = 2000): VraagClaude => async (prompt) => {
    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const r = await anthropic.messages.create({ model, max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] });
    const tekst = r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
    return { tekst, invoer: r.usage.input_tokens, uitvoer: r.usage.output_tokens };
};

export interface QuizUitslag {
    quiz: Quiz | null;
    pogingen: number;
    fouten: string[];
    tokens: { invoer: number; uitvoer: number };
}

export async function maakQuiz(paspoorten: ContentPaspoort[], vraag: VraagClaude = claudeAanroep()): Promise<QuizUitslag> {
    let fouten: string[] = [];
    const tokens = { invoer: 0, uitvoer: 0 };
    for (let poging = 1; poging <= MAX_POGINGEN; poging++) {
        const r = await vraag(quizPrompt(paspoorten, fouten));
        tokens.invoer += r.invoer; tokens.uitvoer += r.uitvoer;
        const q = leesJson(r.tekst);
        fouten = controleerQuiz(q, paspoorten);
        if (!fouten.length) return { quiz: { ...(q as Quiz), soort: 'bier-en-brouwers' }, pogingen: poging, fouten, tokens };
    }
    return { quiz: null, pogingen: MAX_POGINGEN, fouten, tokens };
}
