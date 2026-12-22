/** Verzonnen testgegevens voor onderdeel 2: etiket, fiche en vaste AI-antwoorden voor Schoonoorder Blond. Niets hiervan bestaat echt. */
import type { AiBron } from './aitaak';

export const ETIKET: AiBron = { id: 'etiket', soort: 'etiketfoto', tekst: 'SCHOONOORDER BLOND\nBrouwerij Test\nBlond bier\n33 cl  alc. 5,5% vol' };
export const FICHE: AiBron = { id: 'fiche', soort: 'fiche van de brouwer', tekst: 'Brouwerij Test, Schoonoord\nSchoonoorder Blond\nStijl: blond\nSmaak: fris en licht bitter, met wat citrus.\nHerkomst: Nederland' };
export const BRONNEN = [ETIKET, FICHE];

export const AI_FEITEN = JSON.stringify({
    brouwer: { w: 'Brouwerij Test', bron: 'etiket', p: 1, r: 2 }, stijl: { w: 'blond', bron: 'fiche', p: 1, r: 3 }, inhoud_cl: { w: 33, bron: 'etiket', p: 1, r: 4 },
    herkomst: { w: 'Nederland', bron: 'fiche', p: 1, r: 5 }, alcohol_pct: { w: 5.5, bron: 'etiket', p: 1, r: 4 },
});
export const AI_SMAAK = JSON.stringify({ tekst: 'Volgens de brouwer een fris blond bier. Licht bitter, met wat citrus.', toonbankzin: 'Een fris blond met een licht bitter randje.', bronnen: [{ bron: 'fiche', p: 1, r: 4 }] });
export const GERECHTEN = [{ id: 'g1', naam: 'Pulled pork' }, { id: 'g2', naam: 'Buikspek' }, { id: 'g3', naam: 'Droge worst' }, { id: 'g4', naam: 'Coleslaw' }, { id: 'g5', naam: 'Spareribs' }];
export const AI_COMBINATIE = JSON.stringify({ keuze: 'g1', alternatief: 'g2', waarom: 'Het frisse bier snijdt door het vet van het vlees.' });
export const AI_WEBTEKST = JSON.stringify({ tekst: 'Schoonoorder Blond is een fris blond bier van Brouwerij Test uit Nederland. Licht bitter, met wat citrus. In de fles van 33 cl, met 5,5% alcohol. Lekker bij pulled pork.' });
