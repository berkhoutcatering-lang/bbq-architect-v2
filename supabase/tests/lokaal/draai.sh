#!/bin/bash
# Lokale databasetest voor het kantoor. Alleen op een eigen, lege Postgres 16
# (nooit op live, nooit op dev). Bouwt een testdatabase uit stubs + de echte
# migraties van de ontvangst, en draait daarna de tests.
#   PGHOST=/tmp PGPORT=5499 supabase/tests/lokaal/draai.sh
set -eo pipefail
cd "$(dirname "$0")/../../.."
P="psql -U ${PGUSER:-postgres} -q -v ON_ERROR_STOP=1"
$P -d postgres -c "drop database if exists kantoor_proef" -c "create database kantoor_proef" >/dev/null
$P -d kantoor_proef -f supabase/tests/lokaal/00_supabase_stub.sql -f supabase/tests/lokaal/01_basis_stub.sql -f supabase/tests/lokaal/02_winkel_stub.sql >/dev/null
# Vingerafdruk van alle kantoorfuncties (met rechten) en van de tabellen die migratie 2 raakt.
vingerafdruk() {
  $P -d kantoor_proef -At -c "select md5(string_agg(x, '|' order by x)) from (
    select pg_get_functiondef(oid) || coalesce(proacl::text, '') x from pg_proc where pronamespace = 'public'::regnamespace and proname like 'kantoor%'
    union all select table_name || '.' || column_name || data_type from information_schema.columns where table_schema = 'public' and (table_name like 'kantoor%' or table_name like 'voorraad_invoer%')) s"
}
for m in 20260527020000_inkoop_orders 20260928120000_winkelvoorraad_logboek 20260928140000_voorraad_invoer \
         20260928140100_voorraad_invoer_btw 20261220120000_kantoor_ketens 20261220150000_kantoor_ontvangst \
         20261220190000_kantoor_receptie 20261221010000_kantoor_opdrachten 20261221200000_kantoor_dossiers 20261221210000_kantoor_plafond 20261228090000_leveranciers_identiteit; do
  $P -d kantoor_proef -1 -f "supabase/migrations/$m.sql" >/dev/null 2>&1 || { echo "migratie $m faalt"; exit 1; }
  if [ "$m" = 20261221200000_kantoor_dossiers ]; then voor=$(vingerafdruk); fi
done
# Tweede keer: de nieuwe migratie moet herhaalbaar zijn.
for m in 20261221200000_kantoor_dossiers 20261221210000_kantoor_plafond 20261228090000_leveranciers_identiteit; do $P -d kantoor_proef -1 -f supabase/migrations/$m.sql >/dev/null 2>&1 || { echo "migratie $m niet herhaalbaar"; exit 1; }; done
uit=$(mktemp); trap 'rm -f "$uit"' EXIT
fout=0
for t in supabase/tests/lokaal/*.test.sql; do
  $P -d kantoor_proef -f "$t" >"$uit" 2>&1 || fout=1
  grep -E "GESLAAGD|MISLUKT|ERROR" "$uit" | sed 's/^.*NOTICE:  //' || true
done
# De terugweg van het plafond moet precies terugbrengen wat migratie 1 achterliet.
$P -d kantoor_proef -f supabase/terugweg/20261221210000_kantoor_plafond_terug.sql >/dev/null 2>"$uit" || { cat "$uit"; echo "MISLUKT: terugweg plafond draait niet"; fout=1; }
if [ "$(vingerafdruk)" = "$voor" ]; then echo "GESLAAGD: Terugweg: functies, rechten en kolommen zijn weer als na migratie 1"; else echo "MISLUKT: terugweg plafond laat verschil achter"; fout=1; fi
exit $fout
