#!/bin/bash
# Test de databasevoorstellen van onderdeel 3 op een eigen Postgres (nooit op live).
# Eerst onderdeel 1, dan voorstel 2 (om botsende namen te zien), dan elk blok: twee keer
# draaien, alleen toegevoegd, de tests, en na de terugweg weer precies het oude schema.
#   PGHOST=/tmp/pg PGPORT=5499 supabase/voorstellen/onderdeel-3/draai.sh
set -e
cd "$(dirname "$0")/../../.."
case "${PGHOST:-}" in /*|localhost|127.0.0.1) ;; *) echo "alleen op een eigen Postgres: zet PGHOST"; exit 1 ;; esac
bash supabase/tests/lokaal/draai.sh > /tmp/deel1.uit
if grep -qE 'MISLUKT|ERROR|migratie .* faalt' /tmp/deel1.uit; then echo 'MISLUKT: onderdeel 1'; exit 1; fi
P="psql -U ${PGUSER:-postgres} -q -v ON_ERROR_STOP=1 -d kantoor_proef"
$P -c "create table if not exists public.personeel (id uuid primary key default gen_random_uuid(), organization_id uuid references public.organizations(id), naam text not null)"
for m in 20261220180000_product_paspoort 20261220190000_kantoor_concepten 20261220190000_studio_bronnen; do $P -1 -f supabase/migrations/$m.sql >/dev/null 2>&1; done
$P -1 -f supabase/voorstellen/onderdeel-2/voorstel.sql >/dev/null 2>&1
schema() { pg_dump -U "${PGUSER:-postgres}" -s kantoor_proef | grep -vE '^(--|\\(un)?restrict|$)'; }
fout=0
for D in supabase/voorstellen/onderdeel-3/blok-*; do
    b=$(basename "$D")
    schema > /tmp/voor.sql
    $P -1 -f "$D/voorstel.sql" > /tmp/v.uit 2>&1 || { echo "MISLUKT: $b voorstel"; grep ERROR /tmp/v.uit; exit 1; }
    $P -1 -f "$D/voorstel.sql" >/dev/null 2>&1 && echo "GESLAAGD: $b: twee keer draaien kan geen kwaad" || { echo "MISLUKT: $b niet herhaalbaar"; exit 1; }
    schema > /tmp/na.sql
    if diff <(sed 's/,$//' /tmp/voor.sql) <(sed 's/,$//' /tmp/na.sql) | grep -q '^<'; then echo "MISLUKT: $b verandert iets bestaands"; exit 1; else echo "GESLAAGD: $b: alleen toegevoegd"; fi
    $P -f "$D/test.sql" > /tmp/test.uit 2>&1 && ok=1 || ok=0
    grep -E "GESLAAGD|MISLUKT|ERROR" /tmp/test.uit | sed "s/^.*NOTICE:  GESLAAGD:/GESLAAGD: $b:/"
    [ $ok = 1 ] || { echo "MISLUKT: $b: de tests stopten"; fout=1; }
    $P -1 -f "$D/terug.sql" >/dev/null 2>&1
    schema > /tmp/terug.sql
    diff -q /tmp/voor.sql /tmp/terug.sql >/dev/null && echo "GESLAAGD: $b: na de terugweg is het schema weer gelijk" || { echo "MISLUKT: $b terugweg"; diff /tmp/voor.sql /tmp/terug.sql | head; exit 1; }
done
exit $fout
