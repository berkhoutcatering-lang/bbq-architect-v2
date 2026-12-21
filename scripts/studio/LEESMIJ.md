# Studio-proef 21 december (chat "Fotograaf / basisblik")

- basis.py — Blender: basisblik per maat/afwerking (33, sleek, 44, 50 × papier/bedrukt). Modi `opzet` (voor Gemini) en `uv` (exr: u, v, masker).
- fles.py — Blender: basisfles met vorm uit een profiel (gemeten op een echte foto). Modi `opzet`, `licht`, `uv`.
- uitrol.py — rolt het etiket van een packshot plat (cilinder terugrekenen), meet ook de verhouding (blik-soort).
- rond.py — zet een schoongemaakte voorkant terug in een volle omtrek.
- plak.py — plakt een plat etiket op een basisblik (ECC-uitlijning op de opzet, band volgen, licht/glans uit de basis, korrel, papierrand).
- plakfles.py — idem voor flessen; etiket met alfa.
- samen.py — render op de lege set zetten.

Basisfoto's (Gemini, eenmalig) staan in Supabase `brand-assets/studio/etiket/basis-*.png` en `basisfles-*.png`.
Bevindingen: blikken = goed. Flessen = nog niet echt genoeg (glas te oranje, etiket vlak); echte foto (eigen of van de brouwer) wint daar.

## Etiketten en flessen (21 dec, eind van de middag)
- public/studio/etiketten/ — alle 13 platte etiketten van C-6829 + etiketten.json (slug, naam, basis-id). Summit is de 33cL-versie (1 PINT weggepoetst, aluminium onderrand eraf).
- public/studio/flessen/ — de 3 goedgekeurde flesjes (oude Fotograaf + glaskleurder.py). Mathijs koos deze boven de Uitsnijder.
- uitsnijder.py is getest en AFGEKEURD door Mathijs (oogde niet goed). Niet als vaste weg gebruiken.
