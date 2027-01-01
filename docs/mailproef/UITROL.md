# Weekendmail activeren en bewaken

**De levering staat uit.** Er is geen klant geïmporteerd, mail verstuurd of tijdtaak toegevoegd. De oefenlijst op `/kantoor/week/mail` blijft fictief, ook als je later de aparte winkelplanning opent.

## Eerst lokaal controleren

Gebruik de volledige projectmap van Architect met Node 24, de geïnstalleerde projectafhankelijkheden en zonder omgevingsbestanden. Installeer de twee testhulpmiddelen alleen in deze wegwerpwerkkopie als ze ontbreken.

```sh
npm install --ignore-scripts --no-save --package-lock=false --no-audit --no-fund esbuild@0.27.3 @electric-sql/pglite@0.3.15
npx --no-install vitest run src/lib/mailvoorkeur src/lib/onderhoud
node docs/mailproef/installatie.mjs
node docs/mailproef/inhoud.mjs
node docs/mailproef/keten.mjs
node docs/mailproef/groot.mjs
node docs/mailproef/rooster.mjs status
```

Alle vier de databasecontroles laden dezelfde migratie in een lege PostgreSQL-database in geheugen. De eerste controle test installatie, herhaling, rechten, oude en nieuwe afmeldingen, herstel en het aan- en uitzetten van een tijdelijk rooster. De andere drie testen de winkelplanning, de serverroutes met nagebootste bezorger en maximaal 120 fictieve geadresseerden. De scripts wijzigen het echte rooster niet. De oudere SQL-bestanden in deze map dienen uitsluitend voor historische deelproeven.

## Database en historische afmeldingen

1. Controleer de code en oefen de uitrol eerst in een aparte omgeving met fictieve gegevens. Gebruik alleen `supabase/migrations/20270101121000_weekendmail.sql` voor de mailtabellen, via de bestaande migratieroute. De winkel, lidmaatschappen en Supabase-rollen moeten al bestaan. De installatie stopt bij een onbekend mailregister. Een herhaling met het installatiekenmerk laat de gegevens intact.
2. Houd `mail_intern` buiten de door de API gepubliceerde schema’s. De server gebruikt veertien afgebakende functies in `public`. Test de echte PostgREST-rechten, twee gelijktijdige aanmeldingen en claims, en het wegvallen van een verbinding na een claim. De lokale databaseproeven gebruiken één verbinding.
3. Controleer vóór verzending de oude formulieren, afmeldingen per doel, klachten en permanente bezorgfouten bij alle bronnen. Een telling geeft geen toestemming. Een oud adres krijgt geen automatische inschrijving. Bewaar geen adressen, links of geheimen in tickets of logboeken. Gebruik voor historische dossiers gebonden parameters vanuit een beveiligde beheersessie.
4. Met `mail_intern.historische_afmelding($1,$2,$3,$4,$5)` verwerkt een databasebeheerder één geverifieerde weigering. Geef winkel-UUID, adres, doel (`specials` of `afhaalmoment`), SHA-256 van de oorspronkelijke afmeldcode in kleine hexletters en het tijdstip met tijdzone. Ontbreekt een code in het dossier, gebruik dan de hash van een unieke stabiele dossierreferentie inclusief bron en winkel. Een nog onbekende **bestaande** link vereist altijd zijn oorspronkelijke hash. De eerste afmelding blijft staan, ook na herhaling of een latere aanmelding. Een ander adres met dezelfde hash wordt geweigerd. Gebruik voor beide doelen twee aanroepen. Vastgestelde klachten en permanente fouten kunnen via `public.mail_blokkeren($1,$2,$3)` met winkel-UUID, adres en `klacht` of `harde_bounce`. Controleer dat elke uitkomst `true` is.
5. Onopgeloste afmeldlinks blokkeren de selectie voor de hele winkel. Vind eerst het juiste dossier. Controleer per winkel zonder adressen op te halen.

```sql
select count(*) as onbekende_afmeldlinks
from mail_intern.token t
where t.org = $1 and t.adres is null
and exists (select from mail_intern.koppeling k
            where k.org=t.org and k.hash=t.hash and k.verzoek_op is not null);
```

Pas na controle van de historie wijst de databasebeheerder één actieve Admin aan. Gebruik de winkel-UUID en de gebruikers-UUID uit het lidmaatschap. Controleer de uitkomst. Alleen `true` betekent dat deze gebruiker aanbiedingen kan beoordelen. De functie vervangt geen andere eigenaar.

```sql
select mail_intern.eigenaar($1, $2, true);
```

## De website en de klok

1. Controleer samen met de websitewijziging het formulier met tekstversie 3, de aparte keuze voor aanbiedingen en het afmeldpad. Volg de [brug](README.md), [bevestiging](BEVESTIGEN.md) en [serverinstellingen](TAAK.md). Gebruik alleen eigen, verschillende serversleutels. De bestaande `CRON_SECRET` moet ten minste zestien tekens hebben, zonder spaties. Wijzigen raakt ook de andere tijdtaken.
2. Configureer de afzender en de ondertekende terugmeldingen voor klachten en bounces op `/api/public-mailvoorkeur/terug`. Controleer de winkeltag en afzender in een testomgeving. Laat de dienst links en URL-fragmenten intact. Houd de verzending uit tijdens de configuratie.
3. Pas na akkoord kun je vanuit de Architect-projectmap het **lokale** rooster toevoegen.

```sh
node docs/mailproef/rooster.mjs aan
node docs/mailproef/rooster.mjs status
git diff -- vercel.json
```

4. Controleer dat alleen `/api/cron/weekendmail` eenmaal per minuut is toegevoegd. Het project moet dit interval ondersteunen. De opdracht publiceert niets. De uitgegeven productieversie bepaalt het echte rooster. Vercel-voorvertoningen worden door de verzendroute geweigerd.
5. Begin met bevestigingen, de ingestelde terugmeldingen en `HB_MAIL_TAAK=aan`. Houd `HB_MAIL_PLANNING=uit` tot alles gecontroleerd is. Controleer de ontvangen bevestiging, de eenmalige klik, de uitsluiting na een klacht en de onderhoudspagina met het logboek. Open daarna de planning voor de aangewezen beheerder met `HB_MAIL_PLANNING=aan`. Gebruik voor iedere wijziging van serverinstellingen de gebruikelijke uitrolprocedure.
6. Laat de beheerder in **Weekendmail → Winkelplanning** de ontvangers opnieuw tellen en voor iedere aanbieding expliciet akkoord geven. Kies voldoende tijd tot de bestelsluiting. Standaard past één campagnebericht per minuut, maximaal acht indien zo ingesteld. In vijftien minuten zijn dat theoretisch 15 tot 120 adressen. Houd ruimte voor vertragingen. Er is geen automatische verzending van een volgende week of maand.

## Pauzeren en herstellen

- Trek een open planning in via het scherm. Voor een onmiddellijke stop van alle nog openstaande aanbiedingen van de eigenaar voert de databasebeheerder `select mail_intern.eigenaar($1,$2,false);` uit. Dit trekt de vrijgave in en annuleert open campagnes. Een overdracht die al onderweg is kan dit kruisen. Opnieuw vrijgeven herstart de geannuleerde campagnes niet.
- Pauzeer ook de bevestigingen met `HB_MAIL_TAAK=uit`. Verwijder het rooster met `node docs/mailproef/rooster.mjs uit` en voer de gecontroleerde versie uit in productie. Laat ontvangen van afmeldingen en terugmeldingen open. Verwijder het register niet.
- Controleer het onderhoud bij een gemiste taak. Op het minutenrooster geldt twee minuten speling. Een geslaagde taak of geaccepteerde overdracht bewijst geen bezorging. Controleer openstaande berichten per winkel met onderstaande query.

```sql
select id, campagne, status, gewijzigd_op
from mail_intern.campagnebrief
where org=$1 and status in ('bezig','onzeker')
order by gewijzigd_op;
```

- Controleer bij de dienst of het bericht is geaccepteerd. Bij twijfel blijft de campagne geblokkeerd. Alleen de databasebeheerder kan na controle `select mail_intern.afhandelen($1,$2,$3);` gebruiken met winkel-UUID, brief-ID en `overgedragen` of `geblokkeerd`. Bij `bezig` moet eerst vijf minuten zijn verstreken. Controleer dat het resultaat `true` is. De beslissing wordt vastgelegd. De bewuste brief komt nooit opnieuw in de wachtrij. De overige brieven kunnen binnen hun venster verdergaan, tenzij de campagne is ingetrokken.
- Een verloren bevestigingscode is niet terug te lezen. Na de wachttermijn van 24 uur kan de bezoeker opnieuw een aanvraag doen. Een bestaande afmelding blijft gelden.
