# Opdracht voor BBQ Architect — de winkelvoorraad aanzetten: kassa, site en bestellijst (1 december 2026)

Niet uitvoeren in de repo van de website. Kopieer dit bestand naar `bbq-architect-v2/docs/` en geef de prompt hieronder aan
een sessie in die repo. De websitekant (blok V5) staat onderaan en wordt in de websiterepo gebouwd zodra V1–V4 er zijn.

## De prompt

> Lees `docs/OPDRACHT-BBQ-ARCHITECT-VOORRAAD-AAN.md` helemaal, daarna `docs/voorraad-bouwplan.md` en
> `docs/OPDRACHT-BBQ-ARCHITECT-WINKELVOORRAAD.md`. Het meeste is gebouwd (W1–W5, winkel bestellen, de kassaroute); deze
> opdracht zet het aan en maakt de drie ontbrekende verbindingen: de eigen toonbank boekt af, de bestelling van de site
> wordt een order die reserveert, en de site kan per artikel vragen wat er nog is. Controleer eerst §2 tegen de code en de
> database (project `oheilybckvtsczmbczot`) en schrijf wat anders is in het bouwplan. Bouw V1 t/m V4 in die volgorde, elk
> met tests, en stop na elk blok voor een korte stand. Verzin geen voorraad, minimum of besteleenheid: dat vult Mathijs in.
> Niets op live tellen of afboeken vóór Mathijs zegt dat de beginvoorraad erin staat.

## 1. Wat Mathijs wil

Letterlijk, 1 december 2026: *"ik heb winkelvoorraad, dus in de bbq architect staat vermeld, word er 1 op de kassa
aangeslagen, gaat er 1 vanaf, en net zo goed als op de site, en zo weet ik ook wat ik moet bestellen, dan kan de bbq
architect een bestel lijst maken snap je"*.

Dus:

1. **Eén voorraad per artikel**, in BBQ Architect.
2. **Kassa:** één aangeslagen = één eraf.
3. **Site:** één besteld = één eraf (eerst gereserveerd, eraf bij het klaarzetten, zoals hij op 26 september koos: *bij
   inpakken*). Wat op is, kan op de site niet meer in de afhaaltas.
4. **Bestellijst:** wat onder het minimum zakt, komt op de lijst, in hele besteleenheden (krat, doos, wiel).

## 2. Wat er is (nagekeken op 1 december 2026, live)

| Wat | Stand |
| --- | --- |
| W1–W5 (één logboek, winkel vullen en tellen, ontvangst, afboeken bij inpakken, bijna op, afwijkingen) | gebouwd en live volgens `voorraad-bouwplan.md` §0 |
| Winkel bestellen (minimum, aanvullen tot, besteleenheid, bestellijst in `/inkoop`) | gebouwd, migratie `20260929120000_winkel_bestellen.sql` live |
| Kassaroute `POST /api/kassa/{slug}/verkoop` (merkloos, met sleutel) | gebouwd (`src/lib/winkel/kassa.ts`) |
| `GET /api/public-winkel/{slug}/beschikbaarheid` | bestaat (`src/app/api/public-winkel/[slug]/beschikbaarheid/route.ts`) |
| `winkel_producten` | 312, **geen enkele met voorraad** (`voorraad` overal leeg), 0 met minimum of aanvullen-tot, 74 met leverancier, 68 met EAN |
| `winkel_artikelen` (wat de kassa en de site verkopen) | 267 actief, geen voorraad |
| `winkel_voorraad_mutaties` | **0**, ook geen `verkoop_kassa` |
| `toonbank_bonnen` / `toonbank_bon_regels` (de eigen kassa in BBQ Architect) | 235 bonnen, 848 regels — **niets afgeboekt** |
| Bestellingen van de site (afhaaltas) | komen binnen als **lead** (`leads`, `event_type` *Afhaaltas · betalen bij afhalen*), niet als `winkel_orders` — er wordt dus niets gereserveerd |

Twee dingen om eerst uit te zoeken en in het bouwplan te zetten:

- **Hoe hangt een kassa-artikel (`winkel_artikelen`) aan een voorraadproduct (`winkel_producten`)?** Er zijn
  `winkel_artikel_slots` (384) en `winkel_plaatsingen` (211). Eén artikel kan meer producten bevatten (een combideal *droge
  worst, 4 stuks* is 4 × *droge worst*; een cadeau is een doos met losse producten). Afboeken gaat altijd op het
  voorraadproduct, met het juiste aantal.
- **Gewogen artikelen** (kaas per kilo, vlees in bakjes, BBQ-vlees per zakje): telt de voorraad in stuks/bakjes of in
  gram? Voorstel: een wiel of bakje als eenheid in de voorraad, het gewicht alleen op de bon. `[BEVESTIGEN bij Mathijs]`

## 3. De blokken

### V1 — De eigen toonbank boekt af

- Elke afgesloten bon in de toonbank boekt per regel `verkoop_kassa` op het voorraadproduct (via de koppeling uit §2), een
  retour of storno boekt terug. Gebruik dezelfde functie als de kassaroute, met `toonbank_bon_regel_id` als
  idempotentiesleutel: dubbel afsluiten boekt niets dubbel.
- Een artikel zonder voorraadproduct, of een product dat nog niet geteld is: geen boeking, wel een melding in de bel
  (*Verkocht zonder voorraad: …*), nooit stil.
- Meer verkocht dan er ligt: de boeking gaat door (de verkoop is echt gebeurd), de voorraad wordt negatief en er komt een
  melding. Nooit stil afronden op nul (bouwplan §1, punt 5).
- Niet met terugwerkende kracht: de 235 bonnen van vóór de beginvoorraad boeken niets.

### V2 — De bestelling van de site wordt een order die reserveert

- De route die nu een lead maakt voor de afhaaltas (`/api/public-winkel/{slug}/…`, aangeroepen door
  `app/api/winkel/aanvraag/route.ts` op de site) maakt ook een `winkel_orders` met regels, status *aangevraagd*
  (betalen bij afhalen). De lead en de mails blijven zoals ze zijn.
- Een aangevraagde order **reserveert**: beschikbaar = voorraad − gereserveerd. Bij het klaarzetten gaat het eraf (W3,
  bestaat). Geannuleerd of niet opgehaald: de reservering vervalt.
- De Kerst-Box, de borrelplank en het cadeau doen hier niet mee: die hebben hun eigen weg.

### V3 — Wat de site mag weten

- `GET /api/public-winkel/{slug}/beschikbaarheid` geeft per artikel-slug één van drie standen: `op_voorraad`, `bijna_op`
  (onder het minimum) of `op` (beschikbaar ≤ 0), en `null` voor wat niet bijgehouden wordt. **Nooit het aantal:** dat is
  voor Mathijs, niet voor de klant.
- Kort gecachet (60 seconden), met een signaal naar de site bij een wijziging (`src/lib/website/verversSignaal.ts`
  bestaat).
- De orderroute weigert een regel waarvan de stand `op` is, met een duidelijke melding — de site rekent er niet op dat
  zijn eigen controle genoeg is.

### V4 — De bestellijst

- Bestaat (winkel bestellen, 3 oktober). Controleer dat V1 en V2 meetellen: *beschikbaar + onderweg ≤ minimum* → op de
  lijst, aanvullen tot `par_niveau`, in hele besteleenheden.
- Eén scherm voor Mathijs: *Tijd om bij te bestellen*, per leverancier, met de regel waarom (*9 vrij · minimum 10 ·
  aanvullen tot 30 → 1 krat (24)*). Niets gaat vanzelf de deur uit.

## 4. Wat Mathijs zelf doet (niemand anders vult dit in)

1. **De beginvoorraad tellen**, één keer, op `/voorraad/winkel/tellen`. Daarna pas gaat V1 op live aan.
2. **Per product een minimum en aanvullen-tot**, en de besteleenheid (krat van 24, doos van 6, wiel), in de productlade,
   tab *Bestellen*. Zonder minimum komt een product nooit op de bestellijst.
3. **Leveringen erbij boeken**: via de ontvangst (factuur, foto, barcode) of `/inkoop`.

## 5. V5 — De websitekant (in de websiterepo, niet hier)

Zodra V3 er is:

- De site vraagt de standen op (adapter, net als de afhaalmomenten) en toont bij `op`: *Even op* op de kaart en de
  productpagina, en geen knop *In je afhaaltas*. Bij `bijna_op` niets (geen druk zetten, geen *nog maar 2*). Bij `null`
  of als BBQ Architect niet antwoordt: gewoon te koop, zoals nu — een storing is geen uitverkocht (CLAUDE.md, *Vier fasen*).
- De afhaaltas kijkt het bij versturen opnieuw na; de server weigert wat `op` is.
- Tests in de websiterepo: `op` haalt de knop weg, `null` en een storing niet.

## 6. Vragen voor Mathijs

- Gewogen artikelen: voorraad in stuks/bakjes/wielen, of in gram? (voorstel: stuks)
- Een combideal (*4 voor € 11*): boekt hij 4 losse worsten af? (voorstel: ja)
- Mag de site *Even op* zeggen, of liever helemaal niet tonen? (voorstel: *Even op*, dan weet de klant dat het terugkomt)

## 7. Wat je nooit doet

- Geen voorraad, minimum of besteleenheid verzinnen of schatten.
- Geen aantallen naar de site of de klant.
- Niets stil op nul afronden of stil overslaan.
- Niets op live afboeken vóór de beginvoorraad erin staat.
