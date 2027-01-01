# Lokale voorraadproef voor samengestelde pakketten

**Status | voorstel voor review.** De proef draait in een lege PostgreSQL-database in het geheugen. Alle producten, reserveringen en organisaties zijn fictief. Deze map bevat geen uitrolbare migratie.

Een doos van 2.500 g mag bij 2.499 g voorraad niet meer beschikbaar zijn. Twee restjes van verschillende producten leveren geen portie op. Als twee verschillende smaken verplicht zijn, leveren twee porties van dezelfde smaak geen doos op.

## Herhalen

Gebruik Node.js 24 en een lokale werkkopie met de twee onderstaande commits. De keuzevakken staan op de aparte tak `feat/keuzevakken`. Als de commit ontbreekt, haal die tak eerst op met `git fetch origin feat/keuzevakken`. Ga naar de hoofdmap van de repository en gebruik een lege tijdelijke map.

```bash
set -eu
proefmap="$(mktemp -d)"
cp docs/voorraadproef/{proef.mjs,fixture.sql,voorstel.sql} "$proefmap/"
git show 68efcb1a74ce28e1dc71a30cafb419d011fa10fe:supabase/migrations/20261026120000_winkel_keuzevakken.sql > "$proefmap/keuze.sql"
git show 3b9f1050bcbd62c8c460deab3f24c804e11e5cf4:supabase/migrations/20261202120000_toonbank_bestellingen.sql > "$proefmap/producten.sql"
(
  cd "$proefmap"
  npm install --prefix . --ignore-scripts --no-save --no-audit --no-fund @electric-sql/pglite@0.3.15
  node proef.mjs keuze.sql producten.sql
)
```

De tester laadt uitsluitend de functies `winkel_vrij_artikelen` en `winkel_vrij_producten` uit deze twee bronbestanden. Het tweede bestand bevat de latere reserveringsregel voor bestellingen. De proef gebruikt geen Supabase-URL, omgevingsbestand of sleutel.

## Uitkomst van de proef

| Proef op PostgreSQL 17.5 | Aantal | Uitkomst |
| --- | ---: | --- |
| Gerichte gevallen | 46 | Alle verwachtingen kloppen, ook bij vier decimalen, negatieve voorraad, quota, lege vakken en reserveringen. |
| Vaste pakketten rond de grens | 3.773 | De referentie wijkt 616 keer af. Het voorstel wijkt 0 keer af. |
| Keuzevakken met restjes | 512 | Komt overeen met alle mogelijke selecties in de proef. |
| Overlap met een exacte berekening | 512 | Komt overeen met het uitproberen van de mogelijke dozen. |
| Drie gekruiste vakken met verschillende porties | 64 | Alle 64 kloppen, ook de 42 eerder gemiste combinaties. |
| Vier gekruiste vakken met verschillende porties | 81 | Alle 81 kloppen, ook de 29 eerder gemiste combinaties. |

De opzettelijk lastige proefgevallen zijn geen steekproef van werkelijke verkopen. De 4.988 getoetste gevallen komen overeen met de voor deze proef verwachte uitkomst. Buiten de gedekte keuzes kunnen ingewikkelde combinaties een te lage uitkomst geven.

## Werking en grenzen

- **Vaste vakken.** Tel per product eerst alle regels samen en deel met exacte gehele deling op `numeric`. Bewaar de volgorde van tekorten. De uiteindelijke teller blijft binnen de grenzen van een niet-negatieve PostgreSQL-integer.
- **Afzonderlijke keuzevakken.** Tel per optie alleen hele porties. Voor verschillende smaken controleert de proef hoeveel keuzes na het weglaten van de grootste voorraden nog mogelijk zijn. Identieke vakken verdelen samen dezelfde voorraad.
- **Gedeelde voorraad.** Bij gelijke porties, een vaste afname in hele porties en hooguit zes verschillende groepen controleert de query alle niet-lege deelgroepen, maximaal 63. Iedere groep moet genoeg porties hebben in de gezamenlijke opties. Een verplicht verschillende optie mag hooguit één keer per vak en doos meetellen. Producten met een vaste afname betalen die uit dezelfde voorraad.
- **Ongelijke porties.** Twee extra gevallen hebben een gerichte berekening. Bij dezelfde toegestane opties en in elkaar passende portiematen gaan de grootste porties voor. Bij twee groepen met één gedeelde optie vult die optie alleen de tekorten aan. Beide berekeningen vereisen dat herhaling mag of dat er per vak één keuze is.
- **Gesloten ring van drie tot zes vakken.** Ieder vak vraagt één portie uit twee producten. Ieder product komt in precies twee vakken voor. Er is geen vaste afname en de voorraad is bekend. Bij een bovengrens tot en met 24 dozen zijn er maximaal 325 verdelingen van het eerste vak. Gebruik daarna het restant uit het vorige vak eerst, want dat product komt verderop niet terug. Het laatste vak maakt de cirkel rond met het bewaarde restant van het eerste product. Alleen wie alle vakken langs is geweest komt in aanmerking. Bij twee losse ringen of een hogere bovengrens blijft de algemene regel gelden. De proef omvat drie tot zes vakken en een voorbeeld met twee losse ringen.
- **Complexe overlap.** Vergelijk twee haalbare scenario’s. In het ene reserveren we per gedeeld product de grootste mogelijke afname. In het andere vullen we de keuzevakken geheel uit de overige producten. Dat kan verkoopbare combinaties missen. De huidige signatuur geeft geen apart signaal over deze onzekerheid. Laat zulke pakketten handmatig controleren en sluit ze uit van automatische acties totdat die signalering is uitgewerkt.
- **Onbekende voorraad.** De bestaande afspraak blijft gelden. Een keuzevak met een niet bijgehouden optie levert geen grens. Het getal geeft geen garantie dat iedere specifieke klantkeuze past. Controleer de werkelijk gekozen producten bij het bestellen.

## Terugweg en review

`voorstel.sql` begint een transactie en controleert de proefmarkering en de verwachte vorm van de functie. Alleen de tester gebruikt die markering. Daarop volgt `CREATE OR REPLACE` met dezelfde signatuur. De tester onderbreekt de uitvoering vlak voor `ROLLBACK`, toetst berekeningen, de afwijzing van een tweede organisatie en ongewijzigde metadata inclusief eigenaar, rechten, zoekpad en aanroepmodus. Na de terugdraaiing vergelijkt hij de volledige oude definitie, metadata en alle oude uitkomsten. De organisatiefunctie in `fixture.sql` is een testdubbel.

Voor een echte migratie zijn nog een vergelijking met de dan geldige bron, een geïsoleerde integratieproef met de volledige rechtenstructuur, twee gelijktijdige bestellingen voor de laatste doos, controle van de responstijd en overeenstemming met kassa en website nodig. Controleer daarbij ook de bestaande quotumregel voor de status `bestelling`. De voorstelcode bewaart de referentieregel voor betaalde en nog lopende reserveringen. Bewaar voor een latere uitrol de volledige voorafgaande functiedefinitie en rechten in de besloten testomgeving en verifieer de terugweg opnieuw. Neem deze proefbestanden niet op in een automatisch migratiepad.
