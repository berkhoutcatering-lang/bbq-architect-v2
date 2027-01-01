# Weekendmail in de weekruimte

Dit is een oefening en een voorstel voor de aansluiting op [de website](https://github.com/berkhoutcatering-lang/hop-en-bites-website/pull/17). Verzending, publicatie en planning van echte taken ontbreken bewust. Voer de SQL uitsluitend met de lokale proef uit. Er is geen migratie.

De uitbreiding in [BEVESTIGEN.md](BEVESTIGEN.md) en [PLANNING.md](PLANNING.md) voegt een bewuste bevestiging per doel en een geplande verzending aan een lokale testdienst toe. De onderstaande basisproef gebruikt nog gesimuleerde bewijsreferenties. Voor een volledige ketenproef volg je PLANNING.md met --met-bevestiging.

## Wat Mathijs kan proberen

Open /kantoor/week/mail met een gekozen winkel. Het voorbeeld is fictief. Lees eventueel het .txt-bestand met de vier concepten uit [de pakketbouwer](https://github.com/berkhoutcatering-lang/bbq-architect-v2/pull/392) in. Controleer de tekst, zet de proef klaar, meld Sam af en kies de laatste controle. Twee van de drie geplande personen blijven over. Een klacht sluit alle doelen voor dat adres uit. Bij een storing gaat niemand door. Via Concept bewaren kun je de twee tekstvelden downloaden en later openen. Verder vervallen de tekst en proefkeuzes bij het verlaten van de pagina. Geen adresinvoer, automatische opslag of verzender.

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
- Een toekomstige verzender moet het beoogde adres, de inschrijving, het doel, de versie en het werkende afmeldtoken bij iedere poging opnieuw met controleerVlakVoor toetsen. Een fout houdt de overdracht tegen. Bouw ook controle bij de provider, afhandeling van klachten en onbestelbare mail, uitsluiting van dubbelen en expliciete goedkeuring van de definitieve tekst in. Afmelden ná controle en vóór overdracht blijft een apart aandachtspunt.
- Test vóór een productievoorstel op een gescheiden testproject met echte gelijktijdige verbindingen, herstel na storingen en rolgrenzen. Laat de migratie, verwerking van bestaande afmeldingen, bewaartermijnen, toegang tot bewijs en eventuele herinschrijving afzonderlijk beoordelen. De oefening zet geen van deze stappen in gang.
