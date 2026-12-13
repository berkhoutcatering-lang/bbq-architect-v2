/**
 * Speedy System — de startset zoals bedacht op 13-12-2026 (sheet "100 producten
 * Hop & Bites", tabs Prijzen en Speedy System). Prijzen: Kroon 20-10-2026,
 * Hummel 10-12-2026. Alles is daarna in de app aan te passen; deze set wordt
 * alleen geladen als er nog niets staat.
 */
import type { BouwsteenSoort, Tak } from './rekenen';

export const START_GRONDSTOFFEN: { naam: string; leverancier: string; prijs_per_kg_cents: number; prijs_datum: string }[] = [
    { naam: 'Varkensnek zonder been', leverancier: 'Kroon', prijs_per_kg_cents: 587, prijs_datum: '2026-10-20' },
    { naam: 'Buik zonder been', leverancier: 'Kroon', prijs_per_kg_cents: 512, prijs_datum: '2026-10-20' },
    { naam: 'Metvlees 70/30', leverancier: 'Kroon', prijs_per_kg_cents: 445, prijs_datum: '2026-10-20' },
    { naam: 'Gehakt rund/varken half-half', leverancier: 'Kroon', prijs_per_kg_cents: 731, prijs_datum: '2026-10-20' },
    { naam: 'Kipdij', leverancier: 'Hummel', prijs_per_kg_cents: 593, prijs_datum: '2026-12-10' },
    { naam: 'Kipfilet halve met haas', leverancier: 'Hummel', prijs_per_kg_cents: 639, prijs_datum: '2026-12-10' },
    { naam: 'Kipschnitzel (diepvries)', leverancier: 'Hummel', prijs_per_kg_cents: 640, prijs_datum: '2026-12-10' },
    { naam: 'Kip grillworst', leverancier: 'Hummel', prijs_per_kg_cents: 520, prijs_datum: '2026-12-10' },
    { naam: 'Kipgehaktbal 120 g', leverancier: 'Hummel', prijs_per_kg_cents: 558, prijs_datum: '2026-12-10' },
];

export const START_BOUWSTENEN: { naam: string; soort: BouwsteenSoort; kosten_per_stuk_cents: number; herkomst: 'zelf' | 'inkoop'; notitie?: string }[] = [
    { naam: 'Klassiek', soort: 'smaak', kosten_per_stuk_cents: 4, herkomst: 'inkoop', notitie: 'Zout, peper, paprika (Verstegen of Van Beekum)' },
    { naam: 'BBQ', soort: 'smaak', kosten_per_stuk_cents: 6, herkomst: 'zelf', notitie: 'Eigen BBQ-saus, mild rokerig' },
    { naam: 'Honing-knoflook', soort: 'smaak', kosten_per_stuk_cents: 6, herkomst: 'zelf' },
    { naam: 'Ketjap', soort: 'smaak', kosten_per_stuk_cents: 5, herkomst: 'zelf', notitie: 'Ketjap, beetje gember' },
    { naam: 'Gyros', soort: 'smaak', kosten_per_stuk_cents: 5, herkomst: 'inkoop', notitie: 'Mild, geen pit' },
    { naam: 'Pizza', soort: 'smaak', kosten_per_stuk_cents: 4, herkomst: 'zelf', notitie: 'Tomaat, oregano' },
    { naam: 'Kaas 15 g', soort: 'vulling', kosten_per_stuk_cents: 14, herkomst: 'inkoop', notitie: 'Jong belegen of cheddar, ca. € 9/kg' },
    { naam: 'Spek 20 g', soort: 'wikkel', kosten_per_stuk_cents: 10, herkomst: 'zelf', notitie: 'Eigen buik, dun gesneden' },
    { naam: 'Pekel nek', soort: 'pekel', kosten_per_stuk_cents: 1, herkomst: 'zelf', notitie: 'Natte pekel, 1 tot 2 dagen, geen injectie' },
    { naam: 'Gehaktkruiden', soort: 'overig', kosten_per_stuk_cents: 2, herkomst: 'inkoop' },
    { naam: 'Darm', soort: 'overig', kosten_per_stuk_cents: 2, herkomst: 'inkoop' },
    { naam: 'Smoker-rub buikspek', soort: 'rub', kosten_per_stuk_cents: 4, herkomst: 'zelf', notitie: 'Eigen receptuur (Rubboek)' },
    { naam: 'Rook en hout', soort: 'overig', kosten_per_stuk_cents: 5, herkomst: 'zelf' },
];

export const START_PRODUCTEN: {
    naam: string; tak: Tak; grondstof: string; gram_rauw: number; seconden: number; prijs_incl_cents: number;
    bouwstenen: string[]; thuis: string;
}[] = [
    { naam: 'Procureursteak klassiek', tak: 'basis', grondstof: 'Varkensnek zonder been', gram_rauw: 97, seconden: 15, prijs_incl_cents: 150, bouwstenen: ['Pekel nek', 'Klassiek'], thuis: 'Pan, BBQ, gourmet' },
    { naam: 'Procureursteak BBQ', tak: 'basis', grondstof: 'Varkensnek zonder been', gram_rauw: 97, seconden: 15, prijs_incl_cents: 150, bouwstenen: ['Pekel nek', 'BBQ'], thuis: 'Pan, BBQ, gourmet' },
    { naam: 'Procureursteak gyros', tak: 'basis', grondstof: 'Varkensnek zonder been', gram_rauw: 97, seconden: 15, prijs_incl_cents: 150, bouwstenen: ['Pekel nek', 'Gyros'], thuis: 'Pan, BBQ, gourmet' },
    { naam: 'Speklap klassiek', tak: 'basis', grondstof: 'Buik zonder been', gram_rauw: 105, seconden: 10, prijs_incl_cents: 150, bouwstenen: ['Klassiek'], thuis: 'Pan, BBQ, gourmet' },
    { naam: 'Speklap honing-knoflook', tak: 'basis', grondstof: 'Buik zonder been', gram_rauw: 105, seconden: 10, prijs_incl_cents: 150, bouwstenen: ['Honing-knoflook'], thuis: 'Pan, BBQ, gourmet' },
    { naam: 'Buikspek van de smoker BBQ', tak: 'smoker', grondstof: 'Buik zonder been', gram_rauw: 135, seconden: 15, prijs_incl_cents: 225, bouwstenen: ['Smoker-rub buikspek', 'Rook en hout', 'BBQ'], thuis: 'Oven, airfryer' },
    { naam: 'Buikspek van de smoker ketjap', tak: 'smoker', grondstof: 'Buik zonder been', gram_rauw: 135, seconden: 15, prijs_incl_cents: 225, bouwstenen: ['Smoker-rub buikspek', 'Rook en hout', 'Ketjap'], thuis: 'Oven, airfryer' },
    { naam: 'Kipdij honing-knoflook', tak: 'basis', grondstof: 'Kipdij', gram_rauw: 105, seconden: 10, prijs_incl_cents: 175, bouwstenen: ['Honing-knoflook'], thuis: 'Pan, oven, BBQ' },
    { naam: 'Kipdij ketjap', tak: 'basis', grondstof: 'Kipdij', gram_rauw: 105, seconden: 10, prijs_incl_cents: 175, bouwstenen: ['Ketjap'], thuis: 'Pan, oven, BBQ' },
    { naam: 'Kipdij gyros', tak: 'basis', grondstof: 'Kipdij', gram_rauw: 105, seconden: 10, prijs_incl_cents: 175, bouwstenen: ['Gyros'], thuis: 'Pan, oven, BBQ' },
    { naam: 'Kipdij gevuld met kaas, in spek', tak: 'plus', grondstof: 'Kipdij', gram_rauw: 105, seconden: 45, prijs_incl_cents: 275, bouwstenen: ['Klassiek', 'Kaas 15 g', 'Spek 20 g'], thuis: 'Oven, BBQ' },
    { naam: 'Kipfilet honing-knoflook', tak: 'basis', grondstof: 'Kipfilet halve met haas', gram_rauw: 108, seconden: 15, prijs_incl_cents: 195, bouwstenen: ['Honing-knoflook'], thuis: 'Pan, gourmet' },
    { naam: 'Kipfilet gyros', tak: 'basis', grondstof: 'Kipfilet halve met haas', gram_rauw: 108, seconden: 15, prijs_incl_cents: 195, bouwstenen: ['Gyros'], thuis: 'Pan, gourmet' },
    { naam: 'Kipfilet ketjap', tak: 'basis', grondstof: 'Kipfilet halve met haas', gram_rauw: 108, seconden: 15, prijs_incl_cents: 195, bouwstenen: ['Ketjap'], thuis: 'Pan, gourmet' },
    { naam: 'Slavink klassiek', tak: 'basis', grondstof: 'Metvlees 70/30', gram_rauw: 80, seconden: 20, prijs_incl_cents: 150, bouwstenen: ['Gehaktkruiden', 'Spek 20 g'], thuis: 'Pan, BBQ' },
    { naam: 'Slavink BBQ', tak: 'basis', grondstof: 'Metvlees 70/30', gram_rauw: 80, seconden: 20, prijs_incl_cents: 150, bouwstenen: ['Gehaktkruiden', 'Spek 20 g', 'BBQ'], thuis: 'Pan, BBQ' },
    { naam: 'Gehaktbal klassiek', tak: 'basis', grondstof: 'Metvlees 70/30', gram_rauw: 100, seconden: 10, prijs_incl_cents: 150, bouwstenen: ['Gehaktkruiden'], thuis: 'Pan, oven' },
    { naam: 'Gehaktbal pizza', tak: 'plus', grondstof: 'Metvlees 70/30', gram_rauw: 100, seconden: 30, prijs_incl_cents: 250, bouwstenen: ['Gehaktkruiden', 'Kaas 15 g', 'Pizza'], thuis: 'Oven' },
    { naam: 'Braadworst klassiek', tak: 'basis', grondstof: 'Metvlees 70/30', gram_rauw: 100, seconden: 10, prijs_incl_cents: 150, bouwstenen: ['Gehaktkruiden', 'Darm'], thuis: 'Pan, BBQ' },
    { naam: 'Braadworst BBQ', tak: 'basis', grondstof: 'Metvlees 70/30', gram_rauw: 100, seconden: 10, prijs_incl_cents: 150, bouwstenen: ['Gehaktkruiden', 'Darm', 'BBQ'], thuis: 'Pan, BBQ' },
    { naam: 'Worst open rug met kaas, in spek', tak: 'plus', grondstof: 'Metvlees 70/30', gram_rauw: 100, seconden: 45, prijs_incl_cents: 250, bouwstenen: ['Gehaktkruiden', 'Darm', 'Kaas 15 g', 'Spek 20 g', 'BBQ'], thuis: 'Oven, BBQ' },
    { naam: 'Burger klassiek', tak: 'basis', grondstof: 'Gehakt rund/varken half-half', gram_rauw: 102, seconden: 10, prijs_incl_cents: 195, bouwstenen: ['Gehaktkruiden'], thuis: 'Pan, BBQ' },
    { naam: 'Burger pizza', tak: 'plus', grondstof: 'Gehakt rund/varken half-half', gram_rauw: 102, seconden: 30, prijs_incl_cents: 275, bouwstenen: ['Gehaktkruiden', 'Kaas 15 g', 'Pizza'], thuis: 'Pan, oven' },
    { naam: 'Kipschnitzel', tak: 'inkoop', grondstof: 'Kipschnitzel (diepvries)', gram_rauw: 100, seconden: 5, prijs_incl_cents: 175, bouwstenen: [], thuis: 'Pan, airfryer' },
    { naam: 'Kip grillworst', tak: 'inkoop', grondstof: 'Kip grillworst', gram_rauw: 100, seconden: 5, prijs_incl_cents: 150, bouwstenen: [], thuis: 'Pan, BBQ' },
    { naam: 'Kipgehaktbal', tak: 'inkoop', grondstof: 'Kipgehaktbal 120 g', gram_rauw: 120, seconden: 5, prijs_incl_cents: 175, bouwstenen: [], thuis: 'Pan, oven' },
];
