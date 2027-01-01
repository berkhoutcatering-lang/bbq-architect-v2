# Oude contacten en afmeldingen controleren

Open **Weekendmail → Bestaande contacten en afmeldingen controleren** via `/kantoor/week/mail/historie`. Houd de verzending gepauzeerd tot alle bronnen en blokkades gecontroleerd zijn. Deze route voegt geen toestemming toe, bevestigt geen adressen en maakt nooit een verzendopdracht.

## Installatie

Installeer eerst de weekendmailmigratie in de testomgeving en daarna `20270101132000_mailhistorie.sql`. De extra RPC is alleen via de bestaande serverclient met serverrechten beschikbaar. Het private schema blijft buiten de API. Configureer op de server `HB_MAIL_ORGANISATIE_ID`, `HB_MAIL_HISTORIE_EIGENAAR_ID` en de aparte `HB_MAIL_TOKEN_SLEUTEL` uit de mailopstelling. Wijs de bestaande maileigenaar aan. De sessie moet actief beheerderslid zijn. Bij een al aangewezen andere maileigenaar blokkeert de database de verwerking. Controleer het actuele lidmaatschap en verwijder de extra eigenaarinstelling wanneer de import is afgerond.

## Werkwijze

1. **Tel oude formulieren** geeft alleen aantallen van bereikbare openbare formulieren in de gekozen winkel. De telling stopt wanneer meer dan 500 dossiers moeten worden geladen of de opgehaalde resultaten onvolledig zijn. Bekijk alle afwijkingen in de oorspronkelijke dossiers. Deze telling verwerkt geen verzoeken. Een winkelklant, bestelling of oud contact is nooit voldoende voor een campagne.
2. Verzamel eerst alle afmeldingen, klachten en permanente bezorgfouten. Verwerk deze in gecontroleerde groepen per bron. Kies een privébestand in UTF-8 tot 60 kB, maximaal 100 gegevensregels. Gebruik de volledige kop, een komma of puntkomma als scheiding en geen vrije tekst of extra velden. De laatste twee velden zijn leeg behalve bij afmeldingen.
3. De datum van een afmelding is een ISO-tijdstip met tijdzone. Gebruik de SHA-256-hash van de oorspronkelijke afmeldcode in 64 kleine hextekens. Gebruik `zonder_link` uitsluitend als er nooit een link bestond. Een onbekende of verloren link eerst onderzoeken. Voer geen leesbare tokens in.
4. **Vergelijk met het register** controleert de aangeleverde gegevens zonder mutatie. Controleer de aantallen. De server bindt de proef aan winkel, beheerder, genormaliseerde gegevens en het controleresultaat. Pas na je vinkje en afzonderlijke bevestiging worden de regels in één databasehandeling verwerkt. De proef vervalt binnen vijf minuten. Bij een onduidelijke uitkomst eerst opnieuw vergelijken en het register controleren.
5. Voeg pas na de blokkades de resterende oude contacten toe. De import neemt eerst weigeringen over, past globale blokkades toe en zet overige contacten apart. Een dubbele regel levert geen tweede contact op. Een ongeldige regel blokkeert het hele bestand. Een bestaand geldig bewijs wordt door een contactregel niet gewijzigd. Bestaande weigeringen blijven geldig. De import blijft los van de goedkeuring van de mailhistorie uit UITROL.md.
6. Een klant die zelf een nieuwe inschrijving wil, gebruikt het actuele websiteformulier en de bijbehorende bevestiging per doel. Er worden geen herbevestigingsmails naar de geïmporteerde lijst gestuurd. Permanente blokkades worden nooit opgeheven via de import.

~~~csv
email;status;doel;datum;hash
a@example.invalid;contact;specials;;
b@example.invalid;afgemeld;afhaalmoment;2026-01-02T10:00:00Z;zonder_link
c@example.invalid;klacht;alle;;
d@example.invalid;harde_bounce;alle;;
~~~

## Controle

Gebruik de lokale tijdelijke omgeving zonder echte adressen of sleutels. De databaseproef gebruikt alleen PGlite. Controleer de nieuwe beheerpagina daarnaast met de echte rollen in de geïsoleerde acceptatieomgeving.

~~~sh
node docs/mailproef/historie.mjs
npx --no-install vitest run src/lib/mailvoorkeur/import.test.ts src/lib/mailvoorkeur/importServer.test.ts
~~~
