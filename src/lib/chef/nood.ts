/**
 * De meldregels van de NVWA, zelf nagelezen op de datum hieronder en in eigen woorden opgeschreven.
 * Verandert er iets bij de NVWA, dan geldt de pagina van de NVWA.
 */
const NVWA = 'https://www.nvwa.nl/onderwerpen/voedselveiligheid/melden-onveilige-levensmiddelen';
export const NAGELEZEN_OP = '2026-12-27';
export const MELDFORMULIER = 'https://mijn.nvwa.nl/formulier/nl-NL/Extern/sc1102_GFL.aspx';
export const MELDREGELS: { tekst: string; bron: string }[] = [
    { tekst: 'Meld een onveilig product binnen 4 uur nadat je reden hebt om dat te denken, ook als je nog niet alles weet.', bron: `${NVWA}/meldwijzer` },
    { tekst: 'Melden kan dag en nacht met het meldformulier. Aanvullen kan later per mail naar info@nvwa.nl, met je referentienummer.', bron: `${NVWA}/meldwijzer` },
    { tekst: 'Ook bij twijfel melden. De meldwijzer op de site helpt je bepalen of het moet.', bron: NVWA },
    { tekst: 'Melden hoeft volgens de meldwijzer alleen niet als alle drie kloppen: de oorzaak ligt zeker bij jezelf, je hebt alles nog zelf in handen, en je kunt de onveiligheid wegnemen.', bron: `${NVWA}/meldwijzer` },
    { tekst: 'Wacht na je melding niet op antwoord. Neem direct maatregelen.', bron: `${NVWA}/na-uw-melding` },
    { tekst: 'Hebben klanten het mogelijk al gekocht en is er geen andere maatregel die hen genoeg beschermt? Dan is een veiligheidswaarschuwing nodig. Stuur die ook naar de NVWA.', bron: `${NVWA}/na-uw-melding` },
];
export const KLAARLEGGEN = ['Naam en adres van je bedrijf, KvK-nummer en EG-nummer', 'Productnaam, partijnummer, houdbaarheidsdatum en verpakking', 'Temperatuur van het product', 'Wat er mis is, en hoeveel als je dat weet', 'Producent en leverancier', 'Uitslag van een lab, als die er is', 'Wat je al gedaan hebt'];
export const LATER = ['Hoeveel er gemaakt, verkocht en over is', 'Waar alles heen ging', 'De volledige oorzaak'];
export const KLAARLEGBRON = `${NVWA}/instructie`;
