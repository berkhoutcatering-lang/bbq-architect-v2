# Bouwplan — één voorraad voor het hele bedrijf

Opdracht: `docs/OPDRACHT-BBQ-ARCHITECT-WINKELVOORRAAD.md` (26 sep 2026).
Branch: `feat/winkelvoorraad`, gestapeld op `feat/sinterklaas-2026`. **Stacked PR: nooit mergen met `--delete-branch`.**

## 0. Stand

| Blok | Stand |
|---|---|
| W1 Twee plekken, één logboek | gebouwd, migratie live (`20260928120000`) |
| W2 De winkel vullen | gebouwd: `/voorraad/winkel`, `/voorraad/winkel/tellen` |
| W2b Voorraad toevoegen op elke manier | gebouwd: `/voorraad/ontvangst`, migraties live (`20260928140000`, `20260928140100`); mail-in wacht op het adres |
| W3 Afboeken bij inpakken | gebouwd, migratie live (`20260928120100`) |
| W4 Let op, bijna op | gebouwd, migratie live (`20260928120200`) |
| W5 Afwijkingen | gebouwd: `/voorraad/afwijking` |
| Geschenkpakketten §0, S4, S7 | gebouwd, migratie live (`20260928130000`) |
| Fase 2 en 3 | na fase 1 |
| Voorraad aan V1–V4 + voorraad uit scans (§6) | gebouwd op `claude/voorraad-aan-faf2d9`, **niet live**: `20261201120000` en het aanzet-script `20261201130000` niet gedraaid, niets afgeboekt |

**Niet in productie tellen vóór PR #240 én deze branch gemerged zijn** (kort na elkaar).
De SQL-tests (`supabase/tests/winkel_voorraad.sql`, `winkel_inpakken.sql`) draaien op een
Supabase-branch, niet op live (besluit Mathijs, 26 sep).

## 1. Controle van §2 "Wat er al is" (26 sep)

Wat klopt: de keukenvoorraad met `stock_movements` en `increment_inventory_stock`, partijen met een QR per eenheid, de webshop die reserveert tegen `winkel_producten.voorraad` (WK009), `klaargezet_at` dat niets afboekt, Moneybird die geen webshoporders boekt, en het bestelvoorstel dat alleen voor de keuken werkt.

Wat anders is:

1. **Deze sessie begon met verouderde opdrachten** (26 sep). De actuele versies staan nu in
   `docs/`: `OVERDRACHT-BBQ-ARCHITECT-GESCHENKPAKKETTEN.md` (vervangt de Sinterklaas-versie)
   en `OPDRACHT-BBQ-ARCHITECT-WINKELVOORRAAD.md` (met W2b). De hernoeming uit §0, 6 = 3 + 3,
   de QR per doos, twee marmelades en Pizzacrackers zijn op 28 sep bijgebouwd.
2. **QR per doos (S7):** `winkel_dozen`, één rij en één onraadbare code per etiket. De QR is
   `{qr_basis_url}/g/{code}` (S7 van de overdracht; de §0-tabel noemt nog
   `/geschenk?artikel=…`, maar S7 vervangt de artikel-URL door een code per doos).
   Aan de balie: scan = opgehaald (`winkel_doos_ophalen`); de Experience-app leest met
   `GET /api/public-winkel/{slug}/doos/{code}` alleen artikel en inhoud.
3. **`winkel_order_regels` kende geen "opgehaald"**; nu `opgehaald_at` per regel (gezet als
   alle dozen gescand zijn) en per doos. `winkel_orders` kent geen `geannuleerd`: uitpakken
   (vinkje klaargezet uit) boekt retour.
4. **`voorraad_tonen` is een schakelaar op de website**, geen onderdeel van BBQ Architect.
   Voor W10 levert BBQ Architect alleen `GET …/beschikbaarheid`.
5. **De keuken rondt stil af op nul.** `increment_inventory_stock` doet `greatest(0, …)` en logt het gevraagde getal, niet wat er werkelijk afging. Dat botst met "nooit stil op nul". De keuken verbouwen we niet; overboekingen en keuken-afwijkingen krijgen een eigen functie die weigert in plaats van afrondt.
6. **Er is geen bel voor `notifications`.** De bel in `Changelog.tsx` telt nieuwe app-versies.
7. **`inventory` heeft geen `tht`, `avg_daily` of `lead_time_days` in een migratie.** De levertijd staat op `leveranciers`; `tht` en `avg_daily` bestaan live maar staan in geen SQL-bestand.
8. **Bijvangst.** De cron `ritten-vergeten` schrijft `titel` in plaats van `title` (losse taak).
9. **myPOS-ordernummer (opgelost 28 sep).** De Sinterklaas-migratie had het achtervoegsel
   van het ordernummer richting myPOS weggehaald: `HB-2026-0001-1` in plaats van
   `HB-2026-0001-1-a3f9c2`. myPOS weigert een ordernummer dat hij al kent. Zonder
   achtervoegsel botst het zodra de nummerteller opnieuw bij 1 begint, zoals op 13 sep
   gebeurde, en preview en productie delen dezelfde myPOS-testwinkel. Op live stond de teller
   op 0, er waren nog geen orders, en de Kerst-Box stond aan: de eerste Kerst-Box-betaling
   had `HB-2026-0001-1` gekregen, een nummer dat myPOS van de tests op 13 sep al kan
   kennen. Hersteld in `20260928130000`; er is in de tussentijd niets betaald.

## 2. Antwoorden van Mathijs (26 sep)

| Vraag | Antwoord |
|---|---|
| Afboeken bij inpakken of betaling | **Bij inpakken.** Vinkje "klaargezet" aan = eraf, vinkje uit = retour. |
| Drempel | **Standaard met overschrijven**: genoeg voor 5 pakketten van het artikel dat het meeste van dit product vraagt. Een eigen getal per product wint. |
| Meldingen | **"Op" en "artikel dicht" direct mailen; "bijna op" en vooruit-tekorten in één overzicht om 8:00.** Altijd ook de bel. Het adres is een nieuw veld in de webshop-instellingen. |
| Keukenbonnen (W2b) | **Ook de keuken eerst langs het controlescherm**, niet meer direct boeken. |
| Mailadres voor facturen (W2b) | Later; mail-in wordt gekoppeld zodra het adres er is. |
| Eigen maak (amandelen, marmelade, worst) | Mathijs: "keuken en winkel is eigenlijk 1, catering is een andere tak, maar ook weer niet". Zie hieronder. |
| Stil liggen | Nog niet gevraagd; standaard **180 dagen**, per plek in te stellen. |
| Wie mag een afwijking vastleggen | Nog niet gevraagd; standaard **iedereen met een login**, en de naam staat in het logboek. |

**Eigen maak — de keuze.** Er is één bedrijf met twee plekken waar spullen liggen:

- **De makerij** is waar gemaakt en bewaard wordt, voor catering én winkel. Eigen maak ontstaat daar als partij, met THT en kostprijs; dat bestaat al.
- **De winkel** is de plank waar klanten van kopen.

Wat van de makerij naar de plank gaat, is een overboeking. Catering is geen derde plek: het is een reden om uit de makerij te verbruiken, net als een event nu al. Het overzicht bovenaan de voorraadkaart (W6) telt beide plekken op, zodat Mathijs het als één bedrijf ziet.

## 3. Keuzes per blok

### W1 — Twee plekken, één logboek

**Een eigen winkel-logboek naast `stock_movements`, en voor het lezen één view die ze samenvoegt.** Een nieuw gezamenlijk logboek zou betekenen dat de keuken erop overstapt, en dat raakt `inventory` en `stock_movements`, die met de hand zijn aangemaakt en blijven zoals ze zijn. Twee tabellen, één view `voorraad_logboek` met een kolom `plek`: de voorraadkaart, het logboek per product en de maandtotalen lezen alleen die view.

- **`voorraad_plekken`:** Keuken/makerij en Winkel Tramstraat, met `stil_na_dagen` (standaard 180).
- **`winkel_voorraad_mutaties`:** de kolommen uit de opdracht, plus `tht`, `inkoop_order_id` en een unieke `idempotency_key`.
  - Types: telling, ontvangst, overboeking, verkoop_online, verkoop_kassa, retour, afwijking.
  - Redenen: eigen_gebruik, proeven, derving_breuk, derving_tht, keuken_verbruik, manko, telling_meer.
  - Een afwijking heeft altijd een reden. Manko en telling_meer komen alleen uit een telling.
- **`winkel_producten.voorraad` blijft het getal waar de webshop tegen reserveert**, maar is voortaan de som van het logboek.
  - Een trigger weigert elke wijziging van dat getal die niet uit de logboekfunctie komt. Het productformulier kan de voorraad dus niet meer overschrijven; het verwijst naar tellen.
  - De test controleert dat het getal gelijk is aan de som van de regels.
- **`winkel_muteer_voorraad`:**
  - Vergrendelt het product met `FOR UPDATE`, dezelfde rij-lock die `winkel_controleer_capaciteit` neemt.
  - Een telling krijgt het getelde getal en rekent het verschil binnen de lock uit, zodat een verkoop tijdens het tellen niet verloren gaat.
  - Onder nul geeft `WV001`. Een product dat nog niet wordt bijgehouden accepteert alleen een telling (`WV002`).
  - De waarde is `hoeveelheid × inkoop_excl_cents ÷ prijs_per`, dezelfde som als `inkoopwaardeCenten`.
- **`voorraad_overboeken`:** één transactie die de keuken zonder afronden controleert, er een `stock_movements`-regel (type `overboeking`) en een winkelregel van maakt, en de eenheden omrekent met de bestaande `eenheid_factor` (kg → gram). Kan hij niet omrekenen, dan weigert hij.

### W2 — De winkel vullen

- **`/voorraad/winkel`:** per product aanwezig, gereserveerd, beschikbaar, drempel, THT, inkoop- en winkelprijs, en per artikel "nog X pakketten te maken".
  - Een drawer per product toont het logboek en de knoppen tellen, ontvangst, overboeken en afwijking.
- **`/voorraad/winkel/tellen`:** tellen op de telefoon per schap (producttype), naar het patroon van de nulmeting.
- **Ontvangst:** aantal, inkoopprijs en THT, met een optionele koppeling aan een inkooporder.
- **Overboeken:** een keukenproduct kiezen, het aantal invullen, klaar. De koppeling blijft bewaard voor de volgende keer.

### W2b — Voorraad toevoegen op elke manier

Alle manieren maken eerst een **concept** (`voorraad_invoer` + `voorraad_invoer_regels`) en komen uit op één controlescherm, `/voorraad/ontvangst/[id]`. Pas bij **"Klopt, boeken"** boekt `voorraad_invoer_boeken` alles in één transactie: winkelregels als `ontvangst` via `winkel_muteer_voorraad`, makerijregels als `receive` via `increment_inventory_stock`. Een geboekt concept zit op slot (`WV008`); een regel zonder product of aantal houdt het boeken tegen (`WV009`).

| Manier | Hoe |
|---|---|
| Foto, meerdere foto's, pdf, e-factuur (UBL) | De bestaande bonnen-straat (`MultiFormatDropZone` → `api/bonnen/extract`). Het bestand gaat naar het bonnenarchief (voor de boekhouding), daarna ontstaat het concept. Een bestand dat al eens is ingelezen houdt de bonnen-straat tegen. |
| Barcode | Handscanner (veld) of camera (`BarcodeScanner`). Een bekende EAN telt +1; een onbekende wordt een regel zonder product, en in het scherm maak je het product aan (de EAN gaat mee). |
| Inkooporder | Bij een verstuurde bestelling: "Binnen" maakt een concept met de open aantallen. Na boeken staan de ontvangen aantallen ook op de orderregels. |
| Handmatig | Regel toevoegen op naam; het voorstel zoekt het product. |
| Doorgestuurde mail | Nog niet: wacht op het adres (vraag 8). |
| Foto van het schap | Niet in W2b: hoort bij tellen. `api/voorraad-ai` kan geen foto's lezen, dus dit wordt nieuw werk. |

**Het voorstel** (`src/lib/voorraad/invoer.ts`, puur en getest): eerst wat eerder bevestigd is (`voorraad_invoer_koppelingen`, per leverancier + regelnaam of per EAN), dan de EAN, dan de naam. Geen AI. De omrekening ("krat (24)" = 24, kg = 1000 g) leest het uit de tekst en staat zichtbaar in het scherm; bij boeken wordt de bevestigde omrekening onthouden.

**Btw:** een foto is meestal een kassabon (prijzen incl. btw), een pdf of e-factuur meestal excl. Het concept heeft daar een schakelaar voor; bij boeken wordt de inkoop excl. btw.

**Dubbel:** het scherm waarschuwt als hetzelfde factuurnummer of hetzelfde bestand al in een ander concept zit.

**De keuken** (besluit 26 sep): het bonnenvenster in de boekhouder boekt geen voorraad meer direct. De regels die "ook voor voorraad" zijn, worden een concept met een link naar het controlescherm. De knop "Factuur scannen → voorraad" op `/inkoop` opent Ontvangst.

**Niet veranderd:** de snelle aanpassing per product in `/voorraad` en de ontvangst in de lade van `/voorraad/winkel` boeken nog direct. Dat is invoer van één regel waarvan je het getal zelf typt en ziet. Moet dat ook via het concept, dan is dat een kleine aanpassing.

### Winkel bestellen — minimum, aanvullen tot, besteleenheid, kassa (3 okt)

Wens van Mathijs: net als de keuken (par level). Een minimum per product: eronder krijg je "tijd om bij te bestellen" en staat het product op de bestellijst. Er wordt in hele **besteleenheden** besteld, die Mathijs zelf invult: krat van 24, wiel kaas. "8 nodig = 1 krat van 24."

- **Velden** (`20260929120000_winkel_bestellen.sql`, live): `drempel` (minimum), `par_niveau` (aanvullen tot), `bestel_hoeveelheid` + `bestel_eenheid_naam` (besteleenheid), `bestel_prijs_cents` (per besteleenheid), `leverancier_id`. Invullen gebeurt in de productlade op `/voorraad/winkel`, tab **Bestellen**, met een live voorbeeld van wat er op de bestellijst komt.
- **Rekenregel** (`src/lib/winkel/bestellen.ts`, getest):
  - **Trigger:** beschikbaar + onderweg ≤ minimum.
  - **Nodig:** aanvullen tot − (beschikbaar + onderweg).
  - **Afronden:** omhoog op hele besteleenheden, met dezelfde `roundUpToPack` als de keuken.
  - Elke regel krijgt een uitleg, bijvoorbeeld "9 st. vrij · minimum 10 st. · aanvullen tot 30 st. → 21 st. nodig → 1 krat (24)".
  - Niet bijgehouden of geen minimum betekent niets op de lijst.
- **Bestellijst:**
  - `buildBestelvoorstel` neemt de winkelproducten mee in hetzelfde leveranciersblok als de keuken (`src/lib/dal/winkelBestelling.ts`).
  - Een winkelregel heeft `plek: 'winkel'`, `winkel_product_id` en het label "winkel".
  - Bij verzenden komt `winkel_product_id` op `inkoop_order_lines`, en de pdf noemt "1 krat (24)".
  - Bij ontvangst (op `/inkoop`, of via het controlescherm Ontvangst) gaat de regel naar de winkelvoorraad.
  - Er gaat niets vanzelf de deur uit.
- **Melding:** "Tijd om bij te bestellen: X — nog 9", met "Op de bestellijst: 1 krat (24)" en een link naar `/inkoop`.
- **Kassa** (stap 6, merk-onafhankelijk):
  - De kassa stuurt `POST /api/kassa/{slug}/verkoop` met `Authorization: Bearer <sleutel>` en `{ bon, regels: [{ ean | product_id, aantal }] }`.
  - Per regel wordt `verkoop_kassa` geboekt (of `retour` bij een negatief aantal). Dubbel melden boekt niets dubbel.
  - Een onbekende barcode, een product dat nog niet geteld is, of een verkoop van meer dan er ligt, wordt een melding in de bel en wordt nooit stil overgeslagen.
  - De sleutel maak je in Webshop → Instellingen → Kassa. Alleen de hash wordt bewaard.
- **Open:**
  - Welk kassamerk het wordt. Dat bepaalt alleen nog de vertaalstap naar dit formaat.
  - Een minimale bestelwaarde per leverancier.

### W3 — Afboeken bij inpakken

- Het vinkje "klaargezet" roept `winkel_boek_regel` aan. Die boekt **netto**: doel min wat al geboekt is. Twee keer klikken doet dus niets extra, en het vinkje uitzetten boekt retour.
- Alleen op orders met status `betaald`.
- De bezetting (reservering) telt klaargezette regels niet meer mee, want die zijn al van het getal af. Niets telt dubbel.
- Afgebroken en verlopen orders tellen nu al niet mee in de bezetting; er wordt niets geboekt.
- "Opgehaald" (`opgehaald_at`) is een knop aan de balie en raakt de voorraad niet.

### W4 — Let op, bijna op

- **`voorraad_melding_staat`** onthoudt per product en soort sinds wanneer het eronder zit. Een melding komt er alleen als die rij nieuw is: één keer per keer dat het product onder de drempel zakt. De rij wordt gewist zodra het product er weer boven zit.
- **Soorten:** `voorraad_laag`, `voorraad_op`, `artikel_dicht`, `voorraad_tekort_vooruit`.
- **Kanalen:** de bel (op Vandaag en op het winkelscherm), direct mail bij "op" en "artikel dicht", en één overzicht om 8:00 via een dagelijkse cron.
- **Tijdstip van de cron (bewust gekozen):** `0 7 * * *` is UTC. Tot 25 oktober (zomertijd) is dat 09:00, daarna 08:00. De meldingen zijn vooral nodig in november en december, als er besteld en ingepakt wordt, en dan is het 08:00. Vercel Hobby rekent alleen in UTC en staat één run per dag toe.
- **Let op:** `RESEND_FROM_EMAIL` is leeg. Tot er een eigen verzenddomein is, komt mail alleen aan op het adres van het Resend-account.

### W5 — Afwijkingen

- **`/voorraad/afwijking`:** bovenaan de laatst gebruikte producten van winkel en keuken, dan zoeken. Tik op een product, tik op een reden, klaar. Het aantal staat op 1 en kan met plus en min worden aangepast.
- **Winkelproduct:** gaat via `winkel_muteer_voorraad`.
- **Keukenproduct:** gaat via `keuken_afwijking`, die weigert in plaats van afrondt en de reden in `stock_movements.reden` vastlegt.
- **Maandtotalen:** per reden in euro, uit de view `voorraad_afwijkingen_maand`.

## 4. Vragen voor de boekhouder (open)

1. Webshopomzet boeken bij betaling of bij ophalen?
2. Btw-verdeling van gemengde pakketten naar winkelwaarde — akkoord?
3. Eigen gebruik: hoe boeken (privé-onttrekking, btw-correctie)?
4. Voorraadwaarde op de balans: laatste, gemiddelde of FIFO-inkoopprijs? Tot het antwoord er is: de laatste inkoopprijs.

## 5. Werkwijze

- Per blok: migratie, dan de SQL-test in `supabase/tests/` (draait op live en draait zichzelf terug), dan pure TypeScript met vitest, dan het scherm.
- `npx tsc --noEmit`, `npm test` en `npm run build` moeten groen zijn vóór elke commit.
- Migraties draaien één voor één via `npx supabase db query --linked -f`, nooit via `db push`.

## 6. Voorraad aan: kassa, site en bestellijst (1 dec 2026)

Opdracht: `docs/OPDRACHT-BBQ-ARCHITECT-VOORRAAD-AAN.md`. Tak `claude/voorraad-aan-faf2d9`.
**Niets op live aangezet of afgeboekt**: dat gebeurt pas als Mathijs zegt dat de beginvoorraad geteld is.

### 6.1 Controle van §2 van de opdracht (live, 1 dec)

Wat klopt: 312 winkelproducten, geen enkele met voorraad, minimum, aanvullen-tot of besteleenheid;
267 actieve artikelen; 0 voorraadmutaties; 235 Toonbank-bonnen met 848 regels; de site maakt een
lead, geen order (er staan nog 0 afhaaltas-leads op live).

Wat anders is:

1. **De Toonbank boekt al af (BA-9, `20261028160000_toonbank_bonnen.sql`).** `toonbank_boek_bon`
   boekt per regel en per product `verkoop_kassa` met sleutel `tb:{bon}:{regelnr}:{product}:verkoop`
   (dubbel verwerken boekt niets dubbel), een tegenbon met goederen terug boekt `retour`. Er ging
   niets af omdat geen enkel product geteld is: 166 regels staan op `niet_bijgehouden`, 682 op `nvt`.
   V1 is dus geen nieuwe boeking, maar het gat eromheen (zie 6.2).
2. **Hoe een artikel aan een product hangt:** via `winkel_artikel_slots.standaard_product_id` ×
   `hoeveelheid` (260 van de 267 actieve artikelen hebben er een). `winkel_plaatsingen` is waar een
   product in de winkel staat (schap), geen koppeling met artikelen. De Toonbank krijgt de slots als
   `onderdelen` in zijn catalogus en stuurt ze per bonregel terug als momentopname.
3. **439 van de 605 verkoopregels hebben geen onderdelen**, en boeken dus nooit iets af:
   - **280 × open prijs** (een bedrag op een groep, geen artikel). Daar is niet te zien welk product
     het was. Dit is de grootste lek in de voorraad: bijna de helft van wat aan de toonbank gaat.
   - **159 × prijscode** (Veerbeek-pakjes, `21…`). Bewust: zo'n pakje telt als stuk in `winkel_stuks`
     (op verkocht bij de bon), niet in gram op het product (`20261118130000`, punt 7).
4. **Meer verkocht dan er ligt wordt geen negatieve voorraad.** De Toonbank-afspraak (contract
   §4.2) boekt eerst een `tekort_correctie` (+ wat er ontbrak, met de bon in de notitie) en dan de
   hele verkoop, zodat de voorraad op 0 uitkomt, en zet de melding **"Tel {product}"** aan tot er
   weer geteld is. Niet stil (het staat in het logboek en in de bel), wel anders dan "wordt negatief"
   in de opdracht. Zo gelaten: het is afgesproken met de Toonbank-app en getest.
5. **Niet met terugwerkende kracht: zit er al in.** De 235 bonnen zijn al verwerkt (status gezet) en
   worden niet opnieuw geboekt. Een bon die pas binnenkomt na de telling van een product, maar
   ervóór gebeurde, wordt `voor_telling` (niet geboekt, wel "Te controleren").
6. **Gewogen artikelen hebben al een eenheid**, en die verschilt per soort:
   - kaas en eigen gewogen vlees met een Hop & Bites-sticker: **gram** (de sticker geeft het
     gewicht, het onderdeel is `{gewicht_g, gram}`; PR #272);
   - Veerbeek-pakjes met een prijscode: **per pakje** in `winkel_stuks`;
   - op de site: vlees per 100 g, het product in gram.
   Het voorstel "stuks/bakjes" uit §6 van de opdracht zou dat omgooien. Niet gedaan; zie vraag 1.
7. **`winkel_orders` kent "betalen bij afhalen" al**: status `betaald` met `betaalwijze
   'bij_afhalen'` en € 0 online (Kerst-Box, Bestelling invoeren). Zo'n order reserveert
   (`winkel_vrij_producten`: betaald en niet klaargezet) en gaat eraf bij het klaarzetten (W3).
   Een aparte status "aangevraagd" is niet nodig. Annuleren bestaat inmiddels (2 orders).
8. **Een order die niet wordt opgehaald blijft reserveren** tot hij geannuleerd wordt; er is geen
   automatisch vervallen. Zo gelaten (een vergeten vinkje mag geen dubbele verkoop geven).
9. **`GET …/beschikbaarheid` bestaat, maar zegt het anders**: `onbeperkt | ruim | nog | op` mét
   een getal bij "nog". De site gebruikt hem nog nergens, dus V3 kan de vorm veranderen. Het
   ververs-signaal naar de site (`verversNaAfloop`) zit al achter elke voorraadmutatie.
10. **Het minimum heeft een standaard.** Zonder eigen minimum rekent BBQ Architect met "genoeg voor 5
    pakketten" (besluit Mathijs, 26 sep; `geldendeDrempel`). De opdracht zegt "zonder minimum nooit
    op de bestellijst". Zo gelaten; zie vraag 4. Vandaag heeft het geen gevolg: niets is geteld.
11. **Vlees van de slager wordt niet bijgehouden** (product in gram, voorraad leeg) en blijft dus
    "gewoon te koop" op de site (`null`), tot vraag 1 beantwoord is.

### 6.2 Keuzes per blok

**Wanneer staat de voorraad "aan"?** Vanaf de eerste regel in het winkellogboek, van welke soort ook
(zie 6.4: de voorraad komt uit de scans, niet uit één telling). Alles hieronder doet daarvoor niets.

- **V1 — verkocht zonder voorraad.** Nieuwe melding `verkocht_zonder_voorraad` in de bel en in het
  overzicht van 8:00, alleen voor bonnen ná de eerste telling, over de laatste 14 dagen:
  - per product dat verkocht is maar nog niet geteld (*"Verkocht zonder voorraad: Mr. Hop — 3× sinds
    di 8 dec, nog niet geteld"*); weg zodra het product geteld is;
  - per artikel zonder product (*"… hangt aan geen voorraadproduct"*);
  - per groep met open prijs (*"Verkocht zonder voorraad: open prijs Vlees — 12 regels, € 84,10"*).
  Prijscode-pakjes niet: die tellen per pakje. De bonnenroute laat de meldingen ook bijwerken als
  er niets geboekt werd. (Tekst sinds 6.4: *"nog nooit binnen gescand"* in plaats van *"nog niet geteld"*.) Migratie: alleen de soort erbij in de check van `voorraad_melding_staat`.
- **V2 — afhaaltas wordt een order.** De site stuurt naast de lead een veld `afhaaltas`
  (`{ regels: [{ slug, aantal, datum }], ophaler, opmerking, totaalCenten }`). Is de voorraad aan,
  dan maakt `public-lead-form` er een winkelorder van zoals bij Bestelling invoeren: bron `website`,
  `lead_id`, betalen bij afhalen (de kassa vraagt het hele bedrag), per afhaaldag een moment in de
  groep `op-maat`, en in de agenda. **Prijzen uit BBQ Architect**, nooit uit het verzoek (de route is
  openbaar); rekent de site iets anders, dan staat dat in de opmerking. Kerst-Box en
  geschenkpakketten doen niet mee: dan geen order. Mislukt het, dan blijft de lead, staat de reden
  in `omzet_fout` en komt er een melding in de bel. De lead en de mails blijven zoals ze zijn.
- **V3 — wat de site mag weten.** `GET …/beschikbaarheid` geeft per publiek artikel `op_voorraad`,
  `bijna_op` (een onderdeel vrij ≤ zijn minimum), `op` (er is er geen één meer te maken) of `null`
  (niets bijgehouden). Geen getal. 60 seconden gecachet. De lead-route weigert een afhaaltas met een
  artikel dat `op` is of waarvan er minder vrij is dan gevraagd (400, met de naam, zonder aantal);
  de betaalde orderroute weigerde al (WK002/WK009).
- **V4 — bestellijst.** De rekenregel bestond; V1 verlaagt de voorraad, V2 verhoogt het
  gereserveerde, en beide tellen mee via `beschikbaar = voorraad − gereserveerd`. Het gereserveerde
  komt nu in één aanroep (`winkel_vrij_producten`) in plaats van één per product.

### 6.3 Vragen aan Mathijs (gebouwd op het voorstel; zie 6.4 voor zijn antwoord)

1. Gewogen artikelen: stuks of gram? *Voorstel opdracht: stuks.* Gebouwd is al: kaas en eigen
   stickers in gram, Veerbeek-pakjes per pakje. Niet omgegooid; vlees blijft voorlopig niet
   bijgehouden.
2. Combideal (*4 voor € 11*): 4 losse worsten eraf? *Voorstel: ja.* Zo werkt het al: het slot zegt
   hoeveelheid 4.
3. *Even op* op de site, of niet tonen? *Voorstel: Even op.* BBQ Architect geeft `op`; wat de site
   toont bouwt de websitesessie (V5).
4. Nieuw: zonder eigen minimum rekent BBQ Architect met "genoeg voor 5 pakketten" (jouw keuze van
   26 sep). Blijft dat, of alleen op de bestellijst met een eigen minimum?

### 6.4 De voorraad komt uit de scans (antwoord Mathijs, 1 dec)

*"nee moet dus per scan, ik weeg een blokje kaas en ga stickeren, dan voegt de toonbank dat toe aan
de bbq architect, als de bestelling van veerbeek binnenkomt moet ik ze allemaal scannen, dan weet de
site plus bbq architect de voorraad"*

Bevestigd toen tellen plus factuur-ontvangst werd voorgesteld: *"doe wel echt scannen"*.

Geen beginvoorraad tellen als voorwaarde. Elke scan erbij is één stuk erbij, de kassa haalt het
eraf. Wat er al was, en wat erbij kwam:

| Stroom | Stand |
|---|---|
| **Sticker** (weegschaal/Toonbank): één stuk met zijn gewicht erbij | Bestond: `toonbank_verwerk_sticker` boekt een `ontvangst` als *sticker is de ontvangst* (`binnen_per_sticker`) aan staat, en start een product dat nog niet werd bijgehouden bij 0. **Maar die stond op live bij geen enkel product aan**: de ~200 stuks die al gestickerd zijn, telden niet. Het aanzet-script zet hem aan (zie onder). |
| **Levering met streepjescodes** (bier, wijn, potten): elke scan +1 | Bestond: `/voorraad/ontvangst`, barcode (handscanner of camera), bekende code = +1, eerst het controlescherm, dan *Klopt, boeken*. Een product dat nog niet werd bijgehouden start bij 0. |
| **Levering Veerbeek** (pakjes met prijscode 21…): elk pakje scannen | Bestond: Toonbank `POST pakjes` en *Winkel → Leveringen*; elk pakje is een stuk in `winkel_stuks`. Telde niet mee voor de site en de afhaaltas. **Nu wel**: een product waarvan ooit een pakje is gescand, wordt per pakje bijgehouden. Geen pakje meer = `op` op de site en de afhaaltas weigert hem. Een pakje heeft geen gram, dus geen `bijna_op` en geen aftrek van reserveringen (100 g op de site is geen pakje). |
| **Kassa**: eraf | Bestond (V1). Een sticker gaat eraf met zijn gewicht; een pakje gaat als dat ene pakje op verkocht. |

Gebouwd:
- **Aan = de eerste regel in het logboek**, van welke soort ook (`voorraadAanSinds`), niet meer de
  eerste telling.
- **Pakjes tellen mee** in `GET …/beschikbaarheid` en in de afhaaltas-controle (`laadPakjes`,
  `pakjesPerProduct`, `standVoorSite`, `afhaaltasTekort`).
- **Aanzet-script** `20261201130000_voorraad_aanzetten_uit_stickers.sql` (**niet gedraaid**):
  1. *sticker is de ontvangst* aan voor elk product waar al eens een sticker voor is gedrukt (14
     producten: 10 kaas, 4 overig);
  2. de start per product = wat er nu gestickerd in de winkel ligt (de som van de gewichten van de
     stuks *op voorraad*: op 1 dec 204 stuks, 51,3 kg kaas en 24,7 kg overig). Alleen gescand, niets
     geschat.
  Controle: `supabase/tests/voorraad_aanzetten_uit_stickers.sql`.

Gevolgen om te weten:
- **Kaas niet dubbel boeken.** Met *sticker is de ontvangst* komt kaas binnen per gestickerd blokje.
  Boek de hele kaas dan niet óók via Ontvangst.
- **Gewogen vlees op een afhaalbestelling**: klaarzetten boekt het bestelde gewicht af (W3). Wordt bij
  het afhalen ook de sticker aan de kassa gescand, dan gaat het er twee keer af. Aan de kassa de
  bestelling via de afhaallijst afrekenen, niet de sticker los.
- **10 vleeswaren staan in stuks.** Een sticker boekt bij een stuk-product 1 stuk erbij, maar de
  kassa geeft bij een sticker het gewicht in gram als onderdeel mee. Nakijken in de Toonbank-app
  voordat die producten stickers krijgen.

Vragen 1 en 2 uit 6.3 zijn hiermee beantwoord: gewogen artikelen per gestickerd stuk (in gram) of
per pakje, en het vlees van de slager wordt wél bijgehouden, via de scan bij de levering en de
sticker. Nieuw open punt: **280 kassaregels met open prijs** kunnen niet afboeken. Moet de kassa
daar het artikel laten scannen of kiezen?

### 6.5 De slugs van de website (1 dec)

De site verkoopt 183 artikelen onder haar eigen slugs. 100 daarvan vindt BBQ Architect op `slug`
terug, en 80 daarvan zijn actief én publiek. Zonder koppeling wordt een afhaaltas met zo'n artikel
geen order (alleen de lead), en krijgt de site er geen stand voor.

**Gebouwd:** `winkel_artikelen.website_slug` (migratie `20261201140000`), uniek per organisatie. De
afhaaltas en `GET …/beschikbaarheid` zoeken eerst op `website_slug` en daarna op `slug`, en geven de
site haar eigen slug terug. Een artikel met een `website_slug` telt als open voor de website, ook
zonder het vinkje *Publiek*. Invullen kan bij het artikel in *Webshop → Artikelen*, veld
*Slug op de website*.

**De eenheid: `website_factor`.** De site verkoopt per 4, per 2, een bakje van ± G gram of een zakje
van 500 g; de kassa per stuk, per 100 gram of per verpakking. `website_factor` zegt hoeveel kassa-
artikelen één site-eenheid is. De afhaaltas rekent er de prijs (kassaprijs × factor, op de cent
afgerond) en de voorraad (onderdelen × factor) mee uit; de beschikbaarheid deelt het vrije aantal
erdoor. Op de order staat de eenheid als *per 2,5 × 100 gram*. Het gewicht van een bakje is wat de
site de klant belooft (± G gram, nog *[BEVESTIGEN]* aan de websitekant); bij het afhalen geldt het etiket.

**Gekoppeld en omgerekend (migratie, uit de verpakkingen van de site, alleen waar de eenheid past):**
- per stuk ↔ per 4 of 2: slavink, katenvlinder, metschijf, varkenssaucijs (4), gehaktbal (2), en via
  `website_slug` roomschijf → `roomschijf-7795` en zigeunerschijf → `zigeunerschijf-2b9c` (4);
- per 100 gram ↔ bakje: entrecote, rib-eye, kogelbiefstuk (2,5), haasbiefstuk (1,7), sucadelap,
  varkenshaas (3), rolladelapjes (7), schnitzel-gepaneerd (5,75), houthakkerssteak (4),
  verse-worst-grof (2,8), scharrelkip-schnitzel (3,5), speklap-zonder-zwoerd, scharrelkipfilet,
  half-om-half-gehakt, grillworst-ham-kaas, boerenachterham (5), en via `website_slug` cowboyvlees,
  javaanse-bites, gebraden-rosbief, speenvarken (5) en kipfilet-indiana (3,2). **Die laatste vijf
  staan aan de kassa uit**: zo worden ze geen order, tot Mathijs ze aanzet.
- de zakjes (pulled-pork, buikspek, spareribs, rendang, pulled-chicken) zijn aan de kassa "per
  verpakking van 500 gram" (factor 1), maar **staan uit**.

**Niet gekoppeld, de eenheid past niet:** `speklap-gekruid` (site bakje ± 550 g, kassa per stuk: hoeveel
speklappen is een bakje?). Let op: die vindt BBQ Architect wel op de slug, dus een afhaaltas rekent nu
1 bakje = 1 speklap. Vul de factor in, of zet het artikel op de site niet in de afhaaltas.

> **23 december 2026:** kiloartikelen kunnen nu wel gekoppeld worden. `website_factor` telt dan in kilo's: per 100 gram
> op de site is 0,1. De app rekent 0,1 × de kiloprijs en 100 gram uit de voorraad. De lijst hieronder is de stand van 1 december.

**Niet gekoppeld: aan de kassa alleen per kilo, op de site per stuk of per 100 g (9).** De prijs en de
voorraad tellen dan anders. Een kassa-artikel per kilo heeft als onderdeel 1 gram per "stuk", dus
2 × zou 2 gram afboeken. Hiervoor is een artikel per stuk of per 100 g nodig:
`baked-milk-caramel` (kassa € 16,98/kg), `boereneiersalade` (€ 17,54/kg), `bretonse-kipsalade`
(€ 23,72/kg), `hollandse-vleessalade` (€ 12,67/kg), `hooibloemkaas` (€ 24,29/kg), `kip-kerriesalade`
(€ 19,01/kg), `koningsolijven-knoflook-basilicum` (€ 19,45/kg), `tapenade-oude-kaas` (€ 19,19/kg),
`tapenade-tomaat-basilicum` (€ 19,19/kg).

**Geen artikel in de kassa gevonden (68, waaronder ook nagelhout):** amandelfeest, barmix, beynat-abracadabra-bio, bierkaas,
blokjes-scharrelkipfilet, boerenkaas-fenegriek, boerenkaas-jong, boerenkaas-jong-belegen,
boerenkaas-oud, brie, cacaotruffels, cashewnoten-gezouten, chocoladereep-melk, chocoladereep-puur,
chocoladereep-wit, cocktailnoten, drentsche-notenmix, droge-worst-eekhoorntjesbrood,
droge-worst-hazelnoot, fudge-karamel-zeezout, fudge-vanille, geheime-dip, geitenkaas-naturel,
grana-padano, grand-launay-lion-noir-bio, groene-olijven-italiaanse-mix, haknougat, huismix,
jean-faux-sainte-radegonde-rouge-bio, kaasbollen, komijnekaas-jong, kruidenkaasdip, lenne-pinot-noir,
loichet-bourgogne-aligote-bio, louis-de-grenelle-grande-cuvee-brut, macadamiamix-gezouten,
marmelade-dadels, marmelade-granaatappel, marmelade-mango, marmelade-rode-peper, marmelade-ui,
marmelade-vijgen, nagelhout, oranje-notenmix, oriol-rossell-cava-rosado-brut-bio, pesto-sticks,
pindarotsen-melk, pindarotsen-puur, pindarotsen-wit, pretzelmix, ratjetoe, riceballs-choco,
rioja-blanco-lar-de-sotomayor, rioja-gran-reserva-lar-de-sotomayor, sporthaver, stoere-vrouwenmix,
stroopwafelreep, studentenhaver-naturel, suikerpindas, sushi-cheese,
sylva-plana-les-novices-faugeres-bio, teanum-bombino-spumante-brut, tezza-ma-roat-ripasso-bio,
tezza-ripasso-valpantena-superiore-bio, wilde-mannenmix, zeistermix, zoete-olijven-ui. Gezocht op
dezelfde slug met een achtervoegsel en op een naam die dezelfde slug geeft. Misschien staan ze onder
een andere naam in de kassa; anders ontbreken ze daar.

**Ook open:** de 20 artikelen die BBQ Architect wel op `slug` vindt, maar die niet actief of niet
publiek zijn (de lijst staat bij de websitesessie). Die worden geen order en krijgen geen stand,
tot ze aan staan of een *Slug op de website* hebben.
