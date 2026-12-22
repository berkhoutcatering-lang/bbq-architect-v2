/**
 * Opgenomen antwoorden voor de test-levering, zodat tests en de proef zonder
 * betaalde aanroep draaien. Gemaakt op 20-12-2026 door Claude in de chat, met
 * precies quizPrompt() en postPrompt() op TESTLEVERING. Geen echte
 * API-aanroep: die doet de proef pas met ?echt=1 (één keer per maker).
 */
import type { VraagClaude } from './quiz';

export const OPGENOMEN_QUIZ = JSON.stringify({
    titel: 'Nieuw van De Meteoor',
    vragen: [
        { vraag: 'Uit welk dorp komt brouwerij De Meteoor?', opties: ['Vriezenveen', 'Schoonoord', 'Overdinkel', 'Rijssen'], juist: 0, uitleg: 'De Meteoor brouwt in Vriezenveen.', bron: { product: 'test-kessemus', vakje: 'verhaal' } },
        { vraag: 'Welke bierstijl is Kessemus?', opties: ['Tripel', 'Quadrupel', 'Stout', 'Saison'], juist: 1, uitleg: 'Kessemus is een quadrupel: vol en warm.', bron: { product: 'test-kessemus', vakje: 'stijl' } },
        { vraag: "Hoeveel alcohol zit er in Shepard's Haze?", opties: ['6%', '8,5%', '10%', '12%'], juist: 2, uitleg: "Shepard's Haze heeft 10% alcohol.", bron: { product: 'test-shepards-haze', vakje: 'alcoholPct' } },
        { vraag: "Waar zit Shepard's Haze in?", opties: ['Fles', 'Blik', 'Fust', 'Beugelfles'], juist: 1, uitleg: "Shepard's Haze komt in een blik van 44 cl.", bron: { product: 'test-shepards-haze', vakje: 'verpakking' } },
        { vraag: "Welk fruit proef je in Shepard's Haze?", opties: ['Kers', 'Mango', 'Citroen', 'Appel'], juist: 1, uitleg: 'Mango, passievrucht en ananas: sappig en romig.', bron: { product: 'test-shepards-haze', vakje: 'smaaktekst' } },
        { vraag: 'Waar past Kessemus goed bij?', opties: ['Spareribs van de smoker', 'Gerookte zalm', 'Een kaasplank', 'Oesters'], juist: 0, uitleg: 'Het warme zoet van karamel en rozijn past bij spareribs van de smoker.', bron: { product: 'test-kessemus', vakje: 'combinatie' } },
    ],
});

export const OPGENOMEN_POST = JSON.stringify({
    header: 'Vers binnen van De Meteoor',
    tekst: "Nieuw in het schap: twee bieren van De Meteoor. Kessemus is een quadrupel, vol en warm, met karamel en rozijn. Die drink je bij spareribs van de smoker. Shepard's Haze is een triple NEIPA in een blik van 44 cl: sappig, met mango en passievrucht. Die zet je naast de piri-piri chicken. Vraag gerust welke bij jouw vlees past.",
    hashtags: ['hopandbites', 'speciaalbier', 'demeteoor', 'schoonoord', 'bierenvlees'],
});

/** Geeft de opgenomen antwoorden terug in plaats van Claude te vragen. Kost niets. */
export const opgenomenClaude: VraagClaude = async (prompt) => ({
    tekst: prompt.includes('quizronde') ? OPGENOMEN_QUIZ : OPGENOMEN_POST,
    invoer: 0,
    uitvoer: 0,
});
