# Overdracht: het agentenboek bouwen in BBQ Architect

*21 december 2026 · voor een nieuwe chat (Claude Code) · bron: `docs/kantoor/agentenboek.json`*

Het agentenboek (15 afdelingen, 42 kettingen, 264 taken) is het functionele ontwerp. Dit bestand zegt wat er al staat, wat er ontbreekt en waar je begint. **Lees eerst de harde regels, en daarna "Waar beginnen".**

---

## 1. Harde regels (gelden altijd)

- Mathijs is de CEO. Geen AI-CEO, geen AI-managers. Een manager is software die taken op voorwaarden start.
- Software waar het kan, AI waar het moet. Bedragen, aantallen, rechten en versies zijn altijd code.
- **Geen losse modelaanroep per rol.** Eén AI-aanroep mag meerdere A-taken van één document doen.
- Niets gaat live, wordt besteld, gemaild, betaald of gepubliceerd zonder akkoord van Mathijs. Een akkoord geldt voor één actie, één bestemming en één versie.
- Een factuur verandert nooit de voorraad. Alleen een bevestigde ontvangst doet dat (besteld ≠ gefactureerd ≠ ontvangen ≠ verkoopbaar).
- Barcodes koppelt Mathijs zelf bij het uitpakken. Allergenen vult nooit AI in. AI beschrijft of tekent geen etiket.
- Geen Untappd-score of -logo. Er is een eigen Hop & Bites-cijfer, en dat zet Mathijs.
- Een vakje dat niet te vinden is, blijft leeg en wordt gemeld. Nooit gokken (dus ook geen "10 colli = 240 stuks").
- Betaalde AI (Gemini, beeld-API's): eerst één test, nooit tientallen keren.
- Database: alleen toevoegen (nieuwe tabellen en kolommen), en elke wijziging pas na akkoord. Kassa, site en BBQ Architect delen één Supabase-database (`oheilybckvtsczmbczot`).
- **Niet aankomen:** de startpagina met de planning en de bestellingen, en `src/app/api/cron/bestellingen-koppelen`. Die gebruikt Mathijs dagelijks.
- Deploybevriezing tot en met 3 januari 2027. Live gaat alleen met `[noodfix]` in het commitbericht, na expliciet akkoord van Mathijs, en het pushen naar `main` doet hij of geeft hij vrij.
- Visueel werk eerst zelf renderen en bekijken voordat je zegt dat het klaar is.
- Praat met Mathijs in kort, simpel Nederlands.

## 2. Wat er nu staat

### Live (main, sinds 21 dec)

| Onderdeel | Waar |
|---|---|
| Kantoor-hotel, kamers, bibliotheek | `src/app/kantoor/**`, `src/lib/kantoor/hotel/**` |
| Register: 13 kamers, agents, reviewers, kettingrecepten | `src/lib/kantoor/hotel/register.ts` |
| Opdrachtenbord (werkbon per kamer, `metKlus`, `verdeel`) | `src/lib/kantoor/hotel/opdrachten.ts` + tabel `kantoor_opdrachten` |
| Drankketen in schaduw (Poortwachter → factuurlezer → artikelmatcher → Elings → prijs → uitpaklijst) | `src/lib/kantoor/drankketen*.ts`, `poortwachter*.ts`, `elings.ts`, cron `kantoor-drankketen` |
| Receptie en ochtendlijst (07:00, max 3 keuzes) en push | `src/lib/kantoor/ochtendlijst.ts`, `lijstmaker.ts`, `pusher.ts`, `receptie.ts`, crons `kantoor-receptie` en `kantoor-lijst` |
| Ontvangst: natelling, uitpakscherm, aftikken, scan, `kantoor_ontvangst_klaar` (RPC) | `src/lib/kantoor/ontvangst/**`, `src/app/m/uitpakken/**` |
| Prijsrekenaar (eerst online prijs, anders 40%; dichtstbijzijnde mooie prijs) | `src/lib/kantoor/ontvangst/prijsrekenaar.ts`, `marktprijszoeker.ts` |
| Productpaspoort (Bierkenner) | `src/lib/kantoor/paspoort/**`, `src/app/winkel/paspoort/**`, tabel `product_paspoort` |
| Studio (fotozoeker, bron, keurmeester) | `src/lib/kantoor/studio/**`, `studiofoto.ts`, tabellen `studio_bronnen` en `studio_fotos` |
| Content-concepten (kaartje, kassa, site, bierkaart, quiz, post) | `src/lib/kantoor/content/**`, tabel `kantoor_concepten` |
| Onderhoud (logboek, bolletjes, kosten, reparatie) | `src/lib/onderhoud/**`, `cron_runs`, `onderhoud_meldingen` |
| Reviewers: factuur, lijst, ontvangst, paspoort, reparatie | `src/lib/kantoor/hotel/reviewers.ts` |
| Kamers fase 2/3 als code (staan uit, draaien op klik) | `src/lib/kantoor/kamers/*.ts`, route `POST /api/kantoor/kamer/[kamer]` |

**Database (toegepast):** `cron_runs`, `kantoor_ketens`, ontvangstkolommen op `winkel_producten`, `voorraad_invoer` en `voorraad_invoer_regels`, `product_paspoort`, `kantoor_concepten`, receptietabellen (`kantoor_lijsten`, `kantoor_keuzes`, `kantoor_push_abonnementen`, …), `studio_bronnen`, `studio_fotos`, `onderhoud_meldingen`, `ai_usage.ketting`/`klus`, `kantoor_opdrachten`.

### Op testbranch `kantoor/pand` (nog niet live)

Het kantoorscherm als kaarten: penthouse bovenaan (`public/beeld/penthouse.webp`), een kamerkaart per kamer (`kamers.webp`), en de 8 personen van ChatGPT (`team.webp` staand, `werkplekken.webp` zittend), getekend op canvas volgens de echte stand.
Bestanden: `src/app/kantoor/_hotel/{Pand,PandLeven,sprites}.tsx|ts`, `pand.module.css`. Zie de laatste commit op die branch. Wacht op Mathijs' akkoord om live te gaan.

### Bestaande functies die het boek noemt (allemaal aanwezig)

`src/lib/bonProcessing.ts` · `src/app/archief/actions.ts` (Bonnenkistje) · `src/lib/voorraad/invoer.ts` · `src/app/voorraad/ontvangst/actions.ts` · `docs/winkel-kassa.md` · `src/lib/winkel/wegzetten.ts` · `src/lib/winkel/ophalen.ts` · `src/lib/keukenplanner/README.md` · `src/lib/productie/vrijgave.ts` · `src/lib/productie/afronden.ts`. Toonbank en stickers staan in een **aparte repo**: `hopbites-toonbank` (`docs/stromen.md`, `docs/stickers.md`).

## 3. Wat ontbreekt (de fundering eerst)

Het boek eist een gedeelde basis (SYNC) vóór de eerste proef. Dit hebben we nog niet:

1. **Dossier.** Eén map per bedrijfsgebeurtenis (levering, klant, partij), met losse deelbesluiten erin. Nu is er alleen `kantoor_ketens` (één ketting = één rij).
2. **Taakregister met eenmaligheidssleutel.** `kantoor_opdrachten` mist `dossier_id`, `bron_id`, `bronregel_id`, `object_id`, `objectversie`, `taak_id` (boekcode, bijv. `ONTV-07`), `bewijsreferenties`, `besluit_id`, `resultaat_id`. De sleutel is organisatie + gebeurtenis + object + taakcode + versie. Een nieuwe poging houdt dezelfde sleutel.
3. **Statussen.** Het boek heeft er 14 (`wacht_op_bron`, `gereed`, `bezig`, `mens_nodig`, `controle_nodig`, `akkoord_nodig`, `goedgekeurd`, `uitvoering_onzeker`, `uitgevoerd`, `bevestigd`, `teruggestuurd`, `afgewezen`, `verouderd`, `overgeslagen`). Wij hebben er 5 (`wacht`, `bezig`, `klaar`, `vast`, `wacht_op_jou`). Voorstel: de 14 in de database, en een vaste vertaling naar de 5 lampjes in het hotel.
4. **Deelbesluiten per kanaal.** Archief, ontvangst boeken, nalevering of credit, prijs, kassaversie, foto en webkaart: zeven losse akkoorden, elk voor één versie. Het ochtendlijstje geeft nu één keuze per ketting.
5. **Versiebewaker.** Als een bron wijzigt, worden alleen de geraakte voorstellen en akkoorden ongeldig (toetsgeval "Prijs gewijzigd na akkoord").
6. **Deelvelden per bestemming.** De studio krijgt geen factuur of kostprijs. Wie telt, hoeft de factuur niet te zien.
7. **Typen per taak.** C (software), A (AI-voorstel), H (mens nodig), G (na akkoord). Ons register kent alleen `ai: boolean`. Neem de vier typen over in `register.ts`.

## 4. Het boek naast ons register

| Boek-afdeling (gezicht) | Ons register | Stand |
|---|---|---|
| Penthouse (Mathijs) | penthouse, `/kantoor/vandaag` | Ochtendlijst staat; deelbesluiten ontbreken |
| Postkamer (Noor): POST, LEES, REGEL, VRAAG, KLANT | secretariaat + factuur-prijs | POST/LEES deels (poortwachter, factuurlezer, Elings); UBL-lezer en dubbelcontrole over bronnen nieuw |
| Facturen en prijzen (Bram): PRIJS, CREDIT, GELD, BANK, UITFACT | factuur-prijs, cijfers | PRIJS grotendeels; CREDIT deels (creditnota in ontvangstkeurder); GELD/BANK nieuw |
| Goederenontvangst (Teun): ONTV, VERSCHIL, STAND | ontvangst | ONTV grotendeels (natelling, uitpakken, RPC); VERSCHIL deels; STAND nieuw |
| Bierexpert (Bente): BIER, BELEEF | bierkenner | BIER grotendeels (paspoort); BELEEF deels (quiz in content) |
| Fotostudio (Mats): FOTO, CAMP | studio, etalage | FOTO grotendeels; CAMP deels (post in content) |
| Etalage (Roos): WEB, BESTEL, PAKKET | etalage | WEB deels (site-concept); BESTEL bestaat buiten kantoor (`winkel/*`); PAKKET nieuw |
| Bibliotheek (Lou): BON, ART, INZICHT | bibliotheek | BON via bestaand Bonnenkistje; ART deels (artikelmatcher); INZICHT nieuw |
| Serverkelder (Job): SYNC | onderhoud | Logboek, kosten en reparatie staan; taakregister en versiebewaker nieuw |
| Toonbank (Tess): KASSA, VERKOOP, DAG, AFHAAL, RETOUR, STICKER | — (nieuw) | Zit grotendeels in repo `hopbites-toonbank`; kantoor leest alleen |
| Inkoop (Niek): INKOOP | bestellen | Code staat uit (`kamers/bestellen.ts`) |
| Makerij (Koen): RECEPT, MAAK, BATCH | keuken | Deels (`kamers/keuken.ts`, keukenplanner, productie) |
| Kwaliteit (Isa): KWAL, ETIKET, TRACE | — (nieuw) | Labels in `kamers/keuken.ts`; rest nieuw |
| Catering (Fleur): OFFERTE, BEZET | klant | Code staat uit (`kamers/klant.ts`) |
| Logistiek (Bas): RIT, SERVICE | — (nieuw) | Nieuw |

**De 8 gezichten van ChatGPT** (`team.webp`) kunnen de vaste gezichten worden: Noor, Bram, Teun, Bente, Mats, Roos, Lou en Job. Tess, Niek, Koen, Isa, Fleur en Bas krijgen later eigen sprites.

## 5. Waar beginnen: de eerste proef

**"Eén leveranciersbon tot vijf voorstellen"**, als aparte **leesweergave met testdata**. Geen boeking, geen publicatie, geen verzending.

Taken: POST-01, 04, 05 · BON-01 · LEES-01, 02, 03, 06, 07, 08 · REGEL-01, 02, 03, 04 · ART-01, 04 · ONTV-03, 06 · FOTO-01 · KASSA-01 · BESLUIT-01, 05.
Uitkomst: één map met de bon in concept, de gelezen regels, het telverschil, een fototaak en een kassavoorstel.

Stappen:
1. **Bouwplan** voor Mathijs: welke tabellen en kolommen (dossier, taakregister, deelbesluit), welke bestaande functies je hergebruikt, en hoe je test. Wacht op zijn akkoord.
2. **Fundering:** dossier + taakregister + statussen + eenmaligheidssleutel. Alles toevoegend, met een migratie die pas na akkoord wordt toegepast. Bestaande code (drankketen, `kantoor_opdrachten`) blijft werken.
3. **Typen C/A/H/G** in `register.ts` en de boek-taakcodes (`POST-01` …) als id's naast de huidige agentnamen.
4. **Proef** met het voorbeeld "Schoonoorder Blond": 48 op de factuur, 46 geteld, € 2,60 per fles excl., regel € 124,80, verschil € 5,20. Hergebruik poortwachter, factuurlezer, natelling, artikelmatcher en uitpaklijst; maak geen kopieën.
5. **Penthouse:** de map met losse deelbesluiten (goedkeuren, aanpassen, terugsturen met reden). Alleen de getroffen tak gaat terug.
6. **Hotel:** de 14 statussen vertaald naar de lampjes en poppetjes.

## 6. Testen (toetsgevallen uit het boek, voor de proef)

Elk geval wordt een vitest:
- **Dubbele bijlage:** PDF + UBL + foto geeft 1 dossier, 3 bronnen en maximaal 1 taak per object en versie.
- **Twee documenten in één PDF:** 2 dossiers.
- **Eerst de dozen, dan de factuur:** de voorraad stijgt niet nog een keer.
- **Alleen de factuur:** de voorraad blijft gelijk.
- **Verschil bij tellen (48 → 46):** na hertelling en besluit maximaal 46 boeken; 2 blijven open; 48 blijft het brongetal.
- **Twee gebroken flessen:** 48 fysiek, 46 bruikbaar, 2 apart, en geen claim.
- **Latere aanvulling:** de tweede mutatie is 2; een herhaald bericht voegt niets toe.
- **Onbekende verpakking (10 colli):** niet gokken, maar de omrekenfactor vragen.
- **Diensten en statiegeld:** alleen het bier wordt geteld.
- **Bekende herhaallevering:** kaart en foto hergebruiken.
- **Andere verpakking (blik in plaats van fles):** nieuwe variant; de flesfoto niet overschrijven.
- **Prijs gewijzigd na akkoord:** alleen de prijsbeoordeling vervalt.

Daarbij: `npx tsc --noEmit`, `npx vitest run src/lib/kantoor`, `src/lib/remOpLosseOnderdelen.test.ts` (geen losse knoppen of kleuren in `.tsx`), eslint en `next build`. Eén bekende fout bestond al: `src/lib/souschef/uitvoeren.test.ts`.

## 7. Open vragen voor Mathijs

1. Mag `kantoor/pand` (het kantoor als kaarten) live?
2. Worden de 14 statussen van het boek de standaard in de database, met een vertaling naar de 5 lampjes?
3. Is "dossier" de nieuwe hoofdlaag boven `kantoor_ketens`, of een kolom erop?
4. Krijgen de 6 nieuwe afdelingen (Toonbank, Inkoop, Makerij, Kwaliteit, Catering, Logistiek) een eigen kamerbeeld? Dat is een Gemini-prompt in dezelfde stijl als `kamers.webp`.
5. Hoe ver mag het kantoor in de Toonbank-repo kijken? Voorstel: alleen lezen via BBQ Architect.

## 8. Startbericht voor de nieuwe chat

> We bouwen het agentenboek van Hop & Bites in BBQ Architect (repo `berkhoutcatering-lang/bbq-architect-v2`). Lees eerst `docs/kantoor/OVERDRACHT-agentenboek.md` en `docs/kantoor/agentenboek.json`, en gebruik de skill `kantoor-hop-bites`. Begin met stap 1 van "Waar beginnen": maak een bouwplan voor de fundering (dossier, taakregister, statussen, eenmaligheid) en de eerste proef "Eén leveranciersbon tot vijf voorstellen". Wacht op mijn akkoord voordat je iets aan de database doet.
