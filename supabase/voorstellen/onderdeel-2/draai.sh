#!/bin/bash
# Test het databasevoorstel van onderdeel 2 op een eigen Postgres (nooit op live).
# Eerst de keten van onderdeel 1, dan het voorstel (twee keer), de tests en de terugweg.
#   PGHOST=/tmp/pg PGPORT=5499 supabase/voorstellen/onderdeel-2/draai.sh
set -e
cd "$(dirname "$0")/../../.."
case "${PGHOST:-}" in /*|localhost|127.0.0.1) ;; *) echo "alleen op een eigen Postgres: zet PGHOST"; exit 1 ;; esac
bash supabase/tests/lokaal/draai.sh | tee /tmp/deel1.uit
if grep -qE 'MISLUKT|ERROR' /tmp/deel1.uit; then echo 'MISLUKT: onderdeel 1'; exit 1; fi
D=supabase/voorstellen/onderdeel-2
P="psql -U ${PGUSER:-postgres} -q -v ON_ERROR_STOP=1 -d kantoor_proef"
$P -c "create table if not exists public.personeel (id uuid primary key default gen_random_uuid(), organization_id uuid references public.organizations(id), naam text not null)"
for m in 20261220180000_product_paspoort 20261220190000_kantoor_concepten 20261220190000_studio_bronnen; do $P -1 -f supabase/migrations/$m.sql >/dev/null 2>&1; done
schema() { pg_dump -U "${PGUSER:-postgres}" -s kantoor_proef | grep -vE '^(--|\\(un)?restrict|$)'; }
schema > /tmp/voor.sql
$P -1 -f $D/voorstel.sql >/dev/null 2>&1
$P -1 -f $D/voorstel.sql >/dev/null 2>&1 && echo "GESLAAGD: Voorstel: twee keer draaien kan geen kwaad"
schema > /tmp/na.sql
# Alleen toevoegen: van het oude schema mag geen regel weg zijn (los van een komma aan het eind).
if diff <(sed 's/,$//' /tmp/voor.sql) <(sed 's/,$//' /tmp/na.sql) | grep -q '^<'; then echo "MISLUKT: er is iets bestaands veranderd"; exit 1; else echo "GESLAAGD: Voorstel: alleen toegevoegd, niets veranderd of weg"; fi
# De uitslag van psql zelf telt, niet die van het filter erachter.
$P -f $D/test.sql > /tmp/test.uit 2>&1 && ok=1 || ok=0
grep -E "GESLAAGD|MISLUKT|ERROR" /tmp/test.uit | sed 's/^.*NOTICE:  //'
[ $ok = 1 ] || { echo "MISLUKT: de tests stopten"; exit 1; }
$P -1 -f $D/terug.sql >/dev/null 2>&1
schema > /tmp/terug.sql
diff -q /tmp/voor.sql /tmp/terug.sql >/dev/null && echo "GESLAAGD: Terugweg: het schema is weer precies zoals ervoor" || { echo "MISLUKT: terugweg"; diff /tmp/voor.sql /tmp/terug.sql | head; exit 1; }
