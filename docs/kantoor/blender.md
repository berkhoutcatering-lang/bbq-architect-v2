# Kantoor in Blender

Plaatjes en spritesheets voor het kantoor (hotel) in BBQ Architect. Blender draait niet live: we renderen naar PNG en JSON in `public/beeld/blender/`.

## Bestanden

- `.blend` op de Mac van Mathijs: `/Users/mathi/Documents/HopBites-Kantoor/hopbites_kantoor.blend`
- Bouwscript (de bron van alles): `docs/kantoor/blender/kantoor_bouw.py` (kopie ook in `/Users/mathi/Documents/HopBites-Kantoor/`)
- Blender-versie: 5.3

Het `.blend`-bestand wordt helemaal door het script gemaakt. Wil je iets veranderen, pas dan liefst het script aan en bouw opnieuw; dan blijft alles in dezelfde stijl.

## Script draaien

In Blender (Scripting-tab) of via de MCP-koppeling:

```python
exec(open("/Users/mathi/Documents/HopBites-Kantoor/kantoor_bouw.py").read())
bouw_alles()                                    # bouwt alles opnieuw (wist eerst de scène)
render_kamer("penthouse", "/pad/naar/kamers")   # -> penthouse_raw.png + penthouse.json
render_pop("noor", "/pad/naar/frames")          # -> noor_<rij>_<beeld>.png (24 stuks)
```

Na het openen van het `.blend`: eerst `exec(...)` en dan `koppel_poppen()`, daarna werkt `render_pop`.
Nabewerking: `docs/kantoor/blender/post.py` (`kamer()`: 64→160 kleuren + 2× pixel-vergroting; `sheet()`: harde rand, donkere omlijning, 2×). Overzicht: `voorbeeld.py`.

## Collecties

| Collectie | Inhoud |
|---|---|
| `Basis` | kamer-schil (vloer, achterwand, linkerwand, raam, lambrisering, wandlampen), lampen, `Cam_Kamer`, `Cam_Sprite` |
| `Kamer_<slug>` | twee bureaus met laptop en stoel + de eigen inrichting van die kamer (16 stuks) |
| `Pop_<naam>` | één poppetje met een eenvoudig rig van lege objecten (heup, romp, nek, hoofd, schouder/elleboog/hand, heupgewricht/knie) |
| `Basis_SpriteLicht` | drie zonnen, alleen voor de poppetjes |

Bij het renderen zet het script alleen de juiste `Kamer_` of `Pop_` collectie aan.

## Camera (vast, nooit aanpassen)

- Orthografisch, kantel 58° (`CAM_TILT`), draai 18° (`CAM_YAW`): 3/4-zicht van iets boven.
- Kamer: gerenderd op 768×512 en 2× vergroot (pixel-look) naar 1536×1024, `ortho_scale` wordt berekend uit de kamermaat (8 × 5 × 2,7 m) en staat in `scene["ortho_kamer"]` (≈ 10,55).
- Sprite: gerenderd op 128×128, 2× vergroot naar 256×256, dezelfde draaiing, `ortho_scale = ortho_kamer × 128 / 768`. Daardoor is een poppetje in de sheet precies even groot als in de kamer.
- De voeten van een poppetje (oorsprong) vallen op pixel (128, 244) via `shift_y`.

## Licht

- Kamer: twee warme wandlampen op de achterwand, een groot warm vlaklicht van boven, warm raamlicht links. Extra lampjes per kamer waar dat past (haard, leeslamp, rookoven, fotobox).
- Poppetjes: warme zon van linksvoor, zachte vul van rechts, warm randlicht van achter.
- Kleurbeheer: `Standard`, geen blauw licht, geen neon.
- Gerenderd met Cycles (24 samples + denoise). EEVEE werkt ook (`scene_basis()` zet EEVEE standaard); kies één engine voor alle kamers.

## Kamer-opbouw

- Kamer 8 m breed (x −4…4), 5 m diep (y 0 = voorkant, 5 = achterwand), 2,7 m hoog.
- Voorkant en rechterkant open (poppenhuis), linkerwand met raam.
- Bureaus op (−2,75 / 2,75, y 3,15), stoelen op y 2,45. Midden (x −2,5…2,5, y 0,5…2,8) blijft vrij om te lopen; houten kamers krijgen daar een groen kleed.
- Tegelvloer voor: ontvangst, studio, onderhoud, makerij, kwaliteit, logistiek.

## Penthouse: Mathijs en de voorgrond

- `penthouse.json` heeft extra `baas` (voeten van Mathijs achter het grote bureau) en `voorgrond: "penthouse_voor.png"`.
- Tekenvolgorde in de app: kamer → Mathijs (rij `typen`, hij kijkt naar ons) → `penthouse_voor.png` (het grote bureau, doorzichtig) eroverheen.

## Losse voorwerpen voor gebeurtenissen

Elke kamer heeft een verborgen collectie `Interactief_<slug>` met losse objecten, klaar om later aan te zetten en te renderen:
`IA_<slug>_koffie_1/2` (mok koffie), `IA_<slug>_gouden_dossier_1/2`, `IA_<slug>_envelop_1/2`, plus `IA_penthouse_gouden_dossier_baas`, `IA_ontvangst_nieuwe_kratten`, `IA_studio_flits`.
Alle meubels en poppetjes zijn ook losse objecten met een naam.

## JSON per kamer

`{ "zit": [{x,y}], "vloer": [{x,y}], "naambord": {x,y} }`, in pixels van de 1536×1024 PNG.
- `zit`: waar de voeten van een zittend poppetje komen (voor de stoel, richting bureau). Gebruik de rij `typen` of `slapen`.
- `vloer`: 6 plekken op de vrije vloer.
- `naambord`: midden boven de achterwand.

## Spritesheet per poppetje

- 1024×1536: 4 kolommen (beelden) × 6 rijen van 256×256.
- Rijen: `typen` (zit, rug naar ons), `lopen` (naar rechts; links spiegelt de app), `staan` (met eigen spullen), `slapen`, `hand-op`, `vast`.
- Anker: voeten op (128, 244). Doorzichtige achtergrond.

## Een kamer erbij

1. Schrijf in `kantoor_bouw.py` een functie `k_<naam>()` die alleen tussen x −2 … 2 en y 3,8 … 5 bouwt (of tegen de linkerwand), zodat bureaus en vloer vrij blijven.
2. Zet `('<slug>', k_<naam>)` in de lijst `KAMERS`. Tegelvloer? Zet de slug in `TEGELVLOER`.
3. `bouw_alles()` en `render_kamer('<slug>', ...)`. Camera en licht niet aanraken.
4. Bekijk de render en de JSON, zet ze in `public/beeld/blender/kamers/`.

Een poppetje erbij: zet een regel in `POPPEN` (huid, haar, kapsel, outfit, item) en draai `render_pop` + `post.py`.
