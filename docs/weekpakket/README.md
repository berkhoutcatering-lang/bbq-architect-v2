# Weekpakket reserveren en afhalen

## Werkdag

1. Open in Architect **De week → Pakket samenstellen**. Kies een pakket met maximaal twintig actieve, alcoholvrije producten zonder statiegeld. Houd een winkelbuffer aan en stel één of twee afhaalmomenten in. De online prijs is maximaal € 999,99 per pakket. Ieder onderdeel heeft een bekende voorraad, verkoopprijs, eenheid en btw nodig. Een ingevulde productdatum mag niet vóór de laatste afhaaldag liggen. Controleer zelf de samenstelling en vermeldingen voor klanten.
2. Haal het huidige weekaanbod op. Bij online verkoop toont de controle de prijs, afhaalmomenten en aantallen. Alleen de aangewezen actieve beheerder kan dit plaatsen. Een ander aanbod blijft staan. De server rekent alles opnieuw uit en vergelijkt de publicatie met het bevestigde voorbeeld.
3. Na online plaatsing neemt dit scherm de reserveringslink op in nieuwe concepten zolang de pakketopzet ongewijzigd blijft. Een eerder geopende mail opnieuw overnemen en controleren. Controleer de homepage na het verversen van de bijsturing. Controleer voor een geplande mail of het aanbod nog beschikbaar is. Een campagne en een gedeeld bericht lopen apart van de verkoop.
4. De klant kiest één tijdvak en één tot tien pakketten. Eén open reservering per ingevoerd telefoonnummer en actie. De klant krijgt het ordernummer en totaalbedrag in beeld. Er is geen vooruitbetaling, sms of marketinginschrijving. De klant bewaart de code. Een klant die de bestelling wil veranderen neemt contact op met de winkel.
5. Open **Afhaallijst en reserveringen** op /kantoor/week/afhalen. Onder **Inpakken en contact** staat de benodigde inhoud voor de hele bestelling. De lijst toont open bestellingen en recent afgehandelde afhaaldagen. Controleer het ordernummer en de naam. Open de bestaande afhaalbestelling op de toonbank, reken haar met één bon af en ververs de lijst. Een losse kassaverkoop laat de reservering open. De kassa verwerkt betaling en voorraad.
6. Annuleer alleen als de kassa is gesynchroniseerd en de bestelling nog open is. Informeer de klant zelf. Geannuleerde hoeveelheden worden weer vrij. Intrekken op de website stopt nieuwe reserveringen zonder bestaande orders te verwijderen. De actuele vrije voorraad, de winkelbuffer en de afhaalcapaciteit begrenzen elke nieuwe bestelling. Bij uitverkoop is online bestellen geblokkeerd. Bij nieuwe ruimte vóór de sluiting kunnen klanten weer reserveren zolang de actie actief is.

## Activeren in een afgeschermde testwinkel

Gebruik de bijbehorende websiteversie. Test eerst de bestaande toonbank met het bestellingencontract vanaf 1.4, de winkelinstellingen en het huidige voorraadschema. Installeer de migratie 20270101123000_weekpakket.sql via de reguliere route na de eerdere winkelmigraties. Houd schema private buiten de publieke API. De drie serverfuncties voor het aanbod vereisen de serverrol. De beheersfunctie controleert de ingelogde actieve Admin van de gekozen winkel. Voer geen proefgegevens in de echte winkel in.

| Instelling | Waar | Waarde in de testomgeving |
| --- | --- | --- |
| HB_WEEKPAKKET | Beide servers | aan |
| HB_WEEKPAKKET_ONLINE | Beide servers | aan voor reserveren. Gebruik uit voor een informatieblok zonder reserveringsformulier. |
| HB_WEEKPAKKET_SLEUTEL | Beide servers | Dezelfde afzonderlijke willekeurige sleutel van 32–128 tekens uit letters, cijfers, underscore of koppelteken. Alleen op de servers bewaren. |
| HB_WEEKPAKKET_SITE | Architect | HTTPS-oorsprong van de testwebsite zonder afsluitende schuine streep |
| HB_WEEKPAKKET_ORGANISATIE_ID | Architect | UUID van de oefenwinkel |
| HB_WEEKPAKKET_BEHEERDER_ID | Architect | UUID van de aangewezen actieve Admin |
| HB_ARCHITECT_URL en HB_ARCHITECT_SLUG | Website | HTTPS-oorsprong van de testversie van Architect en dezelfde winkelslug |

De twee servers moeten elkaar kunnen bereiken. De website moet in winkelmodus kunnen verkopen. Een testdomein dat naar een inlogpagina verwijst, blokkeert de koppeling. Sluit een eerdere actie eerst af vóór een omschakeling tussen informatief en online. Een publiek informatieblok stopt de avond vóór de deadline. Online reserveren stopt op de gekozen tijd in Amsterdam. De vestigingsnaam, productsamenstelling en prijs worden door de klant gecontroleerd vóór bevestiging.

De website gebruikt /api/weekpakket. De serververbinding loopt via /api/public-mailvoorkeur/weekpakket met een eigen sleutel om de bestaande toegangspoort voor websiteverzoeken te hergebruiken. Die route schrijft niets naar het mailregister. De bestaande ordertabel bewaart naam en telefoon. De extra tabel bevat alleen de verwijzing, hoeveelheid, actie, tijdvak en verwerkingssleutel.

## Controle

Gebruik de testkopie zonder productiegegevens met de gewone projectafhankelijkheden en PGlite. Voer beide opdrachten vanuit Architect uit.

~~~sh
node docs/weekpakket/controle.mjs
npx --no-install vitest run src/lib/kantoor/pakketten
~~~

De databaseproef gebruikt één lokale verbinding en vervangende winkelhelpers. Herhaal met het echte schema in de proefwinkel. Laat twee apparaten het laatste pakket tegelijk proberen, onderbreek het antwoord na een geslaagde reservering, herhaal met dezelfde sleutel, betaal één afhaalbon en controleer voorraad plus btw. Probeer ook afrekenen zonder netwerk en pas daarna synchroniseren. Gebruik uitsluitend fictieve naam en telefoon. Controleer de bescherming tegen grote aantallen verzoeken op beide servers en de toegang tot de afhaallijst.

Bij storing eerst de actie intrekken en controleren welke orders al zijn binnengekomen. Daarna de online schakelaar op beide servers uitzetten en de configuratie uitrollen. Laat de orderhistorie en de uitgiftelijst beschikbaar. Bij onbereikbare schermen de algemene websitebediening gebruiken om weekpakket als uitverkocht te markeren.
