# Kantoor in Blender (het hotel)

Plaatjes en spritesheets voor het hotel in BBQ Architect. Blender draait niet live: we renderen naar PNG en JSON in `public/beeld/blender/`. De app tekent alles op een canvas (zie `src/lib/kantoor/hotel/blender.ts` en de testpagina `/e2e-test/blender`).

## Bestanden

- `.blend` op de Mac van Mathijs: `/Users/mathi/Documents/HopBites-Kantoor/hopbites_kantoor.blend`
- Bouwscript (de bron van alles): `docs/kantoor/blender/kantoor_bouw.py`
- Nabewerking: `docs/kantoor/blender/post.py` (kamers: 160 kleuren + 2× pixel-vergroting, lagen met hetzelfde palet; sheets: direct op 256 gerenderd, harde rand, donkere omlijning van 2 px, 64 kleuren)
- Overzicht: `docs/kantoor/blender/voorbeeld.py` → `public/beeld/blender/voorbeeld.png`
- Blender-versie: 5.3. Alles zelf gemodelleerd, geen externe modellen (zie `blender-bronnen.md`).

Het `.blend`-bestand wordt helemaal door het script gemaakt. Pas het script aan en bouw opnieuw; dan blijft alles in dezelfde stijl.

## Renderen

Blender op de Mac (MCP-koppeling) loopt vast bij grote klussen. Render in de cloud:

```bash
pip install bpy==5.3.*
python3 -c "
import bpy
exec(open('docs/kantoor/blender/kantoor_bouw.py').read())
bouw_alles()
s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.samples = 24
s.cycles.use_denoising = True; s.cycles.max_bounces = 4
render_kamer_v2('secretariaat', '/tmp/kr')   # dag, avond, voorgronden, lagen, JSON
render_pop('noor', '/tmp/pf')                # 40 beelden + 40 hesje-beelden
render_sprites('/tmp/kr/sprites')            # capsule voor de buizenpost
"
python3 -c "import post; post.kamer_v2('/tmp/kr', 'secretariaat', 'public/beeld/blender/kamers')"
python3 -c "import post; post.sheet('/tmp/pf', 'noor', 'noor.png', 'noor.json')"
```

Tijd: een kamer met alle lagen (dag + avond) ~40 s, een poppetje met hesje ~75 s. Het script sluit alle andere collecties uit de render uit (`exclude`), anders duurt elke laag 4× zo lang.

## Vaste stijl (niet veranderen)

- Eén orthografische camera: kantel 58° (`CAM_TILT`), draai 18° (`CAM_YAW`), zelfde schaal en licht in elke kamer.
- Kamer 8 × 5 × 2,7 m, gerenderd op 768×512 en 2× vergroot naar 1536×1024. `ortho_kamer` ≈ 10,55.
- Warm: donker hout, groen `#52632c`/`#93a564`, goud `#d3ae62`/`#a47b2c`, crème `#f5f1e7`, achtergrond `#141311`. Geen blauw licht, geen neon.
- Geen tekst, letters, cijfers of logo's in beeld (klokken, kalenders, kaarten en borden zijn blanco of met blokjes).

## Kamers

Bestandsnamen = de slugs uit `src/lib/kantoor/hotel/register.ts`, plus `penthouse`, `lobby` en `bibliotheek`.

In gebruik (16): `studio`, `penthouse`, `secretariaat`, `lobby`, `onderhoud` (kelder), `bibliotheek`, `factuur-prijs`, `ontvangst`, `bierkenner`, `etalage`, `keuken`, `bestellen`, `cijfers`, `beeld`, `klant`, `ideeen`.

De kamer `studio` is alleen de tekening voor team Studio. De fotostudio zelf (het maken van foto's) staat op `kantoor/5-studio`.

Alleen in het `.blend`, niet gerenderd: `toonbank`, `kwaliteit`, `logistiek`, `vergaderzaal` en de oude `inkoop`, `makerij`, `catering`.

Per kamer in `public/beeld/blender/kamers/`:

| Bestand | Wat |
|---|---|
| `<slug>.png` | dag, 1536×1024 |
| `<slug>_avond.png` | avond: vullicht zachter, raam donker, lampjes aan |
| `<slug>/<id>.png` en `<slug>/<id>_avond.png` | voorgronden en lagen, doorzichtig, uitgesneden |
| `<slug>.json` | alles hieronder |

### JSON per kamer

Alle punten in pixels van de 1536×1024 PNG.

```jsonc
{
  "zit": [{x,y}],            // voeten van een zittend poppetje (rij typen of slapen)
  "vloer": [{x,y}],          // 6 vrije plekken
  "naambord": {x,y},         // midden boven de achterwand
  "avond": "<slug>_avond.png",
  "voorgrond": [ {id, bestand, bestand_avond, x, y, z} ],   // meubels waar een poppetje achter kan
  "lagen":     [ {id, bestand, bestand_avond, x, y, z, op?} ], // wisselende voorwerpen
  "looproute": { "punten": [{id,x,y}], "verbindingen": [{van, naar, soort?}] },
  "verboden":  [ {id, punten: [{x,y} ×4]} ],                  // vloer onder meubels
  "plekken":   [ {id, x, y, sta, functie} ],                  // interactieve voorwerpen
  "buizenpost": { in, knik, station, uit },
  "baas": {x,y}              // alleen penthouse: voeten van Mathijs achter het grote bureau
}
```

- `x, y` van een laag of voorgrond = linksboven van de PNG.
- `z` = tekenvolgorde: de pixel-y van de voorkant van het meubel op de vloer. Teken een poppetje (z = y van zijn voeten) en lagen/voorgronden van klein naar groot z. Zo komt een stoel over een zittend poppetje en een bureau over iemand die erachter loopt.
- Een laag met `op` ligt op dat meubel en heeft altijd een hogere z (koffie op het bureau verdwijnt dus nooit achter het bureau).
- Verbinding met `soort: "zitten"` mag alleen als laatste stap (naar de stoel).
- `sta` van een plek = id van het routepunt waar een poppetje staat om dat voorwerp te gebruiken.

### Voorgronden en lagen

Voorgronden worden gerenderd met de holdout-methode: alleen het meubel zichtbaar, de rest doorzichtig maar wel in de weg. Daardoor past elke voorgrond pixel-precies op de kamer (gecontroleerd: gemiddeld verschil < 3 op 255, verschuiving 0).

Standaard in elke kamer met bureaus: voorgronden `bureau_1`, `bureau_2`, `stoel_1`, `stoel_2`, `plant_voor`; lagen `koffie_1`, `koffie_2`, `dossiers_1`, `dossiers_2` (druk), `capsule` (capsule in het bakje van de buizenpost).

Eigen voorgronden en lagen: zie de lijst per kamer hieronder.

### Buizenpost

Messing buis in de kamer-schil, in elke kamer op dezelfde plek: ingang in de linkerwand, langs de achterwand naar rechts (uitgang: bocht de muur in). Bij `x = −3,05` gaat een valbuis naar het station (ontvangstkastje met bakje en lampje).
Capsule: `kamers/sprites/capsule.png` (+ `_avond`), `kamers/sprites/sprites.json` geeft het anker (midden van de capsule). Binnenkomen = `in → knik → station`, versturen = `station → knik → uit`. Tussen twee kamers tekent de app een eigen buisje van `uit` naar `in` van de volgende kamer.

## Poppetjes

`public/beeld/blender/poppetjes/<naam>.png` + `.json`, hesje in `poppetjes/hesje/<naam>.png`, schaduw `poppetjes/schaduw.png`.

- Sheet 1024×2560: 4 beelden × 10 rijen van 256×256, direct op 256 gerenderd (geen vergroting: scherp gezicht met oogwit, pupil en mond). Even groot als in de kamer. Anker: voeten op (128, 244). Doorzichtige achtergrond.
- Rijen: `typen` (zit, rug naar ons; Mathijs kijkt naar ons), `lopen` (naar rechts; links = spiegelen), `staan` (met eigen spullen), `slapen`, `hand-op`, `vast`, `overleggen`, `stempel`, `koffie`, `bladeren`.
- Types:
  - personage (AI-agent): `noor`, `bram`, `teun`, `bente`, `mats`, `roos`, `lou`, `job`, `tess`, `niek`, `koen`, `isa`, `fleur`, `bas`
  - robot (software-agent): `robot-koper`, `robot-messing`, `robot-groen`
  - manager (klembord, pak): `manager-1/2/3`
  - reviewer (bril, vergrootglas): `reviewer-1/2/3`
  - monteur (overall, gereedschapskist): `monteur-1/2/3`
  - postbode (schoudertas met enveloppen): `postbode-1/2/3`
  - `mathijs` met kroontje
  - `gezicht-beeld`, `gezicht-ideeen`: AI van Beeld en Ideeën, nog zonder naam
  - `medewerker` (pet, schort, doos): mensenwerk in de winkel
- Testfase: geen apart type. Leg `hesje/<naam>.png` over het poppetje (zelfde cel en anker; de omlijning van het hesje valt nooit over het poppetje). Goedgekeurd = hesje weg.
- Schaduw: `schaduw.png`, zacht ovaal, zelfde cel en anker; onder het poppetje tekenen (niet bij zitten).

### Regels voor de app

- **Hooguit 5 poppetjes tegelijk zichtbaar per kamer.** De rest zie je als je de kamer opent. Volgorde: wacht op jou, vast, bezig, klaar, wacht (`zichtbarePoppen`).
- Animaties tonen alleen de echte status van de opdracht; status hoort bij de opdracht, niet bij het poppetje (`rijVoorStatus`):

| Status opdracht | Rij |
|---|---|
| `bezig` | `typen` (aan bureau) |
| `wacht` | `bladeren` |
| `wacht_op_jou` | `hand-op` |
| `vast` | `vast` |
| `klaar` | `stempel` (daarna gaat het dossier de buis in) |
| geen opdracht | `koffie` (kamer aan) of `slapen` (kamer uit) |
| onderweg naar een plek | `lopen` over de looproute |

- Een voorwerp zonder data is gewoon decor; met data wordt het klikbaar (koppeling naar een bestaand scherm).

## Eén groot voorwerp per kamer

Elke kamer krijgt één groot voorwerp dat je op een telefoon meteen herkent. Klaar (22 december 2026):

| Kamer | Voorwerp | In het script |
|---|---|---|
| `secretariaat` | manshoge rode brievenbus met envelop | `_brievenbus` |
| `factuur-prijs` | reuzen-telmachine, papierrol loopt over de vloer | `_telmachine` |
| `ontvangst` | open laaddeur met bestelbus, volle pallet op pompwagen | `_laaddeur`, `_pallet` |
| `bierkenner` | messing tap met vijf kranen | `_biertap` |
| `etalage` | winkelpui met gestreepte luifel | `_luifel` |
| `studio` | opnametafel met twee lampen en camera | `k_studio` |
| `keuken` | rookkast met worst en ham | `_rookkast` |
| `bestellen` | grote oude telefoon | `_reuzentelefoon` |
| `cijfers` | open kluis met goud en kasboek | `_reuzenkluis` |
| `beeld` | grote foto in gouden lijst | `_reuzenfoto` |
| `klant` | zilveren stolp op tafel | `_cloche` |
| `ideeen` | gloeilamp | `_gloeilamp` |
| `onderhoud` | koperen ketel met meter | `_ketel` |
| `bibliotheek` | groot open boek | `_reuzenboek` |
| `lobby` | gouden bagagekar | `_bagagekar` |
| `penthouse` | niet veranderd: haard, jukebox en wandkaart | |

Vijf kamers hebben een rond kleed (`KLEED_ROND`). Grote voorwerpen zijn ook een voorgrond (`vg:`), zodat een poppetje erachter langs kan. Papier en lijnen op de vloer niet: daar loopt een poppetje overheen. Het licht buiten de laaddeur gebruikt het materiaal `raamglas` en wordt dus 's avonds vanzelf donker.

## Voorwerpen per kamer (id → functie)

### penthouse

| Id | Functie |
|---|---|
| `penthouse.bureau` | Jouw lijstje van vandaag (Lijstmaker) |
| `penthouse.telefoon` | Pushmeldingen en akkoorden op niveau 2 |
| `penthouse.kasboek` | Kosten en omzet in één oogopslag |
| `penthouse.postbakken` | In, wacht, uit: keuzes A/B/C |
| `penthouse.kalender` | Agenda en geplande taken |
| `penthouse.wandkaart` | Het hotel: welke kamer draait |
| `penthouse.wereldbol` | Leveranciers en bestellingen onderweg |
| `penthouse.trofeeen` | Klare kettingen (gouden dossiers) |
| `penthouse.kluis` | Marges en geld |
| `penthouse.jukebox` | Snelknoppen |
| `penthouse.haard` | Pauze: het kantoor even stil |
| `penthouse.buizenpost` | Dossiers van en naar andere kamers |
| `penthouse.bureau_1` | Werkplek agent 1 |
| `penthouse.bureau_2` | Werkplek agent 2 |

Voorgronden: `bureau_1`, `bureau_2`, `groot_bureau`, `plant_voor`, `stoel_1`, `stoel_2`. Lagen: `capsule`, `dossiers_1`, `dossiers_2`, `gouden_dossier_baas`, `koffie_1`, `koffie_2`.

### secretariaat

| Id | Functie |
|---|---|
| `secretariaat.postbak` | Binnengekomen opdrachten (Poortwachter) |
| `secretariaat.postvakken` | Werkbonnen per kamer (Verdeler) |
| `secretariaat.stempel` | Akkoorden van Mathijs, A/B/C (Lijstkeurder) |
| `secretariaat.gouden_dossier` | Klare kettingen, op weg naar het penthouse |
| `secretariaat.printer` | Pushmeldingen (Pusher) |
| `secretariaat.prikbord` | Ochtendlijst van 07:00 (Lijstmaker) |
| `secretariaat.klok` | Geplande taken (cron) |
| `secretariaat.brievenbus` | Nieuwe post die binnenkomt (Poortwachter) |
| `secretariaat.buizenpost` | Dossiers van en naar andere kamers |
| `secretariaat.bureau_1` | Werkplek agent 1 |
| `secretariaat.bureau_2` | Werkplek agent 2 |

Voorgronden: `brievenbus`, `bureau_1`, `bureau_2`, `plant_voor`, `stoel_1`, `stoel_2`. Lagen: `capsule`, `dossiers_1`, `dossiers_2`, `envelop`, `gouden_dossier`, `koffie_1`, `koffie_2`, `stempel`.

### lobby

| Id | Functie |
|---|---|
| `lobby.balie` | Nieuwe gebeurtenissen komen hier binnen |
| `lobby.bel` | Meldingen voor jou (Pusher) |
| `lobby.bankje` | Opdrachten die wachten |
| `lobby.kapstok` | Wie er is: agents aan en uit |
| `lobby.deurmat` | Ingang van het hotel |
| `lobby.bagagekar` | Wat onderweg is naar een kamer |
| `lobby.leestafel` | Nieuws: wat er vannacht binnenkwam |
| `lobby.klok` | Geplande taken (cron) |
| `lobby.sleutelbord` | Kamers open of op slot (fase 1, 2, 3) |
| `lobby.buizenpost` | Dossiers van en naar andere kamers |

Voorgronden: `bagagekar`, `bankje`, `plant_voor`. Lagen: `capsule`.

### onderhoud

| Id | Functie |
|---|---|
| `onderhoud.meter` | AI-kosten vandaag en deze maand (Kostenteller) |
| `onderhoud.serverkast` | Bolletje per geplande taak (Logboeklezer) |
| `onderhoud.leidingen` | Koppelingen (Koppelingwachter) |
| `onderhoud.afsluiter` | Kantoor stilzetten bij te hoge kosten |
| `onderhoud.werkbank` | Reparaties als testversie (Reparatiebouwer) |
| `onderhoud.buizenpost` | Dossiers van en naar andere kamers |
| `onderhoud.bureau_1` | Werkplek agent 1 |
| `onderhoud.bureau_2` | Werkplek agent 2 |

Voorgronden: `bureau_1`, `bureau_2`, `ketel`, `stoel_1`, `stoel_2`. Lagen: `capsule`, `dossiers_1`, `dossiers_2`, `koffie_1`, `koffie_2`.

### bibliotheek

| Id | Functie |
|---|---|
| `bibliotheek.besluitenboek` | Besluitenboek |
| `bibliotheek.handboek` | Huisregels en brandbook |
| `bibliotheek.ervaringenboek` | Geleerde lessen en voorbeelden van goed werk |
| `bibliotheek.personeelsboek` | Agentkaarten: wie doet wat |
| `bibliotheek.archiefkast` | Archief van kettingen en dossiers |
| `bibliotheek.reuzenboek` | De vaste regels waar elke kamer naar werkt |
| `bibliotheek.boekenkast` | Smaak, leveranciersafspraken, prijsregels, recepten |
| `bibliotheek.leesplek` | Een agent leest hier na |
| `bibliotheek.buizenpost` | Dossiers van en naar andere kamers |
| `bibliotheek.bureau_1` | Werkplek agent 1 |
| `bibliotheek.bureau_2` | Werkplek agent 2 |

Voorgronden: `bureau_1`, `bureau_2`, `fauteuil`, `plant_voor`, `reuzenboek`, `stoel_1`, `stoel_2`. Lagen: `capsule`, `dossiers_1`, `dossiers_2`, `koffie_1`, `koffie_2`.

### factuur-prijs

| Id | Functie |
|---|---|
| `factuur-prijs.papierstapel` | Binnengekomen facturen (Factuurlezer) |
| `factuur-prijs.kasboek` | Factuurregels en artikelen (Artikelmatcher) |
| `factuur-prijs.rekenmachine` | Verkoopprijzen (Prijsrekenaar) |
| `factuur-prijs.archiefkast` | Productpaspoorten |
| `factuur-prijs.kluis` | Marges (Margebewaker) |
| `factuur-prijs.buizenpost` | Dossiers van en naar andere kamers |
| `factuur-prijs.bureau_1` | Werkplek agent 1 |
| `factuur-prijs.bureau_2` | Werkplek agent 2 |

Voorgronden: `bureau_1`, `bureau_2`, `plant_voor`, `stoel_1`, `stoel_2`, `telmachine`. Lagen: `capsule`, `dossiers_1`, `dossiers_2`, `koffie_1`, `koffie_2`.

### ontvangst

| Id | Functie |
|---|---|
| `ontvangst.pallet` | Binnengekomen leveringen (Uitpaklijst) |
| `ontvangst.scanner` | Barcode koppelen: jij scant (Barcodekoppelaar) |
| `ontvangst.kratten` | Wat binnen is: voorraad omhoog (Ontvangstboeker) |
| `ontvangst.roldeur` | Leveringen onderweg (Statuswachter) |
| `ontvangst.buizenpost` | Dossiers van en naar andere kamers |
| `ontvangst.bureau_1` | Werkplek agent 1 |
| `ontvangst.bureau_2` | Werkplek agent 2 |

Voorgronden: `bureau_1`, `bureau_2`, `pallet`, `plant_voor`, `pompwagen`, `stoel_1`, `stoel_2`. Lagen: `capsule`, `dossiers_1`, `dossiers_2`, `koffie_1`, `koffie_2`, `nieuwe_kratten`.

### bierkenner

| Id | Functie |
|---|---|
| `bierkenner.flessen` | Bieren met paspoort (Feitenzoeker) |
| `bierkenner.proefglazen` | Smaakprofiel (Smaakschrijver) |
| `bierkenner.boekenplank` | Bronnen bij elk feit |
| `bierkenner.kamado` | Vleescombinatie (Combinatiemaker) |
| `bierkenner.bar` | Hop & Bites-cijfer, jij zet het vast (Cijfervoorsteller) |
| `bierkenner.buizenpost` | Dossiers van en naar andere kamers |
| `bierkenner.bureau_1` | Werkplek agent 1 |
| `bierkenner.bureau_2` | Werkplek agent 2 |

Voorgronden: `bureau_1`, `bureau_2`, `plant_voor`, `stoel_1`, `stoel_2`. Lagen: `capsule`, `dossiers_1`, `dossiers_2`, `koffie_1`, `koffie_2`.

### etalage

| Id | Functie |
|---|---|
| `etalage.schap` | Sitepagina en bierkaart (Sitemaker, Bierkaartmaker) |
| `etalage.kassa` | Concept-artikel in de kassa (Kassamaker) |
| `etalage.kaartjesrek` | Schapkaartjes (Kaartjesmaker) |
| `etalage.krijtbord` | Post en quiz (Postschrijver, Quizmaker) |
| `etalage.buizenpost` | Dossiers van en naar andere kamers |
| `etalage.bureau_1` | Werkplek agent 1 |
| `etalage.bureau_2` | Werkplek agent 2 |

Voorgronden: `bureau_1`, `bureau_2`, `plant_voor`, `stoel_1`, `stoel_2`. Lagen: `capsule`, `dossiers_1`, `dossiers_2`, `koffie_1`, `koffie_2`, `nieuwe_blikken`.

### keuken

| Id | Functie |
|---|---|
| `keuken.vriezer` | Speedy-voorraad (Speedy-planner) |
| `keuken.rookoven` | Productie van de dag |
| `keuken.koelcel` | Koelvoorraad en houdbaarheid |
| `keuken.snijplank` | Snijlijst (Snijlijstmaker) |
| `keuken.labelprinter` | Labels uit jouw recept (Labelmaker) |
| `keuken.thermometer` | HACCP-taken (HACCP-herinnering) |
| `keuken.buizenpost` | Dossiers van en naar andere kamers |
| `keuken.bureau_1` | Werkplek agent 1 |
| `keuken.bureau_2` | Werkplek agent 2 |

Voorgronden: `bureau_1`, `bureau_2`, `plant_voor`, `rookkast`, `stoel_1`, `stoel_2`. Lagen: `capsule`, `dossiers_1`, `dossiers_2`, `koffie_1`, `koffie_2`.

### bestellen

| Id | Functie |
|---|---|
| `bestellen.rek` | Voorraad laag: bijbestellen (Voorraadwachter) |
| `bestellen.telefoon` | Conceptbestelling en mail (Bestelvoorsteller) |
| `bestellen.mappen` | Leveranciers en minimumbedragen |
| `bestellen.stalen` | Nieuwe releases en assortiment (Assortimentschecker) |
| `bestellen.buizenpost` | Dossiers van en naar andere kamers |
| `bestellen.bureau_1` | Werkplek agent 1 |
| `bestellen.bureau_2` | Werkplek agent 2 |

Voorgronden: `bureau_1`, `bureau_2`, `plant_voor`, `stoel_1`, `stoel_2`, `telefoon`. Lagen: `capsule`, `dossiers_1`, `dossiers_2`, `koffie_1`, `koffie_2`.

### cijfers

| Id | Functie |
|---|---|
| `cijfers.kassa` | Verkoopresultaten (Omzetteller) |
| `cijfers.kasboeken` | Weekrapport (Weekrapporteur) |
| `cijfers.rekenmachine` | Btw-concept (Btw-klaarzetter) |
| `cijfers.staafjesbord` | Omzet per week |
| `cijfers.kluis` | Marges en kasgeld |
| `cijfers.buizenpost` | Dossiers van en naar andere kamers |
| `cijfers.bureau_1` | Werkplek agent 1 |
| `cijfers.bureau_2` | Werkplek agent 2 |

Voorgronden: `bureau_1`, `bureau_2`, `kluis`, `plant_voor`, `stoel_1`, `stoel_2`. Lagen: `capsule`, `dossiers_1`, `dossiers_2`, `koffie_1`, `koffie_2`.

### beeld

| Id | Functie |
|---|---|
| `beeld.scherm` | Foto's bewerken (Beeldbewerker) |
| `beeld.cameratas` | Beelden op de site nakijken (Sitewachter) |
| `beeld.statief` | Nieuwe opnames |
| `beeld.moodboard` | Contentplanning (Contentplanner) |
| `beeld.buizenpost` | Dossiers van en naar andere kamers |
| `beeld.bureau_1` | Werkplek agent 1 |
| `beeld.bureau_2` | Werkplek agent 2 |

Voorgronden: `bureau_1`, `bureau_2`, `plant_voor`, `stoel_1`, `stoel_2`. Lagen: `capsule`, `dossiers_1`, `dossiers_2`, `koffie_1`, `koffie_2`.

### studio

| Id | Functie |
|---|---|
| `studio.opnametafel` | Product op maat in de vaste set (Opzetter) |
| `studio.camera` | Echte foto zoeken (Fotozoeker) |
| `studio.lampen` | Licht en glans (Belichter) |
| `studio.bronfotos` | Vaste bronfoto per bier (Bronvastlegger) |
| `studio.achterdoek` | Recht zetten en uitsnijden (Rechtzetter) |
| `studio.buizenpost` | Dossiers van en naar andere kamers |
| `studio.bureau_1` | Werkplek agent 1 |
| `studio.bureau_2` | Werkplek agent 2 |

Voorgronden: `bureau_1`, `bureau_2`, `camera`, `lamp_l`, `lamp_r`, `plant_voor`, `stoel_1`, `stoel_2`. Lagen: `capsule`, `dossiers_1`, `dossiers_2`, `koffie_1`, `koffie_2`.

### klant

| Id | Functie |
|---|---|
| `klant.offertetafel` | Offertes (concept) |
| `klant.menukaarten` | Menuvoorstellen |
| `klant.conceptmappen` | Aanvragen en conceptmails (Aanvraaglezer) |
| `klant.telefoon` | Klantcontact |
| `klant.postbak_uit` | Klaar om te versturen: jij verstuurt |
| `klant.buizenpost` | Dossiers van en naar andere kamers |
| `klant.bureau_1` | Werkplek agent 1 |
| `klant.bureau_2` | Werkplek agent 2 |

Voorgronden: `bureau_1`, `bureau_2`, `offertetafel`, `plant_voor`, `stoel_1`, `stoel_2`. Lagen: `capsule`, `dossiers_1`, `dossiers_2`, `koffie_1`, `koffie_2`.

### ideeen

| Id | Functie |
|---|---|
| `ideeen.krijtbord` | Dagpitch (leeg bord tot er een idee is) |
| `ideeen.prikbord` | Productconcepten |
| `ideeen.gloeilamp` | Idee van vandaag |
| `ideeen.verrekijker` | Trends |
| `ideeen.hopplanten` | Seizoen en nieuwe bieren |
| `ideeen.receptenboeken` | Recepten |
| `ideeen.cadeaudozen` | Cadeaumomenten |
| `ideeen.buizenpost` | Dossiers van en naar andere kamers |
| `ideeen.bureau_1` | Werkplek agent 1 |
| `ideeen.bureau_2` | Werkplek agent 2 |

Voorgronden: `bureau_1`, `bureau_2`, `gloeilamp`, `plant_voor`, `stoel_1`, `stoel_2`. Lagen: `capsule`, `dossiers_1`, `dossiers_2`, `koffie_1`, `koffie_2`.

## Een kamer erbij

1. Schrijf in `kantoor_bouw.py` een functie `k_<naam>()` (bouw tussen x −2 … 2 en y 3,8 … 5, of tegen de wanden), en eventueel `l_<naam>()` voor eigen lagen (`with groep('lg:<slug>.<id>')`) of voorgronden (`with groep('vg:<slug>.<id>')`).
2. Zet `('<slug>', k_<naam>)` in `KAMERS` en een blok in `KAMER_V2` met `plekken` (id → (punt, sta-punt, functie)) en `verboden` (rechthoeken onder de meubels). De looproute volgt vanzelf: punten en lijnen door meubels vallen weg, sta-punten worden gekoppeld.
3. Render met `render_kamer_v2` en `post.kamer_v2`. Camera en licht niet aanraken.
4. `npx vitest run src/lib/kantoor/hotel/blender.test.ts` controleert bestanden, route, plekken en tekenvolgorde. Voeg de slug toe aan `V2` in die test.

## In de app

- `/kantoor` toont het gebouw: penthouse, secretariaat, factuur-prijs, ontvangst en lobby. Er is altijd één kamer geladen (`src/app/kantoor/_hotel/KamerDoek.tsx`, `HotelGebouw.tsx`).
- De app gebruikt lichte beelden in `public/beeld/hotel/`. Na een nieuwe render: `python3 docs/kantoor/blender/app_beelden.py`. Een kamer erbij: zet hem in `KAMERS` in dat script en in `HOTEL_KAMERS` (`plaatsen.ts`).
- Wie er staat komt alleen uit `kantoor_opdrachten` (`bordNu`, `bezetting`). Leeg bord is een lege kamer. Alleen lezen.
- De app tekent de naam op het naambord en een bolletje met teken boven elk poppetje. Blauw met uitroepteken is wacht op jou, rood met kruis is vast.
- Testen met verzonnen taken: `/e2e-test/gebouw`.
