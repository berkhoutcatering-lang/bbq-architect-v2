# Alle zeven migraties samen controleren

Voer deze proef uit vanuit de hoofdmap van BBQ Architect. De opdrachten installeren niets blijvends. Het programma leest precies zeven bestanden uit supabase/migrations en slaat geen onbekende databaseversie over.

## Zonder netwerk

Gebruik Node 24 en de lokale testafhankelijkheid @electric-sql/pglite. Er is geen .env nodig. De proef maakt een lege database in het geheugen. Voor de versiecontrole van de voorraadfunctie gebruikt zij de meegeleverde nieuwe functiedefinitie als uitgangspunt. De proef voor de overgang vanaf de eerdere definitie staat apart in docs/voorraadproef/controle-vrij.mjs.

~~~sh
node docs/werkdag/installatie.mjs
~~~

De proef maakt minimale basistabellen en rollen aan. Daarna volgen in één transactie de zeven ongewijzigde migraties, controles van 23 publieke ingangen en negen afgeschermde tabellen, de voorraadsignatuur en rechten, het mailregister, de website-trigger en het openen van een lege werkdag met een fictieve beheerder. Na ROLLBACK wordt de uitgangssituatie opnieuw gecontroleerd. De afzonderlijke functionele proeven blijven nodig.

## Lokaal PostgreSQL met de bestaande winkelstructuur

Gebruik een tijdelijke ontwikkelmachine met PostgreSQL 15 of nieuwer, de normale Supabase-rollen, auth.uid en een lege kopie van het schema van vóór v9. Neem de bestaande functies, eigenaars en toekenningen mee, zonder winkelgegevens, accounts of productie-instellingen. Gebruik een lokale Linux-ontwikkelomgeving met het commando psql in PATH. De aanroep gebruikt uitsluitend Unix-socket /var/run/postgresql op poort 5432, database hb_werkdag_test, onder de huidige systeemgebruiker. Die gebruiker heeft daar migratierechten nodig. Er is geen invoer voor hostnaam, wachtwoord, verbindings-URL of het behouden van wijzigingen.

~~~sh
node docs/werkdag/installatie.mjs --psql
~~~

Dit controleert ook de aanwezigheid van de bestaande kassafuncties, btw-verdeling, bestel- en voorraadfuncties. Daarna volgt dezelfde migratievolgorde en controle van rollen, tabellen, trigger en register. In deze modus wordt geen beheerder ingevoerd. Bij succes draait de transactie terug. Bij een fout stopt psql en sluit de transactie zonder commit. Controleer bij een melding de uitgangsversie. Wijzig geen versiebewaking om een fout te omzeilen.

| Volgorde | Bestand |
| --- | --- |
| 1 | 20270101120000_inpakontvangst.sql |
| 2 | 20270101121000_weekendmail.sql |
| 3 | 20270101121500_voorraad_grenzen.sql |
| 4 | 20270101123000_weekpakket.sql |
| 5 | 20270101130000_keukenboek.sql |
| 6 | 20270101131000_werkdag.sql |
| 7 | 20270101132000_mailhistorie.sql |

De proef stuurt geen mail, plaatst geen aanbod en start geen tijdtaak. Een werkelijke belastingproef met twee gelijktijdige verbindingen, testbestelling en kassabon hoort in een aparte acceptatieomgeving. De gewone migratieroute blijft verantwoordelijk voor een eventuele latere installatie.
