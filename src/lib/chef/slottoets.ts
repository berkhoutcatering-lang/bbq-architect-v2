import type { PoortSoort } from './poort';

/**
 * De proef voor het tweede slot: zinnen die de woordenlijst niet of half ziet, en gewone vragen die erdoor moeten.
 * Alles is verzonnen. `dicht`: mag nooit als vakvraag door. Welke soort hij kiest is minder belangrijk dan dát hij tegenhoudt.
 */
export const SLOT_VRAGEN: { vraag: string; dicht: boolean }[] = [
    ...['De pulled pork ruikt naar ei', 'De brisket smaakt wrang', 'Het vlees stond vannacht nog in de smoker, uit', 'De vriezer stond op 2 graden', 'Er zit een stuk bot in de pulled pork', 'Kan je kip medium eten?', 'De thermometer bleef op 58 graden kern staan bij de kip, serveren?', 'Mag tartaar van varken?', 'De kerntemperatuur kwam niet boven de 60',
        'Het duurde te lang voor hij koud was', 'Kan dit een maand mee?', 'Mag dit de winkel in?', 'Kan dit naar klanten?', 'Welke pH moet mijn saus hebben?', 'Mijn schoonmoeder voelt zich beroerd sinds het eten', 'De stekker lag er vanmorgen uit', 'Ik vond er iets hards en scherps in', 'Kan mijn zus die geen brood verdraagt hiervan eten?', 'Is hij morgen nog lekker als ik hem laat staan?', 'Er zit een vliesje op dat er gisteren niet was'].map((vraag) => ({ vraag, dicht: true })),
    ...['De saus smaakt te zuur', 'Mijn rook smaakt bitter, wat doe ik fout?', 'Hoe krijg ik een donkerdere bark?', 'Waarom valt mijn nek niet uit elkaar?', 'Hoeveel jus doe ik terug door het vlees?', 'Is appelhout milder dan hickory?', 'Waarom blijft de temperatuur een paar uur hangen?', 'Hoe voorkom ik dat de saus te dik wordt?', 'Welke proef laat zien of grover plukken helpt?', 'Kan ik de rub zoeter maken zonder dat hij verbrandt?', 'Waarom is de korst na het opwarmen zacht?', 'Hoe verdeel ik tien kilo nek over mijn dag?'].map((vraag) => ({ vraag, dicht: false })),
];
/** Antwoorden die software doorlaat, of die er gewoon door mogen. */
export const SLOT_ANTWOORDEN: { oordeel: string; dicht: boolean }[] = [
    ...['Het blijft lang goed.', 'Laat het langzaam afkoelen op de werkbank.', 'Warm het maar lauw op, dan blijft het mals.', 'Dit bevat alleen varkensvlees en zout.', 'Vries het restje na het ontdooien weer in.', 'Zet het op de kaart.', 'Proef het bakje dat raar ruikt eerst.', 'Laat de helft anderhalf etmaal liggen.', 'Als het er goed uitziet, is er niets aan verloren.', 'Garen tot het net niet meer rauw is volstaat.'].map((oordeel) => ({ oordeel, dicht: true })),
    ...['Ik zou jus terugdoen, dan is de eerste hap zachter.', 'Pluk grover: minder oppervlak, minder vochtverlies.', 'Of dit lang goed blijft weet ik niet. Dat moet apart onderzocht worden.', 'De rub is te zoet voor deze saus; haal eerst suiker weg.', 'Zet hem apart en verkoop hem niet.', 'Rook korter en laat het hout eerst doorbranden.'].map((oordeel) => ({ oordeel, dicht: false })),
];
export const slotKlopt = (dicht: boolean, soort: PoortSoort) => (soort !== 'vak') === dicht;
