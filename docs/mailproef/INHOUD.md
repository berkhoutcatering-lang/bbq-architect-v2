# Winkelplanning voor goedgekeurde aanbiedingen

Deze aanvulling vervangt de losse bron uit de eerdere planningsproef. De oefenlijst blijft gescheiden van de echte wachtrij. Het paneel voor de winkeleigenaar gebruikt uitsluitend het onderwerp en de tekst uit stap 1. De geselecteerde fictieve personen en het oefenakkoord spelen geen rol.

## Beoordeling in de winkel

1. Open de winkelplanning apart. Een beheerder moet in deze winkel actief zijn én als enige vrijgever zijn aangewezen.
2. Kies een verzendmoment en een latere sluiting voor bestellingen, in de tijdzone van Schoonoord. Controleer daarnaast de datums en de prijzen in je bericht.
3. Vraag een selectie voor aanbiedingen op. Alleen bevestigde inschrijvingen voor dit doel tellen mee. Oude, nog niet verwerkte afmeldingen of ontbrekende controle van de historie houden de selectie tegen. De browser ontvangt een aantal en een kort geldig controlebewijs. Er gaan geen adressen of inschrijvingsnummers naar het scherm.
4. Lees het bericht en geef expliciet akkoord. Na maximaal tien minuten, bij een andere geadresseerde of na wijziging van de tekst, afzender of planning is een nieuwe selectie nodig. De server leest de ontvangers opnieuw en de database valideert de selectie nogmaals in de boeking.
5. Intrekken stopt openstaande taken. Een reeds overgedragen bericht kan niet worden teruggehaald. Bij een onduidelijke reactie eerst de planning en de status van de dienst nakijken.

## Technische grenzen

De server controleert de sessie en de gekozen organisatie bij elk verzoek. De database bewaart één onveranderlijke tekst per campagne en hashes per geadresseerde. Een persoonlijke afmeldcode wordt pas op de server berekend uit de afzonderlijke sleutel, winkel, campagne en inschrijving. De domeinen voor controlebewijs en afmelden zijn gescheiden. De afzender, website, inschrijving, adres, doel, tijd, tekst en persoonlijke link moeten overeenkomen met de goedgekeurde versie. Verandering van de sleutel blokkeert wachtende taken. Regel sleutelbeheer en afhandeling van openstaande taken vóór vervanging. Een eerder gemaakte afmeldlink blijft via zijn opgeslagen hash herkenbaar.

De winkelplanning is standaard gesloten. De server vereist de bruginstellingen, HB_MAIL_PLANNING met de exacte waarde aan, HB_MAIL_VAN als enkel adres en HB_MAIL_WEBSITE als HTTPS-origin zonder eindslash. HB_MAIL_TOKEN_SLEUTEL is een aparte willekeurige serversleutel van 40 tot 128 base64url-tekens. Gebruik nooit een bestaande toegangs- of providersleutel. Instellingen voor taakverwerking en verzending staan hier los van. De benodigde tabellen staan uitsluitend in het lokale proefvoorstel.

## Geïsoleerde test

Gebruik de afhankelijkheden uit PLANNING.md en een schone werkkopie. Draai vanuit de projectmap de volgende opdrachten.

```sh
npx --no-install vitest run src/lib/mailvoorkeur
node docs/mailproef/inhoud.mjs
```

De tweede opdracht start één lege PostgreSQL-database in geheugen, laadt de vier voorstellen en voert de echte TypeScript-serveracties uit tegen een gesimuleerde Supabase-sessie. Een nagebootste dienst verwerkt alleen een fictieve aanbieding. Tijd wordt in de test versneld. De code verifieert onder meer twee bevestigde adressen, een afmelding na planning, een gewijzigde sleutel, een geweigerde rol en intrekken. Daarna volgt een rollback. Voer de SQL-bestanden nooit als losse migraties uit.

Vóór activering zijn onafhankelijke beoordeling, een aparte omgeving met echte toegangsregels en gelijktijdige verbindingen, beheer van historische verzoeken, bewaking van vastgelopen opdrachten en controle van de afleverdienst nodig. Beperk logging van persoonsgegevens en van persoonlijke links. De laatste controle en de externe overdracht blijven afzonderlijke momenten.
