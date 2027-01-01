# Van weekendmail naar een geplande proef

## Zelf proberen

Open **Weekendmail** en kies **Zet proef klaar** en **Laatste controle**. Bekijk in stap 3 het bericht, de gekozen personen en het tijdstip. Een week of maand doorschuiven verandert alleen de datum. Controleer de inhoud, de prijs en de uiterste bestelling opnieuw. Vink je akkoord aan en kies **Proef inplannen**.

Laat Sam zich bij stap 2 afmelden. Kies daarna **Speel verzendmoment af**. Van de drie geselecteerde personen blijven er twee over. Een klacht sluit ook de betrokken persoon uit. Een storing blokkeert de proef. **Planning intrekken** annuleert een lopende planning.

De proef werkt met de klok van Schoonoord en een open scherm. De klok kan ook vanzelf het gekozen moment bereiken. De dubbel voorkomende en ontbrekende uren rond de tijdwissel zijn uitgesloten. Na een vertraging van vijftien minuten stopt de proef. Bij een handmatige sprong naar de volgende maand blijven dagnummer en tijd gelijk. De knop is uitgeschakeld als die dag of tijd ontbreekt. De download bevat de twee tekstvelden. Akkoord, lijst, tijd en simulatie blijven in het scherm.

## Serverproef

De eerste drie stappen bedienen alleen de oefenlijst. De aparte [winkelplanning](INHOUD.md) gebruikt de actuele tekst, een nieuwe ontvangersselectie en een eigen akkoord. De [tijdtaak](TAAK.md) en de route voor ondertekende terugmeldingen zijn standaard gesloten. Er is geen actief tijdschema.

- De serverfuncties lezen het account van de ingelogde gebruiker. De database accepteert een opdracht uitsluitend van de vooraf aangewezen actieve beheerder van de eigen winkel. Deze rol is standaard leeg. Oude formulieren moeten afzonderlijk zijn gecontroleerd. Een onbekende afmeldlink houdt alle aanbiedingen voor deze winkel tegen tot de blokkade is opgehelderd.
- Een akkoord geldt voor een vaste selectie, één winkel, één onderwerp en één tijd. Een vingerafdruk per geadresseerde bindt ook het adres, de afzender en de persoonlijke afmelding. De wachtrij bewaart referenties en hashes. De aparte servermodule voor de winkelplanning levert de goedgekeurde tekst en berekent de persoonlijke link bij gebruik.
- Een claim haalt hoogstens één brief op. De tijdtaak kan per minuut één tot acht campagnebrieven verwerken. De controles toetsen akkoord, tijdvenster en toestemming opnieuw. De klant kan tussentijds afmelden. De laatste controle leest de opdracht en de toestemming samen in één databasemoment. De eerste van reserveringssluiting en vijftien minuten na het geplande moment is de laatste grens. De vijftien minuten zijn een proefkeuze.
- De adapter voor het bestaande Resend-model gebruikt individuele platte tekst en een stabiel kenmerk per opdracht. Een positieve reactie betekent overdracht aan de dienst. Bij een afwijzing of een onduidelijk antwoord blijft de taak onzeker. Als zelfs het vastleggen van de reactie mislukt, blijft de taak in behandeling. Geen van beide gaat vanzelf opnieuw. Controleer dan eerst de dienst.

## Lokaal herhalen

Draai dit vanaf de projectmap in een schone werkkopie, met geïnstalleerde Architect-afhankelijkheden, Node 24 en uitsluitend fictieve gegevens. Plaats de extra hulpmiddelen alleen in een tijdelijke kopie van docs/mailproef als die daar ontbreken. Het onderstaande voorbeeld gaat uit van zo'n wegwerpwerkkopie.

```sh
npx --no-install vitest run src/lib/mailvoorkeur
npm install --prefix docs/mailproef --no-save --no-audit --no-fund @electric-sql/pglite@0.3.15 esbuild@0.27.3
node docs/mailproef/campagne.mjs --met-bevestiging
```

Met de bevestigingsmodule laadt de test eerst het register en vervolgens de dubbele bevestiging en de wachtrij in één lege PostgreSQL-database. De handlers en adapters werken met een nagebootste sessie, een vervanger voor de Supabase-client en een lokale testdienst. Twee bevestigingsberichten en één aanbieding worden in het testproces verwerkt. Openen van de bevestigingspagina geeft geen toestemming. Een tweede poging met hetzelfde bewijs valt af. Ontbreekt de bevestigingsmodule in de werkkopie, laat dan alleen voor de losse wachtrijproef de optie --met-bevestiging weg. De proef doet zelf een rollback. Voer de SQL-bestanden nooit als losse migraties uit.

## Nog te toetsen vóór gebruik met klanten

Controleer onder de werkelijke toegangsregels de opslag, afmeldlinks, goedkeuringsrechten, capaciteit, providerblokkades en terugmeldingen. Beoordeel alle oude verzoeken. Regel bewaking van vastgelopen taken, sleutelbeheer, bewaartermijnen en herstel bij fouten. Beperk toegangslogs voor persoonlijke afmeldlinks. Test gelijktijdige verbindingen en herstel na uitval op een apart project. De periode tussen de laatste databasecontrole en de externe overdracht vraagt een aanvullende blokkade bij de dienst.
