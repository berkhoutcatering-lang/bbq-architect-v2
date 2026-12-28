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
    union all select pg_get_triggerdef(t.oid) from pg_trigger t join pg_class c on c.oid = t.tgrelid where not t.tgisinternal and (c.relname like 'kantoor%' or c.relname like 'voorraad_invoer%' or c.relname = 'organization_members')
    union all select table_name || '.' || column_name || data_type || is_nullable from information_schema.columns where table_schema = 'public' and (table_name like 'kantoor%' or table_name like 'voorraad_invoer%')) s"
}
bouw() {
$P -d postgres -c "set client_min_messages = warning" -c "drop database if exists $1" -c "create database $1" >/dev/null
$P -d $1 -f supabase/tests/lokaal/00_supabase_stub.sql -f supabase/tests/lokaal/01_basis_stub.sql -f supabase/tests/lokaal/02_winkel_stub.sql -f supabase/tests/lokaal/03_schap_stub.sql >/dev/null
for m in 20260527020000_inkoop_orders 20260926120000_concept_inkoop_orders_vakje 20260928120000_winkelvoorraad_logboek 20260928140000_voorraad_invoer \
         20260928140100_voorraad_invoer_btw 20261220120000_kantoor_ketens 20261220150000_kantoor_ontvangst \
         20261220190000_kantoor_receptie 20261221010000_kantoor_opdrachten 20261221200000_kantoor_dossiers 20261221210000_kantoor_plafond 20261228090000_leveranciers_identiteit 20261229090000_kantoor_een_stand 20261230090000_kantoor_uitpakken_schaduw 20261231090000_kantoor_opslag 20270101090000_kantoor_tellen 20270102090000_kantoor_inhoud 20270103100000_kantoor_terugdraaien 20270104090000_kantoor_teller 20270105090000_kantoor_schap; do
  if [ "$m" = 20261229090000_kantoor_een_stand ]; then
    voorstand=$(vingerafdruk "$1")
    # Net als live: een testketting die nog op echt staat terwijl drank op schaduw staat.
    $P -d $1 -c "insert into kantoor_ketens (organization_id, soort, bron_type, bron_id, titel, status, plan, modus) values ('00000000-0000-0000-0000-00000000000b','drank','test',gen_random_uuid(),'oud-echt','wacht_op_jou','{}','echt')" \
      -c "insert into organizations (id, name) values ('00000000-0000-0000-0000-00000000005e','Stand')" -c "insert into kantoor_dossiers (organization_id, modus) values ('00000000-0000-0000-0000-00000000005e','echt')"
  fi
  if [ "$m" = 20261230090000_kantoor_uitpakken_schaduw ]; then vooruitpak=$(vingerafdruk "$1"); fi
  if [ "$m" = 20261231090000_kantoor_opslag ]; then vooropslag=$(vingerafdruk "$1"); fi
  if [ "$m" = 20270101090000_kantoor_tellen ]; then voortellen=$(vingerafdruk "$1"); fi
  if [ "$m" = 20270102090000_kantoor_inhoud ]; then voorinhoud=$(vingerafdruk "$1"); fi
  if [ "$m" = 20270103100000_kantoor_terugdraaien ]; then voorterug=$(vingerafdruk "$1"); fi
  if [ "$m" = 20270104090000_kantoor_teller ]; then voorteller=$(vingerafdruk "$1"); fi
  if [ "$m" = 20270105090000_kantoor_schap ]; then voorschap=$(vingerafdruk "$1"); fi
  $P -d $1 -1 -f "supabase/migrations/$m.sql" >/dev/null 2>&1 || { echo "migratie $m faalt"; exit 1; }
  if [ "$m" = 20261221200000_kantoor_dossiers ]; then voor=$(vingerafdruk "$1"); fi
done
# Tweede keer: de nieuwe migratie moet herhaalbaar zijn.
for m in 20261221200000_kantoor_dossiers 20261221210000_kantoor_plafond 20261228090000_leveranciers_identiteit 20261229090000_kantoor_een_stand 20261230090000_kantoor_uitpakken_schaduw 20261231090000_kantoor_opslag 20270101090000_kantoor_tellen 20270102090000_kantoor_inhoud 20270103100000_kantoor_terugdraaien 20270104090000_kantoor_teller 20270105090000_kantoor_schap; do $P -d $1 -1 -f supabase/migrations/$m.sql >/dev/null 2>&1 || { echo "migratie $m niet herhaalbaar"; exit 1; }; done
}
bouw kantoor_proef
if [ "$($P -d kantoor_proef -At -c "select (select modus from kantoor_ketens where titel = 'oud-echt') || (select modus from kantoor_dossiers) || (select modus from kantoor_kettingsoorten where soort = 'levering')")" = schaduwschaduwschaduw ]; then echo "GESLAAGD: Stand: de migratie zet een achtergebleven ketting en dossier op schaduw, en levering begint op schaduw"; else echo "MISLUKT: na de migratie staat er nog iets op echt"; exit 1; fi
uit=$(mktemp); trap 'rm -f "$uit"' EXIT
fout=0
for t in supabase/tests/lokaal/*.test.sql; do
  $P -d kantoor_proef -f "$t" >"$uit" 2>&1 || fout=1
  grep -E "GESLAAGD|MISLUKT|ERROR" "$uit" | sed 's/^.*NOTICE:  //' || true
done
bash supabase/tests/lokaal/gelijktijdig.sh kantoor_proef || fout=1
# Stand: twee sessies tegelijk, en de migratie nog eens over een database die op echt staat.
O=00000000-0000-0000-0000-00000000005e
w() { $P -d kantoor_proef -At -c "$1"; }
eis() { if [ "$1" = "$2" ]; then echo "GESLAAGD: $3"; else echo "MISLUKT: $3 (kreeg $1, wil $2)"; fout=1; fi; }
w "insert into kantoor_kettingsoorten (soort, modus) values ('race', 'echt')"
$P -d kantoor_proef -c "begin" -c "insert into kantoor_ketens (organization_id, soort, bron_type, bron_id, titel, status, plan, modus) values ('$O','race','test',gen_random_uuid(),'race','wacht_op_jou','{}','echt')" -c "select pg_sleep(1)" -c "commit" >/dev/null &
sleep 0.4; w "update kantoor_kettingsoorten set modus = 'schaduw' where soort = 'race'"; wait
eis "$(w "select modus from kantoor_ketens where titel = 'race'")" schaduw "Stand: uitzetten terwijl er net een ketting begint laat niets op echt achter"
w "update kantoor_kettingsoorten set modus = 'echt' where soort in ('race', 'levering')"
w "update kantoor_ketens set modus = 'echt' where titel = 'race'"; w "update kantoor_dossiers set modus = 'echt' where organization_id = '$O'"
$P -d kantoor_proef -1 -f supabase/migrations/20261229090000_kantoor_een_stand.sql >/dev/null 2>&1
eis "$(w "select (select modus from kantoor_ketens where titel = 'race') || (select modus from kantoor_dossiers where organization_id = '$O') || (select modus from kantoor_kettingsoorten where soort = 'levering')")" echtechtecht "Stand: de migratie herhalen raakt echt werk niet"
# Uitpakken: levering uitzetten terwijl "Klaar" net loopt. Uitzetten wacht netjes; daarna boekt niets meer.
w "insert into winkel_producten (organization_id, naam) values ('$O','Racebier')"
w "update kantoor_kettingsoorten set modus = 'echt' where soort in ('race', 'levering')"
for i in 1 2; do w "with k as (insert into kantoor_ketens (organization_id, soort, bron_type, bron_id, titel, status, plan, modus) values ('$O','race','test',gen_random_uuid(),'uitpakrace','wacht_op_jou','{}','echt') returning id),
  i as (insert into voorraad_invoer (organization_id, bron, status, leverancier_naam, ketting_id) select '$O','pdf','concept','Race$i', id from k returning id)
  insert into voorraad_invoer_regels (organization_id, invoer_id, volgorde, bron_naam, winkel_product_id, plek, aantal, omrekening, ontvangen_aantal, gefactureerd_aantal, afgetikt_at) select '$O', i.id, 1, 'Racebier', p.id, 'winkel', 12, 1, 12, 12, now() from i, winkel_producten p where p.naam = 'Racebier'"; done
$P -d kantoor_proef -c "begin" -c "select kantoor_ontvangst_klaar('$O', (select id from voorraad_invoer where leverancier_naam = 'Race1'))" -c "select pg_sleep(1)" -c "insert into kantoor_kettingsoorten (soort, notitie) select 'uitslag', modus from kantoor_kettingsoorten where soort = 'levering'" -c "commit" >/dev/null &
sleep 0.4; w "update kantoor_kettingsoorten set modus = 'schaduw' where soort = 'levering'"; wait
$P -d kantoor_proef -c "select kantoor_ontvangst_klaar('$O', (select id from voorraad_invoer where leverancier_naam = 'Race2'))" >/dev/null 2>&1 || true
eis "$(w "select (select voorraad from winkel_producten where naam = 'Racebier') || (select notitie from kantoor_kettingsoorten where soort = 'uitslag') || (select modus from kantoor_kettingsoorten where soort = 'levering')")" 12echtschaduw "Uitpakken: uitzetten wacht op een lopende Klaar, daarna boekt niets meer"
w "update kantoor_kettingsoorten set modus = 'echt' where soort = 'levering'"
# De terugweg van het plafond: weigert als er al geboekt is, en brengt op een
# verse database precies terug wat migratie 1 achterliet.
terug=supabase/terugweg/20261221210000_kantoor_plafond_terug.sql
if $P -d kantoor_proef -f $terug >/dev/null 2>&1; then echo "MISLUKT: terugweg draait terwijl er al geboekt is"; fout=1; else echo "GESLAAGD: Terugweg: weigert zolang er al geboekt of gekoppeld is"; fi
bouw kantoor_proef_terug
$P -d kantoor_proef_terug -c "update kantoor_kettingsoorten set modus = 'echt' where soort = 'levering'" -c "update kantoor_dossiers set modus = 'echt'"
# Terugdraaien kan pas als het schap eraf is: anders blijft kantoor_schap_zet staan zonder de functies die hij roept.
if $P -d kantoor_proef_terug -f supabase/terugweg/20270103100000_kantoor_terugdraaien_terug.sql >/dev/null 2>&1; then echo "MISLUKT: terugweg terugdraaien draait terwijl het schap er nog staat"; fout=1; else echo "GESLAAGD: Terugweg terugdraaien: weigert zolang het schap er nog staat"; fi
# Het schap: weigert als er al iets op het schap staat, ook als het net loopt. Een open vraag houdt hem niet tegen.
schapterug=supabase/terugweg/20270105090000_kantoor_schap_terug.sql
if $P -d kantoor_proef -f $schapterug >/dev/null 2>&1; then echo "MISLUKT: terugweg schap draait terwijl er al iets op het schap staat"; fout=1; else echo "GESLAAGD: Terugweg schap: weigert zolang er iets op het schap gezet is"; fi
$P -d kantoor_proef_terug -f $schapterug >/dev/null 2>"$uit" || { cat "$uit"; echo "MISLUKT: terugweg schap draait niet"; fout=1; }
if [ "$(vingerafdruk kantoor_proef_terug)" = "$voorschap" ]; then echo "GESLAAGD: Terugweg schap: alles weer als ervoor"; else echo "MISLUKT: terugweg schap laat verschil achter"; fout=1; fi
if $P -d kantoor_proef_terug -f $schapterug >/dev/null 2>&1; then echo "MISLUKT: terugweg schap draait terwijl zijn migratie er niet op staat"; fout=1; else echo "GESLAAGD: Terugweg schap: weigert als zijn migratie er niet op staat"; fi
# De teller: ook met iemand die al telt mag de terugweg, maar die persoon kan daarna niets meer. Ook niet als hij later lid wordt.
w_terug() { $P -d kantoor_proef_terug -At -c "$1"; }
teller=00000000-0000-0000-0000-0000000005ff
w_terug "insert into kantoor_rechten (organization_id, user_id, recht, actief, gezet_door, alleen) values ('$O','$teller','tellen',true,'$teller',true)"
magtel="select set_config('request.jwt.claim.sub', '$teller', false); select kantoor_mag_tellen('$O')"
eis "$(w_terug "$magtel" | tail -1)" t "Terugweg teller: ervoor mag hij tellen"
$P -d kantoor_proef_terug -f supabase/terugweg/20270104090000_kantoor_teller_terug.sql >/dev/null 2>"$uit" || { cat "$uit"; echo "MISLUKT: terugweg teller draait niet"; fout=1; }
if [ "$(vingerafdruk kantoor_proef_terug)" = "$voorteller" ]; then echo "GESLAAGD: Terugweg teller: alles weer als ervoor"; else echo "MISLUKT: terugweg teller laat verschil achter"; fout=1; fi
eis "$(w_terug "$magtel" | tail -1)" f "Terugweg teller: erna mag hij niets meer"
w_terug "insert into organization_members (organization_id, user_id, role) values ('$O','$teller','Medewerker')"
eis "$(w_terug "$magtel" | tail -1)" f "Terugweg teller: wordt hij later lid, dan komt het recht niet vanzelf terug"
w_terug "delete from kantoor_rechten where user_id = '$teller'"; w_terug "delete from organization_members where user_id = '$teller'"
terugterug=supabase/terugweg/20270103100000_kantoor_terugdraaien_terug.sql
if $P -d kantoor_proef -f $terugterug >/dev/null 2>&1; then echo "MISLUKT: terugweg terugdraaien draait terwijl er al iets teruggedraaid is"; fout=1; else echo "GESLAAGD: Terugweg terugdraaien: weigert zolang er iets teruggedraaid is"; fi
$P -d kantoor_proef_terug -f $terugterug >/dev/null 2>"$uit" || { cat "$uit"; echo "MISLUKT: terugweg terugdraaien draait niet"; fout=1; }
if [ "$(vingerafdruk kantoor_proef_terug)" = "$voorterug" ]; then echo "GESLAAGD: Terugweg terugdraaien: alles weer als ervoor"; else echo "MISLUKT: terugweg terugdraaien laat verschil achter"; fout=1; fi
$P -d kantoor_proef_terug -f supabase/terugweg/20270102090000_kantoor_inhoud_terug.sql >/dev/null 2>"$uit" || { cat "$uit"; echo "MISLUKT: terugweg inhoud draait niet"; fout=1; }
if [ "$(vingerafdruk kantoor_proef_terug)" = "$voorinhoud" ]; then echo "GESLAAGD: Terugweg inhoud: alles weer als ervoor"; else echo "MISLUKT: terugweg inhoud laat verschil achter"; fout=1; fi
telterug=supabase/terugweg/20270101090000_kantoor_tellen_terug.sql
if $P -d kantoor_proef -f $telterug >/dev/null 2>&1; then echo "MISLUKT: terugweg tellen draait terwijl er al gekoppeld of geteld is"; fout=1; else echo "GESLAAGD: Terugweg tellen: weigert zolang er gekoppeld of geteld is"; fi
$P -d kantoor_proef_terug -f $telterug >/dev/null 2>"$uit" || { cat "$uit"; echo "MISLUKT: terugweg tellen draait niet"; fout=1; }
if [ "$(vingerafdruk kantoor_proef_terug)" = "$voortellen" ]; then echo "GESLAAGD: Terugweg tellen: alles weer als ervoor"; else echo "MISLUKT: terugweg tellen laat verschil achter"; fout=1; fi
opslagterug=supabase/terugweg/20261231090000_kantoor_opslag_terug.sql
if $P -d kantoor_proef -f $opslagterug >/dev/null 2>&1; then echo "MISLUKT: terugweg opslag draait terwijl er al post of besluiten zijn"; fout=1; else echo "GESLAAGD: Terugweg opslag: weigert zolang er post, taken of besluiten zijn"; fi
$P -d kantoor_proef_terug -f $opslagterug >/dev/null 2>"$uit" || { cat "$uit"; echo "MISLUKT: terugweg opslag draait niet"; fout=1; }
if [ "$(vingerafdruk kantoor_proef_terug)" = "$vooropslag" ]; then echo "GESLAAGD: Terugweg opslag: alles weer als ervoor"; else echo "MISLUKT: terugweg opslag laat verschil achter"; fout=1; fi
$P -d kantoor_proef_terug -f supabase/terugweg/20261230090000_kantoor_uitpakken_schaduw_terug.sql >/dev/null 2>"$uit" || { cat "$uit"; echo "MISLUKT: terugweg uitpakken draait niet"; fout=1; }
if [ "$(vingerafdruk kantoor_proef_terug)" = "$vooruitpak" ]; then echo "GESLAAGD: Terugweg uitpakken: alles weer als ervoor"; else echo "MISLUKT: terugweg uitpakken laat verschil achter"; fout=1; fi
$P -d kantoor_proef_terug -f supabase/terugweg/20261229090000_kantoor_een_stand_terug.sql >/dev/null 2>"$uit" || { cat "$uit"; echo "MISLUKT: terugweg stand draait niet"; fout=1; }
if [ "$(vingerafdruk kantoor_proef_terug)" = "$voorstand" ]; then echo "GESLAAGD: Terugweg stand: alles weer als ervoor"; else echo "MISLUKT: terugweg stand laat verschil achter"; fout=1; fi
if [ "$($P -d kantoor_proef_terug -At -c "select (select count(*) from kantoor_dossiers where modus = 'echt') + (select count(*) from kantoor_kettingsoorten where soort = 'levering')")" = 0 ]; then echo "GESLAAGD: Terugweg stand: geen dossier blijft op echt, de schakelaar levering is weg"; else echo "MISLUKT: na de terugweg staat er nog een dossier op echt"; fout=1; fi
$P -d kantoor_proef_terug -f $terug >/dev/null 2>"$uit" || { cat "$uit"; echo "MISLUKT: terugweg plafond draait niet"; fout=1; }
if [ "$(vingerafdruk kantoor_proef_terug)" = "$voor" ]; then echo "GESLAAGD: Terugweg: functies, rechten, kolommen en triggers zijn weer als na migratie 1"; else echo "MISLUKT: terugweg plafond laat verschil achter"; fout=1; fi
$P -d kantoor_proef_terug -f supabase/terugweg/20261228090000_leveranciers_identiteit_terug.sql >/dev/null 2>"$uit" || { cat "$uit"; echo "MISLUKT: terugweg leveranciers draait niet"; fout=1; }
if [ "$($P -d kantoor_proef_terug -At -c "insert into leveranciers (naam) values ('na terugweg'); select (select count(*) from information_schema.columns where table_name = 'leveranciers' and column_name ~ 'kvk|btw_nummer|iban') + (select count(*) from pg_proc where proname = 'leveranciers_nummers_slot') + (select count(*) from pg_trigger where tgrelid = 'leveranciers'::regclass and not tgisinternal)")" = 0 ]; then echo "GESLAAGD: Terugweg leveranciers: kolommen en slot weg, toevoegen werkt"; else echo "MISLUKT: terugweg leveranciers laat iets achter"; fout=1; fi
$P -d postgres -c "drop database if exists kantoor_proef_terug" >/dev/null 2>&1
exit $fout
