# Bouwlog onderdeel 3: de rest van het kantoor

21 december 2026. Alle 170 kaarten van fase 2 en 3 zijn als logica gebouwd en getest. Niets is aangesloten, niets staat live. Er is € 0 aan AI uitgegeven.

## 1. Overdracht

Branch `kantoor/onderdeel-3-rest-van-het-kantoor`, vanaf onderdeel 2. Draft-PR: [#333](https://github.com/berkhoutcatering-lang/bbq-architect-v2/pull/333). Niet gemerged.

| Blok | Kaarten | Stand | Commit | Volgende stap |
|---|---|---|---|---|
| A Geld en voorraad | 56 | Logica getest | 023bfe0 | Aansluiten, na jouw besluiten |
| B Keuken | 51 | Logica getest | 4984d4a | Aansluiten, na jouw besluiten |
| C Beeld, site en mensen | 15 | Logica getest | 77be478 | Aansluiten, na jouw besluiten |
| D Klant en catering | 48 | Logica getest | 32501fb | Aansluiten, na jouw besluiten |

Zo ga je verder: tests staan in `src/lib/kantoor/dossier/deel3-*.test.ts`. Het databasevoorstel per blok staat in `supabase/voorstellen/onderdeel-3`. `draai.sh` test het op een eigen Postgres.

## 2. Tests

| Run | Groen | Rood | Overgeslagen |
|---|---|---|---|
| Hele app | 4277 | 3 | 4 |
| Waarvan nieuw in onderdeel 3 | 365 | 0 | 0 |
| Database, eigen Postgres, blok A | 21 | 0 | 0 |
| Database, eigen Postgres, blok B | 16 | 0 | 0 |
| Database, eigen Postgres, blok C | 13 | 0 | 0 |
| Database, eigen Postgres, blok D | 21 | 0 | 0 |

De drie rode tests waren ook rood vóór ik begon:

- `souschef/uitvoeren.test.ts`: een testdatum die nu in het verleden ligt.
- `remOpLosseOnderdelen.test.ts`, losse knoppen: 1471, de grens is 1468.
- `remOpLosseOnderdelen.test.ts`, vaste kleuren: 1615, de grens is 1605.

Er zijn met opzet 213 fouten ingebouwd. De tests misten er eerst 22. Twee daarvan veranderden niets aan de uitkomst. Voor de andere 20 zijn de tests scherper gemaakt; die vangen ze nu.

Bij de stickers doet de kassa zelf het werk. Twee foutgevallen kan alleen de kassa laten zien: een weegschaal die niet leeg was, en tekst die niet past. Het kantoor leest en rekent na. Die twee heb ik dus niet getest.

## 3. Wat er al was

In blok D is eerst gekeken. Dit bestaat en is niet opnieuw gebouwd:

- **Aanvraag:** mailbox, sorteerder, conceptmails, `leads` en de aanvraaglezer in `kamers/klant.ts`.
- **Offerte:** `offertes`, het klantportaal en de vervolgstappen na akkoord.
- **Uitvoering:** `events`, `courses` (gangen), de servicemodus, materieel, de logistieke checklist, `time_logs` (uren) en `ritten`.
- **Factuur:** `facturen`, nummers, betaalstand en `btw-rules.ts`.
- **Beleving en ideeën:** de quizkeuring, de Experience-koppeling en `kamers/ideeen.ts`.

Wijziging aan bestaande code: één. In `content/post.ts` zijn twee functies nu ook elders te gebruiken. Ze werken hetzelfde.

## 4. Wat botst

**Geld**

- De bestaande bankimport maakt van twee gelijke betalingen zonder nummer er één.
- De bestaande koppeling zoekt een factuurnummer als deel van een woord. De opdracht wil een heel woord.
- De bestaande lezer slaat stornoregels stil over (MT940). Van gebundelde betalingen leest hij alleen de eerste (CAMT).
- Heropen je nu een maand, dan verdwijnt de oude afsluiting. De nieuwe laag bewaart versies.
- De kassa laat een medewerker de dag sluiten. Het kantoor vraagt jouw akkoord (DAG-05).

**Keuken**

- Speedy telt een onbekende grondstof als nul. De mise-en-place telt een onbekende tijd als nul. De nieuwe laag zegt onbekend.
- Een partij zonder verplichte metingen komt nu vanzelf vrij. De kaart zegt: alleen jij.
- Bestaande code rekent een THT-datum uit. De kaart wil dat een mens hem intypt.
- Een winkelsticker mag nu zonder ingrediënten (besluit 18 november). ETIKET-03 houdt hem tegen.
- `kamers/keuken.ts` heeft een ingebouwde HACCP-lijst. De kaart wil alleen jouw lijst.
- De bestelhulp gebruikt € 750 als minimum bij Elings. Dat staat vast in de code, niet in een instelling.

**Klant en catering**

- Een klant kan nu akkoord geven op een oude offerte. `accept-offerte` kijkt niet naar de versie. OFFERTE-07 wil dat wel.
- `calcOfferteMarge` telt een gerecht zonder kostprijs als nul en noemt alleen hoeveel er missen. De nieuwe laag geeft dan geen bijdrage.
- De bestaande aanvraaglezer laat AI de datum omzetten. De nieuwe laag laat AI alleen de plek wijzen.
- De bestaande cadeauwachter werkt op precies één dag. Valt de taak uit, dan mis je het moment. De nieuwe vangt dat op.
- De bestaande kostprijs bij receptideeën kijkt niet of kilo en stuk door elkaar lopen. De nieuwe rekent per eenheid.
- Een bestaande factuurregel zonder btw krijgt vanzelf 21%. UITFACT-03 maakt dan geen concept.

**Regels onderling**

- BESLUIT-52 eist een einddatum. KENNIS-52 staat "tot nader order" toe.
- De kaart van SEO-53 noemt nog 3 januari. Die bevriezing is vervallen.

## 5. Besluiten die op jou wachten

| Besluit | Mijn advies | Alternatief | Nu gebouwd |
|---|---|---|---|
| Databasevoorstellen uitvoeren | Per blok, na onderdeel 1 en 2 en na de kerst | Wachten; dan blijft alles logica | Niets op live |
| B12 Wie mag geld verplaatsen | Medewerker alleen lade naar kluis | Alleen jij | Zoals het advies |
| B13 Maand dicht met een verschil | Mag, met een reden per verschil | Eerst alles oplossen | Mag met reden; alleen jij sluit en heropent |
| B14 Geldplekken | Lade, kluis, onderweg, bank | Zonder "onderweg" | Vier plekken; tweede rekening kan |
| Hoe lang mag geld onderweg zijn | Jij noemt een aantal dagen | Geen melding | Leeg |
| Nieuw rekeningnummer van een leverancier | Altijd navragen | Alleen bij een wijziging | Altijd navragen |
| Akkoord op een oude offerte | De bestaande route laten controleren | Zo laten | Alleen in de nieuwe laag |
| Verplichte velden per cateringdienst | Datum, tijd, plaats, aantal, budget | Per dienst een eigen lijst | Die vijf; instelbaar |
| Reistijd en marge | Jij bevestigt ze per adres | Een routedienst (kost geld) | Zonder jouw getal geen vertrektijd |
| Herinnering bij een open klacht | Nooit sturen | Zelf kiezen per factuur | Nooit; onbekend telt als vraag |
| Bewaartijd van klantgegevens | Een vaste termijn kiezen vóór blok D live gaat | Zelf opruimen | Nog geen opruimtaak |
| Meetplannen, grenzen en schoonmaaklijst | Jij vult ze in | - | Leeg; dan geen vrijgave |
| Ovens en apparaten: hoeveel past, wat mag samen | Jij vult het in | - | Leeg geeft een open punt |
| Speedy-kleuren en stilte van de thermometer | Jij noemt de grenzen | - | Leeg |
| Fotogrenzen | Bepalen op tien echte foto's | Alles zelf bekijken | Zonder grens beslis jij |
| Laadtijd van een sitepagina | 3 seconden | Zelf kiezen | Instelbaar |

Over de bewaartijd: een dieetwens kan iets over gezondheid zeggen. Briefings en verzonden berichten kan de app volgens dit voorstel niet wissen. Dat moet je oplossen vóór er echte klanten in komen. Ik ben geen jurist; laat het nakijken.

## 6. Databasevoorstellen

Ze staan in `supabase/voorstellen/onderdeel-3`, buiten de migraties. Alleen toevoegen, met een terugweg.

| Blok | Nieuwe tabellen | Functies |
|---|---|---|
| A | 12 | 1 |
| B | 16 | 3 |
| C | 7 | 1 |
| D | 17 | 2 |

Getest op een eigen Postgres: twee keer draaien kan, niets bestaands verandert, en na de terugweg is het schema weer gelijk. Gewone gebruikers kunnen er niet bij. Ze hebben onderdeel 1 nodig.

## 7. Niet getest

- **Echte AI.** De opdracht en de keuring zijn getest met vaste antwoorden. Hoe goed AI echt leest of schrijft, weten we niet.
- **Echte bank, mail, Google en Metricool.** Niets is gelezen of verstuurd.
- **De kassa.** Alleen gelezen als code. Niets is gescand of geprint.
- **Echte foto's.** Het postbeeld (CAMP-52) heb ik bekeken met een getekend testbeeld. Logo en kop staan goed. Video is niet gebouwd.
- **De Experience-app.** Publiceren gebeurt alleen in het geheugen.
- **De live database.** Draai een voorstel eerst op een kopie van het echte schema.
- **Schermen.** Niet gebouwd.
- **Klachtwoorden.** KLANT-03 werkt met een vaste woordenlijst en kan een vreemd geschreven klacht missen. Blijf zelf meelezen.

Vercel maakt bij een push vanzelf een testversie. Die heb ik niet geopend.

## 8. Alle kaarten

Er zijn drie standen: logica getest, aangesloten op echte gegevens, in het echt aangetoond. Elke kaart heeft alleen de eerste. Bestanden staan in `src/lib/kantoor/dossier`.

### A. Geld en voorraad (56)

| Kaart | Fase | Stand | Waar |
|---|---|---|---|
| CREDIT-01 Creditzoeker | 2 | Logica getest | `posten.ts:92` |
| CREDIT-02 Creditrekenaar | 2 | Logica getest | `posten.ts:109` |
| CREDIT-03 Retourcontroleur | 2 | Logica getest | `posten.ts:118` |
| CREDIT-04 Retourboeker | 2 | Logica getest | `voorraad.ts:84` |
| CREDIT-05 Claimcontroleur | 2 | Logica getest | `posten.ts:130` |
| GELD-01 Verplichtingenbeheerder | 2 | Logica getest | `posten.ts:13` |
| GELD-02 Betaalbewijszoeker | 2 | Logica getest | `posten.ts:32` |
| GELD-03 Geschilbewaker | 2 | Logica getest | `posten.ts:46` |
| GELD-04 Termijnbewaker | 2 | Logica getest | `posten.ts:57` |
| GELD-05 Betaalcontroleur | 2 | Logica getest | `posten.ts:72` |
| BANK-01 Banklezer | 2 | Logica getest | `bank.ts:15` |
| BANK-02 Afletteraar | 2 | Logica getest | `bank.ts:87` |
| BANK-03 Pinvergelijker | 2 | Logica getest | `bank.ts:154` |
| BANK-04 Periodecontroleur | 2 | Logica getest | `maand.ts:10` |
| BANK-05 Boekhoudkoppelaar | 3 | Logica getest | `bank.ts:181` |
| BANK-06 Dossiermaker boekhouder | 2 | Logica getest | `maand.ts:96` |
| DAG-01 Dagverzamelaar | 2 | Logica getest | `dag.ts:12` |
| DAG-02 Kasrekenaar | 2 | Logica getest | `dag.ts:92` |
| DAG-03 Kasteller | 2 | Logica getest | `dag.ts:107` |
| DAG-04 Dagvergelijker | 2 | Logica getest | `dag.ts:131` |
| DAG-05 Dagafsluiter | 2 | Logica getest | `dag.ts:143` |
| STAND-01 Standbeheerder | 2 | Logica getest | `voorraad.ts:11` |
| STAND-02 Vrijevoorraadbeheerder | 2 | Logica getest | `voorraad.ts:27` |
| STAND-03 Houdbaarheidsplanner | 2 | Logica getest | `voorraad.ts:36` |
| STAND-04 Tekortmelder | 2 | Logica getest | `voorraad.ts:44` |
| STAND-05 Voorraadteller | 2 | Logica getest | `voorraad.ts:54` |
| STAND-06 Voorraadonderzoeker | 2 | Logica getest | `voorraad.ts:71` |
| STAND-07 Correctieboeker | 2 | Logica getest | `voorraad.ts:84` |
| INKOOP-01 Behoefteplanner | 2 | Logica getest | `inkoop.ts:8` |
| INKOOP-03 Leveranciersvergelijker | 2 | Logica getest | `inkoop.ts:28` |
| INKOOP-04 Collirekenaar | 2 | Logica getest | `inkoop.ts:18` |
| INKOOP-05 Bestelschrijver | 2 | Logica getest | `inkoop.ts:50` |
| INKOOP-06 Bestelverzender | 2 | Logica getest | `inkoop.ts:73` |
| INKOOP-07 Leveringsbewaker | 2 | Logica getest | `inkoop.ts:84` |
| INZICHT-01 Verkoopanalist | 2 | Logica getest | `inzicht.ts:8` |
| INZICHT-02 Margeanalist | 2 | Logica getest | `inzicht.ts:22` |
| INZICHT-03 Dervingsanalist | 2 | Logica getest | `inzicht.ts:31` |
| INZICHT-04 Beschikbaarheidsanalist | 2 | Logica getest | `inzicht.ts:44` |
| INZICHT-06 Assortimentsadviseur | 2 | Logica getest | `inzicht.ts:52` |
| INZICHT-07 Campagnemeter | 3 | Logica getest | `inzicht.ts:90` |
| BESLUIT-52 Vaste regel aan- of uitzetten, met reden en einddatum | 2 | Logica getest | `voorraad.ts:137` |
| ONTV-52 Vaste regel | 2 | Logica getest | `voorraad.ts:166` |
| STAND-51 Derving registreren | 2 | Logica getest | `voorraad.ts:120` |
| KADO-51 Kadobon aanmaken met nummer en bedrag | 2 | Logica getest | `posten.ts:139` |
| KADO-52 Kadobon opzoeken en gebruiken; het restbedrag blijft staan | 2 | Logica getest | `posten.ts:139` |
| KADO-53 Openstaande kadobonnen als verplichting in de cijfers | 2 | Logica getest | `posten.ts:139` |
| INKOOP-51 Voorraadwachter | 2 | Logica getest | `inkoop.ts:104` |
| DAG-51 Omzetteller | 2 | Logica getest | `dag.ts:182` |
| GELD-51 Btw-klaarzetter | 2 | Logica getest | `maand.ts:162` |
| INZICHT-51 Weekrapport | 2 | Logica getest | `inzicht.ts:76` |
| GELD-52 Jaarwerk-klaarzetter | 2 | Logica getest | `maand.ts:184` |
| GELD-53 Ritten- en urenlezer | 2 | Logica getest | `maand.ts:35` |
| DAG-52 Geld verplaatsen vastleggen | 2 | Logica getest | `dag.ts:32` |
| DAG-53 Geldstand per plek | 2 | Logica getest | `dag.ts:208` |
| BANK-51 Maandcontrole | 2 | Logica getest | `maand.ts:55` |
| BANK-52 Maand afsluiten of heropenen | 2 | Logica getest | `maand.ts:107` |

### B. Keuken (51)

| Kaart | Fase | Stand | Waar |
|---|---|---|---|
| PAKKET-01 Pakketontleder | 2 | Logica getest | `pakket.ts:10` |
| PAKKET-02 Pakketcapaciteitsplanner | 2 | Logica getest | `pakket.ts:24` |
| PAKKET-03 Pakketcalculator | 2 | Logica getest | `pakket.ts:33` |
| PAKKET-04 Inpakcontroleur | 2 | Logica getest | `pakket.ts:45` |
| PAKKET-05 Doosbeheerder | 2 | Logica getest | `pakket.ts:61` |
| STICKER-01 Weegmedewerker | 2 | Logica getest | `etiket.ts:89` |
| STICKER-02 Portierekenaar | 2 | Logica getest | `etiket.ts:89` |
| STICKER-03 Stickermaker | 2 | Logica getest | `etiket.ts:89` |
| STICKER-04 Herdrukbeheerder | 2 | Logica getest | `etiket.ts:89` |
| STICKER-05 Stukcontroleur | 2 | Logica getest | `etiket.ts:89` |
| RECEPT-01 Receptbeheerder | 2 | Logica getest | `recept.ts:7` |
| RECEPT-02 Grondstoffenkoppelaar | 2 | Logica getest | `recept.ts:63` |
| RECEPT-03 Rendementsrekenaar | 2 | Logica getest | `recept.ts:72` |
| RECEPT-04 Portieplanner | 2 | Logica getest | `recept.ts:82` |
| RECEPT-05 Receptcalculator | 2 | Logica getest | `recept.ts:90` |
| RECEPT-06 Gevolgenonderzoeker | 2 | Logica getest | `recept.ts:101` |
| MAAK-01 Vraagbundelaar | 2 | Logica getest | `maak.ts:13` |
| MAAK-02 Diepvriesplanner | 2 | Logica getest | `maak.ts:28` |
| MAAK-03 Mise-en-placeplanner | 2 | Logica getest | `maak.ts:43` |
| MAAK-04 Batchplanner | 2 | Logica getest | `maak.ts:60` |
| MAAK-05 Apparatuurplanner | 2 | Logica getest | `maak.ts:68` |
| MAAK-06 Terugplanner | 2 | Logica getest | `maak.ts:80` |
| MAAK-07 Aandachtsplanner | 3 | Logica getest | `maak.ts:90` |
| MAAK-08 Chef van de dag | 2 | Logica getest | `maak.ts:104` |
| BATCH-01 Partijmaker | 2 | Logica getest | `batch.ts:9` |
| BATCH-02 Grondstoffenuitgever | 2 | Logica getest | `batch.ts:27` |
| BATCH-03 Keukenschermbeheerder | 2 | Logica getest | `batch.ts:37` |
| BATCH-04 Procesregistrator | 2 | Logica getest | `batch.ts:47` |
| BATCH-05 Verpakkingsmedewerker | 2 | Logica getest | `batch.ts:71` |
| BATCH-06 Opbrengstteller | 2 | Logica getest | `batch.ts:82` |
| BATCH-07 Productieboeker | 2 | Logica getest | `batch.ts:91` |
| KWAL-01 Fichebeheerder | 2 | Logica getest | `kwaliteit.ts:13` |
| KWAL-02 Specificatielezer | 2 | Logica getest | `kwaliteit.ts:21` |
| KWAL-03 Allergenenvergelijker | 2 | Logica getest | `kwaliteit.ts:42` |
| KWAL-04 Meetplanner | 2 | Logica getest | `kwaliteit.ts:57` |
| KWAL-05 Meetmedewerker | 2 | Logica getest | `kwaliteit.ts:68` |
| KWAL-06 Afwijkingsbewaker | 2 | Logica getest | `kwaliteit.ts:81` |
| KWAL-07 Kwaliteitsverantwoordelijke | 2 | Logica getest | `kwaliteit.ts:97` |
| ETIKET-01 Sjabloonkeuze | 2 | Logica getest | `etiket.ts:12` |
| ETIKET-02 Datumcontroleur | 2 | Logica getest | `etiket.ts:21` |
| ETIKET-03 Etiketteringsmedewerker | 2 | Logica getest | `etiket.ts:30` |
| ETIKET-05 Printcontroleur | 2 | Logica getest | `etiket.ts:49` |
| ETIKET-06 Afdrukbeheerder | 2 | Logica getest | `etiket.ts:59` |
| TRACE-01 Herkomstonderzoeker | 2 | Logica getest | `trace.ts:9` |
| TRACE-02 Bestemmingsonderzoeker | 2 | Logica getest | `trace.ts:30` |
| TRACE-03 Blokkadebeheerder | 2 | Logica getest | `trace.ts:41` |
| TRACE-04 Berichtvoorbereider | 2 | Logica getest | `trace.ts:60` |
| TRACE-05 Incidentcoördinator | 2 | Logica getest | `trace.ts:84` |
| MAAK-51 Speedy-planner | 2 | Logica getest | `maak.ts:115` |
| KWAL-51 Dagelijkse schoonmaak- en meetlijst klaarzetten | 2 | Logica getest | `kwaliteit.ts:117` |
| BATCH-51 Temperatuurverloop vastleggen met de gekoppelde thermometer | 2 | Logica getest | `batch.ts:110` |

### C. Beeld, site en mensen (15)

| Kaart | Fase | Stand | Waar |
|---|---|---|---|
| RIT-06 Onderhoudsplanner | 2 | Logica getest | `mensen.ts:43` |
| CAMP-01 Campagneplanner | 2 | Logica getest | `campagne.ts:14` |
| CAMP-02 Invalshoekredacteur | 2 | Logica getest | `campagne.ts:25` |
| CAMP-03 Tekstschrijver | 2 | Logica getest | `campagne.ts:42` |
| CAMP-04 Beeldselecteur | 2 | Logica getest | `campagne.ts:60` |
| CAMP-05 Actiecontroleur | 2 | Logica getest | `campagne.ts:70` |
| CAMP-06 Campagneuitvoerder | 2 | Logica getest | `campagne.ts:85` |
| KENNIS-54 Medewerker inwerken | 2 | Logica getest | `mensen.ts:8` |
| CAMP-51 Contentplanner | 2 | Logica getest | `campagne.ts:96` |
| CAMP-52 Beeldbewerker | 2 | Logica getest | `campagne.ts:119` |
| CAMP-53 Sitewachter | 2 | Logica getest | `campagne.ts:150` |
| SEO-51 SEO-wachter | 2 | Logica getest | `vindbaar.ts:9` |
| SEO-52 Zoeklezer | 2 | Logica getest | `vindbaar.ts:42` |
| SEO-53 SEO-schrijver | 2 | Logica getest | `vindbaar.ts:55` |
| SEO-54 Google-profielwachter | 2 | Logica getest | `vindbaar.ts:72` |

### D. Klant en catering (48)

| Kaart | Fase | Stand | Waar |
|---|---|---|---|
| VRAAG-01 Klantzoeker | 3 | Logica getest | `klant.ts:15` |
| VRAAG-02 Aanvraaglezer | 3 | Logica getest | `klant.ts:32` |
| VRAAG-03 Compleetheidscontroleur | 3 | Logica getest | `klant.ts:79` |
| VRAAG-04 Agendacontroleur | 3 | Logica getest | `klant.ts:88` |
| VRAAG-05 Antwoordschrijver | 3 | Logica getest | `klant.ts:107` |
| OFFERTE-01 Menuadviseur | 3 | Logica getest | `offerte.ts:12` |
| OFFERTE-02 Dieetcoördinator | 3 | Logica getest | `offerte.ts:31` |
| OFFERTE-03 Offertecalculator | 3 | Logica getest | `offerte.ts:48` |
| OFFERTE-04 Versiebeheerder offerte | 3 | Logica getest | `offerte.ts:68` |
| OFFERTE-05 Offerteschrijver | 3 | Logica getest | `offerte.ts:86` |
| OFFERTE-06 Offerteverzender | 3 | Logica getest | `verzend.ts:1` |
| OFFERTE-07 Akkoordbewaker | 3 | Logica getest | `offerte.ts:110` |
| BEZET-01 Urenplanner | 3 | Logica getest | `planning.ts:15` |
| BEZET-02 Roostermaker | 3 | Logica getest | `planning.ts:31` |
| BEZET-03 Materieelplanner | 3 | Logica getest | `planning.ts:53` |
| BEZET-04 Dienstbevestiger | 3 | Logica getest | `planning.ts:69` |
| BEZET-05 Urenregistrator | 3 | Logica getest | `planning.ts:80` |
| RIT-01 Paklijstmaker | 3 | Logica getest | `planning.ts:92` |
| RIT-02 Bakkenplanner | 3 | Logica getest | `planning.ts:113` |
| RIT-03 Ritplanner | 3 | Logica getest | `planning.ts:131` |
| RIT-04 Laadcontroleur | 3 | Logica getest | `planning.ts:153` |
| RIT-05 Retourcontroleur materieel | 3 | Logica getest | `planning.ts:163` |
| SERVICE-01 Draaiboekmaker | 3 | Logica getest | `service.ts:8` |
| SERVICE-02 Uitgifteplanner | 3 | Logica getest | `service.ts:24` |
| SERVICE-03 Meerwerkregistrator | 3 | Logica getest | `service.ts:35` |
| SERVICE-04 Restantregistrator | 3 | Logica getest | `service.ts:46` |
| SERVICE-05 Eventafsluiter | 3 | Logica getest | `service.ts:59` |
| UITFACT-01 Termijncontroleur | 3 | Logica getest | `uitfact.ts:16` |
| UITFACT-02 Meerwerkcontroleur | 3 | Logica getest | `uitfact.ts:28` |
| UITFACT-03 Verkoopfactuurmaker | 3 | Logica getest | `uitfact.ts:36` |
| UITFACT-04 Factuurverzender | 3 | Logica getest | `verzend.ts:1` |
| UITFACT-05 Nacalculator | 3 | Logica getest | `uitfact.ts:49` |
| UITFACT-06 Herinneringsschrijver | 3 | Logica getest | `uitfact.ts:65` |
| KLANT-02 Orderzoeker | 3 | Logica getest | `klant.ts:126` |
| KLANT-03 Klachtmelder | 3 | Logica getest | `klant.ts:136` |
| KLANT-04 Serviceassistent | 3 | Logica getest | `klant.ts:157` |
| KLANT-05 Berichtverzender | 3 | Logica getest | `verzend.ts:1` |
| KLANT-06 Opvolgingsbewaker | 3 | Logica getest | `klant.ts:172` |
| BELEEF-01 Inhoudsbeheerder | 3 | Logica getest | `beleef.ts:13` |
| BELEEF-02 Proeverijplanner | 3 | Logica getest | `beleef.ts:26` |
| BELEEF-03 Quizredacteur | 3 | Logica getest | `beleef.ts:45` |
| BELEEF-04 Bronnencontroleur | 3 | Logica getest | `beleef.ts:62` |
| BELEEF-05 QR-tester | 3 | Logica getest | `beleef.ts:77` |
| BELEEF-06 Gastenpaginabeheerder | 3 | Logica getest | `beleef.ts:90` |
| IDEE-51 Dagpitcher | 3 | Logica getest | `idee.ts:10` |
| IDEE-52 Trendscout | 3 | Logica getest | `idee.ts:29` |
| IDEE-53 Receptbedenker | 3 | Logica getest | `idee.ts:42` |
| IDEE-54 Cadeaumomentwachter | 3 | Logica getest | `idee.ts:65` |
