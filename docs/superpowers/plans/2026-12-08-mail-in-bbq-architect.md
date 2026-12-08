# Mail in BBQ Architect — bouwplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Doel:** `/mailbox` wordt het scherm waarin Mathijs al zijn Gmail leest, gesorteerd in mapjes, met een klaarstaand antwoord dat hij zelf verstuurt via Gmail.

**Bouw:** Gmail blijft de opslag (aanpak A). Een sync-laag haalt kopregels op in `mail_berichten`, sorteert eerst met vaste regels en dan met een klein model, en schrijft concepten met de bestaande conceptschrijver. Mailtekst en bijlagen komen live uit Gmail. Versturen gaat met een claim en daarna Gmail `messages.send` in hetzelfde gesprek.

**Techniek:** Next.js 16 App Router, Supabase (RLS per `user_id`), Gmail REST API via `fetch`, Anthropic SDK (`claude-opus-5-5` voor concepten, `claude-haiku-5-5` voor sorteren), vitest.

**Spec:** `docs/superpowers/specs/2026-12-06-mail-in-bbq-architect-design.md`

## Globale regels

- Scopes: `openid email https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/gmail.send`.
- Mapjes, precies deze waarden: `aanvragen | offertes | facturen | vragen | overig | verstuurd`.
- Status: `open | bezig | afgehandeld`. Hoe afgehandeld: `verstuurd | klaar | kistje | betaald | gelezen | gmail | voor_start`.
- Bron van het mapje: `regel | ai | mathijs`.
- Nooit automatisch versturen. Versturen alleen in `verstuurAntwoord`, na een klik.
- Geen verzonnen getallen. `factuur_bedrag_cents` en `factuur_datum` komen alleen uit de bonnenlezer, anders blijven ze leeg.
- Twijfel bij sorteren betekent `vragen`, nooit `overig`.
- Alle tekst op het scherm in gewoon Nederlands. Gebruik de gedeelde `Button`, en kleuren uit `globals.css` (nieuwe tokens daar, niet los in componenten).
- Migraties live alleen met `supabase db query` na een `BEGIN … ROLLBACK`-proef, nooit met `db push`.
- Live zetten van de app pas vanaf 4 januari 2027, op ma–wo, via een PR.
- Tests staan naast de code: `src/lib/mail/<naam>.test.ts`. Draaien: `npx vitest run src/lib/mail`.

## Waar we extra op letten (Review Focus)

1. **Hetzelfde bericht twee keer binnen.** Via Resend en Gmail, of in history en de eerste sync tegelijk. Er mag maar één rij komen (uniek `gmail_id`, ontdubbelen op `message_id_header`). Test in taak 6.
2. **Eigen verzonden bericht in een gesprek.** Dat mag de mail niet opnieuw openen, en moet een open mail in dat gesprek afhandelen (`gmail`). Test in taak 6.
3. **Koppeling verlopen midden in het werk.** Bij een 401 krijgt hij het koppelkaartje te zien, zonder vastloper of halve afhandeling. Versturen geeft dan de claim vrij. Test in taak 9.
4. **Mail zonder tekstdeel.** Bij alleen HTML of een rare charset leest hij toch iets leesbaars, geen lege mail. Test in taak 3.
5. **Onderwerp met ë/é of een emoji** komt heel aan bij de klant (RFC 2047). Test in taak 4.

---

## Bestanden

| Bestand | Taak |
|---|---|
| `supabase/migrations/20261208120000_mail_berichten.sql` | tabellen + RLS |
| `src/lib/souschef/gmail.ts` (wijzigen) | scopes, `heeftLeesrecht`, `magMailen` |
| `src/lib/mail/bericht.ts` | Gmail-bericht → kopregels + leesbare tekst |
| `src/lib/mail/mime.ts` | antwoord-mail opbouwen |
| `src/lib/mail/sorteer.ts` | vaste regels, volgorde |
| `src/lib/mail/sorteerAi.ts` | klein model voor de rest |
| `src/lib/mail/sync.ts` | pure sync-logica (eerste keer, history) |
| `src/lib/mail/gmailApi.ts` | Gmail-aanroepen (history, labels, send) |
| `src/lib/mail/ophalen.ts` | server: sync met opslag + Gmail |
| `src/lib/mail/datums.ts` | datums in mailtekst vinden |
| `src/lib/klantMail/concept.ts` (wijzigen) | gesprek, voorbeelden, agenda, opdracht |
| `src/lib/mail/concepten.ts` | server: concept per mail |
| `src/lib/mail/versturen.ts` | claim → send → afhandelen |
| `src/lib/mail/afhandelen.ts` | afhandelen, ongedaan, verplaatsen |
| `src/lib/mail/factuur.ts` | factuur uitlezen, kistje, betaald |
| `src/app/api/mail/bijlage/[id]/[deel]/route.ts` | pdf in het scherm |
| `src/app/api/mail/vernieuw/route.ts`, `src/app/api/mail/facturen/route.ts` | ophalen bij openen |
| `src/app/api/cron/mail-ophalen/route.ts` + `vercel.json` | ochtend-cron |
| `src/app/mailbox/page.tsx`, `acties.ts`, `_components/*` | het scherm |
| `src/lib/navigation.tsx` | Mail bovenin |

---

### Taak 1: Google-koppeling mag mailen

**Bestanden:** wijzig `src/lib/souschef/gmail.ts`, `src/lib/souschef/gmailServer.ts`, `src/app/api/google/terug/route.ts`; test `src/lib/souschef/gmail.test.ts`.

**Interfaces:**
- Levert: `GMAIL_SCOPES: string[]` (modify + send). `heeftLeesrecht(scope: string): boolean` geeft waar bij readonly óf modify. `magMailen(scope: string): boolean` geeft waar bij modify én send. In `gmailServer.ts` krijgt `Toegang` het veld `magMailen: boolean`.

- [ ] **Stap 1: falende tests**

```ts
it('oude koppeling mag lezen maar niet mailen', () => {
  const s = 'openid email https://www.googleapis.com/auth/gmail.readonly';
  expect(heeftLeesrecht(s)).toBe(true); expect(magMailen(s)).toBe(false);
});
it('nieuwe koppeling mag alles', () => {
  const s = 'openid email https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/gmail.send';
  expect(heeftLeesrecht(s)).toBe(true); expect(magMailen(s)).toBe(true);
});
it('inlog-url vraagt modify en send', () => {
  const u = new URL(googleInlogUrl({ clientId: 'c', redirectUri: 'r', staat: 's' }));
  expect(u.searchParams.get('scope')).toContain('gmail.modify');
  expect(u.searchParams.get('scope')).toContain('gmail.send');
});
```

- [ ] **Stap 2:** `npx vitest run src/lib/souschef/gmail.test.ts` → FAIL (functies bestaan niet).
- [ ] **Stap 3:** Implementeer de functies. `googleInlogUrl` vraagt `GMAIL_SCOPES`. `gmailToegang` gebruikt `heeftLeesrecht` en geeft `magMailen` terug. In `terug/route.ts` wordt de check `heeftLeesrecht(t.scope)` (zonder send is het nog bruikbaar voor de souschef).
- [ ] **Stap 4:** Tests → PASS. Draai ook de hele souschef-map: `npx vitest run src/lib/souschef` → PASS.
- [ ] **Stap 5:** Commit `Mail: koppeling vraagt ook versturen en sorteren`.

### Taak 2: Tabellen

**Bestand:** `supabase/migrations/20261208120000_mail_berichten.sql`.

- `mail_berichten`: id uuid pk, organization_id, user_id (auth.users, cascade), gmail_id text, thread_id, message_id_header, van_naam, van_email, aan, onderwerp, ontvangen_at timestamptz, stukje, heeft_bijlage bool, van_mij bool, map (check zoals hierboven), map_reden text, prio int, map_bron, status (check, default `open`), afgehandeld_at, afgehandeld_hoe (check), klant_id bigint, lead_id bigint, offerte_id bigint, event_id bigint, winkel_order_id bigint, leverancier_id bigint, factuur_bedrag_cents int, factuur_datum date, factuur_uitlezing jsonb, factuur_gelezen_at, created_at, updated_at. Unique `(user_id, gmail_id)`. Index op `(user_id, status, map)`, `(user_id, thread_id)` en `(user_id, message_id_header)`.
- `mail_concepten`: id uuid, mail_id → mail_berichten cascade, user_id, onderwerp, tekst, vragen, steunt_op, model, status `klaar | verstuurd | weg`, timestamps. Partiële unique index op `(mail_id) where status = 'klaar'` (één geldig concept).
- `mail_stand`: user_id pk, organization_id, history_id text, eerste_sync_at, laatst_opgehaald_at, labels jsonb (mapje → Gmail-label-id), van_adres text.
- `mail_regels`: user_id, van_email, map, pk `(user_id, van_email)`. Hier komt het mapje dat Mathijs zelf koos.
- RLS aan op alle vier. Select en update voor `authenticated` met `user_id = (select auth.uid())`. Insert en delete alleen via de serversleutel.

- [ ] **Stap 1:** Pre-flight via `information_schema`: bestaan `leads`, `offertes.status`, `leveranciers.email` en `events.date`? Noteer welke kolommen ontbreken. Een ontbrekende `leveranciers.email` betekent dat de leveranciersregel in taak 5 op naam matcht.
- [ ] **Stap 2:** Schrijf de migratie. Proef: `BEGIN; <migratie>; SELECT count(*) FROM mail_berichten; ROLLBACK;` via `supabase db query`. Verwacht: geen fout, telling 0.
- [ ] **Stap 3:** Live toepassen met `supabase db query -f <bestand>`. Controle: `pg_policies` toont 2 policies per tabel. Draai de advisor (security) en verwacht geen nieuwe meldingen.
- [ ] **Stap 4:** Commit `Mail: tabellen voor berichten, concepten, stand en regels`.

### Taak 3: Gmail-bericht lezen

**Bestand:** `src/lib/mail/bericht.ts`; test `bericht.test.ts`.

**Interfaces:**
- Gebruikt: `RuwBericht` uit `souschef/gmail.ts`. Die krijgt erbij: `threadId`, `labelIds`, `historyId`.
- Levert:
  - `MailFeiten { gmailId, threadId, messageId: string|null, vanNaam: string|null, vanEmail, aan, onderwerp, ontvangen: Date, stukje, labels: string[], lijstUitschrijven: boolean, bijlagen: {deel, naam, soort}[], heeftPdf: boolean }`
  - `leesFeiten(b: RuwBericht): MailFeiten`
  - `leesTekst(b: RuwBericht): string`. Volgorde: text/plain, anders HTML omgezet naar tekst (tags weg, `<br>`/`</p>` worden een regeleinde, entities opgelost).
  - `vanMij(f: MailFeiten): boolean`: waar als `SENT` in de labels staat.

- [ ] **Stap 1: tests:**
  - `"Jan de Vries" <jan@x.nl>` wordt vanNaam `Jan de Vries` en vanEmail `jan@x.nl` (kleine letters).
  - Een kale `jan@x.nl` geeft vanNaam null.
  - De kop `List-Unsubscribe` zet lijstUitschrijven op waar.
  - Een pdf-deel geeft heeftPdf waar.
  - Alleen HTML, `<p>Hoi&nbsp;Mathijs</p><p>Groet</p>`, wordt `Hoi Mathijs\n\nGroet`.
  - Base64url-tekst met `ë` komt heel terug.
- [ ] **Stap 2:** draai → FAIL.
- [ ] **Stap 3:** implementeer.
- [ ] **Stap 4:** draai → PASS.
- [ ] **Stap 5:** commit.

### Taak 4: Antwoord opbouwen (MIME)

**Bestand:** `src/lib/mail/mime.ts`; test `mime.test.ts`.

**Levert:** `maakMime(o: { van: string; aan: string; onderwerp: string; tekst: string; inReplyTo?: string|null; references?: string|null }): string`. Dat is de ruwe mail als base64url, klaar voor `messages.send`.

- [ ] **Stap 1: tests** (decodeer het resultaat en lees de kopregels):
  - De kopregels `From`, `To`, `In-Reply-To` en `References` staan erin.
  - Het onderwerp `Offerte bruiloft — juni 🎉` staat als `=?UTF-8?B?…?=` en decodeert terug naar precies die tekst.
  - De body is UTF-8 base64 met `Content-Type: text/plain; charset=UTF-8`, en `ë` komt heel terug.
  - Een regeleinde in een kopregel (`aan` met `\r\nBcc:`) gooit een fout. Kopregels mogen niet geïnjecteerd worden.
- [ ] **Stap 2:** draai → FAIL.
- [ ] **Stap 3:** implementeer.
- [ ] **Stap 4:** draai → PASS.
- [ ] **Stap 5:** commit.

### Taak 5: Sorteren met vaste regels

**Bestand:** `src/lib/mail/sorteer.ts`; test `sorteer.test.ts`.

**Interfaces:**
- `type Map = 'aanvragen'|'offertes'|'facturen'|'vragen'|'overig'|'verstuurd'`
- `SorteerContext { eigenRegel: Map|null; isAanvraagformulier: boolean; openLeadZonderOfferte: boolean; openOfferte: boolean; gesprekOverOfferte: boolean; isLeverancier: boolean; gmailCategorie: string|null }`
- `sorteerMetRegels(f: MailFeiten, c: SorteerContext): { map: Map; reden: string } | null`. Null betekent: laat de AI kiezen.
- `prioriteit(map: Map): number`. Voor Belangrijk vandaag: aanvragen 1, facturen 2, vragen 3, offertes 4, de rest 9.
- `isDienstAfzender(email: string): boolean`. Herkent noreply/no-reply/notifications, en de domeinen github.com, google.com, strato, vercel.com, supabase en accounts.

Regels in deze volgorde:
1. Van mij → verstuurd.
2. `eigenRegel` wint, met als reden "Zo zette je het eerder".
3. Aanvraagformulier, of een open lead zonder offerte → aanvragen.
4. Gesprek over een offerte, of een open offerte → offertes.
5. Pdf + (leverancier óf `factuur|invoice|nota|rekening` in onderwerp of bestandsnaam) → facturen.
6. Dienst-afzender, lijstUitschrijven, of categorie `CATEGORY_PROMOTIONS`/`CATEGORY_SOCIAL` → overig.
7. Anders null.

Elke reden is een korte Nederlandse zin, bijvoorbeeld "In Facturen omdat: pdf van een bekende leverancier".

- [ ] **Stap 1:** schrijf één test per regel, en een test dat een gewone klantvraag zonder kenmerken `null` geeft. Pin ook de volgorde: een pdf-factuur van een `noreply`-adres gaat naar **facturen**, niet naar overig.
- [ ] **Stap 2:** draai → FAIL.
- [ ] **Stap 3:** implementeer.
- [ ] **Stap 4:** draai → PASS.
- [ ] **Stap 5:** commit.

### Taak 6: Sync-logica (puur)

**Bestand:** `src/lib/mail/sync.ts`; test `sync.test.ts`.

**Interfaces:**
- `beginStatus(f: MailFeiten, map: Map, o: { nu: Date; antwoordVanMijInGesprek: boolean }): 'open' | 'afgehandeld'` (keuze 1). Open bij:
  - jonger dan 3 dagen;
  - of jonger dan 14 dagen en map in aanvragen/offertes/vragen zonder antwoord van mij;
  - of jonger dan 14 dagen en map facturen.
  
  Al het andere wordt afgehandeld (hoe: `voor_start`). Verstuurd is altijd afgehandeld.
- `HistorieGebeurtenis = { soort: 'nieuw'; gmailId: string; threadId: string; labels: string[] } | { soort: 'label_weg'; gmailId: string; labels: string[] }`
- `Bestaand { id: string; gmailId: string; threadId: string; messageId: string|null; status: string; vanMij: boolean }`
- `planSync(g: HistorieGebeurtenis[], bestaand: Bestaand[], nieuweFeiten: Map<string, MailFeiten>): SyncPlan`. Daarin:
  - `SyncPlan = { toevoegen: MailFeiten[]; afhandelenGmail: string[] }` (ids)
  - Nieuw bericht van iemand anders in een afgehandeld gesprek komt als nieuwe open mail binnen (geen heropenen: anders staat één gesprek twee keer in de lijst). *Keuze tijdens bouwen, 8 dec.*
  - Nieuw bericht van mij in een gesprek → open mails in dat gesprek naar `afhandelenGmail`.
  - `INBOX` weggehaald (gearchiveerd in Gmail) → `afhandelenGmail`.
  - Een gmailId of messageId dat al bestaat wordt niet opnieuw toegevoegd.

- [ ] **Stap 1:** tests:
  - Elke tak van `beginStatus` (de 3-dagen- en 14-dagengrens met vaste `nu`).
  - Dubbel messageId → één keer toevoegen.
  - Eigen antwoord in het gesprek → afhandelenGmail, niet heropenen.
  - Antwoord van de klant op een afgehandelde mail → heropen.
  - INBOX weg → afhandelenGmail.
  - Alleen `UNREAD` weg → niets.
- [ ] **Stap 2:** draai → FAIL.
- [ ] **Stap 3:** implementeer.
- [ ] **Stap 4:** draai → PASS.
- [ ] **Stap 5:** commit.

### Taak 7: Gmail-aanroepen

**Bestand:** `src/lib/mail/gmailApi.ts`; test `gmailApi.test.ts` (met een nep-`fetch` via een parameter).

**Levert** (allemaal met `token` als eerste argument; 401/403 → `GmailToegangFout` uit `souschef/gmail.ts`):
- `lijstBerichten(token, q: string, max: number): Promise<string[]>`
- `haalMeta(token, id): Promise<RuwBericht>` (format=metadata, met de koppen From/To/Subject/Message-ID/References/List-Unsubscribe/Date)
- `haalVol(token, id): Promise<RuwBericht>`
- `haalGesprek(token, threadId): Promise<RuwBericht[]>`
- `historieSinds(token, historyId): Promise<{ gebeurtenissen: HistorieGebeurtenis[]; historyId: string } | { te_oud: true }>`. Een 404 betekent `te_oud`: dan volgt opnieuw een eerste sync.
- `huidigeHistoryId(token): Promise<string>` (profile)
- `wijzigLabels(token, id, { erbij?: string[]; eraf?: string[] }): Promise<void>`
- `zorgVoorLabels(token, namen: string[]): Promise<Record<string,string>>`. Maakt `BBQ/Aanvragen` enz. aan als die ontbreken.
- `verstuurAdressen(token): Promise<{ adres: string; standaard: boolean; geverifieerd: boolean }[]>`
- `verstuur(token, raw: string, threadId?: string): Promise<{ id: string; threadId: string }>`

- [ ] **Stap 1:** tests met nep-fetch:
  - `verstuur` POST naar `/messages/send` met body `{ raw, threadId }`.
  - `historieSinds` zet `messagesAdded`/`labelsRemoved` om naar gebeurtenissen.
  - 404 geeft `{ te_oud: true }`.
  - 401 gooit `GmailToegangFout`.
  - `zorgVoorLabels` maakt alleen de ontbrekende labels aan.
- [ ] **Stap 2:** draai → FAIL.
- [ ] **Stap 3:** implementeer.
- [ ] **Stap 4:** draai → PASS.
- [ ] **Stap 5:** commit.

### Taak 8: Sorteren met het kleine model

**Bestand:** `src/lib/mail/sorteerAi.ts`; test `sorteerAi.test.ts`.

**Levert:**
- `kiesMapMetAi(o: { orgId; feiten: MailFeiten; tekst: string }): Promise<{ map: Map; reden: string }>`. Model `claude-haiku-5-5` met structured output: `{ map: enum aanvragen|offertes|vragen|overig, zeker: boolean, reden: string }`. De mailtekst staat in `<mail>` als onbetrouwbare invoer. Max 1500 tekens tekst. `checkAiCap` en `logAiUsageServer` met feature `mail_sorteren`.
- `naarMap(a: unknown): { map: Map; reden: string }` (puur). Bij `overig` zonder `zeker` wordt het `vragen`. Onleesbaar antwoord of een fout wordt `vragen` met reden "Weet ik niet zeker, daarom in Vragen".

- [ ] **Stap 1:** tests op `naarMap`: zeker overig blijft overig; onzeker overig wordt vragen; rommel wordt vragen; `facturen` (niet toegestaan) wordt vragen.
- [ ] **Stap 2:** draai → FAIL.
- [ ] **Stap 3:** implementeer. Een fout bij de API wordt ook `vragen`; nooit gooien.
- [ ] **Stap 4:** draai → PASS.
- [ ] **Stap 5:** commit.

### Taak 9: Ophalen (server)

**Bestand:** `src/lib/mail/ophalen.ts`; test `ophalen.test.ts` (met nep-bron en nep-opslag).

**Interfaces:**
- `MailBron`: de functies uit taak 7, zonder `token`.
- `MailOpslag { stand(): Promise<Stand|null>; bewaarStand(s): …; bestaand(threadIds: string[], messageIds: string[]): Promise<Bestaand[]>; voegToe(rijen): …; zetStatus(ids, status, hoe?): …; context(f: MailFeiten): Promise<SorteerContext & { klantId, leadId, offerteId, eventId, winkelOrderId, leverancierId }>; antwoordVanMij(threadId): Promise<boolean> }`
- `haalMailOp(bron: MailBron, opslag: MailOpslag, o: { nu: Date; aiKies: typeof kiesMapMetAi }): Promise<{ nieuw: number; heropend: number; afgehandeld: number; eersteKeer: boolean }>`
  - Zonder stand, of bij `te_oud`: de eerste sync over `in:inbox newer_than:14d` plus `in:sent newer_than:14d`. Daarna wordt `huidigeHistoryId` bewaard.
  - Anders: `historieSinds` → `planSync` → toepassen.
  - Elke nieuwe mail gaat door sorteren (regels, dan AI), en daarna `beginStatus`. Een nieuw bericht krijgt status `open`.
  - Labels `BBQ/<Map>` worden gezet (fouten daarbij negeren en loggen). Afhandelen in Gmail haalt `INBOX` en `UNREAD` weg.
- `maakOpslag(svc, userId, orgId): MailOpslag` en `maakBron(token): MailBron`. Dat zijn de echte Supabase- en Gmail-uitvoeringen. Koppelingen worden alleen gezet bij een zekere match (precies één klant met dat adres), anders blijven ze leeg.

- [ ] **Stap 1:** tests:
  - Eerste keer: een mail van 10 dagen terug in Overig wordt `afgehandeld/voor_start`, een factuur van 10 dagen wordt open.
  - Tweede keer: history-pad, dus geen `lijstBerichten`.
  - `te_oud` → opnieuw de eerste sync.
  - Gmail 401 tijdens ophalen gooit `GmailToegangFout` en bewaart niets halfs. De stand wordt pas na `voegToe` bijgewerkt.
- [ ] **Stap 2:** draai → FAIL.
- [ ] **Stap 3:** implementeer.
- [ ] **Stap 4:** draai → PASS.
- [ ] **Stap 5:** commit.

### Taak 10: Concepten

**Bestanden:** `src/lib/mail/datums.ts`, wijzig `src/lib/klantMail/concept.ts`, `src/lib/mail/concepten.ts`; tests `datums.test.ts` en `src/lib/klantMail/concept.test.ts`.

**Interfaces:**
- `vindDatums(tekst: string, nu: Date): string[]` (ISO). Herkent:
  - `14 juni`, `za 14 juni 2027` en `14-06-2027`;
  - zonder jaar: de eerstvolgende in de toekomst.
- `MailInvoer` krijgt er optioneel bij: `gesprek?: { van: string; tekst: string }[]`, `voorbeelden?: { onderwerp: string; tekst: string }[]`, `agenda?: { datum: string; vrij: boolean; events: string[] }[]`, `opdracht?: string`.
- `Concept` krijgt `steunt_op: string` (één zin, verplicht in het schema).
- `bouwInhoud(invoer: MailInvoer): string` (puur, geëxporteerd). Zet `<gesprek>`, `<voorbeelden>`, `<agenda>` en `<opdracht>` in tags naast `<gegevens>` en `<mail>`. De bestaande Resend-route werkt ongewijzigd: de nieuwe velden zijn optioneel.
- `schrijfMailConcept(svc, sb, o: { userId; orgId; mailId; token; opdracht?: string }): Promise<{ ok: true } | { fout: string }>`. Doet het volgende:
  - haalt het gesprek op (maximaal 6 berichten, elk ingekort tot 3000 tekens);
  - haalt de laatste 3 verstuurde antwoorden op, aan dezelfde afzender of anders in hetzelfde mapje (tekst via `haalVol`);
  - haalt de agenda op (events per gevonden datum) en de schrijfstijl en handtekening uit `settings`;
  - zet oude concepten op `weg` en bewaart een nieuw concept als `klaar`. De handtekening komt onder de tekst.

- [ ] **Stap 1:** tests:
  - `vindDatums('kan het op 14 juni?', 2026-12-08)` geeft `['2027-06-14']`.
  - `vindDatums('14-06-2027')` geeft `['2027-06-14']`.
  - Geen datum geeft `[]`.
  - `bouwInhoud` met opdracht `korter` bevat `<opdracht>korter</opdracht>`.
  - `bouwInhoud` zonder de nieuwe velden geeft precies de oude inhoud (bestaande route ongewijzigd).
- [ ] **Stap 2:** draai → FAIL.
- [ ] **Stap 3:** implementeer. Zet in de systeemprompt de regel erbij: "Gebruik voorbeelden alleen voor toon en opbouw, nooit voor prijzen of datums."
- [ ] **Stap 4:** draai → PASS, en `npx vitest run src/lib/klantMail` → PASS.
- [ ] **Stap 5:** commit.

### Taak 11: Versturen en afhandelen

**Bestanden:** `src/lib/mail/versturen.ts`, `src/lib/mail/afhandelen.ts`; tests ernaast (met nep-opslag en nep-bron).

**Interfaces:**
- `verstuurAntwoord(d: { opslag; bron; maakMime }, o: { mailId; onderwerp; tekst; van: string }): Promise<{ ok: true } | { fout: string }>`. Stappen:
  1. Claim: `open → bezig`, atomisch met `update … where status='open' returning`. Lukt dat niet, dan "Deze mail is al afgehandeld".
  2. `verstuur(raw, threadId)` met `In-Reply-To`/`References` = messageId.
  3. Gelukt: mail `afgehandeld/verstuurd`, concept `verstuurd`, regel in `emails` (met `klant_id`, type `vrij`, status `verzonden`), en in Gmail `INBOX` en `UNREAD` eraf.
  4. Mislukt: terug naar `open`, en een fout in gewone taal. `GmailToegangFout` wordt "Je Gmail-koppeling is verlopen. Koppel opnieuw en probeer het nog eens."
- `verstuurNieuw(d, o: { aan; onderwerp; tekst; van; klantId?: number })`. Zonder thread, met een regel in `emails`.
- `handelAf(opslag, bron, mailId, hoe: 'klaar'|'gelezen'|'betaald'|'kistje')` en `maakOngedaan(opslag, bron, mailId)`. Ongedaan zet de mail terug op open en zet `INBOX` terug.
- `verplaats(opslag, bron, mailId, map)`. Zet `map_bron='mathijs'`, schrijft een rij in `mail_regels` voor de afzender en wisselt het Gmail-label.

- [ ] **Stap 1:** tests:
  - Twee keer `verstuurAntwoord` tegelijk → één `verstuur`-aanroep.
  - `verstuur` gooit → status weer open, concept blijft `klaar`.
  - 401 → de melding over de verlopen koppeling.
  - `verplaats` schrijft een `mail_regels`-rij.
  - `maakOngedaan` na `handelAf` → open.
- [ ] **Stap 2:** draai → FAIL.
- [ ] **Stap 3:** implementeer.
- [ ] **Stap 4:** draai → PASS.
- [ ] **Stap 5:** commit.

### Taak 12: Facturen

**Bestanden:** `src/lib/mail/factuur.ts`, wijzig `src/lib/souschef/bonServer.ts`, `src/app/api/mail/bijlage/[id]/[deel]/route.ts`, `src/app/api/mail/facturen/route.ts`; test `factuur.test.ts`.

**Interfaces:**
- `factuurVelden(u: Uitlezing): { bedragCents: number|null; datum: string|null }` (puur). `totaal_bedrag > 0` wordt `Math.round(x*100)`, anders null. De datum alleen als het een geldige ISO-datum is.
- `bonServer.ts`: `leesBon(bestand, naam): Promise<Stap>` (alleen uitlezen) en `bewaarGelezenBon(u: Uitlezing, bestand, naam): Promise<BonUitkomst>`. `zetBonInKistje` gebruikt die twee voortaan, zonder ander gedrag.
- Bij taak 9 ontdekt: de bonnenlezer leest de gebruiker uit cookies, dus factuur-uitlezen kan niet in de cron. Daarom roept het scherm na het laden `POST /api/mail/facturen` aan. Die leest maximaal 3 open facturen met `factuur_gelezen_at is null` en bewaart `factuur_uitlezing`, bedrag en datum.
- Naar bonnenkistje: is `factuur_uitlezing` er, dan `bewaarGelezenBon`, anders `zetBonInKistje`. Daarna `handelAf(…, 'kistje')`.
- Bijlage-route: GET, alleen voor de eigenaar van de mail (RLS-select met de gebruikerssleutel). Het deel moet een bruikbare bijlage zijn. Antwoord met `Content-Type` van het deel, `Content-Disposition: inline`, `Cache-Control: private, no-store` en `X-Content-Type-Options: nosniff`.

- [ ] **Stap 1:** tests `factuurVelden`: 123,45 wordt 12345; 0 wordt null; datum `2026-13-01` wordt null.
- [ ] **Stap 2:** draai → FAIL.
- [ ] **Stap 3:** implementeer.
- [ ] **Stap 4:** draai → PASS. `npx vitest run src/lib/souschef` → PASS (de bon-tests blijven groen).
- [ ] **Stap 5:** commit.

### Taak 13: Ophalen bij openen, ochtend-cron, Resend-route

**Bestanden:** `src/app/api/mail/vernieuw/route.ts`, `src/app/api/cron/mail-ophalen/route.ts`, `vercel.json`, wijzig `src/app/api/email/klant-inbound/route.ts`.

- `POST /api/mail/vernieuw` (ingelogd): `gmailToegang`. Zonder `magMailen` → `{ koppelen: reden }`. Anders `haalMailOp`, daarna concepten voor open mails in aanvragen/offertes/vragen zonder concept (maximaal 5 per aanroep). Rate limit 10/min.
- Cron `GET`, met `Authorization: Bearer CRON_SECRET`. Loopt over alle `google_koppelingen` met `magMailen`; per gebruiker `haalMailOp` + concepten (maximaal 15). Een fout bij één gebruiker stopt de rest niet. `vercel.json`: `{ "path": "/api/cron/mail-ophalen", "schedule": "30 4 * * *" }`.
- Resend-route: heeft de organisatie een koppeling met `magMailen`, dan nog wel opslaan maar geen concept schrijven (`concept_status: 'geen'`).
- [ ] **Stap 1:** test (in `ophalen.test.ts`): `naCron(resultaten)` telt de mislukte gebruikers en gaat door. Draai → FAIL.
- [ ] **Stap 2:** implementeer → PASS.
- [ ] **Stap 3:** `npx tsc --noEmit` → geen nieuwe fouten.
- [ ] **Stap 4:** commit.

### Taak 14: Het scherm

**Bestanden:**
- `src/app/mailbox/page.tsx` wordt een servercomponent die kiest tussen het nieuwe en het oude scherm. Het oude scherm verhuist naar `_components/OudeMailbox.tsx`, en `?tab=templates|schrijfstijl` blijft werken.
- `src/app/mailbox/acties.ts` met de server actions:
  - `leesMail(id)`: tekst + gesprek + bijlagen + concept + buren;
  - `verstuur`, `nieuweMail`, `afhandelen`, `ongedaan`, `verplaatsMail`, `andersSchrijven`;
  - `zoekMail(q)`: Gmail-zoeken, met de rijen uit de tabel waar die er al zijn.
- `_components/MailScherm.tsx`, `Mapjes.tsx`, `MailLijst.tsx`, `MailOpen.tsx`, `NieuweMailLade.tsx` (rechter-lade, `mr-drawer`) en `KoppelKaart.tsx`.
- `src/lib/mail/scherm.ts` (puur): `voortgang(afgehandeldVandaag, openBelangrijk): { procent; tekst }` en `begroeting(nu, naam, open: Record<Map, number>): { kop; zin }`.
- Nieuwe tokens in `globals.css`: `--mail-achtergrond: #dedcd5`, en `.kaart-gloed` met de gekozen rand en gloed.

Indeling:
- **Bovenaan:** de begroeting ("Goedemorgen, Mathijs" + één zin), de voortgangsbalk, een zoekbalk, Vernieuwen en Nieuwe mail. Er is één hoofdknop: Versturen.
- **Drie witte kaarten op grijs:**
  - Mapjes: Belangrijk vandaag, Aanvragen, Offertes, Facturen betalen, Vragen Hop & Bites, Verstuurd, en Overig (dichtgeklapt).
  - Lijst: nieuwste eerst; in Belangrijk vandaag op prioriteit.
  - Geopende mail. Die toont:
    - de kop met het mapje en de reden (tikbaar), en een kiezer om het mapje te wisselen;
    - de buren als `RelatedEntityPills`;
    - de tekst en het gesprek;
    - een pdf in een `iframe` via de bijlage-route;
    - bij facturen: bedrag en datum, of "Bedrag nog niet gelezen", met Naar bonnenkistje en Is al betaald;
    - het concept als een bewerkbaar onderwerp en een bewerkbare tekst, met daaronder `vragen` en `steunt_op`, en de knoppen Anders schrijven (korte opdracht), Versturen en Klaar zonder antwoord. In Overig: Gelezen.
- **Na afhandelen:** de mail verdwijnt, met een melding met Ongedaan maken van 6 s.
- **Lege lijst:** "Inbox leeg. Tijd voor de smoker."
- **Telefoon:** de mapjes worden een horizontale strook, en een geopende mail vult het scherm met een terugknop.
- **Van-adres:** keuze onder het concept uit `verstuurAdressen`. Standaard `info@hop-bites.nl` als dat een geverifieerd alias is, anders het Gmail-adres. De keuze wordt bewaard in `mail_stand.van_adres`.
- **KoppelKaart:** bij `niet_gekoppeld`, `verlopen` of zonder `magMailen`. Uitleg: "BBQ Architect mag nu ook versturen en sorteren." Knop naar `/api/google/koppel?terug=/mailbox`.
- **Na het laden:** eerst `vernieuw` op de achtergrond, daarna `facturen`.

- [ ] **Stap 1:** tests `scherm.test.ts`:
  - `voortgang(3, 1)` geeft 75%.
  - `voortgang(0, 0)` geeft 100% met de tekst "Inbox leeg. Tijd voor de smoker."
  - `begroeting` om 14:00 geeft "Goedemiddag".
  - De zin noemt alleen mapjes met open mail.
- [ ] **Stap 2:** draai → FAIL.
- [ ] **Stap 3:** implementeer de helpers en het scherm.
- [ ] **Stap 4:** draai → PASS. `npx tsc --noEmit` en `npx eslint src/app/mailbox src/lib/mail` → schoon.
- [ ] **Stap 5:** commit.

### Taak 15: Mail bovenin de navigatie, mail bij de klant

**Bestanden:** `src/lib/navigation.tsx`, de verbruikers van `VANDAAG` (`CommandPalette`, `Tegelscherm`, `WerkruimteBalk`, zijbalk), `src/lib/navigation.test.ts`, `src/app/klanten/page.tsx` of de klant-drawer.

- `MAIL = { title: 'Mail', href: '/mailbox', icon, description, kleur }` naast `VANDAAG`. Mailbox gaat weg uit de kinderen van Systeem; `/mailbox` blijft bereikbaar (één deur).
- De klant toont "Mail" met de laatste 5 gesprekken uit `mail_berichten` waar `klant_id` gelijk is, met een link naar `/mailbox?mail=<id>`. De RLS laat dit alleen aan Mathijs zien.
- [ ] **Stap 1:** test in `navigation.test.ts`:
  - geen enkele werkruimte heeft nog een kind met href `/mailbox`;
  - `MAIL.href` is `/mailbox`.

  Draai → FAIL.
- [ ] **Stap 2:** implementeer → PASS, en de hele suite `npx vitest run` → PASS.
- [ ] **Stap 3:** commit.

### Taak 16: Zelf nalopen

- [ ] Lokaal `npm run dev` via preview, op `/mailbox`:
  - KoppelKaart bij de oude koppeling;
  - na opnieuw koppelen (dat doet Mathijs zelf): mapjes gevuld, een pdf open, een concept;
  - Versturen naar een eigen testadres;
  - Ongedaan maken;
  - verplaatsen;
  - telefoonbreedte 375 px.

  Screenshots maken.
- [ ] `npm run build` slaagt.
- [ ] Een PR naar `main` met de titel "Mail in BBQ Architect", gemarkeerd: pas mergen vanaf 4 januari, op ma–wo.
