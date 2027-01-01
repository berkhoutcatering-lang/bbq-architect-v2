# Bevestiging per mailkeuze

De proef voegt een aparte bevestiging toe aan het voorkeurenregister van de weekendmail. Ze zet geen tijdtaak, verzender of databasemigratie aan. De bestaande website krijgt hetzelfde neutrale antwoord op de aanmelding.

## Zelf controleren

Voer dit uit vanuit een lokale werkkopie met de normale afhankelijkheden van Architect. Gebruik een tijdelijke map zonder klantgegevens en zonder omgevingsbestanden.

```bash
npx --no-install vitest run src/lib/mailvoorkeur/bevestigen.test.ts
proefmap=$(mktemp -d)
cp docs/mailproef/{fixture.sql,voorstel.sql,dubbel.sql,dubbel.mjs} "$proefmap"
(
  cd "$proefmap" &&
  npm install --prefix . --ignore-scripts --no-save --no-audit --no-fund @electric-sql/pglite@0.3.15 &&
  node dubbel.mjs
)
```

De lokale proef opent een lege database in het geheugen. Ze laadt het basisvoorstel tot aan de rollback en voegt daarna dubbel.sql toe in dezelfde transactie. De oorspronkelijke proef.mjs blijft apart bruikbaar voor alleen het basisvoorstel. Beide proeven draaien hun wijzigingen terug. Doe niets met de SQL in een live database.

## Zo loopt een keuze door het systeem

1. De website levert de gekozen doelen, tekstversie 3 en het adres aan via de bestaande serverroute. Met dubbel.sql vraagt mail_aanmelden per onbevestigde keuze één bericht aan. De oude formulieren blijven buiten de wachtrij. Geen vinkje voor aanbiedingen betekent geen nieuwe aanvraag voor dat doel.
2. Een toekomstige vertrouwde servertaak roept verstuurVolgendeBevestiging(bezorg) aan. Alleen de aparte serverinstellingen HB_MAIL_BEVESTIGING met waarde aan en HB_MAIL_BEVESTIGINGSORIGIN met de canonieke HTTPS-origin van Architect zonder eindslash openen de functie en de bevestigingspagina. De brug, winkelsleutel en organisatie moeten ook goed ingesteld zijn. De functie accepteert de bezorger van maakBezorger uit campagneServer.ts. Hij gebruikt uitsluitend de geconfigureerde afzender en een willekeurig kenmerk zonder adres.
3. De taak geeft maximaal één brief uit per aanroep en slaat alleen de hash van de geheime code op. De opdracht is eenmalig. Overgedragen betekent dat de gekozen dienst de brief heeft aangenomen. Of die bezorgd is, is nog onbekend. Behandel onzeker en fout als handmatig te controleren gevallen. Start geen blinde herhaling.
4. De link naar /api/public-mailvoorkeur/bevestigen bevat een URL-fragment met de code en het doel. De pagina verwijdert dit fragment direct uit de adresbalk. Alleen openen doet niets, ook bij voorvertoningen. De bezoeker bevestigt precies één keuze met de knop. Er staat geen adres op de pagina.
5. De POST accepteert alleen de eigen origin, de code en een geldig doel. De database vergelijkt de hash, controleert de inschrijving en de vervaltijd en verwerkt het bewijs in één transactie. Een klacht, afmelding of harde bounce blijft gelden. Ook de oudere functie die een losse bewijs-ID accepteerde is voor de servicerol afgesloten. Een bevestiging vervangt de aparte afmeldlink en laatste controle van een campagne niet.

## Grenzen van deze proef

- De opdracht vervalt 24 uur na aanvraag. Een uitgegeven link vervalt 24 uur na uitgifte. Opnieuw aanmelden tijdens de wachttermijn veroorzaakt geen tweede mail. Daarna kan de bezoeker een nieuw verzoek doen als er geen blokkade is. Een nieuwe aanmelding kan een eerdere afmelding niet opheffen.
- Bij een storing na uitgifte is de code niet terug te lezen. Kies vóór livegang een herstelprocedure voor gemiste berichten en controleer de bewaartermijn van verlopen bewijzen. Gebruik geen linktracking, URL-herschrijving of logging van de inhoud, de code of adressen. Controleer in de testomgeving dat de gekozen maildienst URL-fragmenten intact laat.
- De databaseproef gebruikt één sessie. Test daarnaast gelijktijdige aanmeldingen en claims, PostgREST, het echte rollenbeleid, de publieke HTTPS-route en blokkades vlak voor overdracht. Een afmelding na het ophalen van een bevestigingsopdracht kan de al onderweg zijnde brief nog kruisen. De bevestiging kan die afmelding niet opheffen.
- Controleer de openstaande en historische afmeldingen voordat je een echte bezorger aansluit. Het register kan een onbekend oud token pas aan een adres koppelen zodra het juiste dossier is gevonden. Er is geen achtergrondtaak of voorziening die dit automatisch oplost.
