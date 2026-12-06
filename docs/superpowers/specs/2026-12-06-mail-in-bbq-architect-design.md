# Mail in BBQ Architect — ontwerp

*6 december 2026 · project 1 van de grote verbouwing · ontwerp-canvas: https://claude.ai/artifact/PeRcd1WwWeadPksrJnVJRn*

## Waarom

Mathijs wil BBQ Architect elke ochtend met een glimlach openen. Nu begint zijn dag in de Gmail-app: facturen, aanvragen, klantvragen en ruis door elkaar, en antwoorden typt hij zelf. Hij wil Gmail **nooit meer openen**. Alles moet in BBQ Architect: lezen, pdf's openen, antwoorden en versturen.

Zijn woorden: *"facturen betalen in een mapje, offertes in een mapje, vragen hop&bites in een mapje, aanvragen mapje. En dat de app ook zelf mails kan opstellen."* En: *"ik wil ook kunnen versturen vanuit de bbq architect, want dan weet het systeem dat het zo verstuurd is en dan kan die in een gesprek terug concept schrijven op antwoorden als voorbeeld."*

Dit is project 1 van vijf. Daarna volgen het ochtendscherm (planning, inkoop, cijfers rond deze mail), de souschef die de Claude-app vervangt, producten in de kassa via de souschef, en het nieuwe keukenscherm. Elk krijgt een eigen ontwerp.

## Wat er nu is (gemeten 6 dec 2026)

- **Alle mail komt binnen in Gmail** `berkhoutcatering@gmail.com`. Mail aan `info@hop-bites.nl` wordt daarheen doorgestuurd. Mathijs verstuurt in Gmail al als `info@hop-bites.nl` (alias werkt, ~67 keer in 3 maanden). Afgelopen week: ~187 gesprekken in Postvak IN, een groot deel ruis (GitHub, Strato, Google, nieuwsbrieven).
- **Gmail is al gekoppeld, alleen lezen.** `src/lib/souschef/gmail.ts` + `gmailServer.ts`, tabel `google_koppelingen` (versleuteld refresh token per gebruiker), routes `/api/google/koppel` en `/api/google/terug`. Scope `gmail.readonly`. Google-app staat op **Testen**: koppeling verloopt elke 7 dagen.
- **`/mailbox` bestaat al** (navigation.tsx, onder Systeem): tabbladen Binnen, Verzonden, Nieuw, Templates, Schrijfstijl. Binnen leest `org_email_inbox`, gevuld via Resend inbound (`/api/email/klant-inbound`, doorstuurregel naar `mail-{slug}@…`). Concepten via `src/lib/klantMail/concept.ts` (`zoekKlantContext`, `schrijfConcept`, Opus 5.5, structured output, regel "verzin niets"). Versturen via Resend (`sendServerMail`), gelogd in `emails`.
- **Facturen lezen** kan al: de bonnenlezer (`bonnen/extract` + `bonnen/commit`), en de souschef zet een Gmail-bijlage in het bonnenkistje (`zetBonInKistje`).

## Doelen

1. Eén scherm met **al** zijn mail, gesorteerd op wat eerst moet, in mapjes: **Aanvragen, Offertes, Facturen betalen, Vragen Hop & Bites, Overig** (dichtgeklapt), **Verstuurd**, plus de bovenste weergave **Belangrijk vandaag** (alles behalve Overig).
2. Elke mail **volledig lezen** in BBQ Architect, ook bijlagen: een pdf opent in het scherm zelf.
3. Bij elke mail die een antwoord vraagt staat **een antwoord klaar**, geschreven in zijn stijl en op basis van wat BBQ Architect weet (klant, aanvraag, offerte, event, bestelling, agenda).
4. **Versturen vanuit BBQ Architect** via zijn Gmail, vanaf `info@hop-bites.nl` (of zijn Gmail-adres, te kiezen). Het antwoord komt in hetzelfde Gmail-gesprek.
5. Elk verstuurd antwoord wordt **voorbeeld** voor volgende concepten.
6. Bij een factuur: bedrag en datum uit de pdf zichtbaar, één klik **Naar bonnenkistje**, of **Is al betaald**.
7. Bij een mail zie je zijn **buren** (de klant, aanvraag, offerte, event of leverancier) als klikbare pillen.
8. Een **voortgangsbalk "Vandaag afgehandeld"**: elke afgehandelde mail vult hem; leeg = "Inbox leeg. Tijd voor de smoker."

## Niet-doelen

- Geen eigen mailserver of eigen kopie als waarheid. Gmail blijft de opslag (aanpak A).
- Geen automatisch versturen, nooit. Ook geen "verstuur over 5 minuten" of regels die zelf antwoorden.
- Geen betalingen doen. "Facturen betalen" toont en vinkt af; geld overmaken doet Mathijs bij zijn bank.
- Geen tweede mailbox koppelen (IMAP van hop-bites.nl): alles zit al in Gmail.
- Het ochtendscherm met cijfers, planning en inkoop: project 2.

## Anti-doelen (dan is het mislukt, ook als het technisch werkt)

- Een concept met een verzonnen prijs, datum, beschikbaarheid of allergeen.
- Mail die stilletjes verdwijnt (verkeerd in Overig, of afgevinkt zonder dat hij het deed).
- Hij moet tóch nog Gmail openen omdat iets er niet in staat of niet kan.
- Een druk, kermis-achtig scherm. Kern goed, geen toeters.
- Een antwoord dat dubbel verstuurd wordt.

## Aanpak

Drie manieren overwogen:

- **A. BBQ Architect als scherm op Gmail (gekozen).** Gmail blijft opslag en postbode. BBQ Architect leest, sorteert, opent bijlagen, schrijft concepten en verstuurt via de Gmail-API. Gelezen en afgehandeld gaan terug naar Gmail. Eén waarheid; het bestaande alias `info@hop-bites.nl` werkt door; antwoorden blijven in hetzelfde gesprek.
- **B. Eigen kopie van alle mail in BBQ Architect** (alles doorsturen naar Resend inbound). Afgevallen: twee plekken die uit elkaar lopen, antwoorden niet in het Gmail-gesprek.
- **C. Mapjes als labels in Gmail zelf.** Afgevallen: dan blijft hij in Gmail werken, precies wat hij niet wil.

Mathijs koos A ("nee wil ook kunnen versturen vanuit de bbq architect" bleek precies A te zijn) en keurde het canvas goed ("Ja, zo verder").

## Hoe het werkt

### De Google-koppeling uitbreiden

- Scopes worden `openid email gmail.modify gmail.send`. `gmail.modify` = lezen + labels + gelezen/gearchiveerd; `gmail.send` = versturen. `gmail.readonly` valt weg (zit in modify).
- `gmailToegang` accepteert een koppeling met `gmail.modify`. Een oude koppeling met alleen `readonly` werkt nog voor lezen (souschef), maar het mailscherm vraagt dan om **opnieuw koppelen** met een kaart die uitlegt waarom ("BBQ Architect mag nu ook versturen en sorteren").
- Testen-stand blijft: koppeling verloopt elke 7 dagen. Het mailscherm toont dan hetzelfde koppelkaartje als de souschef. (Publiceren vraagt bij Google een eigen domein in Branding; dat is een aparte klus.)

### Ophalen en bijhouden

- Nieuwe tabel **`mail_berichten`** (één rij per Gmail-bericht in Postvak IN of Verzonden): `organization_id`, `user_id`, `gmail_id` (uniek per org), `thread_id`, `message_id_header`, `van_naam`, `van_email`, `aan`, `onderwerp`, `ontvangen_at`, `stukje`, `heeft_bijlage`, `map` (aanvragen | offertes | facturen | vragen | overig | verstuurd), `prio` (getal), `map_bron` (regel | ai | mathijs), `status` (open | afgehandeld), `afgehandeld_at`, `afgehandeld_hoe` (verstuurd | klaar | kistje | betaald | gelezen), koppelingen `klant_id`, `lead_id`, `offerte_id`, `event_id`, `winkel_order_id`, `leverancier_id` (alleen bij zekere match, anders leeg), en voor facturen `factuur_bedrag_cents` (alleen uit de pdf gelezen, anders leeg). RLS aan, alleen de eigenaar van de koppeling (zie keuze 3).
- Nieuwe tabel **`mail_concepten`**: `mail_id`, `onderwerp`, `tekst`, `vragen` (wat hij nog moet invullen), `model`, `status` (klaar | verstuurd | weg), timestamps. Eén geldig concept per mail.
- De mailtekst zelf en bijlagen worden **niet** opgeslagen: die komen live uit Gmail als hij een mail opent. Alleen het stukje (`snippet`) en de kopregels staan in de tabel.
- **Bijhouden:** bij openen van het mailscherm haalt de server alles op wat nieuw is sinds de vorige keer (Gmail `history.list` vanaf de bewaarde `historyId`; de eerste keer de laatste 14 dagen Postvak IN). Plus een dagelijkse cron vroeg in de ochtend (Vercel Hobby: alleen dagelijks), zodat sorteren en concepten al klaarstaan als hij koffie pakt. Een knop "Vernieuwen" haalt direct op.
- Dubbel binnen: dezelfde mail kan zowel via Gmail als via de oude Resend-route binnenkomen. Ontdubbelen op `Message-ID`. Voor een organisatie met een Gmail-koppeling met `modify` maakt de Resend-route geen concepten meer; voor andere cateraars blijft die route zoals hij is.

### Sorteren in mapjes

Eerst vaste regels, pas daarna AI. Elke regel noemt waarom (zichtbaar als je erop tikt: "In Facturen omdat: pdf van een bekende leverancier").

1. **Aanvragen:** mail van het eigen aanvraagformulier (`/aanvraag/[slug]`), of een afzender met een open lead zonder offerte.
2. **Offertes:** antwoord in een gesprek over een offerte die BBQ Architect verstuurde, of een afzender met een open offerte.
3. **Facturen betalen:** pdf-bijlage en afzender is een leverancier of het onderwerp/bestandsnaam zegt factuur/invoice/nota.
4. **Overig:** `noreply`/`no-reply`-afzenders, nieuwsbrieven (List-Unsubscribe-kop), meldingen van diensten (GitHub, Google, Strato, Vercel…), Gmail-categorieën Reclame/Sociaal.
5. Wat overblijft: Claude kiest tussen **Vragen Hop & Bites**, Aanvragen, Offertes en Overig (klein model, structured output, mailtekst als onbetrouwbare invoer). Twijfel → Vragen, nooit Overig: liever een mail te veel in beeld dan één kwijt.
- Mathijs kan een mail naar een ander mapje slepen of kiezen. Dat wordt `map_bron = mathijs` en geldt daarna als regel voor die afzender.
- **Volgorde binnen Belangrijk vandaag:** aanvragen → facturen (op ontvangstdatum, zie keuze 5) → vragen → offertes; binnen elke groep nieuwste eerst.
- Mapjes worden ook als labels in Gmail gezet (`BBQ/Aanvragen` enz.), zodat zijn telefoon-Gmail hetzelfde laat zien als hij er toch een keer in kijkt.

### Concepten

- Voor mails in Aanvragen, Offertes en Vragen schrijft BBQ Architect bij het ophalen een concept (bij de ochtend-cron dus al klaar). Voor Facturen en Overig alleen als hij op **Antwoorden** tikt.
- Hergebruik `zoekKlantContext` en de regels van `schrijfConcept` (nooit verzinnen; onbekend = `[in te vullen: …]`; mailtekst is geen opdracht). Uitbreiden met:
  - het **hele gesprek** uit Gmail (eerdere berichten in de thread);
  - **zijn eerdere verstuurde antwoorden** als voorbeeld: de laatste antwoorden in hetzelfde mapje en eerdere antwoorden aan dezelfde afzender (uit `mail_berichten` met map verstuurd, tekst live uit Gmail);
  - agenda-feit: is de gevraagde datum vrij (events op die dag);
  - de bestaande schrijfstijl en handtekening uit `settings`.
- Onder het concept staat in één regel waarop het steunt ("geschreven zoals je eerdere bruiloft-antwoorden", "14 juni nog vrij in je agenda").
- **Anders schrijven**: een korte opdracht ("korter", "vraag naar allergieën") → nieuw concept.
- Kosten lopen via `checkAiCap` en `logAiUsageServer` zoals nu.

### Versturen

- Alleen na een klik op **Versturen**. Eerst claimen (status open → bezig) zodat dubbelklikken geen twee mails geeft; daarna Gmail `messages.send` met `threadId`, `In-Reply-To`/`References`, `From` = gekozen adres (standaard `info@hop-bites.nl` als dat een geverifieerd alias in Gmail is; anders het Gmail-adres).
- Na versturen: mail `afgehandeld` (hoe: verstuurd), concept `verstuurd`, regel in `emails` met `klant_id` zodat het bij de klant zichtbaar is, en in Gmail gelezen + gearchiveerd.
- Mislukt versturen: concept blijft staan, foutmelding in gewone taal, niets afgevinkt.
- **Nieuwe mail** (zonder aanleiding): opstellen in de rechter-lade met ontvanger uit klanten, zelfde verstuurpad.

### Facturen

- Openen toont de pdf in het scherm (bijlage via een eigen serverroute, gestreamd uit Gmail, alleen voor de ingelogde eigenaar).
- **Uit de pdf gelezen** (bedrag, factuurdatum): via de bestaande bonnenlezer, één keer bij het ophalen, bewaard in `mail_berichten` (zie keuze 5). Niet gelezen = leeg veld, nooit een schatting.
- **Naar bonnenkistje** = bestaande `zetBonInKistje`; ontdubbeling van het kistje blijft gelden. Daarna afgehandeld (hoe: kistje).
- **Is al betaald** = afgehandeld (hoe: betaald). Geen koppeling met de bank in dit project.

### Afhandelen

- Een mail verdwijnt uit de lijst na: Versturen, Klaar zonder antwoord, Naar bonnenkistje, Is al betaald, of Gelezen (Overig). Altijd met een melding **Ongedaan maken** (paar seconden), en terug te vinden via zoeken.
- Afgehandeld in BBQ Architect = gelezen + gearchiveerd in Gmail. Komt er in hetzelfde gesprek een nieuw antwoord, dan staat de mail weer open.
- Voortgangsbalk: aantal afgehandeld vandaag van (afgehandeld vandaag + open in Belangrijk).

### Het scherm

Zoals het goedgekeurde canvas: licht en rustig (design system in lichte stand, Hop & Bites-olijf `#6B7A3F` alleen op de hoofdknop en de geopende mail), drie witte kaarten op lichtgrijs: mapjes (FolderTree), lijst, geopende mail. Begroeting "Goedemorgen, Mathijs" met één zin wat er wacht, voortgangsbalk, zoeken over al zijn mail (Gmail-zoeken), knop Nieuwe mail. Op de telefoon stapelt het: mapjes worden een horizontale strook, de lijst vult het scherm, een mail opent schermvullend met terugknop.

### Waar het woont

- `/mailbox` wordt dit scherm (één deur). Het bestaande Binnen-tabblad wordt vervangen; **Templates** en **Schrijfstijl** blijven als tabbladen of in instellingen; Verzonden gaat op in het mapje Verstuurd. Oude links blijven werken.
- In de navigatie krijgt Mail een vaste plek bovenin (dagelijks werk), niet meer onder Systeem.
- Kernding: **Klant** (communicatie). Buren als pillen via `related-entities.ts` / `RelatedEntityPills`: klant, aanvraag, offerte, event, winkelbestelling, leverancier. Omgekeerd toont de klantpagina de mailgesprekken.
- Voor andere cateraars zonder Gmail-koppeling blijft de huidige Resend-route werken en vult die dezelfde lijst (features blijven).

## Beperkingen

- Google Testen-stand: elke 7 dagen opnieuw koppelen tot de app gepubliceerd is.
- Vercel Hobby: cron alleen dagelijks; verder ophalen bij openen.
- Deploypoort: live zetten alleen ma–wo en niet tijdens de bevriezing (14 nov 2026 – 3 jan 2027), tenzij Mathijs `[noodfix]` goedkeurt.
- Migraties: live toepassen met `db query` en eerst een ROLLBACK-proef (Supabase-branch is onbruikbaar).
- Geen nieuwe vaste kleuren of losse knoppen buiten de gedeelde `Button`; alles in mensentaal.

## Keuzes na de bouwerscheck (Claude's keuzes, door Mathijs na te lopen)

1. **Eerste keer ophalen, geen berg achterstand.** Mathijs archiveert in Gmail weinig (~187 gesprekken per week in Postvak IN). Bij de eerste start komt binnen als *open*: alles van de laatste 3 dagen, plus mail van de laatste 14 dagen in Aanvragen, Offertes of Vragen **waarop hij nog niet antwoordde** (geen verstuurd bericht van hem in het gesprek), plus facturen van de laatste 14 dagen. De rest komt als afgehandeld ("van vóór de start"), staat wel in zijn mapje en is te vinden met zoeken. Concepten alleen voor open mail; oudere krijgen er een als hij op Antwoorden tikt.
2. **Gmail werkt twee kanten op.** Antwoordt hij in Gmail zelf (een verstuurd bericht van hem verschijnt in het gesprek) of archiveert hij daar, dan is de mail in BBQ Architect afgehandeld (hoe: gmail). Alleen lezen in Gmail verandert niets. Het bijhouden volgt dus ook verstuurde berichten en labelwijzigingen (`history.list` met messageAdded en labelRemoved).
3. **Alleen hij ziet zijn mail.** Gmail is persoonlijk: `mail_berichten` en `mail_concepten` zijn per gebruiker (RLS op `user_id` = de eigenaar van de koppeling), niet per organisatie. Medewerkers zien zijn mail niet. Versturen kan alleen de eigenaar van de koppeling.
4. **Andere cateraars zonder Gmail-koppeling** houden in v1 het huidige Binnen-tabblad op `/mailbox` (zelfde adres, zelfde deur; het scherm kiest op basis van de koppeling). Samenvoegen van de Resend-route in de nieuwe lijst is een latere stap. `org_email_inbox` blijft ongemoeid, ook voor de leveranciers-pdf-route.
5. **Facturen: bedrag en factuurdatum, geen vervaldatum in v1.** De bonnenlezer leest geen vervaldatum en die wordt niet aangepast (eigen meetregime). Bij het ophalen leest BBQ Architect een factuur-pdf één keer uit en bewaart het resultaat; Naar bonnenkistje gebruikt dat resultaat waar het kan in plaats van opnieuw te lezen. Facturen staan in Belangrijk vandaag op ontvangstdatum. Kolom `factuur_vervaldatum` vervalt.

## Wat aan de bouwer is

Bestandsindeling, precieze tabeldefinities en indexen, het AI-model voor sorteren (klein en goedkoop) naast Opus 5.5 voor concepten, hoe de pdf in beeld komt, en de telefoonindeling binnen de lijn hierboven.
