#!/bin/bash
# Twee sessies tegelijk (keuring 22-12, inbraak 4 en 1). Aangeroepen door draai.sh.
set -e
DB=$1; P="psql -U ${PGUSER:-postgres} -d $DB -q -At"
ORG=00000000-0000-0000-0000-00000000002d
$P -v ON_ERROR_STOP=1 >/dev/null <<SQL
insert into organizations(id,name) values ('$ORG','Gelijktijdig');
insert into voorraad_plekken(organization_id,soort,naam) values ('$ORG','winkel','Winkel');
insert into leveranciers(id,organization_id,naam) values (1201,'$ORG','G1'),(1202,'$ORG','G2');
insert into winkel_producten(id,organization_id,naam) values ('00000000-0000-0000-0000-0000000002a1','$ORG','G1'),('00000000-0000-0000-0000-0000000002a2','$ORG','G2'),('00000000-0000-0000-0000-0000000002a3','$ORG','G2 anders gekozen');
create or replace function public.proef_zet(b text, l int, nr text, p uuid, bron text, regels int, inv uuid) returns void language plpgsql as \$\$
declare d uuid; begin
  d := (kantoor_dossier_plaats('$ORG','upload',b,'pdf',l,nr)->>'dossier_id')::uuid; update kantoor_dossiers set modus='echt' where id=d;
  insert into voorraad_invoer(id,organization_id,bron,dossier_id) values (inv,'$ORG','pdf',d);
  for i in 1..regels loop
    perform kantoor_plafond_zet('$ORG',d,i,bron,24);
    insert into voorraad_invoer_regels(organization_id,invoer_id,volgorde,bron_naam,winkel_product_id,omrekening,ontvangen_aantal,afgetikt_at)
    values ('$ORG',inv,i,'G',p,1,case when i=1 then 24 else 0 end,now());
  end loop; end \$\$;
select proef_zet('g1',1201,'G1','00000000-0000-0000-0000-0000000002a1','factuur',2,'00000000-0000-0000-0000-0000000002b1');
select proef_zet('g2p',1202,null,'00000000-0000-0000-0000-0000000002a2','pakbon',1,'00000000-0000-0000-0000-0000000002b2');
select proef_zet('g2f',1202,'G2','00000000-0000-0000-0000-0000000002a3','factuur',1,'00000000-0000-0000-0000-0000000002b3');
drop function public.proef_zet(text,int,text,uuid,text,int,uuid);
SQL
boek() { $P -c "begin" -c "select kantoor_ontvangst_boek_v2('$ORG','$1')" -c "select pg_sleep(${2:-0})" -c "commit" 2>&1 || true; }
stand() { $P -c "select coalesce(voorraad,0) from winkel_producten where id='00000000-0000-0000-0000-0000000002$1'"; }
eis() { if [ "$1" = "$2" ]; then echo "GESLAAGD: $3"; else echo "MISLUKT: $3 (kreeg $1, wil $2)"; exit 1; fi; }

# Terwijl een medewerker regel 2 op overslaan zet, drukt een ander op Klaar.
$P -c "begin" -c "update voorraad_invoer_regels set overslaan=true where volgorde=2 and invoer_id='00000000-0000-0000-0000-0000000002b1'" -c "select pg_sleep(1)" -c "commit" >/dev/null &
sleep 0.4; boek 00000000-0000-0000-0000-0000000002b1 >/dev/null; wait
eis "$(stand a1)" 0 "Gelijktijdig: een regel overslaan tijdens het boeken verstopt het verschil niet"
# Pakbon en factuur van dezelfde levering op hetzelfde moment.
boek 00000000-0000-0000-0000-0000000002b2 1 >/dev/null & sleep 0.4; boek 00000000-0000-0000-0000-0000000002b3 >/dev/null; wait
eis "$(stand a2)+$(stand a3)" 24+0 "Gelijktijdig: pakbon en factuur tegelijk geboekt = één keer 24"
