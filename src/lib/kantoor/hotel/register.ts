/**
 * Het register van het kantoor: alle kamers, hun manager, agents en reviewer,
 * met de kaart per agent. Bron: het tabblad "Agentkaarten (chat 8)" in het
 * plandoc. Bij verschil wint het plandoc; pas dan dit bestand aan.
 *
 * Een kamer is een team: een manager (software), hooguit zes agents en een
 * reviewer. Een ketting is een lijn die langs de kamers loopt (KETTINGEN).
 * Jij bent de CEO; er is geen AI-baas.
 *
 * Dit bestand is gegenereerd uit het plandoc en daarna met de hand bijgewerkt.
 */

export type Fase = 1 | 2 | 3;
export type Akkoord = 0 | 1 | 2 | 3;
export type Plek = 'kelder' | 'lobby' | 'v1' | 'v2' | 'v3' | 'v4';
export type Thema = 'balie' | 'kelder' | 'archief' | 'magazijn' | 'bar' | 'studio' | 'drukkerij' | 'keuken';

export interface AgentKaart {
    id: string;
    naam: string;
    /** Eén zin met één werkwoord. */
    klus: string;
    /** "Software" of "AI · model". */
    soort: string;
    ai: boolean;
    pogingen: string;
    kosten: string;
    bijTwijfel: string;
    akkoord: Akkoord;
    /** Geplande taken (cron_runs) waarin deze agent meedraait. */
    taken: string[];
}

export interface Reviewer {
    id: string;
    naam: string;
    soort: string;
    ai: boolean;
    /** Wat hij controleert voordat het werk op jouw lijstje komt. */
    checks: string[];
}

export interface Kamer {
    nr: number;
    slug: string;
    naam: string;
    kan: string;
    intro: string;
    fase: Fase;
    plek: Plek;
    thema: Thema;
    /** De volgorde waarin de manager (software) zijn agents aan het werk zet. */
    managerVolgorde: string;
    agents: AgentKaart[];
    reviewer: Reviewer;
}

/**
 * Kamers van fase 2 en 3 waarvan de code er al staat (21 december). Ze staan
 * uit: geen cron, geen echte ketting. Hier staat hoe je ze per klus aanzet.
 */
export const GEBOUWD: Record<string, string> = {
    keuken: 'HACCP-lijst op jouw klik. Snijlijst, labels en Speedy-plan liggen klaar als code; koppelen aan de bestellingen volgt.',
    bestellen: 'Bestelvoorstel per leverancier op jouw klik, uit de /inkoop-lijst. Versturen doe jij.',
    cijfers: 'Weekrapport en btw-concept op jouw klik. Vijf zinnen van AI alleen als jij dat aanzet.',
    beeld: 'Contentplanner, Beeldbewerker en Sitewachter liggen klaar als code. Nog geen knop.',
    klant: 'Aanvraaglezer, offerte en conceptmail liggen klaar als code. Nog geen knop.',
    ideeen: 'Dagpitch, trends, recepten en cadeaumomenten liggen klaar als code. Nog geen knop.',
};

export const KAMERS: Kamer[] = [
    {
        nr: 1, slug: "secretariaat", naam: "Secretariaat", kan: "Opdrachten herkennen, verdelen en op jouw lijstje zetten",
        intro: "Het Secretariaat is jouw kantoor. Het herkent elke opdracht, verdeelt hem over de kamers en zet om 07:00 hooguit drie keuzes op je lijstje. Op de Twijfelrechter na is alles software.",
        fase: 1, plek: "lobby", thema: "balie",
        managerVolgorde: "Bij elke gebeurtenis: Poortwachter → Twijfelrechter (alleen bij “onbekend”) → Verdeler. Elke dag om 07:00: Lijstmaker → Lijstkeurder → Pusher. Bij een akkoord op niveau 2, een rood bolletje of een vastgelopen ketting: meteen de Pusher.",
        agents: [
            { id: "poortwachter", naam: "Poortwachter", klus: "Herkent een binnenkomende gebeurtenis met vaste regels en kiest de ketting.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "Ketting “onbekend”, door naar de Twijfelrechter", akkoord: 0, taken: ["kantoor-receptie"] },
            { id: "twijfelrechter", naam: "Twijfelrechter", klus: "Stelt een ketting voor bij een gebeurtenis die de regels niet kennen.", soort: "AI · Claude Haiku 5.5", ai: true, pogingen: "1", kosten: "≈ €0,001", bijTwijfel: "“geen_ketting” met reden; jij kiest", akkoord: 1, taken: ["kantoor-receptie"] },
            { id: "verdeler", naam: "Verdeler", klus: "Knipt de opdracht op in werkbonnen per kamer en wacht tot elke kamer klaar meldt.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "Kamer meldt “vast”: keuze op je lijst", akkoord: 0, taken: [] },
            { id: "lijstmaker", naam: "Lijstmaker", klus: "Maakt om 07:00 hooguit drie keuzes A, B of C uit alles wat klaarstaat.", soort: "Software, vaste zinnen", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "Niet zeker = niet op de lijst, schuift door", akkoord: 0, taken: ["kantoor-lijst"] },
            { id: "pusher", naam: "Pusher", klus: "Stuurt een pushmelding zodra er iets van jou nodig is.", soort: "Software", ai: false, pogingen: "3 (na 1, 5 en 15 min)", kosten: "€0", bijTwijfel: "Mislukt: rood bolletje bij Onderhoud", akkoord: 0, taken: ["kantoor-lijst"] },
        ],
        reviewer: { id: "lijstkeurder", naam: "Lijstkeurder", soort: "software", ai: false, checks: ["Hooguit drie keuzes, elk met A, B en C ingevuld.", "Elke keuze hoort bij een ketting waarvan alle kamers “klaar” meldden en elke reviewer “goed” gaf.", "Elke link opent een bestaand concept.", "Geen keuze staat er dubbel, en geen keuze is al beslist.", "Geen keuze komt uit een ketting in de schaduwmodus.", "Iets op niveau 2 (met een bedrag of ontvanger) staat nooit gebundeld in een keuze."] },
    },
    {
        nr: 2, slug: "onderhoud", naam: "Onderhoud", kan: "Zien of alles draait, wat het kost en wat stuk is",
        intro: "Onderhoud ziet of alles draait, wat het kost en wat er stuk is. Drie agents kijken (software), twee repareren (AI). Een reparatie gaat nooit live zonder jouw klik.",
        fase: 1, plek: "kelder", thema: "kelder",
        managerVolgorde: "Na elke geplande taak: Logboeklezer. Elke ochtend om 06:30, tegelijk: Logboeklezer, Koppelingwachter en Kostenteller. Bij een rood bolletje: Foutuitlegger. Kies jij “bouwen”: Reparatiebouwer → Reparatiekeurder.",
        agents: [
            { id: "logboeklezer", naam: "Logboeklezer", klus: "Geeft elke geplande taak een bolletje: groen, oranje of rood.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "Geen logregel = oranje, nooit groen", akkoord: 0, taken: ["onderhoud"] },
            { id: "koppelingwachter", naam: "Koppelingwachter", klus: "Test elke koppeling en waarschuwt voordat iets verloopt of stil uitvalt.", soort: "Software", ai: false, pogingen: "2", kosten: "€0", bijTwijfel: "Test onduidelijk = oranje", akkoord: 0, taken: ["koppelingwachter"] },
            { id: "kostenteller", naam: "Kostenteller", klus: "Telt de kosten van elke AI-aanroep per ketting per dag en zet een ketting stil boven het dagbudget.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "Prijs onbekend = met de duurste prijs rekenen", akkoord: 1, taken: [] },
            { id: "foutuitlegger", naam: "Foutuitlegger", klus: "Legt een rood bolletje uit in gewone taal: oorzaak, wat het raakt, wat te doen.", soort: "AI · Claude Sonnet 5.5", ai: true, pogingen: "1", kosten: "≈ €0,02", bijTwijfel: "“Oorzaak onbekend” en welke logregel ontbreekt", akkoord: 0, taken: ["onderhoud"] },
            { id: "reparatiebouwer", naam: "Reparatiebouwer", klus: "Bouwt een reparatie als testversie (pull request) als jij “bouwen” kiest.", soort: "AI · Claude Code (Opus 5.5)", ai: true, pogingen: "2", kosten: "Geen extra kosten op je abonnement; via de API ≈ €1–3", bijTwijfel: "Stopt en zet zijn vraag als open punt in de pull request", akkoord: 2, taken: [] },
        ],
        reviewer: { id: "reparatiekeurder", naam: "Reparatiekeurder", soort: "software", ai: false, checks: ["De testversie bouwt en alle tests slagen.", "Er is minstens één nieuwe test bij.", "Alleen bestanden binnen de opgegeven mappen zijn veranderd.", "Geen migratie die tabellen of kolommen wist.", "Geen sleutels of tokens in de wijziging.", "De pull request staat open, is niet gemerged en staat niet in productie.", "De tekst heeft de drie delen: wat mis was, wat veranderd is, hoe te testen.", "Goed: een keuze op niveau 2, bijvoorbeeld “Reparatie mail ophalen klaar. A: live zetten · B: eerst testen · C: weggooien”. Tijdens de deploybevriezing staat “live zetten” pas na 3 januari open."] },
    },
    {
        nr: 3, slug: "factuur-prijs", naam: "Factuur & prijs", kan: "Factuur of bon naar regels, artikelen en prijzen",
        intro: "Factuur & prijs maakt van een factuur of bon nette regels, koppelt ze aan artikelen en rekent prijzen uit. Alleen het lezen van de pdf en het opzoeken van online prijzen is AI. De voorraad blijft in deze kamer altijd gelijk.",
        fase: 1, plek: "v1", thema: "archief",
        managerVolgorde: "Drankleverantie: Factuurlezer → software telt na → Artikelmatcher → per nieuw artikel tegelijk Elings-ophaler en Marktprijszoeker → Prijsrekenaar → Factuurkeurder. Inkoopbon: Margebewaker → Factuurkeurder.",
        agents: [
            { id: "factuurlezer", naam: "Factuurlezer", klus: "Leest een factuur of leverbon (pdf) uit tot regels.", soort: "AI · Claude Haiku 5.5; tweede poging Sonnet 5.5", ai: true, pogingen: "2", kosten: "≈ €0,005 (Haiku), ≈ €0,05 (Sonnet)", bijTwijfel: "Onleesbaar veld = null; telt niet op = stop", akkoord: 0, taken: ["kantoor-drankketen"] },
            { id: "artikelmatcher", naam: "Artikelmatcher", klus: "Koppelt elke regel aan een bestaand artikel of maakt een nieuw paspoort.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "Naam lijkt 70–90%: keuze op je lijst", akkoord: 0, taken: ["kantoor-drankketen"] },
            { id: "elings-ophaler", naam: "Elings-ophaler", klus: "Haalt titel en foto van een Elings-artikel op.", soort: "Software", ai: false, pogingen: "2", kosten: "€0", bijTwijfel: "Niet gevonden = vakje leeg en melden", akkoord: 0, taken: ["kantoor-drankketen"] },
            { id: "marktprijszoeker", naam: "Marktprijszoeker", klus: "Zoekt wat webshops vragen voor precies dit bier in deze cl.", soort: "AI · Claude Sonnet 5.5 met websearch", ai: true, pogingen: "2", kosten: "≈ €0,05", bijTwijfel: "Minder dan 2 winkels: geen marktprijs, de rekenprijs telt", akkoord: 0, taken: [] },
            { id: "prijsrekenaar", naam: "Prijsrekenaar", klus: "Kiest een mooie verkoopprijs uit marktprijs en rekenprijs.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "Marge onder 33% of boven €5 = vlag voor jou", akkoord: 1, taken: ["kantoor-drankketen"] },
            { id: "margebewaker", naam: "Margebewaker", klus: "Zet een nieuwe inkoopprijs uit een bon in het paspoort en geeft de margekleur.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "Bonregel niet te koppelen = op je lijst", akkoord: 1, taken: ["marge-alerts-scan"] },
        ],
        reviewer: { id: "factuurkeurder", naam: "Factuurkeurder", soort: "software", ai: false, checks: ["De regels tellen op tot het factuurtotaal, met hooguit €0,02 verschil.", "Het factuurnummer is nieuw voor deze leverancier.", "Deze ketting heeft geen enkele voorraadmutatie geschreven.", "Elk nieuw paspoort heeft een leeg barcodevak.", "Elke prijs volgt de huisregels: hij eindigt op ,00, ,25, ,50, ,75 of ,95, liefst niet boven €5, hooguit twee grote blikken tot €6,50.", "De gemiddelde marge van de levering ligt tussen 38 en 42%.", "Twijfel-matches staan als keuze klaar; ze zijn niet stil gekoppeld."] },
    },
    {
        nr: 4, slug: "ontvangst", naam: "Ontvangst", kan: "Uitpakken, scannen, voorraad ophogen",
        intro: "De Ontvangst is het centrale moment: alleen hier gaat de voorraad omhoog, en alleen door jouw scan en aftik. Alles is software. Jij bent de enige die hier iets definitief maakt.",
        fase: 1, plek: "v1", thema: "magazijn",
        managerVolgorde: "Zodra een factuur of leverbon binnen is: Uitpaklijst. Open jij het uitpakscherm: per scan de Barcodekoppelaar, per aftik de Ontvangstboeker. Sluit je de levering af: Ontvangstkeurder. Elke ochtend: Statuswachter.",
        agents: [
            { id: "uitpaklijst", naam: "Uitpaklijst", klus: "Maakt per levering een lijst van wat er moet zijn.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "Factuur zonder bestelling: lijst toch maken, met vlag", akkoord: 0, taken: [] },
            { id: "barcodekoppelaar", naam: "Barcodekoppelaar", klus: "Koppelt jouw scan aan het juiste paspoort.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "Onbekende of dubbele barcode: melding, niets koppelen", akkoord: 3, taken: [] },
            { id: "ontvangstboeker", naam: "Ontvangstboeker", klus: "Boekt jouw aftik: status ontvangen en voorraad omhoog.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "Meer binnen dan gefactureerd: vraag op het scherm", akkoord: 3, taken: [] },
            { id: "statuswachter", naam: "Statuswachter", klus: "Zoekt wat blijft hangen tussen besteld, gefactureerd en ontvangen.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "—", akkoord: 0, taken: [] },
        ],
        reviewer: { id: "ontvangstkeurder", naam: "Ontvangstkeurder", soort: "software", ai: false, checks: ["Elke voorraadmutatie in deze levering komt van een aftik door jou, niet van een factuur of een agent.", "Elk afgetikt product heeft een barcode, of staat op de lijst “barcode nog scannen”.", "Geen barcode hoort bij twee producten.", "Binnen min kapot is gelijk aan de voorraadmutatie.", "Een verschil met de factuur (te weinig, kapot) staat als notitie, en als keuze op niveau 2: “Creditnota vragen?”. Versturen doe jij.", "Geen product staat op verkoopbaar zonder status ontvangen."] },
    },
    {
        nr: 5, slug: "bierkenner", naam: "Bierkenner", kan: "Feiten en smaak in het paspoort",
        intro: "De Bierkenner vult de feiten en de smaak van het paspoort, met een bronlink bij elk feit. Wat niet te vinden is, blijft leeg. Allergenen, het etiket en Untappd blijven buiten deze kamer.",
        fase: 1, plek: "v2", thema: "bar",
        managerVolgorde: "Feitenzoeker → tegelijk Smaakschrijver en Combinatiemaker → Cijfervoorsteller → Paspoortkeurder. Het cijfer staat daarna als taak voor jou bij het akkoord.",
        agents: [
            { id: "feitenzoeker", naam: "Feitenzoeker", klus: "Zoekt alcohol, stijl en inhoud op bij de brouwer, met bronlink.", soort: "AI · Claude Sonnet 5.5 met websearch", ai: true, pogingen: "2", kosten: "≈ €0,06", bijTwijfel: "Vakje leeg, met “niet gevonden bij de brouwer”", akkoord: 0, taken: [] },
            { id: "smaakschrijver", naam: "Smaakschrijver", klus: "Schrijft het smaakprofiel (stippen) en een korte smaaktekst.", soort: "AI · Claude Sonnet 5.5", ai: true, pogingen: "2", kosten: "≈ €0,01", bijTwijfel: "Stippen leeg als de stijl onbekend is", akkoord: 1, taken: [] },
            { id: "combinatiemaker", naam: "Combinatiemaker", klus: "Kiest één eigen vleesproduct dat bij het bier past.", soort: "AI · Claude Sonnet 5.5", ai: true, pogingen: "2", kosten: "≈ €0,01", bijTwijfel: "“geen_goede_match”", akkoord: 1, taken: [] },
            { id: "cijfervoorsteller", naam: "Cijfervoorsteller", klus: "Stelt een Hop & Bites-cijfer voor, met reden.", soort: "AI · Claude Sonnet 5.5", ai: true, pogingen: "1", kosten: "≈ €0,01", bijTwijfel: "Geen cijfer, alleen “proef eerst”", akkoord: 3, taken: [] },
        ],
        reviewer: { id: "paspoortkeurder", naam: "Paspoortkeurder", soort: "software", ai: false, checks: ["Alcohol, stijl en inhoud hebben elk een bronlink, of staan leeg met een reden.", "Alcohol is hooguit 15%. Daarboven: melding “past niet in de winkel”.", "De inhoud uit de bron is gelijk aan de inhoud op de factuur, of er staat een melding.", "De smaaktekst heeft hooguit 20 woorden en geen verboden woorden (Untappd, glutenvrij, allergeen, bevat, gezond).", "De combinatie wijst naar een vleesproduct dat in de Toonbank bestaat.", "Het cijfer staat op concept, nooit op klaar; vastzetten doe jij.", "Het allergenenvak is niet door deze kamer aangeraakt."] },
    },
    {
        nr: 6, slug: "studio", naam: "Studio", kan: "Productfoto in huisstijl uit een echte foto",
        intro: "De Studio maakt van een echte foto een productfoto in huisstijl. Het etiket komt altijd uit de bronfoto; AI doet alleen licht en glans. Doel: ongeveer €0,15–0,30 per bier, hooguit twee pogingen. In The Steep is de voorbeeldrun.",
        fase: 1, plek: "v2", thema: "studio",
        managerVolgorde: "Fotozoeker → Bronvastlegger → Opzetter → Belichter → Rechtzetter → Keurmeester. Afgekeurd op licht of etiket: terug naar de Belichter. Afgekeurd op maat of plek: terug naar de Opzetter of de Rechtzetter. Twee keer afgekeurd: op je lijst.",
        agents: [
            { id: "fotozoeker", naam: "Fotozoeker", klus: "Zoekt een echte foto van precies dit blik zoals het in Europa verkocht wordt.", soort: "AI · Claude Sonnet 5.5 met websearch en beeld", ai: true, pogingen: "2", kosten: "≈ €0,06", bijTwijfel: "Niets met de juiste cl: op je lijst", akkoord: 0, taken: [] },
            { id: "bronvastlegger", naam: "Bronvastlegger", klus: "Legt per bier één vaste bronfoto vast, waar het etiket uit komt.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "Jouw eigen foto gaat altijd voor", akkoord: 1, taken: [] },
            { id: "opzetter", naam: "Opzetter", klus: "Zet het product op exacte maat en plek in de vaste set.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "Verpakkingssoort onbekend: stop", akkoord: 0, taken: [] },
            { id: "belichter", naam: "Belichter", klus: "Geeft de opzet licht en glans; vorm en etiket blijven gelijk.", soort: "AI · Gemini 3 Pro Image", ai: true, pogingen: "2", kosten: "≈ €0,13", bijTwijfel: "Na twee keer: op je lijst", akkoord: 0, taken: [] },
            { id: "rechtzetter", naam: "Rechtzetter", klus: "Zet het tafelblad recht en snijdt uit op vaste maat.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "—", akkoord: 0, taken: [] },
        ],
        reviewer: { id: "keurmeester", naam: "Keurmeester", soort: "software + Claude Sonnet 5.5, beeld", ai: true, checks: ["De software meet eerst, zonder AI:", "De hoogte van het product wijkt hooguit 1% af van de norm voor deze verpakking.", "De plek wijkt hooguit 1% af.", "Het tafelblad staat recht, hooguit 0,3 graden scheef.", "Het formaat is goed.", "Daarna kijkt Claude naar wat software niet kan zien. Kosten ≈ €0,01 per keer.", "Testgeval: een foto waarop Gemini één letter van de biernaam heeft veranderd. Verwacht: afgekeurd op het punt etiket, met een opmerking die de letter noemt.", "Bij een goedgekeurde foto zit het plaatje zelf bij de keuze op je lijst, zodat je ziet wat er live gaat."] },
    },
    {
        nr: 7, slug: "etalage", naam: "Etalage", kan: "Alles wat de klant ziet",
        intro: "Etalage maakt uit een klaar paspoort alles wat de klant ziet. Vier makers zijn software, twee schrijven met AI. Alles blijft concept tot jouw akkoord.",
        fase: 1, plek: "v2", thema: "drukkerij",
        managerVolgorde: "Per bier, tegelijk: Kaartjesmaker, Kassamaker, Sitemaker en Bierkaartmaker. Per levering: Quizmaker en Postschrijver. Daarna de Etalagekeurder. Zet jij later het cijfer vast, dan maken Kaartjesmaker en Bierkaartmaker hun concept opnieuw met het cijfer erop.",
        agents: [
            { id: "kaartjesmaker", naam: "Kaartjesmaker", klus: "Maakt een schapkaartje van 89 × 50 mm als pdf, in de bestaande opmaak.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "Tekst past niet: melding, nooit kleiner dan de minimummaat", akkoord: 1, taken: [] },
            { id: "kassamaker", naam: "Kassamaker", klus: "Zet het product als concept-artikel in de Toonbank, met foto.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "Vakje leeg: artikel blijft concept", akkoord: 1, taken: [] },
            { id: "sitemaker", naam: "Sitemaker", klus: "Maakt de sitepagina als concept.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "Vakje leeg: dat blok weglaten", akkoord: 1, taken: [] },
            { id: "bierkaartmaker", naam: "Bierkaartmaker", klus: "Zet de bierkaart als concept in de bierbibliotheek van de Experience-app.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "Cijfer nog niet vast: kaart zonder cijfer", akkoord: 1, taken: [] },
            { id: "quizmaker", naam: "Quizmaker", klus: "Schrijft zes quizvragen voor Bier & brouwers uit de paspoorten van de levering.", soort: "AI · Claude Sonnet 5.5", ai: true, pogingen: "2", kosten: "≈ €0,03", bijTwijfel: "Te weinig feiten: minder vragen, nooit verzinnen", akkoord: 1, taken: [] },
            { id: "postschrijver", naam: "Postschrijver", klus: "Schrijft een socialconcept en zet het in de wachtrij van Metricool.", soort: "AI · Claude Sonnet 5.5 voor de tekst, software voor de opmaak", ai: true, pogingen: "2", kosten: "≈ €0,01", bijTwijfel: "Geen goedgekeurde foto: post wacht", akkoord: 1, taken: [] },
        ],
        reviewer: { id: "etalagekeurder", naam: "Etalagekeurder", soort: "software, met render", ai: false, checks: ["Elk kaartje is als plaatje gerenderd en nagemeten: 89 × 50 mm, geen tekst buiten het kader, geen letters onder de minimummaat.", "Prijs, alcohol en inhoud zijn op kaartje, kassa, site en bierkaart gelijk aan het paspoort.", "Nergens Untappd, en nergens een allergeen dat jij niet zelf hebt ingevuld.", "Het kassa-artikel staat op niet actief, de sitepagina op niet gepubliceerd, de bierkaart op niet zichtbaar en de post op niet ingepland.", "De quiz is goedgekeurd door het bestaande controlescript.", "De post heeft een header en het logo bovenaan in het midden, en de tekst blijft binnen de lengte.", "Bij de keuze op je lijst zitten de voorbeeldplaatjes, zodat je ziet wat er live gaat."] },
    },
    {
        nr: 8, slug: "keuken", naam: "Keuken", kan: "Bestellingen en productie naar lijsten en labels",
        intro: "De Keuken zet bestellingen en productie om in lijsten en labels. Dat is allemaal software; alleen de Chef gebruikt Claude, en alleen als jij iets vraagt. Allergenen op labels komen alleen uit jouw recept.",
        fase: 2, plek: "v3", thema: "keuken",
        managerVolgorde: "Klantbestelling: Snijlijstmaker → Labelmaker → Ophaalherinnering → Keukenkeurder. Productiedag, bij de dagstart: Speedy-planner en HACCP-herinnering tegelijk → Keukenkeurder.",
        agents: [
            { id: "snijlijstmaker", naam: "Snijlijstmaker", klus: "Bundelt alle bestellingen tot één snijlijst; maatwerk apart als “zelf snijden”.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "Plank zonder artikel: “zelf snijden”, geen grammen verzinnen", akkoord: 0, taken: [] },
            { id: "labelmaker", naam: "Labelmaker", klus: "Maakt labels voor de Zebra uit de bestelling en jouw recept.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "Recept zonder ingevulde allergenen: geen label, melding", akkoord: 0, taken: [] },
            { id: "ophaalherinnering", naam: "Ophaalherinnering", klus: "Zet een conceptbericht “je bestelling staat klaar” klaar.", soort: "Software, vaste tekst", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "Geen contactgegevens: niets", akkoord: 2, taken: [] },
            { id: "speedy-planner", naam: "Speedy-planner", klus: "Zegt wat er uit de vriezer moet, met prijscheck.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "Prijs onder kostprijs: rood", akkoord: 0, taken: [] },
            { id: "haccp-herinnering", naam: "HACCP-herinnering", klus: "Zet de af te tikken HACCP-taken van de dag klaar.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "—", akkoord: 0, taken: [] },
            { id: "chef", naam: "Chef", klus: "Beantwoordt jouw vraag over smaak, bereiding of een proef, met bron en een kleine proef erbij.", soort: "Software zoekt, rekent en keurt; Claude Sonnet 5.6 schrijft het antwoord", ai: true, pogingen: "2", kosten: "geschat ≈ €0,06 per keer, hooguit €5 per maand", bijTwijfel: "Geen goed bewijs: hij zegt dat hij het niet weet", akkoord: 0, taken: [] },
        ],
        reviewer: { id: "keukenkeurder", naam: "Keukenkeurder", soort: "software", ai: false, checks: ["Elke bestelregel staat op de snijlijst of op “zelf snijden”; niets valt weg.", "Geen gram, prijs of allergeen is bedacht; alles komt uit de bestelling of het recept.", "Elk label heeft de allergenen uit jouw recept, of er is geen label.", "Een ophaalbericht gaat nooit vanzelf weg.", "Speedy telt niet dubbel met de werklijst van de Souschef."] },
    },
    {
        nr: 9, slug: "bestellen", naam: "Bestellen", kan: "Bijbestellen en assortiment",
        intro: "Bestellen zet bijbestellingen en de assortimentscheck klaar. Software rekent; Claude schrijft alleen de mail en leest leveranciersmails. Een bestelling gaat nooit weg zonder jouw klik per stuk.",
        fase: 2, plek: "v3", thema: "archief",
        managerVolgorde: "Bestelcheck (maandelijks per leverancier): Bestelvoorsteller → Bestelkeurder. Voorraad of houdbaarheid laag: Voorraadwachter → Bestelkeurder. Assortimentscheck (elke vier weken): Assortimentschecker → Bestelkeurder.",
        agents: [
            { id: "bestelvoorsteller", naam: "Bestelvoorsteller", klus: "Maakt een conceptbestelling en een conceptmail per leverancier.", soort: "Software rekent; Claude Sonnet 5.5 schrijft de mail", ai: true, pogingen: "2", kosten: "≈ €0,01", bijTwijfel: "Onder het minimum (Elings €750): voorstel om te wachten", akkoord: 2, taken: [] },
            { id: "voorraadwachter", naam: "Voorraadwachter", klus: "Ziet lage voorraad of een korte houdbaarheid en stelt bijbestellen of een actie voor.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "—", akkoord: 1, taken: ["voorraad-dagstart"] },
            { id: "assortimentschecker", naam: "Assortimentschecker", klus: "Zet je bieren op een rij met verkoop, plus nieuwe releases en aanbiedingen uit leveranciersmails.", soort: "Software; Claude Sonnet 5.5 leest de mails", ai: true, pogingen: "2", kosten: "≈ €0,05", bijTwijfel: "Release zonder mail als bron: niet noemen", akkoord: 1, taken: [] },
        ],
        reviewer: { id: "bestelkeurder", naam: "Bestelkeurder", soort: "software", ai: false, checks: ["De conceptbestelling haalt het minimum van de leverancier, of er staat een reden bij.", "De mail bevat precies de regels en aantallen van de conceptbestelling.", "Er is niets verstuurd.", "De lijst volgt de huisregels: geen Duvel zelf, niets boven 15%, en Tank 7 staat nooit op de lijst “eruit”.", "Elk nieuw item heeft een mail als bron."] },
    },
    {
        nr: 10, slug: "cijfers", naam: "Cijfers", kan: "Omzet, weekrapport, btw",
        intro: "Cijfers rekent omzet, weekrapport en btw. Alles is software; Claude schrijft alleen vijf zinnen bij het weekrapport. Een btw-aangifte dien jij zelf in.",
        fase: 2, plek: "v3", thema: "archief",
        managerVolgorde: "Elke nacht: Omzetteller. Maandag 06:00: Omzetteller → Weekrapporteur → Cijferkeurder (het rapport komt mee met het lijstje van 07:00). Na elk kwartaal: Btw-klaarzetter → Cijferkeurder.",
        agents: [
            { id: "omzetteller", naam: "Omzetteller", klus: "Rekent één omzet per dag uit, kassa en online apart benoemd.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "Bron ontbreekt: die dag oranje", akkoord: 0, taken: ["financien-summary"] },
            { id: "weekrapporteur", naam: "Weekrapporteur", klus: "Maakt het maandagrapport: omzet, marge, AI-kosten en tijdwinst per ketting.", soort: "Software rekent; Claude Sonnet 5.5 schrijft 5 zinnen", ai: true, pogingen: "1", kosten: "≈ €0,02", bijTwijfel: "Getal ontbreekt: “onbekend”, nooit schatten", akkoord: 0, taken: [] },
            { id: "btw-klaarzetter", naam: "Btw-klaarzetter", klus: "Zet de btw-aangifte van het kwartaal als concept klaar.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "Bon zonder btw-bedrag: op je lijst", akkoord: 3, taken: [] },
        ],
        reviewer: { id: "cijferkeurder", naam: "Cijferkeurder", soort: "software", ai: false, checks: ["Kassa plus online is het dagtotaal, en de weektotalen zijn de som van de dagen.", "Elk getal in de zinnen van de Weekrapporteur staat ook in de JSON.", "Het btw-concept telt op tot de som van de bonnen, facturen en verkopen.", "Er is niets ingediend."] },
    },
    {
        nr: 11, slug: "beeld", naam: "Beeld", kan: "Shootplan, bewerken, site bewaken",
        intro: "Beeld maakt het shootplan, bewerkt jouw ruwe foto’s en video’s, en houdt de site in de gaten. Jij maakt het echte beeld; deze kamer doet de rest. Niets wordt ingepland of aangepast zonder jouw akkoord.",
        fase: 2, plek: "v3", thema: "studio",
        managerVolgorde: "Elke twee maanden: Contentplanner → Beeldkeurder. Bij een upload in BBQ Architect: Beeldbewerker → Beeldkeurder → door naar de Postschrijver in Etalage. Elke week: Sitewachter → Beeldkeurder.",
        agents: [
            { id: "contentplanner", naam: "Contentplanner", klus: "Maakt een plan van twee shoots met draaiboek en voorbeeldbeelden.", soort: "AI · Claude Sonnet 5.5 (plan), Gemini 3 Pro Image (voorbeelden)", ai: true, pogingen: "1", kosten: "≈ €0,03 plus ≈ €0,13 per voorbeeldbeeld", bijTwijfel: "—", akkoord: 1, taken: [] },
            { id: "beeldbewerker", naam: "Beeldbewerker", klus: "Bewerkt jouw ruwe foto’s of video en zet header en tekst erop.", soort: "Software, met Higgsfield voor opschalen en knippen", ai: true, pogingen: "2", kosten: "Higgsfield-credits per opdracht", bijTwijfel: "Credits op: op je lijst", akkoord: 1, taken: [] },
            { id: "sitewachter", naam: "Sitewachter", klus: "Loopt de live site na op wat lelijk, fout of beter kan, met een voorstel.", soort: "AI · Claude Sonnet 5.5 (beeld)", ai: true, pogingen: "1", kosten: "≈ €0,02 per pagina", bijTwijfel: "Smaakoordeel zonder reden: niet melden", akkoord: 1, taken: [] },
        ],
        reviewer: { id: "beeldkeurder", naam: "Beeldkeurder", soort: "software", ai: false, checks: ["Het plan heeft precies twee shoots, elk onder de 2 uur.", "Bewerkte beelden hebben de header en het logo bovenaan in het midden.", "Niets is ingepland of op de site aangepast.", "Elk punt van de Sitewachter heeft een plek en een voorstel; een feitpunt verwijst naar het paspoort.", "De Higgsfield-credits van deze opdracht staan bij de Kostenteller."] },
    },
    {
        nr: 12, slug: "klant", naam: "Klant", kan: "Van aanvraag tot conceptmail",
        intro: "Klant maakt van een aanvraag een haalbaarheidscheck, een conceptofferte en een conceptmail. Versturen doe jij, per mail. Allergenen komen alleen uit jouw recepten.",
        fase: 3, plek: "v4", thema: "balie",
        managerVolgorde: "Catering-aanvraag: Aanvraaglezer → Haalbaarheidscheck → Offertemaker → Mailschrijver → Klantkeurder. Getekende klus: Experiencemaker → Klantkeurder.",
        agents: [
            { id: "aanvraaglezer", naam: "Aanvraaglezer", klus: "Zet een aanvraag uit mail, formulier of screenshot in vaste velden.", soort: "AI · Claude Sonnet 5.5 (leest ook beeld)", ai: true, pogingen: "2", kosten: "≈ €0,01", bijTwijfel: "Onbekend veld: null, plus een vraag voor de klant", akkoord: 0, taken: [] },
            { id: "haalbaarheidscheck", naam: "Haalbaarheidscheck", klus: "Toetst de aanvraag aan agenda en voorraad.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "—", akkoord: 0, taken: [] },
            { id: "offertemaker", naam: "Offertemaker", klus: "Maakt een conceptofferte met prijzen uit BBQ Architect.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "Gerecht zonder kostprijs: op je lijst", akkoord: 1, taken: [] },
            { id: "mailschrijver", naam: "Mailschrijver", klus: "Schrijft een conceptmail bij de offerte.", soort: "AI · Claude Sonnet 5.5", ai: true, pogingen: "2", kosten: "≈ €0,01", bijTwijfel: "Onzeker punt: als vraag in de mail", akkoord: 2, taken: [] },
            { id: "experiencemaker", naam: "Experiencemaker", klus: "Maakt de Experience-pagina voor de gasten van een getekende klus.", soort: "Software; Claude Sonnet 5.5 voor de teksten", ai: true, pogingen: "1", kosten: "≈ €0,02", bijTwijfel: "Gerecht zonder recept: weglaten", akkoord: 1, taken: [] },
        ],
        reviewer: { id: "klantkeurder", naam: "Klantkeurder", soort: "software", ai: false, checks: ["Elk bedrag, elke datum en elk aantal in de mail staat ook in de offerte.", "Er is niets verstuurd.", "Allergeenvelden komen alleen uit receptdata.", "Bij “niet haalbaar” komt er geen offerte zonder jouw keuze.", "De Experience-pagina staat niet publiek zonder jouw akkoord."] },
    },
    {
        nr: 13, slug: "ideeen", naam: "Ideeën", kan: "Pitch, trends, recepten, cadeaumomenten",
        intro: "Ideeën brengt elke dag één idee, zoekt trends als jij erom vraagt, bedenkt recepten en start op tijd de cadeaumomenten. Niets kost geld of gaat de deur uit zonder jouw keuze.",
        fase: 3, plek: "v4", thema: "bar",
        managerVolgorde: "Elke ochtend: Dagpitcher → Ideeënkeurder. Op jouw vraag: Trendscout (pas na je akkoord op de kosten) → Ideeënkeurder. Bij een thema of restvoorraad: Receptbedenker → software rekent de kostprijs → Ideeënkeurder. Dagelijks: Cadeaumomentwachter.",
        agents: [
            { id: "dagpitcher", naam: "Dagpitcher", klus: "Bedenkt elke ochtend één idee of tip uit verkoop, voorraad en seizoen.", soort: "AI · Claude Sonnet 5.5", ai: true, pogingen: "1", kosten: "≈ €0,02", bijTwijfel: "Geen goed idee: niets sturen", akkoord: 1, taken: [] },
            { id: "trendscout", naam: "Trendscout", klus: "Haalt op jouw vraag trends op Instagram en TikTok op via Treg.", soort: "Treg; Claude Haiku 5.5 vat samen", ai: true, pogingen: "1", kosten: "Treg per opvraag (de test was hooguit $1) plus ≈ €0,001", bijTwijfel: "—", akkoord: 2, taken: [] },
            { id: "receptbedenker", naam: "Receptbedenker", klus: "Bedenkt een receptidee bij een thema of restvoorraad; software rekent de kostprijs.", soort: "AI · Claude Sonnet 5.5, software rekent", ai: true, pogingen: "2", kosten: "≈ €0,03", bijTwijfel: "Ingrediënt zonder inkoopprijs: kostprijs “onvolledig”", akkoord: 1, taken: [] },
            { id: "cadeaumomentwachter", naam: "Cadeaumomentwachter", klus: "Start zes weken voor een cadeaumoment de cadeauketting.", soort: "Software", ai: false, pogingen: "1", kosten: "€0", bijTwijfel: "—", akkoord: 1, taken: [] },
        ],
        reviewer: { id: "ideeenkeurder", naam: "Ideeënkeurder", soort: "software", ai: false, checks: ["Hooguit één dagpitch per dag.", "Een Treg-opvraag gebeurt alleen na jouw akkoord op de kosten, per stuk.", "De kostprijs komt van de software; het allergenenvak is leeg.", "Rubs komen alleen uit het Rubboek.", "Er is niets ingekocht, gepost of verstuurd."] },
    },
];

/** Welke ketting langs welke kamers loopt. "Los" loopt mee maar start op een eigen moment. */
export interface KettingRecept { soort: string; naam: string; kamers: string[]; los?: string[]; fase: Fase }

export const KETTINGEN: KettingRecept[] = [
    { soort: 'onderhoud', naam: 'Onderhoud', kamers: ['onderhoud'], fase: 1 },
    { soort: 'drank', naam: 'Nieuwe drankleverantie', kamers: ['secretariaat', 'factuur-prijs', 'bierkenner', 'studio', 'etalage'], los: ['ontvangst'], fase: 1 },
    { soort: 'inkoopbon', naam: 'Inkoopbon', kamers: ['secretariaat', 'factuur-prijs'], fase: 1 },
    { soort: 'twijfel', naam: 'Onbekende mail', kamers: ['secretariaat'], fase: 1 },
    { soort: 'deli', naam: 'Nieuwe deli-levering', kamers: ['secretariaat', 'factuur-prijs', 'studio', 'etalage'], los: ['ontvangst'], fase: 2 },
    { soort: 'bestelcheck', naam: 'Bestelcheck', kamers: ['bestellen'], fase: 2 },
    { soort: 'klantbestelling', naam: 'Klantbestelling', kamers: ['keuken'], fase: 2 },
    { soort: 'speedy', naam: 'Speedy-dag', kamers: ['keuken'], fase: 2 },
    { soort: 'contentplanning', naam: 'Contentplanning', kamers: ['beeld'], fase: 2 },
    { soort: 'ruw_beeld', naam: 'Ruwe foto’s of video binnen', kamers: ['beeld', 'etalage'], fase: 2 },
    { soort: 'voorraad_laag', naam: 'Voorraad of houdbaarheid laag', kamers: ['bestellen', 'etalage'], fase: 2 },
    { soort: 'weekrapport', naam: 'Weekrapport', kamers: ['cijfers'], fase: 2 },
    { soort: 'assortimentscheck', naam: 'Assortimentscheck', kamers: ['bestellen'], fase: 2 },
    { soort: 'eigen_product', naam: 'Nieuw eigen product', kamers: ['ideeen', 'factuur-prijs', 'studio', 'etalage'], fase: 3 },
    { soort: 'catering', naam: 'Catering-aanvraag', kamers: ['klant', 'keuken'], fase: 3 },
    { soort: 'cadeaumoment', naam: 'Cadeaumoment', kamers: ['ideeen', 'etalage', 'klant'], fase: 3 },
    { soort: 'dagpitch', naam: 'Dagpitch', kamers: ['ideeen'], fase: 3 },
];

export function kamerVan(slug: string): Kamer | undefined {
    return KAMERS.find((k) => k.slug === slug);
}

export function receptVan(soort: string): KettingRecept | undefined {
    return KETTINGEN.find((k) => k.soort === soort);
}

/** Alle agents van het hele kantoor, met hun kamer. */
export function alleAgents(): { kamer: Kamer; agent: AgentKaart }[] {
    return KAMERS.flatMap((kamer) => kamer.agents.map((agent) => ({ kamer, agent })));
}
