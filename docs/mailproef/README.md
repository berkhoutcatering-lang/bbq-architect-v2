# Weekendmail in de weekruimte

De proef bestaat uit een oefenscherm en een afgesloten servergedeelte. Het oefenscherm werkt met verzonnen personen. Het paneel voor de winkelplanning vereist afzonderlijke configuratie, een getoetste inschrijflijst en het akkoord van de aangewezen beheerder. De taak en de terugmeldingen staan uit. De [uitrolhandleiding](UITROL.md) beschrijft de installatie van het register en het optionele minutenrooster. De SQL in deze documentatiemap blijft uitsluitend voor geïsoleerde deelproeven.

- [Website](https://github.com/berkhoutcatering-lang/hop-en-bites-website/pull/17) en [bevestiging per doel](BEVESTIGEN.md) behandelen aanmelden, bevestigen en afmelden.
- [Planning en oefenklok](PLANNING.md) beschrijft het oefenen en de onderliggende wachtrij.
- [Akkoord en intrekken](INHOUD.md) voegt de vaste berichtinhoud en de werkelijke serveracties toe aan de proef.
- [Tijdtaak en terugmeldingen](TAAK.md) koppelt de opdracht aan de afleverdienst. Beoordeel de capaciteit vóór activering. Standaard gaat per aanroep één campagnebericht door. Met acht per minuut passen in een kwartier theoretisch 120 ontvangers.

## Wat Mathijs kan proberen

Open /kantoor/week/mail met een gekozen winkel. Het voorbeeld is fictief. Lees eventueel het .txt-bestand met de vier concepten uit [de pakketbouwer](https://github.com/berkhoutcatering-lang/bbq-architect-v2/pull/392) in. Controleer de tekst, zet de proef klaar, meld Sam af en kies de laatste controle. Twee van de drie geplande personen blijven over. Een klacht sluit alle doelen voor dat adres uit. Bij een storing gaat niemand door. Via Concept bewaren kun je de twee tekstvelden downloaden en later openen. Verder vervallen de tekst en proefkeuzes bij het verlaten van de pagina. De proefknoppen kunnen geen verzending starten. De aparte winkelplanning werkt met een eigen akkoord en een eigen selectie.

Een beheerder kan los daarvan de oude websiteformulieren laten tellen. Dat is een echte leesactie, uitsluitend na een klik. De server gebruikt sessie en RLS, controleert actief Admin-lidmaatschap en beperkt de selectie tot de gekozen winkel. De browser ontvangt alleen aantallen en de account- en winkelcontrole. Afmeldverzoeken tellen ook als nog onduidelijk is of ze zijn verwerkt. De selectie ziet alleen public_form met een herkenbaar event_type. Onjuist gecategoriseerde dossiers, nieuwe verzoeken in het losse register en andere bronnen blijven buiten beeld. Tijdens het pagineren kan een wijziging bij een gelijkblijvend totaal onopgemerkt blijven. Gebruik de telling uitsluitend als inventarisatie. Geen automatische import of vrijgave.

## Testen

Voer vanuit de geïnstalleerde Architect-werkkopie de gerichte tests uit.

```sh
npx --no-install vitest run src/lib/mailvoorkeur
proefmap=$(mktemp -d)
cp docs/mailproef/{proef.mjs,voorstel.sql,fixture.sql} "$proefmap"
(
  cd "$proefmap" &&
  npm install --prefix . --ignore-scripts --no-save --no-audit --no-fund @electric-sql/pglite@0.3.15 &&
  node proef.mjs
)
```

De proef maakt een lege PostgreSQL-database in geheugen, simuleert twee organisaties en rollen, voert een transactie uit en controleert het terugdraaien. De tests bestrijken verschillende volgordes op één verbinding. Gelijktijdige sessies, PostgREST, het echte rollenbeleid en time-outs op een traag netwerk vereisen aparte integratietests.

## Aansluiting in een geïsoleerde testomgeving

Zonder configuratie is de Architect-route gesloten. De website volgt dan nog de oude procedure via de aanvragen. De nieuwsbriefschakelaar blijft ongewijzigd. De instelling HB_MAIL_BRUG moet aan beide kanten exact de waarde aan hebben. Gebruik uitsluitend op de server een nieuwe, aparte, willekeurige HB_MAIL_SLEUTEL van 40–128 base64url-tekens. Configureer in Architect uitsluitend de vaste winkel via HB_MAIL_ORGANISATIE_ID en op de website de HTTPS-origin HB_ARCHITECT_URL. Vermijd secrets en gegevens van bezoekers in logs. Uitval van de geactiveerde brug mag geen extra aanvraag opleveren. Houd bij terugschakelen beide bronnen bij en pauzeer alle verzending.

- De website geeft tekstversie 3 en het aparte vinkje voor specials mee. Alleen een geldige combinatie wordt aanvaard. Geen vinkje geeft geen nieuwe toestemming voor specials. Een herhaling wist geen eerdere afmelding. Kerst, bestellingen en wachtlijst vallen buiten het register.
- Het register start in afwachting. Alleen een vertrouwde dienst mag na controle van een echt, eenmalig bevestigingsbewijs per inschrijving en doel de interne bevestiging uitvoeren. Een bewijs-ID is op zichzelf geen bewijs. De aparte bevestigingsproef bouwt de mail en de bevestigingspagina. Beide staan standaard uit. dubbel.sql schakelt de oude directe bewijsroute uit.
- Een vertrouwde dienst moet per doel een geldige afmeldlink met willekeurig token maken. Alleen de hash gaat naar de database. Bij een onbekende link bewaart het register de blokkade, ook als het adres later wordt gekoppeld. Controleer alle openstaande afmeldingen en koppel historische tokens voordat er iets verstuurd kan worden. Een volledig onbekend token kan nog geen specifiek adres blokkeren. Beoordeel hiervoor afzonderlijk de verzoeken waarvan de eigenaar nog ontbreekt. De oude formuliertelling voert die controle niet uit.
- De server controleert de inschrijving, versie, afmeldlink, het doel en het akkoord vlak voor de overdracht opnieuw. Bij een fout stopt de verzending. Afmelden ná controle en vóór de externe overdracht blijft een apart aandachtspunt. Toets ook de blokkades van de provider en de verwerking van ondertekende klachten en harde bezorgfouten.
- Test vóór ingebruikname op een gescheiden testproject met echte gelijktijdige verbindingen, herstel na storingen en rolgrenzen. Laat de migratie, verwerking van bestaande afmeldingen, bewaartermijnen, toegang tot bewijs en eventuele herinschrijving afzonderlijk beoordelen. De oefening zet geen van deze stappen in gang.
