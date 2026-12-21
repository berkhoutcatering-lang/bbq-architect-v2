# Kantoor, onderdeel 2: van telling tot prijs, kassa, schap en site

50 van de 51 kaarten zijn als logica gebouwd en getest. Niets is aangesloten, niets staat live. LEES-01 heb ik overgeslagen: jij stelde de UBL-lezer zelf uit. Code: [draft-PR #332](https://github.com/berkhoutcatering-lang/bbq-architect-v2/pull/332).

## 1. Stand per kaart

Er zijn drie standen: logica getest, aangesloten op echte gegevens, in het echt aangetoond. Vannacht gaat het alleen om de eerste. Geen enkele kaart heeft stand twee of drie.

Vooraf in de code gekeken: bij 30 kaarten bestond al een deel, 21 waren nieuw. Geen kaart was al helemaal af. Paden zonder map ervoor staan in `src/lib/kantoor`, de rest in `src/lib` of `supabase`.

| Kaart | Stand | Vooraf | Wat er al was | Nieuw |
|---|---|---|---|---|
| LEES-01 UBL-lezer | Niet gebouwd | deels | `ublIngress.ts:138`; `dossier/lees.ts:263` | - |
| VERSCHIL-03 Claimschrijver | Logica getest | nieuw | niets gevonden | `dossier/claim.ts:10` |
| VERSCHIL-04 Afhandelaar | Logica getest | nieuw | niets gevonden | `dossier/claim.ts:23` |
| VERSCHIL-05 Restantbewaker | Logica getest | nieuw | niets gevonden | `dossier/claim.ts:39` |
| PRIJS-01 Prijs per stuk of kilo | Logica getest | nieuw | niets gevonden | `dossier/prijs.ts:17` |
| PRIJS-02 Korting | Logica getest | nieuw | niets gevonden | `dossier/prijs.ts:30` |
| PRIJS-03 Kostprijs | Logica getest | deels | `dossier/regel.ts:69` | `dossier/prijs.ts:54` |
| PRIJS-04 Vergelijken met vorige prijs | Logica getest | nieuw | niets gevonden | `dossier/prijs.ts:78` |
| PRIJS-05 Marge | Logica getest | deels | `ontvangst/margebewaker.ts:14` | `dossier/prijs.ts:88` |
| PRIJS-06 Prijsadvies | Logica getest | deels | `ontvangst/prijsrekenaar.ts:86` | `dossier/prijs.ts:100` |
| PRIJS-07 Prijsversies | Logica getest | nieuw | niets gevonden | `dossier/prijs.ts:146` |
| PRIJS-51 Marktprijs (keuring) | Logica getest | deels | `ontvangst/marktprijszoeker.ts:48` | `dossier/prijs.ts:176` |
| PRIJS-52 Statiegeld apart | Logica getest | deels | `supabase/migrations/20261028120000_toonbank_catalogus.sql:96` | `dossier/prijs.ts:43` |
| BIER-01 Bronnen verzamelen | Logica getest | deels | `paspoort/agents.ts:98` | `dossier/bier.ts:12` |
| BIER-02 Bierfeiten | Logica getest | deels | `paspoort/agents.ts:136` | `dossier/bier.ts:23` |
| BIER-03 Juiste variant | Logica getest | nieuw | niets gevonden | `dossier/bier.ts:52` |
| BIER-04 Smaaktekst | Logica getest | deels | `paspoort/agents.ts:240` | `dossier/bier.ts:69` |
| BIER-05 Combinaties | Logica getest | deels | `paspoort/agents.ts:306` | `dossier/bier.ts:110` |
| BIER-51 Cijfervoorstel | Logica getest | deels | `paspoort/agents.ts:362` | `dossier/bier.ts:134` |
| BELEEF-51 Bierkaart Experience-app | Logica getest | deels | `content/makers.ts:163` | `dossier/bier.ts:156` |
| FOTO-01 Beeld kiezen of vragen | Logica getest | deels | `studio/keten/bronvastlegger.ts:26` | `dossier/foto.ts:14` |
| FOTO-02 Fotovraag (noodpad) | Logica getest | nieuw | niets gevonden | `dossier/foto.ts:44` |
| FOTO-04 Bewerken (keuring) | Logica getest | deels | `studio/keten/belichter.ts:14` | `dossier/foto.ts:76` |
| FOTO-05 Etiket keuren | Logica getest | deels | `studio/keten/keurmeester.ts:92` | `dossier/foto.ts:91` |
| FOTO-06 Formaten | Logica getest | deels | `studio/fotograaf.ts:261` | `dossier/foto.ts:104` |
| FOTO-07 Foto koppelen | Logica getest | nieuw | niets gevonden | `dossier/foto.ts:134` |
| FOTO-51 Foto zoeken (keuring) | Logica getest | deels | `studio/keten/fotozoeker.ts:151` | `dossier/foto.ts:160` |
| FOTO-52 Vorm herkennen | Logica getest | deels | `studio/fotograaf.ts:30`; `studio/fotograaf.ts:51` | `dossier/foto.ts:58` |
| FOTO-53 Etiket uitrollen | Logica getest | nieuw | niets gevonden | `dossier/foto.ts:183` |
| KASSA-01 Kassakaart | Logica getest | deels | `content/makers.ts:65` | `dossier/kassa.ts:12` |
| KASSA-02 Barcode controleren | Logica getest | deels | `winkel/ean.ts:38` | `dossier/kassa.ts:32` |
| KASSA-03 Verkoopeenheid | Logica getest | nieuw | niets gevonden | `dossier/kassa.ts:47` |
| KASSA-04 Kassaprijs controleren | Logica getest | nieuw | niets gevonden | `dossier/kassa.ts:60` |
| KASSA-05 Verkoopvoorwaarden | Logica getest | deels | `winkel/kassaCatalogus.ts:34` | `dossier/kassa.ts:77` |
| KASSA-06 Proefscan | Logica getest | nieuw | niets gevonden | `dossier/kassa.ts:94` |
| KASSA-07 Catalogus aanbieden (alleen logica) | Logica getest | deels | `winkel/kassaCatalogus.ts:325` | `dossier/kassa.ts:113` |
| KASSA-08 Tablet controleren | Logica getest | deels | `toonbank/status.ts:23` | `dossier/kassa.ts:144` |
| KASSA-51 Leeftijdscontrole | Logica getest | deels | `winkel/ophalen.ts:99` | `dossier/kassa.ts:157` |
| ETIKET-04 Schapkaartje | Logica getest | deels | `content/kaartje.ts:197` | `dossier/schapkaart.ts:2` |
| WEB-01 Sitetekst | Logica getest | deels | `content/makers.ts:105` | `dossier/web.ts:15` |
| WEB-02 Foto op de site | Logica getest | nieuw | niets gevonden | `dossier/web.ts:56` |
| WEB-04 Controle voor publiceren | Logica getest | deels | `content/ketting.ts:123` | `dossier/web.ts:67` |
| WEB-05 Klaarzetten voor de site | Logica getest | nieuw | niets gevonden | `dossier/web.ts:87` |
| WEB-06 Site nakijken | Logica getest | nieuw | niets gevonden | `dossier/web.ts:106` |
| KENNIS-51 Regel voorstellen | Logica getest | nieuw | niets gevonden | `dossier/kennis.ts:24` |
| KENNIS-52 Regel goedkeuren | Logica getest | nieuw | niets gevonden | `dossier/kennis.ts:38` |
| KENNIS-53 Regel terugnemen | Logica getest | nieuw | niets gevonden | `dossier/kennis.ts:53` |
| SYNC-51 Koppelingen bewaken | Logica getest | deels | `onderhoud/koppelingen.ts:60` | `dossier/beheer.ts:8` |
| SYNC-52 Fout uitleggen | Logica getest | deels | `onderhoud/foutuitleg.ts:55` | `dossier/beheer.ts:25` |
| SYNC-53 Reparatie als testversie | Logica getest | deels | `onderhoud/reparatie.ts:38` | `dossier/beheer.ts:57` |
| SYNC-54 Rechten per medewerker | Logica getest | nieuw | niets gevonden | `dossier/beheer.ts:82` |

De drie VERSCHIL-kaarten en PRIJS-51 stonden niet in je blokken, wel in je bestand. Ik heb ze meegebouwd.

## 2. Tests

| Run | Groen | Rood | Overgeslagen |
|---|---|---|---|
| Hele app | 3912 | 3 | 4 |
| Waarvan nieuw in onderdeel 2 | 125 | 0 | 0 |
| Database, eigen Postgres: voorstel | 24 | 0 | 0 |
| Database, eigen Postgres: onderdeel 1 opnieuw | 40 | 0 | 0 |

De drie rode tests waren ook rood vóór mijn werk:

- `souschef/uitvoeren.test.ts`: een testdatum die nu in het verleden ligt.
- `remOpLosseOnderdelen.test.ts`, losse knoppen: 1471, de grens is 1468.
- `remOpLosseOnderdelen.test.ts`, vaste kleuren: 1615, de grens is 1605.

De twee laatste staan niet in bouwlog 1. Ze komen waarschijnlijk door het proefscherm van onderdeel 1. Ik heb geen schermen toegevoegd.

Ik heb met opzet 33 fouten ingebouwd: 30 in de code en 3 in de database. De tests vingen er eerst 32. De gemiste: na een tweede start ging een genomen prijsbesluit weer open. Die test is aangescherpt en vangt hem nu.

**Proef F-TEST-001.** Twee keer dezelfde invoer geeft één set van vier voorstellen: prijs, kassa, schapkaartje en site. Kostprijs € 2,60, voorstel € 5,25 (40% marge) met een waarschuwing boven € 5. Alternatief € 4,95 (36%). Er ging niets naar buiten.

## 3. Wat botst

**Prijs**

- De bestaande prijsrekenaar kapt bier stil af op € 5. H4 wil € 5,25 met een waarschuwing. Ik volg H4.
- H4 waarschuwt onder 33% marge. De bestaande kleuren wisselen bij 38% en 30%. Beide staan er nu naast elkaar.
- H4 noemt een prijshistorie. Die tabel bestaat niet; hij zit in het databasevoorstel.
- Statiegeld is in de productentabel standaard 0. Onbekend en geen statiegeld zien er daar hetzelfde uit.
- De bestaande marktprijskeuring slaat de controle "pagina geopend" over als die lijst leeg is. In de nieuwe laag is dat dicht.

**Kassa en schap**

- KASSA-06: H4 zegt 1 en 3 stuks, het handboek 1 en 6. Ik test allebei.
- KASSA-03 zegt dat de kassa niet weegt. Besluit G13 van de Toonbank laat wegen wel toe.
- KASSA-05 rekent bier altijd als alcohol met 21% btw. De bestaande regel ziet tot en met 0,5% als alcoholvrij met 9%. Ik volg de bestaande regel; onbekend telt als alcohol.
- De kassanaam is nu "Brouwerij · Bier". De kaart wil merk en naam. Ik volg de kaart.
- Het bestaande schapkaartje is in kleur, de kaart wil zwart-wit. Het nieuwe staat ernaast; niets is vervangen.

**Bier, foto en onderhoud**

- Paspoort en content gebruiken verschillende smaakassen. Moutig en body tegenover geroosterd en kruidig.
- De bestaande bierkaart eist een cijfer. BELEEF-51 wil hem ook zonder.
- De bestaande Feitenzoeker zoekt op internet. BIER-01 mag dat niet zonder opdracht.
- De bestaande vormkeuze pakt de dichtstbijzijnde fles of het dichtstbijzijnde blik. De kaart wil een melding. Ik meld.
- KENNIS-51: het handboek zegt drie gelijke correcties, H6 zegt twee. Ik koos drie.
- De bestaande foutuitleg stuurt foutmeldingen ongefilterd naar AI. Daar kan een sleutel in staan. De nieuwe laag haalt die eruit; de bestaande code is niet aangepast.
- SYNC-53 en de bestaande reparatiecode noemen nog de bevriezing tot 3 januari. Die is vervallen.

**Wijziging aan bestaande code.** Eén: de regel die schaduw of echt bepaalt, is in `poortwachterServer.ts` een losse functie geworden. Hij werkt hetzelfde en blijft de enige plek.

## 4. Besluiten voor jou

| Besluit | Mijn advies | Alternatief | Nu gebouwd |
|---|---|---|---|
| Databasevoorstel uitvoeren | Pas na onderdeel 1 en na de kerst | Nog wachten, dan blijft alles logica | Niets op live |
| 18+ in de webshop vóór aankoop | Laten nakijken en regelen vóór er bier online gaat | Alcohol alleen in de winkel verkopen | Meldt een open punt als een controle ontbreekt |
| Bier boven € 5 | Voorstel met waarschuwing, jij tikt | Hard afkappen op € 5 | Waarschuwing |
| Statiegeld per product | Jij vult het in | Leeg laten, dan gaat het product niet naar de kassa | Leeg houdt de kassa tegen |
| Hoogste korting op alcohol | 25%, zoals de kassa nu | Lager | Instelbaar, 25% in de proef |
| Doelmarge andere groepen | Per groep één getal van jou | Per product kiezen | Alleen bier heeft 40% |
| Schapkaartje | Zwart-wit | Het bestaande kleurkaartje | Allebei bestaan |
| Wegen aan de kassa | Prijssticker per pakket | Wegen aan de kassa (G13) | De kassa weegt niet |
| Wanneer een regel voorstellen | Na 3 gelijke correcties | Na 2 | 3, instelbaar |
| Smaakassen | Eén lijst, die van het paspoort | Die van de kaartjes | Allebei bestaan |
| Fotogrenzen, scherpte en helderheid | Bepalen op tien echte foto's | Alles zelf bekijken | Zonder grens geen goedkeuring |
| Etiketregels | Jij zet ze vast na de eerste proef | Per foto kiezen | Zonder regels geen etiket |
| Wachttijd tablet | 5 minuten, dan een melding | 15 minuten | Leeg |
| Waarschuwen voor een koppeling verloopt | 14 dagen | 30 dagen | Leeg |

Over 18+ op afstand: de overheid vraagt een leeftijdscontrole [vóór de aankoop en bij het bezorgen](https://ondernemersplein.overheid.nl/doe-een-leeftijdscontrole-bij-alcohol-verkopen-op-afstand/). In BBQ Architect vond ik alleen de controle bij het afhalen. De code van de website heb ik niet gelezen. Ik ben geen jurist, dus laat dit bevestigen.

## 5. Databasevoorstel

Het voorstel staat in `supabase/voorstellen/onderdeel-2`, bewust buiten de migraties. Zo zet niemand het per ongeluk live.

- **Tien nieuwe tabellen:** prijsversies, publicaties, correcties, regelvoorstellen, regels, rechten, koppelingen, claims, claimbewijzen en grenzen.
- **Vijf lege kolommen:** product en verpakkingsversie bij de studiobronnen en studiofoto's, en het dossier bij de concepten.
- **Twee functies:** een prijsversie toevoegen, en een prijsversie op slot houden. In schaduw schrijft de eerste niets.

Getest op een eigen Postgres: twee keer draaien kan, niets bestaands verandert, en na de terugweg is het schema weer precies gelijk. Bestellingen, betalingen, voorraad en winkelprijzen raakt het niet. Een medewerker kan geen kostprijs lezen. Het heeft de tabellen van onderdeel 1 nodig.

## 6. Niet getest

- **Echte AI.** Het budget was € 0. De opdrachten en de keuring zijn getest met vaste antwoorden. Hoe goed AI echt leest of schrijft, weten we dus niet.
- **Echte foto's.** Uitrollen, formaten en keuring draaiden op getekende testbeelden.
- **Kassa, tablet en site.** Er is niets naartoe gestuurd. De proefscan is nagerekend, niet gescand.
- **Schapkaartje op papier.** Ik heb het als beeld bekeken met een korte en een lange naam. Het is niet geprint.
- **De live database.** Mijn test bouwt een deel van het schema na. Draai het voorstel vóór live eerst op een kopie van het echte schema.
- **Schermen.** Die heb ik niet gebouwd; dat vroeg je niet.

Vercel maakte bij de push vanzelf een testversie, zoals bij elke branch. Ik heb die niet geopend. In Vercel heb ik niets veranderd.
