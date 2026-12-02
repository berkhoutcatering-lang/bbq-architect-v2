# Souschef: notities en herinneringen — ontwerp

**Datum:** 2 december 2026 · **Status:** goedgekeurd door Mathijs (2 dec), inclusief chatbalk en lichte tint per stap
**Bouwt voort op:** [souschef-ontwerp.md](souschef-ontwerp.md) (de souschef-pagina, live)

## Waarom

Mathijs wil snel iets kwijt kunnen ("vanavond nog groothandel bestellen") en er op het juiste moment aan herinnerd worden, ook als de souschef dicht is: "Dit stond vandaag op de planning. Gedaan? Ja of nee." De souschef-pagina kan zelf geen bericht sturen (claude.ai laat dat niet toe). Daarom: de souschef legt de notitie neer in BBQ Architect, BBQ Architect let op de klok, Telegram is de bel.

Dit is het eerste van vier onderdelen. Daarna, elk als eigen project: chat met acties (bestelling aanpassen), nieuw product zetten, voorraad tellen.

## Doelen

1. In de souschef een notitie maken in een paar seconden: typen of inspreken, kiezen wanneer hij je moet herinneren.
2. Op dat moment een Telegram-bericht van "Souschef" met de knoppen **Gedaan**, **Morgen**, **Open souschef**.
3. Afvinken kan zowel in Telegram als in de souschef; beide tonen hetzelfde.
4. Op het beginscherm van de souschef: wat er vandaag nog open staat.

## Niet-doelen (nu)

- Chatten met Claude via Telegram. Telegram is alleen de bel.
- Claude bij herinneringen: het klokje vraagt alleen een lijst op en verstuurt. Geen AI, geen kosten per bericht.
- Herhalende taken ("elke maandag"). Kan later.
- Google Agenda (zie "Calls die ik maakte").

## Anti-doelen (dan is het mislukt, ook als het werkt)

- Een herinnering komt twee keer, of helemaal niet, zonder dat Mathijs het merkt.
- Iemand anders dan Mathijs kan via de bot notities zien of afvinken.
- Notities worden een los eiland naast BBQ Architect.

## Hoe het werkt

```
Souschef (claude.ai)            BBQ Architect                         Telegram
  "vanavond groothandel"  ──▶  notitie, herinner 19:45
                               database-klokje, elke 5 min:
                               "staat er iets klaar?"  ──▶ /api/telegram/herinneringen ──▶ bericht + knoppen
                                                                                         ◀── "Gedaan" getikt
                               notitie afgevinkt  ◀── /api/telegram/webhook
  ziet: afgevinkt  ◀──
```

1. **Opslaan.** Tabel `notities` in Supabase, per organisatie, met RLS zoals de rest: tekst (1–500 tekens), herinner-moment (mag leeg), status (`open`/`gedaan`), `gedaan_at`, `herinnerd_at`, bron (`souschef`/`telegram`/`app`), en een gebeurtenis-id tegen dubbel opslaan bij twee keer tikken.
2. **Eén deur.** Alle schrijfacties via databasefuncties, net als bij de kassa: `notitie_maken`, `notitie_afvinken`, `notitie_verzetten`. De souschef, de Telegram-knoppen en later BBQ Architect zelf gebruiken dezelfde functies.
3. **Het klokje.** Vercel staat op dit abonnement maar één klokje per dag toe, dus het klokje draait in de database (`pg_cron`, elke 5 minuten). Het roept een nieuwe route in BBQ Architect aan (`/api/telegram/herinneringen`, beveiligd met `CRON_SECRET` uit de kluis van Supabase). Die route pakt de notities waarvan het moment voorbij is, zet ze eerst op "wordt verstuurd" en stuurt dan pas, zodat twee rondes elkaar niet dubbel laten sturen. Mislukt het versturen, dan probeert de volgende ronde het opnieuw.
4. **De bel.** Bericht: "Souschef: dit stond op de planning: groothandel bestellen. Gedaan?" met drie knoppen. **Gedaan** vinkt af. **Morgen** zet hem 24 uur later opnieuw. **Open souschef** is een gewone link naar de souschef-pagina.
5. **Knoppen terug.** Telegram meldt een tik aan `/api/telegram/webhook`. Die route controleert het geheime Telegram-kenmerk en of het gesprek bij een gekoppelde organisatie hoort, en roept dan dezelfde databasefunctie aan. Het bericht verandert in "Afgevinkt" of "Morgen weer".
6. **Koppelen, één keer.** In de souschef: "Telegram koppelen". De souschef maakt een code (10 minuten geldig) en toont een link `t.me/<bot>?start=<code>`. Mathijs tikt erop, Telegram opent, hij tikt Start. De webhook koppelt dat gesprek aan de organisatie. Zonder koppeling reageert de bot op niets behalve een geldige code.

## Wat Mathijs ziet in de souschef

Beginscherm, onder "Vandaag ophalen":

```
VANDAAG NOG
○ Groothandel bestellen              19:45   [Gedaan]
○ Bakker bellen over stokbrood        —      [Gedaan]
+ Notitie
```

Notitie maken (nieuw scherm, zelfde stijl als "Klopt dit?"):

```
NOTITIE
[ vanavond nog groothandel bestellen          ] (microfoon)
Herinner me:  [Vanavond 19:45]  [Morgenochtend 8:00]  [Kies tijd]  [Niet]
[Opslaan]                                            ← één gouden knop
```

Notitie-overzicht: open bovenaan, met Gedaan en Morgen; afgevinkt van de laatste 7 dagen eronder, doorgestreept in olijf. Inspreken via de dicteerfunctie van claude.ai (`dictation`), waar die er is; anders gewoon typen.

## Chatbalk (besluit Mathijs, 2 dec)

Onderaan elk scherm van de souschef (niet op het keukenscherm): een balk "Zeg of typ iets aan de souschef…" met microfoon (`dictation`) en verstuurknop. In deze eerste bouw kan hij twee dingen:

1. **Notitie maken.** "Vanavond nog groothandel bestellen" → de souschef toont "Klopt dit?" met de tekst en het herinner-moment (aanpasbaar), en pas na **Ja** roept hij `notitie_maken` aan.
2. **Vragen beantwoorden, alleen lezen.** "Wat moet ik zaterdag snijden?", "Wie haalt er morgen op?", "Wat staat er nog open?" → antwoord uit dezelfde gegevens als de lijsten (bestellingen, werklijst, notities). Hij verandert niets.

Claude in de balk is `sample` met een vaste set gereedschappen die de pagina zelf uitvoert: `lees_bestellingen(van, tot)`, `lees_werklijst(dag)`, `lees_notities()`, en `stel_notitie_voor(tekst, moment)` (dat toont alleen het "Klopt dit?"-kaartje; opslaan doet de pagina na Ja). Claude schrijft nooit zelf SQL. Vraagt Mathijs iets wat nog niet kan ("zet Miranda op alleen vlees"), dan zegt de souschef dat dat in een volgende versie komt. Latere acties (bestelling aanpassen, product, voorraad) komen als extra gereedschappen in dezelfde balk.

Het gesprek is alleen voor nu: na herladen begint het leeg. Het antwoord kan voorgelezen worden (`tts`).

## Lichte tint per stap (besluit Mathijs, 2 dec)

Alleen de vier stappen van de werklijst (ook op het keukenscherm) krijgen een lichte tint uit de huiskleuren plus een 2px-rand bovenaan: 1 Klaarzetten crème (`rgba(245,241,231,.06)`), 2 Snijden goud (`rgba(211,174,98,.10)`), 3 Opmaken olijf (`rgba(147,165,100,.12)`), 4 Verpakken antiek goud (`rgba(164,123,44,.12)`). Het label van de stap krijgt de kleur van zijn rand. Het beginscherm blijft zoals het is, zodat de ene gouden knop opvalt.

## Wat Mathijs zelf doet (één keer, ± 5 minuten)

1. Telegram installeren.
2. In Telegram bij @BotFather een bot maken met de naam "Souschef". Ik loop er stap voor stap mee door. Een account of bot aanmaken mag ik niet voor hem doen.
3. De sleutel die BotFather geeft zelf in Vercel zetten (`TELEGRAM_BOT_TOKEN`), of ik zet hem na zijn akkoord.
4. In de souschef op "Telegram koppelen" tikken.

## Wat er al moet kloppen

- `CRON_SECRET` staat volgens het één-geheel-plan (punt 0a) mogelijk nog niet. Dit ontwerp heeft hem nodig. Eerst nakijken.
- `pg_cron` en `pg_net` zijn beschikbaar in Supabase maar staan uit. Aanzetten is een migratie.

## Calls die ik maakte (graag nakijken)

- **Telegram, niet WhatsApp** — WhatsApp kost geld per bericht en vraagt zakelijke verificatie.
- **Klokje in de database, niet in Vercel** — Vercel Hobby geeft één ronde per dag.
- **Elke 5 minuten** — een herinnering van 19:45 komt dus uiterlijk 19:50.
- **"Vanavond" = 19:45**, "morgenochtend" = 8:00, Nederlandse tijd.
- **Geen Google Agenda in deze versie** — twee geheugens (agenda én BBQ Architect) lopen uit elkaar. BBQ Architect is het geheugen. Later kunnen notities met een tijd in de agenda gespiegeld worden via de bestaande agenda-koppeling.
- **Kernding:** notities horen bij **Vandaag** ("events, taken en wat aandacht vraagt"). Ze krijgen een plek op de startpagina van BBQ Architect, in de bestaande takenlijst van Vandaag (`TakenLijst`, nieuwe bron "Notitie", zoals de wegzet-taken van de winkel) in plaats van een eigen blok: zo blijft het één lijst. Koppelen aan een klant, bestelling of product kan later; nu is een notitie los.

## Uitgewerkt na de bouwerscheck

- **Testen zonder testdatabase.** Er is één live database. Daarom: een aan/uit-schakelaar `telegram_bel_aan` (standaard uit), eerst een proefronde die alleen logt wat hij zou sturen, en het klokje wordt als allerlaatste ingepland, pas als de route live staat op het productieadres (in Vercel nakijken welk adres dat is).
- **Eigen geheim voor het klokje.** Niet `CRON_SECRET` (die zet ook de Kerst-mails in gang, punt 0a), maar een nieuw `HERINNERING_SECRET`. Ik maak de waarde, zet hem in de kluis van Supabase en, na akkoord van Mathijs, in Vercel.
- **Alleen Mathijs.** Per organisatie precies één gekoppeld Telegram-gesprek; een nieuwe koppeling vervangt de oude. Alleen privégesprekken: groepen worden genegeerd. Een koppelcode maakt alleen de souschef, eenmalig, 10 minuten geldig, en wordt alleen als hash bewaard. Tabellen: `telegram_koppeling` (organisatie, chat-id, gekoppeld op) en `telegram_koppelcodes`.
- **Wie ziet notities (besluit Mathijs, 2 dec): het hele team.** Notities zijn van de organisatie, zonder eigenaar-kolom; iedereen die Vandaag ziet, ziet het blok Notities en mag afvinken. De Telegram-bel gaat alleen naar het ene gekoppelde gesprek (Mathijs).
- **"Vandaag nog"** = alles wat open staat met een moment vandaag of eerder, plus open notities zonder moment.
- **"Morgen"** = zelfde kloktijd als het oorspronkelijke moment, een dag later dan vandaag. Zonder moment: morgen 8:00. Daarna mag hij opnieuw bellen. Geen limiet.
- **Als versturen mislukt.** Een notitie wordt 10 minuten "geclaimd"; mislukt het, dan probeert de volgende ronde het opnieuw, maximaal 5 keer. Daarna staat in de souschef bij die notitie in rood: "Telegram-bel werkt niet: …" (bijvoorbeeld bot geblokkeerd of sleutel ongeldig). Een gemiste bel blijft dus nooit onopgemerkt.
- **Webhook aanmelden** doe ik, nadat Mathijs de bot-sleutel heeft gegeven, met een eigen geheim kenmerk `TELEGRAM_WEBHOOK_SECRET`.
- **Rechten.** De `notitie_*`-functies zijn niet aanroepbaar zonder inlog (zoals de andere functies). Ingelogd alleen met de organisatiecontrole; de souschef komt binnen via de Supabase-koppeling.

## Aanpakken die ik overwoog

| Aanpak | Voor | Tegen | Keuze |
|---|---|---|---|
| **Telegram-bel vanuit BBQ Architect** | Werkt als alles dicht is; gratis; knoppen in het bericht | Telegram nodig; één keer bot maken | **Gekozen** (Mathijs, 2 dec) |
| Google Agenda als bel | Niets extra installeren | Melding komt van de agenda, niet van de souschef | Afgewezen door Mathijs |
| Alleen in de souschef | Niets extra | Geen bel als de app dicht is | Te weinig |
| Eigen telefoon-app | Volledige controle | Veel werk, app-winkels | Niet nodig: Telegram is de app |

## Aan de bouwer

- Code in BBQ Architect (`bbq-architect-v2`) op een eigen branch: migratie (tabel, functies, RLS, cron), twee routes, blok op Vandaag. Volgt de BBQ Architect-regels (Zod-invoer, `createServiceSupabase` alleen in de routes, bestaande `Button`).
- De souschef-pagina krijgt: notitie-scherm, "Vandaag nog" op het beginscherm, Telegram koppelen. Capability `dictation` erbij.
- Tests: klokje stuurt niet dubbel; knop van een onbekend gesprek doet niets; "Morgen" zet +24 uur; notitie zonder herinner-moment wordt nooit gestuurd; tijdzone rond middernacht en zomertijd.
