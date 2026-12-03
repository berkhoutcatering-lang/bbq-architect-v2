# Souschef notities, Telegram-bel en chatbalk — bouwplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mathijs maakt in de souschef (typen, inspreken of via de chatbalk) een notitie met herinner-moment; BBQ Architect belt hem op dat moment via Telegram met Gedaan/Morgen; de chatbalk beantwoordt ook leesvragen; de vier werklijst-stappen krijgen een lichte tint.

**Architecture:** Notities leven in Supabase achter `SECURITY DEFINER`-functies (één deur voor souschef, Telegram en BBQ Architect). Een `pg_cron`-taak (elke 5 min) roept via `pg_net` een route in BBQ Architect aan die de te bellen notities claimt en naar Telegram stuurt; een tweede route ontvangt de knoppen. De souschef (claude.ai-Artifact) praat met de database via de Supabase-koppeling en met Claude via `sample` met vaste, door de pagina uitgevoerde gereedschappen.

**Tech Stack:** Postgres (Supabase project `oheilybckvtsczmbczot`), Next.js App Router op Vercel (`bbq-architect-v2`, vitest), Telegram Bot API, claude.ai Artifact runtime (contract 0.2.100: `mcp`, `sample`, `tts`, `db`, `dictation`), node --test.

**Spec:** [2026-12-02-souschef-notities-design.md](../specs/2026-12-02-souschef-notities-design.md) (goedgekeurd 2 dec 2026). Achtergrond: het souschef-ontwerp staat bij de souschef zelf (claude.ai-Artifact, buiten deze repo).

## Global Constraints

- Org Hop & Bites: `3f6f7bfd-4f0d-407e-b505-7c6ab0c2c879`. Tijdzone altijd `Europe/Amsterdam`.
- "Vanavond" = 19:45, "Morgenochtend" = 08:00. Klokje elke 5 minuten. Claim 10 minuten geldig, maximaal 5 pogingen.
- Notities zijn van de organisatie (hele team ziet en vinkt af); de bel gaat naar precies één gekoppeld privé Telegram-gesprek per organisatie.
- Geheimen: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `HERINNERING_SECRET` (niet `CRON_SECRET`). Nooit in code, logs of chat.
- Schakelaar `telegram_koppeling.bel_aan` staat standaard uit.
- Claude in de chatbalk schrijft nooit SQL; alleen de gereedschappen uit Task 5. Elke schrijfactie pas na "Ja" van Mathijs.
- Souschef-stijl: huisstijl Hop & Bites (grond #141311, goud #d3ae62, goud-antiek #a47b2c, crème #f5f1e7, olijf-licht #93a564; Big Shoulders + Newsreader; radius 2px; één gouden knop per scherm; geen emoji). Alle data als tekst in de DOM (`el()`), nooit HTML.
- BBQ Architect-regels (`bbq-een-geheel`): kernding Vandaag; bestaande `TakenLijst` en `Button`; geen vaste kleurcodes in BBQ Architect-code; nieuwe functies niet aanroepbaar door `anon`, org-check via `private.vereis_org`.
- Tekst voor Mathijs: Nederlands, gewone taal.

## Review Focus

1. **Dubbel bellen** — twee klokrondes tegelijk, of de route valt om na versturen en vóór het afmelden: er mag hooguit één bericht per notitie per moment komen (claim vóór versturen; na een mislukte afmelding is één extra bericht acceptabel, nooit een reeks).
2. **Vreemde Telegram-verzoeken** — een tik of `/start` uit een niet-gekoppeld gesprek, een groep, of een verzoek zonder geldig `X-Telegram-Bot-Api-Secret-Token`: niets lezen, niets wijzigen, 200 terug zonder inhoud.
3. **Tijd** — "vanavond" of "morgen" rond middernacht en rond de zomertijdwissel (29 mrt / 25 okt 2027), en een moment dat al voorbij is bij opslaan: dat belt in de eerstvolgende ronde.
4. **Chatbalk buiten zijn boekje** — Claude stelt een notitie voor met een ongeldig moment, of probeert iets wat (nog) niet mag ("zet Miranda op alleen vlees"): de pagina weigert, voert niets uit, en zegt dat het in een volgende versie komt.
5. **Bel faalt** — bot geblokkeerd, sleutel ongeldig, Telegram onbereikbaar: na 5 pogingen staat in de souschef bij die notitie in rood "Telegram-bel werkt niet: …".

Elke regel hierboven heeft een test in de taak die de code bezit (aangegeven als *RF1* t/m *RF5*).

---

### Task 1: Database — notities, koppeling en functies

**Files (BBQ Architect, nieuwe branch `feat/souschef-notities` vanaf `origin/main`):**
- Create: `supabase/migrations/20261202120000_souschef_notities.sql`
- Create: `supabase/tests/souschef_notities.sql` (proefscript: één `DO`-blok dat alles test en eindigt met `RAISE EXCEPTION 'proef klaar'` zodat niets blijft staan)

**Interfaces — Produces (alle in `public`, `SECURITY DEFINER`, `search_path = public, pg_temp`, `REVOKE ALL … FROM anon`):**
- Tabel `notities(id uuid pk, organization_id uuid not null, tekst text check 1..500 tekens, herinner_at timestamptz null, status text check in ('open','gedaan') default 'open', gedaan_at timestamptz, gedaan_bron text, herinnerd_at timestamptz, bel_geclaimd_at timestamptz, bel_pogingen smallint default 0, bel_fout text, bron text check in ('souschef','telegram','app'), sleutel uuid not null, created_at, updated_at, unique(organization_id, sleutel))`; index op `(herinner_at) where status = 'open' and herinnerd_at is null`.
- Tabel `telegram_koppeling(organization_id uuid pk, chat_id bigint not null unique, bel_aan boolean not null default false, gekoppeld_at timestamptz)`; tabel `telegram_koppelcodes(code_hash text pk, organization_id uuid, verloopt_at timestamptz, gebruikt_at timestamptz)`.
- RLS aan op alle drie. `notities`: lezen en bijwerken voor leden van de organisatie (kopieer het policy-patroon van de meest recente org-tabel in `supabase/migrations`). De twee telegram-tabellen: geen policies (alleen via functies).
- `notitie_maken(p_org uuid, p_sleutel uuid, p_tekst text, p_herinner_at timestamptz, p_bron text) → jsonb` — `{uitkomst:'aangemaakt', id}` of bij zelfde sleutel dezelfde id terug; `{uitkomst:'ongeldig', reden}` bij lege/te lange tekst of onbekende bron.
- `notitie_afvinken(p_org uuid, p_id uuid, p_bron text) → jsonb` — `{uitkomst:'gedaan'}` (ook als al gedaan) of `{uitkomst:'onbekend'}`.
- `notitie_verzetten(p_org uuid, p_id uuid, p_nu timestamptz default now()) → jsonb` — nieuw moment = morgen (Amsterdamse datum van `p_nu` + 1) op de Amsterdamse kloktijd van het oude moment, of 08:00 zonder oud moment; zet `herinnerd_at`, `bel_geclaimd_at`, `bel_fout` op null en `bel_pogingen` op 0. `{uitkomst:'verzet', herinner_at}`.
- `notities_te_bellen(p_nu timestamptz default now(), p_max int default 20) → table(id uuid, organization_id uuid, tekst text, herinner_at timestamptz, chat_id bigint)` — claimt atomisch (`UPDATE … WHERE id IN (SELECT … FOR UPDATE SKIP LOCKED) RETURNING`) open notities met `herinner_at <= p_nu`, `herinnerd_at is null`, claim leeg of ouder dan 10 min, `bel_pogingen < 5`, en een koppeling met `bel_aan`; zet `bel_geclaimd_at = p_nu`, `bel_pogingen + 1`. Alleen `service_role`.
- `notitie_bel_resultaat(p_id uuid, p_gelukt boolean, p_fout text) → void` — gelukt: `herinnerd_at = now()`, `bel_fout = null`; mislukt: `bel_fout = left(p_fout, 300)`, `bel_geclaimd_at = null`. Alleen `service_role`.
- `telegram_koppelcode_maken(p_org uuid) → jsonb` — `{code, verloopt_at}`; code 8 tekens uit `[A-Z2-9]`, 10 minuten geldig, opgeslagen als sha256-hash.
- `telegram_koppelen(p_code text, p_chat_id bigint) → jsonb` — geldige ongebruikte code: koppeling upserten (vervangt oud gesprek, `bel_aan` blijft zoals hij was), code gebruikt; `{uitkomst:'gekoppeld'}`; anders `{uitkomst:'ongeldig'}`. Alleen `service_role`.
- `telegram_org_van_chat(p_chat_id bigint) → uuid` (null als onbekend). Alleen `service_role`.

- [ ] **Step 1: Schrijf het proefscript** `supabase/tests/souschef_notities.sql` met deze controles (elk als `ASSERT … , 'melding'`):
  - maken met sleutel S → `aangemaakt`; nogmaals S → zelfde id; lege tekst → `ongeldig`.
  - `notitie_verzetten` met oud moment `2026-12-02 19:45+01` en `p_nu = '2026-12-02 21:00+01'` → `2026-12-03 19:45+01`; met `p_nu = '2027-03-27 21:00+01'` en moment `2027-03-27 19:45+01` → `2027-03-28 19:45+02` (*RF3*); zonder moment → morgen 08:00.
  - Twee aanroepen van `notities_te_bellen` direct na elkaar → de tweede geeft de notitie niet nogmaals (*RF1*); na 11 minuten zonder resultaat wel; na 5 pogingen nooit meer.
  - Zonder koppeling of met `bel_aan = false` → niets te bellen.
  - Moment in het verleden bij maken → in de eerstvolgende `notities_te_bellen` (*RF3*).
  - Koppelcode: juiste code → `gekoppeld`; zelfde code nogmaals → `ongeldig`; verlopen code → `ongeldig`; tweede koppeling vervangt `chat_id`.
  - `set role anon; select notitie_maken(...)` → permission denied.
- [ ] **Step 2: Draai het proefscript tegen de live database** (via de Supabase-koppeling, `execute_sql`). Expected: FAIL op "function notitie_maken does not exist".
- [ ] **Step 3: Schrijf de migratie** volgens de Interfaces hierboven.
- [ ] **Step 4: STOP — vraag Mathijs om akkoord** om de migratie op de live database te zetten (productie). Pas na zijn ja: `apply_migration` met naam `souschef_notities`.
- [ ] **Step 5: Draai het proefscript opnieuw.** Expected: eindigt op `proef klaar` en alle asserts slagen; daarna `select count(*) from notities` → 0.
- [ ] **Step 6: Commit** migratie en proefscript op `feat/souschef-notities`.

### Task 2: BBQ Architect — Telegram-routes

**Files:**
- Create: `src/lib/telegram/bel.ts`, `src/lib/telegram/bel.test.ts`
- Create: `src/app/api/telegram/herinneringen/route.ts`
- Create: `src/app/api/telegram/webhook/route.ts`
- Modify: `.env.example` (de drie geheimen, zonder waarden)

**Interfaces:**
- Consumes: Task 1-functies via `createServiceSupabase().rpc(...)`.
- Produces:
  - `belBericht(n: {id: string; tekst: string}, souschefUrl: string): {text: string; reply_markup: InlineKeyboard}` — tekst `Souschef: dit stond op de planning: ${tekst}. Gedaan?`; knoppen `Gedaan` (`callback_data: g:<id>`), `Morgen` (`m:<id>`), `Open souschef` (`url`).
  - `leesUpdate(update: unknown): {soort:'start'; chatId: number; code: string} | {soort:'knop'; chatId: number; actie:'gedaan'|'morgen'; id: string; callbackId: string; messageId: number} | {soort:'negeer'}` — Zod-gevalideerd; alles behalve privégesprekken → `negeer`.
  - `geheimKlopt(header: string | null, verwacht: string | undefined): boolean` — tijdconstant vergelijken; ontbrekende verwachting → false.
  - `POST /api/telegram/herinneringen` — `Authorization: Bearer HERINNERING_SECRET`; `?proef=1` geeft de berichten terug zonder te sturen en zonder te claimen (gebruik dan een `select` op dezelfde voorwaarden); anders: `notities_te_bellen` → per notitie `sendMessage` → `notitie_bel_resultaat`. Antwoord `{verstuurd, mislukt}`.
  - `POST /api/telegram/webhook` — `X-Telegram-Bot-Api-Secret-Token` moet `TELEGRAM_WEBHOOK_SECRET` zijn, anders 200 zonder actie. `start` → `telegram_koppelen` en antwoord "Gekoppeld. Je krijgt hier de herinneringen van de souschef." of "Deze code werkt niet (meer). Maak een nieuwe in de souschef."; `knop` → org via `telegram_org_van_chat`; onbekend → alleen `answerCallbackQuery`; anders `notitie_afvinken`(bron `telegram`) of `notitie_verzetten`, dan `editMessageText` naar "Afgevinkt: …" of "Morgen weer: …".

- [ ] **Step 1: Schrijf `bel.test.ts`:**
  - `belBericht` geeft drie knoppen met `g:`/`m:` + id en de url.
  - `leesUpdate`: `/start ABCD2345` in privé → `start`; zelfde in een groep → `negeer` (*RF2*); callback `g:<uuid>` → `knop/gedaan`; callback met rommel → `negeer`.
  - `geheimKlopt(null, 'x')` → false; `geheimKlopt('x', undefined)` → false; `geheimKlopt('x','x')` → true (*RF2*).
  - Route-test herinneringen met gemockte `fetch` en `rpc`: Telegram geeft 403 "bot was blocked" → `notitie_bel_resultaat(id, false, 'bot was blocked…')` (*RF5*); zonder juiste Bearer → 401 en geen `rpc`.
  - Route-test webhook: verkeerde geheime header → 200 en geen `rpc` (*RF2*); knop uit onbekend gesprek → geen `notitie_afvinken`.
- [ ] **Step 2: `npm test -- src/lib/telegram`** — Expected: FAIL (module bestaat niet).
- [ ] **Step 3: Implementeer** `bel.ts` en de twee routes (`runtime = 'nodejs'`, Telegram via `fetch('https://api.telegram.org/bot'+token+'/<methode>')`; token nooit loggen).
- [ ] **Step 4: `npm test -- src/lib/telegram`** — Expected: PASS. Daarna `npm test` en `npm run lint` — Expected: groen.
- [ ] **Step 5: Commit.**

### Task 3: BBQ Architect — notities in de takenlijst van Vandaag

**Files:**
- Create: `src/lib/today/notitie-taken.ts`, `src/lib/today/notitie-taken.test.ts`
- Modify: `src/lib/today/taken-samenvoegen.ts` (bron `notitie`, label "Notitie")
- Modify: `src/app/page.tsx` (notities ophalen en samenvoegen, zoals `wegzetTakenNaarTaken`)
- Modify: `src/components/dashboard/today/TakenLijst.tsx` alleen als de actie "Afvinken" een knop zonder `href` nodig heeft

**Interfaces:**
- Produces: `notitiesNaarTaken(n: {id; tekst; herinner_at: string|null; bel_fout: string|null}[], nu: Date): Taak[]` — urgentie `nu` als het moment voorbij is, `vandaag` als het vandaag is of geen moment heeft, anders `later`; `tijd` = "19:45" (Amsterdam) of leeg; `detail` = `bel_fout ? 'Telegram-bel werkt niet' : ''`; `actie` "Afvinken"; `onderwerp` `notitie:<id>`; `bron` `notitie`.

- [ ] **Step 1: Test** `notitiesNaarTaken`: voorbij → `nu`; vandaag 19:45 om 12:00 → `vandaag`, `tijd` "19:45"; zonder moment → `vandaag`; met `bel_fout` → detail gevuld (*RF5*); niets dubbel na `voegTakenSamen`.
- [ ] **Step 2: `npm test -- src/lib/today`** — Expected: FAIL.
- [ ] **Step 3: Implementeer** en koppel in `page.tsx`; afvinken via `supabase.rpc('notitie_afvinken', {p_org, p_id, p_bron:'app'})` en lijst verversen.
- [ ] **Step 4: `npm test`, `npm run lint`** — Expected: groen. Kijk Vandaag na in de preview met een proefnotitie (en haal die daarna weg).
- [ ] **Step 5: Commit.**

### Task 4: Souschef — notities, "Vandaag nog", Telegram koppelen en tint per stap

**Files (scratch-map van deze sessie):**
- Modify: `app/rekenen.js`, `test/rekenen.test.mjs`, `app/data.js`, `app/index.html`

**Interfaces:**
- Produces in `rekenen.js`:
  - `momentVoor(keuze: 'vanavond'|'morgenochtend'|'geen'|{datum: string; tijd: string}, nu: Date): string|null` — ISO met Amsterdamse offset, bv. `'2026-12-02T19:45:00+01:00'`; `'geen'` → null; ongeldige datum/tijd → gooit.
  - `notitieSql({org, sleutel, tekst, herinnerAt})`, `afvinkSql({org, id})`, `verzetSql({org, id})`, `koppelcodeSql({org})` — via `sqlTekst`, ids gecontroleerd als uuid, tekst 1–500.
  - `vandaagNog(notities, vandaag: string)` — open, met moment op of vóór `vandaag` (Amsterdam) of zonder moment; gesorteerd op moment, zonder moment achteraan.
- Produces in `data.js`: `leesNotities()` (open + gedaan laatste 7 dagen, met `bel_fout`), `maakNotitie(n, sleutel)`, `vinkAf(id)`, `zetMorgen(id)`, `koppelcode()`, `telegramStatus()` (gekoppeld ja/nee, `bel_aan`).

- [ ] **Step 1: Tests** in `rekenen.test.mjs`:
  - `momentVoor('vanavond', new Date('2026-12-02T11:00:00Z'))` → `'2026-12-02T19:45:00+01:00'`; `momentVoor('morgenochtend', new Date('2026-12-02T23:30:00Z'))` → `'2026-12-04T08:00:00+01:00'` (want 00:30 Amsterdam is al 3 dec) (*RF3*); `momentVoor('vanavond', new Date('2027-03-28T10:00:00Z'))` → `'2027-03-28T19:45:00+02:00'` (*RF3*); `{datum:'2026-02-31', tijd:'10:00'}` → gooit.
  - `notitieSql` met tekst `"Bel D'Hondt"` blijft één literal; lege tekst gooit.
  - `vandaagNog`: gedaan valt weg; morgen valt weg; zonder moment achteraan.
- [ ] **Step 2: `node --test test/*.test.mjs`** — Expected: FAIL op de nieuwe tests.
- [ ] **Step 3: Implementeer** `rekenen.js` en `data.js` (lezen via `lees()` met 10 s-klok; schrijven zonder klok, zoals bestellen).
- [ ] **Step 4: Pagina:**
  - Beginscherm: onder "Vandaag ophalen" een lijst "Vandaag nog" met per regel tijd, tekst, knop Gedaan; bij `bel_fout` een rode regel "Telegram-bel werkt niet: …" (*RF5*); link "+ Notitie".
  - Nieuw scherm `notitie`: tekstveld (+ microfoon via `dictation` waar beschikbaar), keuzeknoppen Vanavond 19:45 (verborgen na 19:30) / Morgenochtend 8:00 / Kies tijd / Niet, gouden knop Opslaan (één `crypto.randomUUID()` per scherm), overzicht open en afgevinkt (7 dagen).
  - Onderaan de pagina: "Telegram koppelen" → toont link `https://t.me/<botnaam>?start=<code>` als tekst én link, en de status (gekoppeld / bel aan of uit). De botnaam komt in `data.js` als constante `TELEGRAM_BOT` (in te vullen in Task 6).
  - Werklijst: klassen `stap-1..4` op de vier `.blok`s met de tint en 2px-rand uit de spec; het label in de randkleur; ook op het keukenscherm.
- [ ] **Step 5: Proefpagina** (zoals bij de vorige bouw: tijdelijk `mock.html` met een nep-koppeling die het echte antwoordformaat teruggeeft): notitie maken → staat in "Vandaag nog"; Gedaan → weg; twee keer tikken op Opslaan → één notitie; tint zichtbaar op werklijst en keukenscherm. Daarna `mock.html` weghalen.
- [ ] **Step 6: `node --test test/*.test.mjs`** — Expected: alles groen.

### Task 5: Souschef — chatbalk

**Files:** `app/rekenen.js`, `app/chat.js` (nieuw, pagina-logica van de balk), `test/rekenen.test.mjs`, `app/index.html`

**Interfaces:**
- Produces in `rekenen.js`:
  - `GEREEDSCHAP` — vier definities `{name, description, inputSchema}`: `lees_bestellingen {van, tot}` (YYYY-MM-DD, hooguit 31 dagen), `lees_werklijst {dag}`, `lees_notities {}`, `stel_notitie_voor {tekst, moment: 'vanavond'|'morgenochtend'|'geen'|'YYYY-MM-DDTHH:MM'}`.
  - `controleerGereedschap(naam, input): {ok: true, input} | {ok: false, fout: string}` — onbekende naam → fout "Dat kan ik nog niet: dat komt in een volgende versie." (*RF4*); ongeldige datum, bereik > 31 dagen, tekst leeg/>500, moment in een ander formaat → fout met uitleg.
  - `chatPrompt({vandaag, dagNaam})` — systeeminstructie in het Nederlands: rol souschef van Hop & Bites, alleen deze gereedschappen, nooit beweren dat iets gewijzigd is, notities alleen voorstellen via `stel_notitie_voor`, kort antwoorden.
- Produces in `chat.js`: `startChat({sample, data, toonVoorstel})` dat per vraag `sample(berichten, {tools, cache:false, onText})` aanroept; elke `execute` gaat eerst door `controleerGereedschap`; `stel_notitie_voor` toont een "Klopt dit?"-kaartje (tekst en moment aanpasbaar, Ja / Nee) en geeft aan Claude terug "voorstel getoond, wacht op Mathijs". Pas bij Ja: `maakNotitie`.

- [ ] **Step 1: Tests** voor `controleerGereedschap`: `wijzig_bestelling` → fout met "volgende versie" (*RF4*); `lees_bestellingen {van:'2026-12-01', tot:'2027-02-01'}` → fout; `stel_notitie_voor {tekst:'', moment:'vanavond'}` → fout; `stel_notitie_voor {tekst:'groothandel', moment:'2026-12-02T19:45'}` → ok.
- [ ] **Step 2: `node --test test/*.test.mjs`** — Expected: FAIL.
- [ ] **Step 3: Implementeer** `rekenen.js`-deel en `chat.js`; balk onderaan elk telefoonscherm (niet op het keukenscherm): invoer, microfoon (`dictation`), verstuurknop; antwoorden als tekst onder elkaar; knop Voorlezen per antwoord (`tts`); foutcodes van `sample` (`not_granted`, `rate_limited`, rest) in het Nederlands.
- [ ] **Step 4: Proefpagina** met een nep-`sample` die een gereedschapsaanroep doet: vraag "wat moet ik zaterdag snijden" → `lees_werklijst` aangeroepen, antwoord getoond; "zet Miranda op alleen vlees" → nep-Claude roept `wijzig_bestelling` aan → pagina weigert, niets in de database (*RF4*); "vanavond groothandel" → kaartje, Ja → notitie staat in "Vandaag nog". Daarna `mock.html` weghalen.
- [ ] **Step 5: `node --test test/*.test.mjs`** — Expected: alles groen.

### Task 6: Livegang

Alleen met Mathijs erbij; elke stap met gevolgen buiten deze map pas na zijn ja.

- [ ] **Step 1: Bot.** Mathijs maakt bij @BotFather de bot "Souschef" en geeft de botnaam; de sleutel zet hij zelf in Vercel als `TELEGRAM_BOT_TOKEN` (of geeft akkoord dat ik het doe via de Vercel-koppeling, zonder de waarde in de chat te zetten).
- [ ] **Step 2: Geheimen.** Ik maak `TELEGRAM_WEBHOOK_SECRET` en `HERINNERING_SECRET` (32 willekeurige tekens), zet ze na akkoord in Vercel (productie) en `HERINNERING_SECRET` ook in de kluis van Supabase (`vault.create_secret`).
- [ ] **Step 3: PR en deploy.** PR van `feat/souschef-notities` → `main`; na Mathijs' akkoord mergen; controleer dat de deploy niet door `scripts/deploypoort.mjs` wordt overgeslagen en noteer het productieadres.
- [ ] **Step 4: Webhook.** `setWebhook` met `url = <productieadres>/api/telegram/webhook`, `secret_token`, `allowed_updates = ["message","callback_query"]`. Expected: `{"ok":true}`.
- [ ] **Step 5: Souschef publiceren** met `TELEGRAM_BOT` ingevuld en capability `dictation` erbij (naast `mcp`, `sample`, `tts`, `db`). Mathijs tikt "Telegram koppelen" → in Telegram Start → antwoord "Gekoppeld".
- [ ] **Step 6: Proefronde.** `POST <productie>/api/telegram/herinneringen?proef=1` met de Bearer — Expected: lijst zonder versturen. Dan `bel_aan = true`.
- [ ] **Step 7: Klokje als laatste.** `create extension if not exists pg_cron; create extension if not exists pg_net;` en `cron.schedule('souschef-bel', '*/5 * * * *', …net.http_post(url, headers met Bearer uit vault)…)`.
- [ ] **Step 8: Eind-tot-eind.** Mathijs maakt een notitie "proef" met moment over 6 minuten → binnen 11 minuten een bericht; Gedaan → afgevinkt in souschef en op Vandaag. Daarna de proefnotitie verwijderen.
- [ ] **Step 9: Uitzetten kan altijd:** zet in de overdracht hoe: `update telegram_koppeling set bel_aan = false` of `select cron.unschedule('souschef-bel')`.
