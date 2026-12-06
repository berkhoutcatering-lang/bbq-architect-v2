// De kleuren van de souschef op één plek: het donkere keukenscherm en de kleur
// van de telefoonbalk. (De telefoonapp zelf haalt ze uit souschef.module.css.)
// Ontwerp: borden "Advies · keukenscherm" en "Advies · telefoon".

export const KEUKEN = {
    bg: '#111214', kaart: '#1c1d21', knop: '#2c2d32', rand: '#3a3b40',
    wit: '#ffffff', grijs: '#a1a1a6', zacht: '#c7c7cc', stil: '#8e8e93', klaar: '#5d5d62',
    oranje: '#f5a524', groen: '#30b05a',
} as const;

/** Kleur van de statusbalk van de telefoon, licht en donker. */
export const TELEFOON_BALK = { licht: '#ffffff', donker: '#111214' } as const;
