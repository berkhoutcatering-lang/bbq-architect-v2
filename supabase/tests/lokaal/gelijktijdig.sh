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

# Opslag: twee servers starten hetzelfde besluit; Mathijs tikt terwijl het voorstel wijzigt; de schakelaar gaat uit tijdens een start.
ps_taak() { $P -c "select kantoor_taken_maak('$ORG',(select id from kantoor_dossiers where organization_id='$ORG' and status='open' limit 1),'[{\"taak_id\":\"$1\",\"team\":\"T03\"}]')" >/dev/null
  id=$($P -c "select id from kantoor_opdrachten where organization_id='$ORG' and taak_id='$1'")
  $P -c "select kantoor_taak_zet('$ORG','$id','gereed','bezig','rol')" -c "select kantoor_taak_zet('$ORG','$id','bezig','controle_nodig','rol')" >/dev/null
  $P -c "select kantoor_besluit_vraag('$ORG','$id','boek','voorraad','Boek?','{\"aantal\":1}',null,'vandaag')" >/dev/null; echo "$id"; }
BAAS=00000000-0000-0000-0000-0000000002f9
$P -c "insert into organization_members (organization_id,user_id,role,status) values ('$ORG','$BAAS','Admin','active')" -c "update kantoor_dossiers set modus='echt' where organization_id='$ORG'"
tik() { $P -c "set request.jwt.claim.sub='$BAAS'" -c "select kantoor_besluit_kies('$ORG',(select id from kantoor_keuzes where opdracht_id='$1' order by versie desc limit 1),1,'goedkeuren')"; }
A=$(ps_taak PROEF-01); tik $A >/dev/null
$P -c "begin" -c "select kantoor_besluit_start('$ORG','$A')" -c "select pg_sleep(1)" -c "commit" >/dev/null &
sleep 0.4; uit=$($P -c "select kantoor_besluit_start('$ORG','$A')" 2>&1 || true); wait
eis "$(echo "$uit" | grep -c 'geen geldig akkoord')+$($P -c "select count(*) from kantoor_logboek where opdracht_id='$A' and naar='uitvoering_onzeker'")" "1+1" "Gelijktijdig: twee starts van hetzelfde besluit = één uitvoering"
B=$(ps_taak PROEF-02)
$P -c "begin" -c "select kantoor_besluit_wijzig('$ORG','$B','Boek 2?','{\"aantal\":2}')" -c "select pg_sleep(1)" -c "commit" >/dev/null &
sleep 0.4; uit=$(tik $B); wait
eis "$(echo "$uit" | grep -c veranderd)+$($P -c "select count(*) from kantoor_opdrachten where organization_id='$ORG' and taak_id='PROEF-02' and taakstatus='goedgekeurd'")" "1+0" "Gelijktijdig: een tik terwijl het voorstel wijzigt telt niet"
# Dezelfde stap twee keer tegelijk: precies één telt. race <taak> <aanroep> telt de stappen in het logboek.
race() { $P -c "begin" -c "$2" -c "select pg_sleep(0.6)" -c "commit" >/dev/null & sleep 0.25; $P -c "${3:-$2}" >/dev/null 2>&1 || true; wait; }
stappen() { $P -c "select count(*) from kantoor_logboek l join kantoor_opdrachten o on o.id=l.opdracht_id where o.organization_id='$ORG' and o.taak_id='$1' and l.naar='$2'"; }
D=$(ps_taak PROEF-04)
race $D "select kantoor_besluit_wijzig('$ORG','$D','Boek 2?','{}')"
eis "$(stappen PROEF-04 verouderd)" 1 "Gelijktijdig: twee wijzigingen tegelijk geven één nieuw voorstel"
E=$(ps_taak PROEF-05); tik $E >/dev/null; U=$($P -c "select kantoor_besluit_start('$ORG','$E')->>'uitvoering'")
$P -c "update kantoor_opdrachten set uitvoering_at=now()-interval '1 hour' where id='$E'"
race $E "select kantoor_besluit_klaar('$ORG','$E','$U','{\"na\":1}')" "select kantoor_besluit_teruggelezen('$ORG','$E',false,'{\"na\":0}')"
eis "$($P -c "select taakstatus from kantoor_opdrachten where id='$E'")" uitgevoerd "Gelijktijdig: klaar melden wint van een late 'niet gebeurd'"
G=$(ps_taak PROEF-06); tik $G >/dev/null; U=$($P -c "select kantoor_besluit_start('$ORG','$G')->>'uitvoering'")
$P -c "update kantoor_opdrachten set uitvoering_at=now()-interval '1 hour' where id='$G'"
race $G "select kantoor_besluit_teruggelezen('$ORG','$G',false,'{\"na\":0}')" "select kantoor_besluit_klaar('$ORG','$G','$U','{\"na\":1}')"
eis "$($P -c "select taakstatus from kantoor_opdrachten where id='$G'")" goedgekeurd "Gelijktijdig: na 'niet gebeurd' telt een oude klaarmelding niet meer"
$P -c "select kantoor_taken_maak('$ORG',(select dossier_id from kantoor_opdrachten where id='$G'),'[{\"taak_id\":\"PROEF-07\",\"team\":\"T03\"}]')" >/dev/null
H=$($P -c "select id from kantoor_opdrachten where organization_id='$ORG' and taak_id='PROEF-07'")
race $H "select kantoor_taak_zet('$ORG','$H','gereed','bezig','rol')"
eis "$(stappen PROEF-07 bezig)" 1 "Gelijktijdig: twee starters van één taak, één begint"
$P -c "select kantoor_taak_zet('$ORG','$H','bezig','controle_nodig','rol')" >/dev/null
race $H "select kantoor_besluit_vraag('$ORG','$H','boek','voorraad','Boek?','{}',null,'later')"
eis "$($P -c "select count(*) from kantoor_keuzes where opdracht_id='$H'")" 1 "Gelijktijdig: twee keer akkoord vragen geeft één vraag"
C=$(ps_taak PROEF-03); tik $C >/dev/null
$P -c "begin" -c "update kantoor_dossiers set modus='schaduw' where organization_id='$ORG'" -c "select pg_sleep(1)" -c "commit" >/dev/null &
sleep 0.4; uit=$($P -c "select kantoor_besluit_start('$ORG','$C')" 2>&1 || true); wait
eis "$(echo "$uit" | grep -c schaduw)+$($P -c "select taakstatus from kantoor_opdrachten where id='$C'")" "1+goedgekeurd" "Gelijktijdig: naar schaduw tijdens een start voert niets uit"
# Een tweede stuk post terwijl het voorstel wijzigt: geen van beide loopt vast.
I=$(ps_taak PROEF-08); DOS=$($P -c "select dossier_id from kantoor_opdrachten where id='$I'"); read -r L N < <($P -F' ' -c "select leverancier_id, factuurnummer from kantoor_dossiers where id='$DOS'")
$P -c "select kantoor_post_ontvang('$ORG','gm','mail','a@b.test',now(),'x','ubl','gh',true,null)" >/dev/null
$P -c "begin" -c "select 1 from kantoor_dossiers where id='$DOS' for update" -c "select pg_sleep(0.8)" -c "select kantoor_post_plaats('$ORG',(select id from kantoor_post where bericht_id='gm'),$L,'$N',null,'inkoopfactuur','[{\"taak_id\":\"PROEF-08\",\"team\":\"T03\"}]')" -c "commit" >"${TMPDIR:-/tmp}/$DB.uit" 2>&1 &
sleep 0.3; uit=$($P -c "select kantoor_besluit_wijzig('$ORG','$I','Boek 3?','{}')" 2>&1 || true); wait; uit="$uit$(cat "${TMPDIR:-/tmp}/$DB.uit")"; rm -f "${TMPDIR:-/tmp}/$DB.uit"
eis "$(echo "$uit" | grep -c ERROR)" 0 "Gelijktijdig: post plaatsen en een voorstel wijzigen lopen elkaar niet vast"

# Naar het schap: twee servers tegelijk, een prijs die net verandert, een klant die net bestelt, en "nieuw" terwijl er geboekt wordt.
$P -v ON_ERROR_STOP=1 >/dev/null <<SQL
insert into opslag_locaties (id, organization_id, code, naam, soort) values ('00000000-0000-0000-0000-0000000002d1','$ORG','GBIER','Bier','afdeling');
insert into leveranciers (id, organization_id, naam) values (1209,'$ORG','G9');
update kantoor_kettingsoorten set modus='echt' where soort='levering';
-- kassa: het product heeft bij het vragen al een kassa-artikel, nog zonder prijs.
create function public.proef_schap(n text, boeken boolean, kassa boolean default false) returns uuid language plpgsql as \$\$
declare p uuid; d uuid; i uuid; t uuid; w uuid; a uuid; begin
  p := (kantoor_post_ontvang('$ORG','gmail:'||n,'mail','a@b.test',now(),n,'pdf',md5(n),true,null)->>'id')::uuid;
  d := (kantoor_post_plaats_op('$ORG',p,1209,n,'test','inkoopfactuur','[]','2027-01-05')->>'dossier_id')::uuid;
  insert into kantoor_ketens (organization_id,soort,bron_type,bron_id,titel,status,plan,modus) values ('$ORG','levering','kantoor_post',p,n,'schaduw',jsonb_build_object('dossier_id',d),'echt');
  perform kantoor_telling_klaarzetten('$ORG',d,(select id from kantoor_ketens where bron_id=p),'G9','2027-01-05',4800,jsonb_build_array(jsonb_build_object('nr',1,'naam',n,'code',n,'aantal',2,'eenheid','Doos','inhoud',12,'prijs_cents',2400,'btw_pct',21)));
  select id into i from voorraad_invoer where dossier_id=d;
  perform set_config('request.jwt.claim.sub','$BAAS',true);
  perform kantoor_regel_nieuw('$ORG',(select id from voorraad_invoer_regels where invoer_id=i),n,'bier',12);
  update voorraad_invoer_regels set geteld_los=24, ontvangen_aantal=24, afgetikt_at=now() where invoer_id=i;
  if not boeken then return i; end if;
  perform set_config('request.jwt.claim.sub','',true); perform kantoor_ontvangst_boek_v2('$ORG',i);
  if kassa then
    select winkel_product_id into w from voorraad_invoer_regels where invoer_id=i;
    insert into winkel_artikelen (organization_id,slug,naam,kanalen) values ('$ORG',lower(n)||'-kassa',n,'{toonbank}') returning id into a;
    insert into winkel_artikel_slots (organization_id,artikel_id,slot_type,naam,hoeveelheid,standaard_product_id) values ('$ORG',a,'bier',n,1,w);
  end if;
  perform kantoor_taken_maak('$ORG',d,'[{"taak_id":"SCHAP-01","team":"T04","object":"schap#1"}]'); select id into t from kantoor_opdrachten where dossier_id=d and taak_id='SCHAP-01';
  perform kantoor_taak_zet('$ORG',t,'gereed','bezig','rol'); perform kantoor_taak_zet('$ORG',t,'bezig','controle_nodig','rol');
  perform kantoor_besluit_vraag('$ORG',t,'schap','kantoor_schap','Schap?',jsonb_build_object('invoer_id',i,'regels',jsonb_build_array(jsonb_build_object('regel',1,'soort','nieuw','naam',n,'type','bier','product_id',w,'inkoop_cents',200,'prijs_cents',400,'btw_pct',21,'statiegeld_cents',15,'afdeling_id','00000000-0000-0000-0000-0000000002d1'))),null,'vandaag');
  perform set_config('request.jwt.claim.sub','$BAAS',true); perform kantoor_besluit_kies('$ORG',(select id from kantoor_keuzes where opdracht_id=t),1,'goedkeuren');
  return t; end \$\$;
SQL
schap() { $P -c "select kantoor_schap_zet('$ORG','$1')->>'al_gedaan'" 2>&1 || true; }
S=$($P -c "select proef_schap('GS1',true)")
$P -c "begin" -c "select kantoor_schap_zet('$ORG','$S')" -c "select pg_sleep(0.8)" -c "commit" >/dev/null & sleep 0.3; uit=$(schap $S); wait
eis "$uit+$($P -c "select count(*) from winkel_artikelen where organization_id='$ORG' and naam='GS1'")+$($P -c "select count(*) from kantoor_logboek where opdracht_id='$S' and naar='uitgevoerd'")" "true+1+1" "Gelijktijdig: twee servers zetten dezelfde levering op het schap = één artikel, één keer uitgevoerd"
S=$($P -c "select proef_schap('GS2',true)")
$P -c "begin" -c "update winkel_producten set winkelprijs_incl_cents=999 where organization_id='$ORG' and naam='GS2'" -c "select pg_sleep(0.8)" -c "commit" >/dev/null & sleep 0.3; uit=$(schap $S); wait
eis "$(echo "$uit" | grep -c 'veranderd sinds')+$($P -c "select winkelprijs_incl_cents from winkel_producten where organization_id='$ORG' and naam='GS2'")" "1+999" "Gelijktijdig: iemand verandert net de prijs, dan wint die en vraagt het kantoor opnieuw"
# Een bestelling zet eerst de artikelen op slot en dan de producten. Het schap doet dat in dezelfde volgorde.
S=$($P -c "select proef_schap('GS3',true,true)")
$P -c "begin" -c "select 1 from winkel_artikelen where slug='gs3-kassa' for update" -c "select pg_sleep(0.8)" -c "select 1 from winkel_producten where naam='GS3' for update" -c "commit" >"${TMPDIR:-/tmp}/$DB.uit" 2>&1 & sleep 0.3; uit=$(schap $S); wait
eis "$uit+$(grep -c ERROR "${TMPDIR:-/tmp}/$DB.uit")+$($P -c "select prijs_cents from winkel_artikelen where slug='gs3-kassa'")" "false+0+400" "Gelijktijdig: een bestelling en het schap lopen elkaar niet vast"; rm -f "${TMPDIR:-/tmp}/$DB.uit"
S=$($P -c "select proef_schap('GS5',true,true)")
$P -c "begin" -c "update winkel_artikelen set btw_pct=21 where slug='gs5-kassa'" -c "select pg_sleep(0.8)" -c "commit" >/dev/null & sleep 0.3; uit=$(schap $S); wait
eis "$(echo "$uit" | grep -c 'veranderd sinds')+$($P -c "select btw_pct||','||actief from winkel_artikelen where slug='gs5-kassa'")" "1+21,false" "Gelijktijdig: iemand wijzigt net het kassa-artikel, dan wint die en vraagt het kantoor opnieuw"
I=$($P -c "select proef_schap('GS4',false)"); R=$($P -c "select id from voorraad_invoer_regels where invoer_id='$I'")
$P -c "begin" -c "select kantoor_ontvangst_boek_v2('$ORG','$I')" -c "select pg_sleep(0.8)" -c "commit" >/dev/null & sleep 0.3; uit=$($P -c "set request.jwt.claim.sub='$BAAS'" -c "select kantoor_regel_nieuw('$ORG','$R','Te laat','bier',12)" 2>&1 || true); wait
eis "$(echo "$uit" | grep -c 'niet gevonden')+$($P -c "select count(*) from winkel_producten where organization_id='$ORG' and naam in ('GS4','Te laat')")" "1+1" "Gelijktijdig: 'nieuw product' zeggen terwijl er net geboekt wordt komt te laat"
# Hetzelfde nieuwe bier op twee leveringen, tegelijk geboekt: de tweede wacht, ziet dat hij nu bij een product hoort en boekt pas na opnieuw kijken.
I=$($P -c "select proef_schap('GS6',false)"); J=$($P -c "select proef_schap('GS6b',false)")
$P -c "update voorraad_invoer_regels x set leverancier_code='GS6', bron_naam='GS6' where invoer_id in ('$I','$J')" >/dev/null
gezien() { $P -c "select jsonb_agg(jsonb_build_object('regel',volgorde,'product',winkel_product_id,'factor',omrekening)) from voorraad_invoer_regels where invoer_id='$1'"; }
GI=$(gezien $I); GJ=$(gezien $J)
$P -c "begin" -c "select kantoor_levering_boek('$ORG','$I','$GI')" -c "select pg_sleep(0.8)" -c "commit" >/dev/null & sleep 0.3; uit=$($P -c "select kantoor_levering_boek('$ORG','$J','$GJ')" 2>&1 || true); wait
$P -c "select kantoor_levering_boek('$ORG','$J','$(gezien $J)')" >/dev/null
eis "$(echo "$uit" | grep -c 'ander product')+$($P -c "select count(*)||','||sum(voorraad)::int from winkel_producten where organization_id='$ORG' and naam in ('GS6','GS6b')")" "1+1,48" "Gelijktijdig: hetzelfde nieuwe bier op twee leveringen wordt één product"
# "Ontvangst boeken" terwijl het kantoor net dezelfde levering boekt: de tweede wacht, ziet die levering en boekt niets.
I=$($P -c "select proef_schap('GS7',false)")
G=$($P -c "select coalesce(array_agg(id),'{}') from voorraad_invoer where organization_id='$ORG' and dossier_id is not null and status='geboekt'")
B=$($P -c "insert into concept_inkoop_orders (organization_id,leverancier_id,status,window_start,window_end,vakje,sent_at) values ('$ORG',1209,'sent','2027-01-01','2027-01-08','winkel-bestelling',now()) returning id" | head -1)
W=$($P -c "insert into winkel_producten (organization_id,naam,type) values ('$ORG','GS7 besteld','bier') returning id" | head -1)
L7=$($P -c "insert into inkoop_order_lines (organization_id,concept_order_id,winkel_product_id,naam,qty_ordered,unit) values ('$ORG','$B','$W','GS7 besteld',24,'stuk') returning id" | head -1)
$P -c "begin" -c "select kantoor_ontvangst_boek_v2('$ORG','$I')" -c "select pg_sleep(0.8)" -c "commit" >/dev/null & sleep 0.3; uit=$($P -c "set request.jwt.claim.sub='$BAAS'" -c "select kantoor_bestelling_ontvang('$ORG','$B','[{\"line_id\":\"$L7\",\"qty_received\":24}]','$G')" 2>&1 || true); wait
eis "$(echo "$uit" | grep -c 'net een levering')+$($P -c "select coalesce(voorraad,0)::int from winkel_producten where id='$W'")+$($P -c "select status from voorraad_invoer where id='$I'")" "1+0+geboekt" "Gelijktijdig: 'Ontvangst boeken' terwijl het kantoor dezelfde levering boekt = één keer binnen"
$P -c "drop function public.proef_schap(text,boolean,boolean)" >/dev/null
