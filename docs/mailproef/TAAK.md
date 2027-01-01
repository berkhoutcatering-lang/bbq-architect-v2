# Tijdtaak en terugmeldingen

Dit voorstel voegt twee routes toe. Beide staan standaard uit. Er is geen wijziging in vercel.json of een actieve taak. De databaseproeven onder docs/mailproef blijven buiten het migratiepad.

## Lokaal testen

Gebruik vanuit de geïnstalleerde Architect-werkkopie zonder omgevingsbestanden `npx --no-install vitest run src/lib/mailvoorkeur/taak.test.ts`. De tests gebruiken uitsluitend fictieve adressen en onderscheppen alle HTTP-aanroepen van de Resend-client. De lokale SDK controleert de handtekening van de gesimuleerde terugmelding. Gebruik de andere proeven voor de rechten op de database, de claims, het bewijs per doel en het vastgelegde akkoord.

## Werking

Een toekomstige planner kan GET of POST gebruiken op /api/cron/weekendmail met de bestaande CRON_SECRET als Bearer. Een lege aanroep kan geen ontvanger, aantal of inhoud kiezen. De proxy laat deze route door. De route zelf controleert het geheim. Geef de website nooit de cron-sleutel.

Elke aanroep verwerkt maximaal één bevestiging en daarna maximaal acht campagnebrieven, één voor één. Tussen de stappen zit 800 ms rust. Vanaf twintig seconden na de start wordt geen nieuwe brief opgehaald. De laatste brief kan de bestaande tijdslimieten nog gebruiken binnen de zestig seconden van de route. Een mislukte of onzekere bevestiging houdt het campagnedeel voor die aanroep tegen. Elke overdracht gebruikt een eigen herhaalbare sleutel. Als de provider niet tijdig antwoordt, telt de verwerking als onzeker. Verifieer die bij de dienst voordat iemand een herstelpoging overweegt. Het cronlogboek krijgt alleen de uitkomst per onderdeel. Overgedragen betekent aanvaard door de dienst. Bezorging in de inbox is daarmee nog niet bewezen.

| Serverinstelling | Functie |
| --- | --- |
| HB_MAIL_BRIEVEN_PER_MINUUT | Eén cijfer van 1 tot en met 8. Zonder instelling geldt 1. De geselecteerde snelheid gaat mee in het akkoord. |
| HB_MAIL_TAAK | Alleen aan activeert de route. Een automatisch schema ontbreekt. |
| HB_MAIL_BRUG, HB_MAIL_SLEUTEL, HB_MAIL_ORGANISATIE_ID | De afgesproken winkel en de bestaande websiteverbinding. |
| HB_MAIL_BEVESTIGING, HB_MAIL_BEVESTIGINGSORIGIN | Losse schakelaar en HTTPS-origin voor eenmalige bevestigingen. |
| HB_MAIL_PLANNING, HB_MAIL_TOKEN_SLEUTEL, HB_MAIL_WEBSITE | Losse schakelaar, afzonderlijke interne sleutel en HTTPS-origin voor aanbiedingen en afmeldlinks. |
| HB_MAIL_VAN | Afzonderlijk geverifieerd afzenderadres zonder weergavenaam. |
| HB_MAIL_RESEND_API_KEY | Aparte verzendsleutel voor deze toepassing. De algemene mailsleutel wordt niet als terugval gebruikt. |
| HB_MAIL_TERUG, HB_MAIL_WEBHOOK_SECRET | Alleen aan met de eigen controlesleutel van de feedbackroute. Dit is ook nodig om de verzendtaak te openen. |

De taak vereist minstens één van de twee mailonderdelen. Zet een onderdeel alleen expliciet aan voor de betreffende omgeving. Zorg voor verschillende, willekeurige sleutels. De verzendroute controleert of de instellingen aanwezig zijn, maar kan niet vaststellen of de provider de juiste terugmeldingen heeft ingeschakeld.

## Uitsluitingen

POST /api/public-mailvoorkeur/terug controleert de handtekening met de Resend SDK op het oorspronkelijke bericht. De taak voegt bij verzending de winkeltag hb_mail toe. Verwerk alleen meldingen voor het eigen afzenderadres, deze tag en precies één geadresseerde. Een klacht of permanente bounce blokkeert alle doelen van dit adres in de winkel via mail_blokkeren. Een tijdelijke bounce geeft geen permanente blokkade. Een onbekende bouncecode of ontbrekende tag bij het eigen adres vraagt onderzoek. Bij een opslagfout krijgt de dienst een foutantwoord zodat de melding opnieuw kan worden aangeboden.

Laat de feedbackroute en de benodigde sleutels actief zolang meldingen over eerdere overdrachten kunnen binnenkomen, ook als de uitgaande taak wordt gepauzeerd. Controleer in een aparte testomgeving de precieze opmaak van de afzender, tags en bouncecode, de configuratie van de webhook en de behandeling van onbekende meldingen. Test met providerinstellingen die de links intact laten. Gebruik geen linktracking of logging van de inhoud.

## Vóór ingebruikname

Controleer eerst de capaciteit. Bij één taakstart per minuut en acht brieven per minuut passen in een kwartier hooguit 120 ontvangers. Een korter bestelvenster, een storing, vertraging of blokkade verlaagt dit aantal. Bij een onzekere uitkomst pauzeert de campagne. Een open overdracht blokkeert ook een volgende claim. Controleer in dat geval de maildienst en de planning. Een grotere campagne vraagt een apart geteste planning, bewaking en limiet. Controleer ook gelijktijdige claims, onderbrekingen na een claim, de toegang van de eigenaar, de overdracht tussen laatste controle en provider, alle historische afmeldingen en herstel na een storing. Er is geen automatische herstart van onzekere opdrachten.
