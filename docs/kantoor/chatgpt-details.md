# Details laten toevoegen door ChatGPT (beeld bewerken)

Werkwijze: upload één kamer-PNG uit `public/beeld/blender/kamers/` (1536×1024) in ChatGPT en plak de prompt hieronder. Eén kamer per keer. Eerst één proberen en kijken of het goed gaat.

**Let op, de app hangt hiervan af:**
- Vloer, bureaus en stoelen moeten **exact** op dezelfde plek blijven, anders kloppen de punten in `<kamer>.json` niet meer (zit, vloer, naambord).
- Leg het resultaat over het origineel (50% doorzichtig) en controleer de bureaus, stoelen en de vloerrand. Verschoven? Niet gebruiken.
- Geen tekst, letters, cijfers of logo's. ChatGPT zet die er graag in: controleer het.
- Sla op als PNG van precies 1536×1024 met dezelfde naam.

## Prompt (kopiëren)

```
Bewerk deze afbeelding. Het is een kamer uit een isometrisch pixelart-kantoor (open voorkant, zoals een poppenhuis), voor een game-achtige app.

HOUD PRECIES GELIJK (niet verplaatsen, niet vergroten, niet verkleinen, niet bijsnijden):
- de camerahoek, het beeldformaat 1536x1024 en de zwarte achtergrond (#141311) rondom de kamer
- de vorm van de kamer: vloer, achterwand, linkerwand, randen en balken
- de twee bureaus met laptop en stoel (links en rechts) en hun plek
- de grote meubels in de kamer en hun plek
- de vrije vloer in het midden: daar komen later poppetjes, dus daar geen nieuwe spullen neerzetten

VOEG ALLEEN DETAIL TOE:
- houtnerf en planken in de vloer en lambrisering, glans op het hout
- leer met naden en knopen, stof met structuur
- kleine aankleding op bureaus, planken en tegen de muren: boeken, mappen, dossiers, potjes, planten, kaarsen, flesjes, gereedschap dat bij de kamer past
- warme lampen met een zachte gloed, geen fel licht
- miniatuurwereld-gevoel: kleine, liefdevolle details

STIJL:
- pixelart, warm en ambachtelijk: slagerij / BBQ / speciaalbierzaak
- kleuren: donker hout, groene muren (#52632c, #93a564), goud (#d3ae62, #a47b2c), crème (#f5f1e7)
- warm lamplicht, geen neon, geen blauw licht

VERBODEN:
- geen tekst, letters, cijfers, logo's of merknamen, ook niet op flessen, blikken, boeken, borden of schermen
- geen mensen of dieren (behalve vissen in een aquarium)
- niets buiten de kamer toevoegen

Kamer: <NAAM> — <WAT ER STAAT, zie lijst>
```

## Wat er per kamer staat (voor de laatste regel)

1. penthouse – groot bureau, leren stoel, jukebox, haard, schilderij met een smoker, boekenkast met flessen en trofee
2. secretariaat – postvakken, stapels enveloppen, printer, prikbord
3. factuur-prijs – rekenmachine, open kasboek, archiefkast, kluis
4. ontvangst – bierkratten, dozen op een pallet, roldeur, handscanner
5. bierkenner – lange bar met flessen, blikken en proefglazen, boekenplank, kamado-BBQ
6. studio – fotobox met één blik, twee softboxen, camera op statief
7. etalage – winkelschap met blikken en potten, leeg krijtbord, oude kassa
8. bibliotheek – hoge boekenkasten, leesfauteuil, staande lamp, aquarium
9. onderhoud (kelder) – serverkast met lampjes, koperen leidingen, grote meter, gereedschapskist
10. toonbank – toonbank met kassa en pinautomaat, weegschaal, stickerprinter
11. inkoop – bureau met bestellijsten, dozen met stalen, kalender (zonder cijfers)
12. makerij – rookoven, RVS-werkbank, vacuümmachine, koelcel
13. kwaliteit – etikettenprinter, thermometer, klembord met checklist, schoon RVS
14. catering – grote tafel met menukaarten (leeg), chafing dishes, planbord
15. logistiek – laaddock, rolkarren, Cambro-boxen, aanhanger
16. vergaderzaal – lange tafel met stoelen

## Penthouse: extra
Bij de penthouse hoort ook `penthouse_voor.png` (alleen het grote bureau, doorzichtig). Bewerk je het bureau in de kamer, dan past die laag er niet meer precies over. Laat het grote bureau dus ongemoeid, of zet in de prompt: "het grote bureau in het midden niet veranderen".
