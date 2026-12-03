# Gmail koppelen aan de souschef

Eén keer doen, ongeveer 15 minuten. Daarna kan de souschef facturen in je mail opzoeken
en, na jouw Ja, in het bonnenkistje zetten. Hij kan alleen lezen: geen mail versturen,
beantwoorden of weggooien.

## 1. Project maken bij Google

1. Ga naar <https://console.cloud.google.com> en log in met het Gmail-adres waar de facturen binnenkomen.
2. Bovenaan: projectkeuze → **Nieuw project**. Naam: `BBQ Architect`. **Maken**.
3. Zorg dat dit project bovenaan geselecteerd staat.

## 2. Gmail aanzetten

1. Menu (☰) → **API's en services** → **Bibliotheek**.
2. Zoek `Gmail API` → klik erop → **Inschakelen**.

## 3. Het toestemmingsscherm

1. Menu → **API's en services** → **OAuth-toestemmingsscherm** (heet soms **Google Auth Platform**). Klik **Aan de slag**.
2. App-naam: `BBQ Architect`. E-mail voor ondersteuning: jouw adres. **Volgende**.
3. Doelgroep: **Extern**. **Volgende**.
4. Contactgegevens: jouw adres. **Volgende**, vink akkoord aan, **Maken**.
5. Links **Toegang tot gegevens** (of **Bereiken**) → **Bereiken toevoegen** → vink aan:
   - `.../auth/userinfo.email`
   - `openid`
   - `.../auth/gmail.readonly` (zoek op `gmail.readonly`)

   **Bijwerken** → **Opslaan**.
6. Links **Doelgroep** → bij **Testgebruikers**: **Gebruikers toevoegen** → jouw Gmail-adres → **Opslaan**.
7. Links **Doelgroep** → bij **Publicatiestatus**: **App publiceren** → **Bevestigen**.

> Waarom publiceren: in de stand **Testen** laat Google de koppeling elke 7 dagen verlopen.
> Gepubliceerd blijft hij staan. Google controleert de app niet voor eigen gebruik; je ziet bij
> het koppelen alleen een waarschuwing dat de app niet geverifieerd is (zie hoofdstuk 6).

## 4. De sleutels maken

1. Links **Clients** → **Client maken**.
2. Type: **Webapplicatie**. Naam: `BBQ Architect`.
3. Bij **Geautoriseerde omleidings-URI's** drie keer **URI toevoegen**:
   - `https://bbq-architect-v2.vercel.app/api/google/terug`
   - `https://bbq-architect-v2-git-claude-souschef-ontwerp-hopbites.vercel.app/api/google/terug`
   - `http://localhost:3007/api/google/terug`
4. **Maken**. Je krijgt een **Client-ID** en een **Clientgeheim**. Laat dit venster open.

## 5. Sleutels in Vercel zetten

1. Ga naar <https://vercel.com> → project **bbq-architect-v2** → **Settings** → **Environment Variables**.
2. Voeg toe, met **Production** en **Preview** aangevinkt:
   - `GOOGLE_CLIENT_ID` = de Client-ID
   - `GOOGLE_CLIENT_SECRET` = het Clientgeheim
3. **Save**. Zeg het tegen Claude: die zet de test-versie opnieuw neer, zodat de sleutels gelezen worden.

Geef de sleutels niet in de chat; zet ze alleen in Vercel.

## 6. Koppelen

1. Open de souschef op je telefoon en vraag: *"Pak de laatste factuur van Veerbeek uit de mail."*
2. Er komt een kaartje **Gmail koppelen**. Tik op **Koppel Gmail**.
3. Kies je Gmail-adres. Google zegt dat de app niet geverifieerd is: tik **Geavanceerd** →
   **Ga naar BBQ Architect** (het is je eigen app).
4. Google vraagt of BBQ Architect je mail mag lezen. Laat het vinkje voor Gmail **aan** → **Doorgaan**.
5. Je komt terug in de souschef met: *Gmail is gekoppeld.*

Ontkoppelen kan altijd via <https://myaccount.google.com/permissions> → BBQ Architect → **Toegang verwijderen**.
