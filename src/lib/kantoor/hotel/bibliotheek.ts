/**
 * De bibliotheek van het kantoor: één plek met jouw regels, waar elke kamer uit
 * leest. Bron: het besluitenboek in het plandoc (Tab 1, huisregels en
 * "Besloten op 20 december"). Pas het hier aan als jij een regel verandert.
 */
export interface Plank { titel: string; regels: string[] }

export const BIBLIOTHEEK: Plank[] = [
    {
        titel: 'Wie beslist',
        regels: [
            'Jij bent de CEO. Er is geen AI-baas en er zijn geen AI-managers.',
            'Een manager is software: hij zet de klussen in de juiste volgorde, maar denkt en beslist niet.',
            'Software waar het kan, AI waar het moet.',
        ],
    },
    {
        titel: 'Harde regels',
        regels: [
            'Niets gaat live, wordt besteld, gemaild of gepubliceerd zonder jouw akkoord.',
            'Een factuur verandert nooit de voorraad. Alleen jouw aftik bij het uitpakken doet dat.',
            'Besteld, gefactureerd, ontvangen en verkoopbaar zijn vier aparte stappen.',
            'Barcodes koppel jij zelf bij het uitpakken. Tot je scan blijft het barcodevak leeg.',
            'Allergenen vult nooit AI in.',
            'AI omschrijft of tekent geen etiket. Het etiket komt uit een echte bron of uit jouw foto.',
            'Geen Untappd-score of -logo, nergens. Wel het eigen Hop & Bites-cijfer, dat jij vastzet.',
            'Bij betaalde AI eerst één test, nooit tientallen keren.',
            'Een vakje dat niet te vinden is, blijft leeg en wordt gemeld. Nooit gokken.',
            'Een nieuwe ketting draait eerst twee weken in de schaduwmodus.',
        ],
    },
    {
        titel: 'Bier en prijzen',
        regels: [
            'Bier samen rond 40% marge na btw; per bier mag het afwijken.',
            'Mooie prijzen eindigen op ,00, ,25, ,50, ,75 of ,95; altijd de dichtstbijzijnde.',
            'Winkelprijs liefst niet boven €5; hooguit 2 grote blikken tot €6,50.',
            'Drank in de winkel maximaal 15% alcohol.',
            'Untappd liefst boven 3,7, maar een uitschieter mag als hij in het palet past. Geen Duvel zelf. Tank 7 blijft altijd.',
        ],
    },
    {
        titel: 'Huisstijl',
        regels: [
            'Posts altijd met een header en het logo bovenaan in het midden.',
            'Posters voor aan de muur zijn tijdloos: geen prijzen, geen openingsdagen.',
            'A4’s om zelf te printen liefst zwart-wit.',
        ],
    },
    {
        titel: 'Akkoordniveaus',
        regels: [
            '0 · Vrij: intern concept, niemand buiten het kantoor ziet het.',
            '1 · Lijst: één keuze op het ochtendlijstje (07:00, hooguit drie keuzes A, B of C).',
            '2 · Los: per stuk, met bedrag of ontvanger erbij.',
            '3 · Alleen jij: allergenen, barcode scannen, ontvangst aftikken, cijfer vastzetten, btw indienen.',
        ],
    },
];
