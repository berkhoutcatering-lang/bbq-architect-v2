#!/bin/bash
# Lokale databasetest voor het kantoor. Alleen op een eigen, lege Postgres 16
# (nooit op live, nooit op dev). Bouwt een testdatabase uit stubs + de echte
# migraties van de ontvangst, en draait daarna de tests.
#   PGHOST=/tmp PGPORT=5499 supabase/tests/lokaal/draai.sh
set -eo pipefail
cd "$(dirname "$0")/../../.."
P="psql -U ${PGUSER:-postgres} -q -v ON_ERROR_STOP=1"
# Vingerafdruk van alle kantoorfuncties (met rechten) en van de tabellen die migratie 2 raakt.
vingerafdruk() {
  $P -d "$1" -At -c "select md5(string_agg(x, '|' order by x)) from (
    select pg_get_functiondef(oid) || coalesce(proacl::text, '') x from pg_proc where pronamespace = 'public'::regnamespace and proname like 'kantoor%'
    union all select pg_get_triggerdef(t.oid) from pg_trigger t join pg_class c on c.oid = t.tgrelid where not t.tgisinternal and (c.relname like 'kantoor%' or c.relname like 'voorraad_invoer%')
    union all select table_name || '.' || column_name || data_type from information_schema.columns where table_schema = 'public' and (table_name like 'kantoor%' or table_name like 'voorraad_invoer%')) s"
}
bouw() {
$P -d postgres -c "set client_min_messages = warning" -c "drop database if exists $1" -c "create database $1" >/dev/null
$P -d $1 -f supabase/tests/lokaal/00_supabase_stub.sql -f supabase/tests/lokaal/01_basis_stub.sql -f supabase/tests/lokaal/02_winkel_stub.sql >/dev/null
for m in 20260527020000_inkoop_orders 20260928120000_winkelvoorraad_logboek 20260928140000_voorraad_invoer \
         20260928140100_voorraad_invoer_btw 20261220120000_kantoor_ketens 20261220150000_kantoor_ontvangst \
         20261220190000_kantoor_receptie 20261221010000_kantoor_opdrachten 20261221200000_kantoor_dossiers 20261221210000_kantoor_plafond 20261228090000_leveranciers_identiteit 20261229090000_kantoor_een_stand; do
  if [ "$m" = 20261229090000_kantoor_een_stand ]; then
    voorstand=$(vingerafdruk "$1")
    # Net als live: een testketting die nog op echt staat terwijl drank op schaduw staat.
    $P -d $1 -c "insert into kantoor_ketens (organization_id, soort, bron_type, bron_id, titel, status, plan, modus) values ('00000000-0000-0000-0000-00000000000b','drank','test',gen_random_uuid(),'oud-echt','wacht_op_jou','{}','echt')"
  fi
  $P -d $1 -1 -f "supabase/migrations/$m.sql" >/dev/null 2>&1 || { echo "migratie $m faalt"; exit 1; }
  if [ "$m" = 20261221200000_kantoor_dossiers ]; then voor=$(vingerafdruk "$1"); fi
done
# Tweede keer: de nieuwe migratie moet herhaalbaar zijn.
for m in 20261221200000_kantoor_dossiers 20261221210000_kantoor_plafond 20261228090000_leveranciers_identiteit 20261229090000_kantoor_een_stand; do $P -d $1 -1 -f supabase/migrations/$m.sql >/dev/null 2>&1 || { echo "migratie $m niet herhaalbaar"; exit 1; }; done
}
bouw kantoor_proef
if [ "$($P -d kantoor_proef -At -c "select modus from kantoor_ketens where titel = 'oud-echt'")" = schaduw ]; then echo "GESLAAGD: Stand: de migratie zet een achtergebleven ketting op schaduw"; else echo "MISLUKT: achtergebleven ketting staat nog op echt"; exit 1; fi
uit=$(mktemp); trap 'rm -f "$uit"' EXIT
fout=0
for t in supabase/tests/lokaal/*.test.sql; do
  $P -d kantoor_proef -f "$t" >"$uit" 2>&1 || fout=1
  grep -E "GESLAAGD|MISLUKT|ERROR" "$uit" | sed 's/^.*NOTICE:  //' || true
done
bash supabase/tests/lokaal/gelijktijdig.sh kantoor_proef || fout=1
# De terugweg van het plafond: weigert als er al geboekt is, en brengt op een
# verse database precies terug wat migratie 1 achterliet.
terug=supabase/terugweg/20261221210000_kantoor_plafond_terug.sql
if $P -d kantoor_proef -f $terug >/dev/null 2>&1; then echo "MISLUKT: terugweg draait terwijl er al geboekt is"; fout=1; else echo "GESLAAGD: Terugweg: weigert zolang er al geboekt of gekoppeld is"; fi
bouw kantoor_proef_terug
$P -d kantoor_proef_terug -f supabase/terugweg/20261229090000_kantoor_een_stand_terug.sql >/dev/null 2>"$uit" || { cat "$uit"; echo "MISLUKT: terugweg stand draait niet"; fout=1; }
if [ "$(vingerafdruk kantoor_proef_terug)" = "$voorstand" ]; then echo "GESLAAGD: Terugweg stand: alles weer als ervoor"; else echo "MISLUKT: terugweg stand laat verschil achter"; fout=1; fi
$P -d kantoor_proef_terug -f $terug >/dev/null 2>"$uit" || { cat "$uit"; echo "MISLUKT: terugweg plafond draait niet"; fout=1; }
if [ "$(vingerafdruk kantoor_proef_terug)" = "$voor" ]; then echo "GESLAAGD: Terugweg: functies, rechten, kolommen en triggers zijn weer als na migratie 1"; else echo "MISLUKT: terugweg plafond laat verschil achter"; fout=1; fi
$P -d postgres -c "drop database if exists kantoor_proef_terug" >/dev/null 2>&1
exit $fout
