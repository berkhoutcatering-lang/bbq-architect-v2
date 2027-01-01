# Mijn boek op een tweede apparaat

## Eerste gebruik

1. Open op je vertrouwde apparaat **Gerechten → Meer → Kookboek en rekenkamer → Mijn boek**. De rechtstreekse ingang is `/recepten/boek?eigen=1`. Meld je aan met je eigen beheerdersaccount en kies de juiste winkel.
2. Open eenmalig je persoonlijke JSON via **Boek openen**. Kies **Bewaar in winkel** en bevestig het uploaden. De browser toont een versienummer. Bewaar ook je eigen reservebestand.
3. Kies op het tweede apparaat, met hetzelfde account en in dezelfde winkel, **Mijn boek → Winkelkopie openen**. Open je recept of kies **Hervatten**. Controleer de metingen opnieuw. Een akkoord, ontvangstbewijs of scan wordt nooit vanuit een werkdag hersteld.
4. Sla wijzigingen zelf op met **Bewaar in winkel**. Deze kopie bevat het boek, je foto's en open tellingen. Kookvinkjes, proefnotities en prijsvelden worden niet meegenomen. Bewaar rapporten apart. Een andere versie op de server blokkeert overschrijven. Bewaar je eigen werk dan als bestand, open de laatste winkelkopie en verwerk alleen de ontbrekende wijzigingen.
5. Bij een onderbreking eerst je eigen bestand bewaren en vervolgens de winkelkopie opnieuw openen. Alleen een volledig ontvangen kopie wordt beschikbaar. De eerdere versie blijft bij een afgebroken overdracht staan. De server bewaart één complete versie en tijdens overdracht maximaal één onvoltooide. Een nieuwe opslag vervangt onvoltooide gegevens. De limiet voor een complete kopie is 50 MB. Bij veel foto's helpt het om kleinere eigen foto's te gebruiken.

## Artikel onthouden

1. Weeg de onderdelen en vul het aantal gevulde en apart gehouden bakken in. Gebruik de scanner of de knop voor het gekozen artikel. De ingang `/recepten/boek?ean=...` biedt na een geldige EAN een snelkeuze op de Inpaktafel. Een artikelcode in de URL of eerdere koppeling geldt nooit als bevestiging.
2. Controleer het stukartikel, de prijs en de datum. Open **Verkoopetiketten** en vul de productgegevens aan. Bevestig zelf de juiste datumsoort en controleer de etikettekst, inclusief alle benodigde vermeldingen.
3. Kies **Koppel artikel en bewaar tekst**. Bevestig het artikel en het recept. Dit bewaart afzonderlijk de etikettekst en productkoppeling voor dat recept binnen je eigen winkelaccount. De productkaart zelf verandert niet.
4. Bij de volgende partij kies je **Controleer gekoppeld artikel**. De actuele winkelgegevens en de kassa worden opnieuw gecontroleerd. Bevestig het artikel. Alleen bij overeenkomst van recept, receptregels, product, EAN, productnaam, ingrediënten, allergenen en bewaaradvies vult de Inpaktafel de eerdere tekst in. Controleer de samenstelling ook dan zelf en maak een nieuwe proefdruk. Akkoord, datumsoort en bevestiging dat er geen allergenen zijn, moeten opnieuw worden gegeven.
5. Na een bevestigde ontvangst opent **Stel met dit artikel een pakket samen** het pakket in een tweede tab. Bewaar je telrapport in de eerste tab.

## Technische controle

De migratie `20270101130000_keukenboek.sql` gebruikt een eigen tabel in het private schema. De gebruiker krijgt geen directe tabelrechten. Het nieuwe POST-eindpunt `/recepten/boek/opslag` gebruikt de ingelogde gebruikerssessie. Elke lees- en schrijfaanroep controleert in de database ook de actieve beheerdersrol en de winkel. De server publiceert alleen de versie na het laatste deel. Er wordt geen mail verstuurd en er is geen voorraadmutatie door het opslaan van een kopie. De offline editie opent deze opslag niet.

Voer in een tijdelijke projectkopie met de bestaande testafhankelijkheden en PGlite de volgende controles uit.

~~~sh
node docs/kookboek/winkelkopie.mjs
npx --no-install vitest run src/lib/kookboek
~~~

Herhaal in een testwinkel met twee echte browsers, gescheiden gebruikers en twee gelijktijdige wijzigingen. Controleer een onderbroken upload, foto, gewijzigde productkaart, nieuwe partij en het intrekken van de beheerdersrol. Een beveiligde verbinding is nodig. Bewaar privébestanden buiten Git.
