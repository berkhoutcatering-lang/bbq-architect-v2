-- Test voor de digitale chef (20270103090000_chef.sql). Alles draait terug.
-- Alleen op de testdatabase, na supabase/tests/seed_vier_naober.sql. Alle getallen zijn fictief.
do $$
declare
    v_org uuid; v_vreemd uuid; v_ik uuid := gen_random_uuid(); v_ander uuid := gen_random_uuid();
    v_prod uuid; v_v1 uuid; v_v2 uuid; v_run uuid; v_run2 uuid; v_run3 uuid; v_oef uuid; v_proef uuid; v_a uuid; v_b uuid; v_m uuid; v_p uuid; v_p2 uuid;
    v_bron uuid; v_s uuid := gen_random_uuid(); n int; t text; r record; v_ids uuid[]; v_afw uuid;
begin
    select id into v_org from organizations where slug = 'e2e-hop-en-bites';
    if v_org is null then raise exception 'GEWEIGERD: draait alleen op de testdatabase.'; end if;
    insert into organizations (name, slug) values ('Vreemd', 'chef-vreemd') returning id into v_vreemd;
    insert into auth.users (id, email) values (v_ik, 'ik@chef.test'), (v_ander, 'ander@chef.test');
    delete from organization_members where user_id in (v_ik, v_ander);
    insert into organization_members (organization_id, user_id, role, status) values (v_org, v_ik, 'Admin', 'active'), (v_vreemd, v_ander, 'Admin', 'active');

    create or replace function pg_temp.wie(u uuid) returns void language plpgsql as $f$ begin
        perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
        perform set_config('role', 'authenticated', true); end $f$;
    -- Moet mislukken met een melding waar p_deel in staat.
    create or replace function pg_temp.weigert(p_sql text, p_deel text) returns void language plpgsql as $f$ begin
        begin execute p_sql; exception when others then
            if position(lower(p_deel) in lower(sqlerrm)) = 0 then raise exception 'FOUT: verwacht "%", kreeg "%" bij %', p_deel, sqlerrm, p_sql; end if;
            return; end;
        raise exception 'FOUT: dit had geweigerd moeten worden: %', p_sql; end $f$;
    grant execute on function pg_temp.wie(uuid), pg_temp.weigert(text, text) to public;

    perform pg_temp.wie(v_ik);
    -- ── Product en versies ──
    insert into chef_producten (organization_id, naam) values (v_org, 'Testproduct') returning id into v_prod;
    perform pg_temp.weigert(format('insert into chef_producten (organization_id, naam) values (%L, ''x'')', v_vreemd), 'row-level security');
    perform pg_temp.weigert(format('insert into chef_producten (organization_id, naam, component_id) values (%L, ''y'', 999999999)', v_org), 'component is niet gevonden');
    insert into chef_versies (organization_id, product_id, verpakking, route, kanaal) values (v_org, v_prod, 'bak A', 'vriezer, thuis oven', 'winkel') returning id into v_v1;
    perform pg_temp.weigert(format('update chef_versies set status = ''vastgelegd'' where id = %L', v_v1), 'geen enkele regel');
    perform pg_temp.weigert(format('insert into chef_runs (organization_id, versie_id, sleutel) values (%L, %L, gen_random_uuid())', v_org, v_v1), 'eerst de versie vast');
    insert into chef_versieregels (organization_id, versie_id, naam, gram, zout_per_100g, etiket_gelezen) values (v_org, v_v1, 'vlees', 1000, 0, true);
    insert into chef_versieregels (organization_id, versie_id, naam, gram, zout_per_100g) values (v_org, v_v1, 'rub', 20, null);
    perform pg_temp.weigert(format('insert into chef_versieregels (organization_id, versie_id, naam) values (%L, %L, ''leeg zonder reden'')', v_org, v_v1), 'check');
    update chef_versies set status = 'vastgelegd' where id = v_v1;
    perform pg_temp.weigert(format('update chef_versies set route = ''iets anders'' where id = %L', v_v1), 'ligt vast');
    perform pg_temp.weigert(format('update chef_versieregels set gram = 5 where versie_id = %L', v_v1), 'ligt vast');
    perform pg_temp.weigert(format('delete from chef_versieregels where versie_id = %L', v_v1), 'ligt vast');
    perform pg_temp.weigert(format('delete from chef_versies where id = %L', v_v1), 'kan niet weg');
    perform pg_temp.weigert(format('insert into chef_versies (organization_id, product_id) values (%L, %L)', v_org, v_prod), 'waarom er een nieuwe versie');
    -- Controle: onbekende rub houdt allergenen tegen; verpakking mag wel.
    perform pg_temp.weigert(format('insert into chef_controles (organization_id, versie_id, soort, status, onderbouwing, beoordeeld_door) values (%L, %L, ''allergenen'', ''goed'', ''lijkt me prima zo'', ''test'')', v_org, v_v1), 'etiket nog niet gelezen');
    insert into chef_controles (organization_id, versie_id, soort, status, onderbouwing, beoordeeld_door) values (v_org, v_v1, 'verpakking', 'goed', 'document 12 van de leverancier', 'test');

    -- ── Partij en metingen ──
    insert into chef_runs (organization_id, versie_id, sleutel) values (v_org, v_v1, gen_random_uuid()) returning id into v_run;
    insert into chef_runs (organization_id, versie_id, sleutel) values (v_org, v_v1, gen_random_uuid()) returning id into v_run2;
    select count(distinct nummer) into n from chef_runs where id in (v_run, v_run2);
    if n <> 2 then raise exception 'FOUT: partijnummers zijn niet uniek'; end if;
    perform pg_temp.weigert(format('update chef_runs set stand = ''hoger'' where id = %L', v_run), 'start van een partij ligt vast');
    perform pg_temp.weigert(format('delete from chef_runs where id = %L', v_run), 'permission denied');
    insert into chef_metingen (organization_id, run_id, moment, grootheid, ruw, getal, eenheid, bruto_netto, waarde, netto_gram, door, sleutel)
        values (v_org, v_run, 'rauw_in', 'gewicht', '10', 10, 'kg', 'bruto', 1, 1, v_ander, v_s) returning * into r;
    if r.waarde <> 10000 or r.netto_gram is not null or r.door <> v_ik then raise exception 'FOUT: de server moet waarde, netto en wie zelf bepalen: %', r; end if;
    perform pg_temp.weigert(format('insert into chef_metingen (organization_id, run_id, moment, grootheid, ruw, getal, eenheid, bruto_netto, sleutel) values (%L, %L, ''rauw_in'', ''gewicht'', ''9'', 9, ''kg'', ''netto'', %L)', v_org, v_run, v_s), 'duplicate key');
    perform pg_temp.weigert(format('insert into chef_metingen (organization_id, run_id, moment, grootheid, ruw, getal, eenheid, bruto_netto, sleutel) values (%L, %L, ''rauw_in'', ''gewicht'', ''9'', 9, ''kg'', ''netto'', gen_random_uuid())', v_org, v_run), 'al ingevuld');
    perform pg_temp.weigert(format('insert into chef_metingen (organization_id, run_id, moment, grootheid, ruw, getal, eenheid, bruto_netto, tarra_gram, sleutel) values (%L, %L, ''gaar'', ''gewicht'', ''30'', 30, ''g'', ''bruto'', 40, gen_random_uuid())', v_org, v_run), 'lege bak is zwaarder');
    perform pg_temp.weigert(format('insert into chef_metingen (organization_id, run_id, moment, grootheid, ruw, getal, eenheid, sleutel) values (%L, %L, ''gaar'', ''temperatuur'', ''70'', 70, ''C'', gen_random_uuid())', v_org, v_run), 'past niet bij dit moment');
    perform pg_temp.weigert(format('update chef_metingen set getal = 9 where id = %L', r.id), 'permission denied');
    perform pg_temp.weigert(format('insert into chef_metingen (organization_id, run_id, moment, grootheid, ruw, getal, eenheid, bruto_netto, herstelt_id, sleutel) values (%L, %L, ''rauw_in'', ''gewicht'', ''9'', 9, ''kg'', ''netto'', %L, gen_random_uuid())', v_org, v_run, r.id), 'check');
    insert into chef_metingen (organization_id, run_id, moment, grootheid, ruw, getal, eenheid, bruto_netto, herstelt_id, reden, sleutel) values (v_org, v_run, 'rauw_in', 'gewicht', '9', 9, 'kg', 'netto', r.id, 'tarra vergeten', gen_random_uuid());
    insert into chef_metingen (organization_id, run_id, moment, grootheid, ruw, getal, eenheid, bruto_netto, tarra_gram, sleutel) values (v_org, v_run, 'gaar', 'gewicht', '6500', 6500, 'g', 'bruto', 500, gen_random_uuid()) returning netto_gram into n;
    if n <> 6000 then raise exception 'FOUT: netto %', n; end if;

    -- ── Afstamming: geen kring, niet meer dan er is, geen oefenpartij erdoor ──
    insert into chef_afstamming (organization_id, van_run_id, naar_run_id, gram, sleutel) values (v_org, v_run, v_run2, 4000, gen_random_uuid());
    perform pg_temp.weigert(format('insert into chef_afstamming (organization_id, van_run_id, naar_run_id, gram, sleutel) values (%L, %L, %L, 2001, gen_random_uuid())', v_org, v_run, v_run2), 'nog 2000 gram');
    insert into chef_metingen (organization_id, run_id, moment, grootheid, ruw, getal, eenheid, bruto_netto, sleutel) values (v_org, v_run2, 'gaar', 'gewicht', '4000', 4000, 'g', 'netto', gen_random_uuid());
    perform pg_temp.weigert(format('insert into chef_afstamming (organization_id, van_run_id, naar_run_id, gram, sleutel) values (%L, %L, %L, 10, gen_random_uuid())', v_org, v_run2, v_run), 'uit zichzelf');
    insert into chef_runs (organization_id, versie_id, is_fictief, sleutel) values (v_org, v_v1, true, gen_random_uuid()) returning id into v_oef;
    perform pg_temp.weigert(format('insert into chef_afstamming (organization_id, van_run_id, naar_run_id, gram, sleutel) values (%L, %L, %L, 10, gen_random_uuid())', v_org, v_run, v_oef), 'niet door elkaar');
    insert into chef_metingen (organization_id, run_id, moment, grootheid, ruw, getal, eenheid, bruto_netto, is_fictief, sleutel) values (v_org, v_oef, 'gaar', 'gewicht', '1', 1, 'kg', 'netto', false, gen_random_uuid()) returning is_fictief into r;
    if not r.is_fictief then raise exception 'FOUT: een meting aan een oefenpartij moet fictief blijven'; end if;

    -- ── Proef ──
    insert into chef_proeven (organization_id, product_id, titel, vraag, hoofdmaat, status) values (v_org, v_prod, 'Vers of bewaard', 'Wat wint?', 'sappig', 'bezig') returning id, status into r;
    v_proef := r.id; if r.status <> 'concept' then raise exception 'FOUT: een proef begint als concept'; end if;
    insert into chef_varianten (organization_id, proef_id, letter, naam, is_referentie) values (v_org, v_proef, 'A', 'vers', true) returning id into v_a;
    insert into chef_varianten (organization_id, proef_id, letter, naam) values (v_org, v_proef, 'B', 'bewaard') returning id into v_b;
    perform pg_temp.weigert(format('update chef_proeven set status = ''bezig'' where id = %L', v_proef), 'minstens één bakje');
    perform pg_temp.weigert(format('select chef_porties_maken(%L, %L, ''[{"aantal": 2}]'', gen_random_uuid())', v_run, v_proef), 'per variant een aantal');
    perform pg_temp.weigert(format('select chef_porties_maken(%L, %L, ''[{"variant_id": "%s", "aantal": 2}]'', gen_random_uuid())', v_oef, v_proef, v_a), 'niet door elkaar');
    select count(*) into n from chef_porties_maken(v_run, v_proef, jsonb_build_array(jsonb_build_object('variant_id', v_a, 'aantal', 3), jsonb_build_object('variant_id', v_b, 'aantal', 3)), v_s);
    if n <> 6 then raise exception 'FOUT: 6 bakjes verwacht, kreeg %', n; end if;
    select count(*) into n from chef_porties_maken(v_run, v_proef, jsonb_build_array(jsonb_build_object('variant_id', v_a, 'aantal', 3), jsonb_build_object('variant_id', v_b, 'aantal', 3)), v_s);
    select count(*) into n from chef_porties where proef_id = v_proef;
    if n <> 6 then raise exception 'FOUT: dubbele verzending maakte % bakjes', n; end if;
    select count(distinct run_id) into n from chef_porties where proef_id = v_proef;
    if n <> 1 then raise exception 'FOUT: zes bakjes horen bij één partij'; end if;
    perform pg_temp.weigert('select * from chef_sleutels', 'permission denied');
    perform pg_temp.weigert(format('update chef_varianten set naam = ''anders'' where id = %L', v_a), 'varianten liggen vast');
    perform pg_temp.weigert(format('update chef_proeven set status = ''bezig'' where id = %L', v_proef), 'wat je verwacht');
    insert into chef_voorspellingen (organization_id, proef_id, wie, verwachting) values (v_org, v_proef, 'chef', 'B zakt terug');
    perform pg_temp.weigert(format('update chef_proeven set status = ''bezig'' where id = %L', v_proef), 'wat je verwacht');
    insert into chef_voorspellingen (organization_id, proef_id, variant_id, verwachting) values (v_org, v_proef, v_a, 'vers wint') returning id into v_m;
    select array_agg(portie_id) into v_ids from chef_sleutel(v_proef);
    if array_length(v_ids, 1) <> 6 then raise exception 'FOUT: bij het inpakken moet de sleutel te zien zijn'; end if;
    perform pg_temp.weigert(format('insert into chef_beoordelingen (organization_id, proef_id, portie_id, proever, volgorde, score, sleutel) values (%L, %L, %L, ''Jan'', 1, 3, gen_random_uuid())', v_org, v_proef, v_ids[1]), 'nu niet geproefd');
    -- Mogelijk onveilig: niet starten, ook niet als het in een partij verder terug zit.
    insert into chef_afwijkingen (organization_id, run_id, fase, wat, ernst, veiligheid, blokkeert, sleutel) values (v_org, v_run, 'garen', 'te lang warm', 'groot', true, true, gen_random_uuid()) returning id into v_afw;
    perform pg_temp.weigert(format('update chef_proeven set status = ''bezig'' where id = %L', v_proef), 'niet proeven');
    update chef_afwijkingen set maatregel = 'x', sluiting = 'y', afgesloten_at = now() where id = v_afw;
    update chef_proeven set status = 'bezig' where id = v_proef;
    select count(*) into n from chef_sleutel(v_proef);
    if n <> 0 then raise exception 'FOUT: tijdens het proeven is de sleutel te lezen'; end if;
    perform pg_temp.weigert(format('insert into chef_voorspellingen (organization_id, proef_id, verwachting) values (%L, %L, ''achteraf'')', v_org, v_proef), 'telt niet');
    perform pg_temp.weigert(format('update chef_voorspellingen set verwachting = ''x'' where id = %L', v_m), 'permission denied');
    perform pg_temp.weigert(format('update chef_proeven set vraag = ''x'' where id = %L', v_proef), 'ligt vast');
    -- Twee proevers: ieder één bakje per variant, en de tweede begint met de andere variant.
    select array_agg(portie_id order by volgorde) into v_ids from chef_presentatie(v_proef, 'Jan');
    if array_length(v_ids, 1) <> 2 then raise exception 'FOUT: Jan hoort twee bakjes te krijgen'; end if;
    perform pg_temp.weigert(format('insert into chef_beoordelingen (organization_id, proef_id, portie_id, proever, volgorde, score, sleutel) values (%L, %L, %L, ''Jan'', 1, 7, gen_random_uuid())', v_org, v_proef, v_ids[1]), 'past niet op de schaal');
    insert into chef_afwijkingen (organization_id, run_id, fase, wat, ernst, veiligheid, blokkeert, sleutel) values (v_org, v_run, 'proeven', 'glas', 'groot', true, true, gen_random_uuid()) returning id into v_afw;
    perform pg_temp.weigert(format('insert into chef_beoordelingen (organization_id, proef_id, portie_id, proever, volgorde, score, sleutel) values (%L, %L, %L, ''Jan'', 1, 5, gen_random_uuid())', v_org, v_proef, v_ids[1]), 'niet proeven');
    perform pg_temp.weigert(format('select * from chef_presentatie(%L, ''Jan'')', v_proef), 'niet proeven');
    update chef_afwijkingen set maatregel = 'x', sluiting = 'y', afgesloten_at = now() where id = v_afw;
    insert into chef_beoordelingen (organization_id, proef_id, portie_id, proever, volgorde, score, sleutel) values (v_org, v_proef, v_ids[1], 'Jan', 1, 5, gen_random_uuid());
    perform pg_temp.weigert(format('update chef_proeven set status = ''onthuld'' where id = %L', v_proef), 'nog niet iedereen');
    insert into chef_beoordelingen (organization_id, proef_id, portie_id, proever, volgorde, score, sleutel) values (v_org, v_proef, v_ids[2], 'Jan', 2, 0, gen_random_uuid());
    perform pg_temp.weigert(format('insert into chef_beoordelingen (organization_id, proef_id, portie_id, proever, volgorde, score, sleutel) values (%L, %L, %L, '' jan'', 1, 3, gen_random_uuid())', v_org, v_proef, v_ids[1]), 'duplicate key');
    v_p := v_ids[1];
    select portie_id into v_p2 from chef_presentatie(v_proef, 'Piet') order by volgorde limit 1;
    perform pg_temp.weigert(format('insert into chef_besluiten (organization_id, product_id, proef_id, uitkomst, reden) values (%L, %L, %L, ''door'', ''x'')', v_org, v_prod, v_proef), 'na het onthullen');
    update chef_proeven set status = 'onthuld' where id = v_proef;
    select count(distinct letter) into n from chef_sleutel(v_proef) where portie_id in (v_p, v_p2);
    if n <> 2 then raise exception 'FOUT: de tweede proever begint niet met de andere variant'; end if;
    perform pg_temp.weigert(format('insert into chef_beoordelingen (organization_id, proef_id, portie_id, proever, volgorde, score, sleutel) values (%L, %L, %L, ''Piet'', 1, 3, gen_random_uuid())', v_org, v_proef, v_p2), 'nu niet geproefd');
    -- De reden van een klare proef is later niet te herschrijven.
    update chef_proeven set status_reden = 'achteraf bedacht' where id = v_proef;
    select status_reden into t from chef_proeven where id = v_proef; if t is not null then raise exception 'FOUT: de reden is achteraf veranderd: %', t; end if;
    -- Standen: 2 pas na een besluit, 3 pas na twee productiedagen.
    perform pg_temp.weigert(format('insert into chef_standen (organization_id, product_id, onderdeel, stand, reden) values (%L, %L, ''bereiding'', 2, ''x'')', v_org, v_prod), 'eigen proef met een besluit');
    insert into chef_besluiten (organization_id, product_id, proef_id, uitkomst, reden) values (v_org, v_prod, v_proef, 'aanpassen', 'bewaard was droger');
    select status into t from chef_proeven where id = v_proef;
    if t <> 'besloten' then raise exception 'FOUT: na een besluit is de proef besloten, niet %', t; end if;
    insert into chef_standen (organization_id, product_id, onderdeel, stand, reden) values (v_org, v_prod, 'bereiding', 2, 'eigen proef');
    perform pg_temp.weigert(format('insert into chef_standen (organization_id, product_id, onderdeel, stand, reden) values (%L, %L, ''bereiding'', 3, ''x'')', v_org, v_prod), 'twee productiedagen');

    -- ── Nieuwe versie: oude blijft, controles beginnen open ──
    insert into chef_versies (organization_id, product_id, reden, verpakking, route, kanaal) values (v_org, v_prod, 'andere saus', 'bak A', 'vriezer, thuis oven', 'winkel') returning id, nummer, vorige_id into r;
    v_v2 := r.id; if r.nummer <> 2 or r.vorige_id <> v_v1 then raise exception 'FOUT: versie 2 verwacht'; end if;
    select count(*) into n from chef_controles where versie_id = v_v2; if n <> 0 then raise exception 'FOUT: een nieuwe versie erft een controle'; end if;
    select versie_id into v_m from chef_runs where id = v_run; if v_m <> v_v1 then raise exception 'FOUT: oude partij wijst naar een andere versie'; end if;

    -- ── Afwijking en intrekken ──
    perform pg_temp.weigert(format('insert into chef_afwijkingen (organization_id, run_id, fase, wat, ernst, veiligheid, blokkeert, sleutel) values (%L, %L, ''bewaren'', ''rare geur'', ''groot'', true, false, gen_random_uuid())', v_org, v_run), 'check');
    insert into chef_afwijkingen (organization_id, run_id, fase, wat, ernst, veiligheid, blokkeert, sleutel) values (v_org, v_run, 'bewaren', 'rare geur', 'groot', true, true, gen_random_uuid()) returning id into v_afw;
    perform pg_temp.weigert(format('update chef_afwijkingen set veiligheid = false, blokkeert = false where id = %L', v_afw), 'melding zelf ligt vast');
    perform pg_temp.weigert(format('update chef_afwijkingen set afgesloten_at = now() where id = %L', v_afw), 'check');
    perform pg_temp.weigert(format('update chef_runs set status = ''ingetrokken'' where id = %L', v_run), 'check');
    update chef_runs set status = 'ingetrokken', ingetrokken_reden = 'geur' where id = v_run;
    perform pg_temp.weigert(format('update chef_runs set status = ''klaar'' where id = %L', v_run), 'is ingetrokken');
    perform pg_temp.weigert(format('update chef_runs set ingetrokken_reden = ''anders'' where id = %L', v_run), 'is ingetrokken');
    insert into chef_runs (organization_id, versie_id, sleutel) values (v_org, v_v1, gen_random_uuid()) returning id into v_run3;
    perform pg_temp.weigert(format('insert into chef_afstamming (organization_id, van_run_id, naar_run_id, gram, sleutel) values (%L, %L, %L, 10, gen_random_uuid())', v_org, v_run, v_run3), 'ingetrokken');

    -- ── Hetzelfde vlees telt niet twee keer: wat in een bakje zit is uit de partij ──
    insert into chef_metingen (organization_id, run_id, moment, grootheid, ruw, getal, eenheid, bruto_netto, sleutel) values (v_org, v_run3, 'gaar', 'gewicht', '1000', 1000, 'g', 'netto', gen_random_uuid());
    select id into v_p from chef_porties_maken(v_run3, null, '[{"aantal": 1}]', gen_random_uuid());
    insert into chef_metingen (organization_id, run_id, portie_id, moment, grootheid, ruw, getal, eenheid, bruto_netto, sleutel) values (v_org, v_run3, v_p, 'vullen', 'gewicht', '600', 600, 'g', 'netto', gen_random_uuid());
    perform pg_temp.weigert(format('insert into chef_afstamming (organization_id, van_run_id, naar_run_id, gram, sleutel) values (%L, %L, %L, 500, gen_random_uuid())', v_org, v_run3, v_run2), 'nog 400 gram');
    -- Andersom ook: eerst naar een andere partij, dan pas in bakjes.
    insert into chef_runs (organization_id, versie_id, sleutel) values (v_org, v_v1, gen_random_uuid()) returning id into v_m;
    insert into chef_metingen (organization_id, run_id, moment, grootheid, ruw, getal, eenheid, bruto_netto, sleutel) values (v_org, v_m, 'gaar', 'gewicht', '1000', 1000, 'g', 'netto', gen_random_uuid());
    insert into chef_afstamming (organization_id, van_run_id, naar_run_id, gram, sleutel) values (v_org, v_m, v_run3, 700, gen_random_uuid());
    select id into v_p2 from chef_porties_maken(v_m, null, '[{"aantal": 1}]', gen_random_uuid());
    perform pg_temp.weigert(format('insert into chef_metingen (organization_id, run_id, portie_id, moment, grootheid, ruw, getal, eenheid, bruto_netto, sleutel) values (%L, %L, %L, ''vullen'', ''gewicht'', ''600'', 600, ''g'', ''netto'', gen_random_uuid())', v_org, v_m, v_p2), 'nog 300 gram');
    perform pg_temp.weigert(format('insert into chef_metingen (organization_id, run_id, portie_id, moment, grootheid, ruw, getal, eenheid, bruto_netto, sleutel) values (%L, %L, %L, ''vullen'', ''gewicht'', ''200'', 200, ''g'', ''bruto'', gen_random_uuid())', v_org, v_m, v_p2), 'lege bak');
    insert into chef_metingen (organization_id, run_id, portie_id, moment, grootheid, ruw, getal, eenheid, bruto_netto, sleutel) values (v_org, v_m, v_p2, 'vullen', 'gewicht', '300', 300, 'g', 'netto', gen_random_uuid());
    -- Een bakje zonder leeg bakgewicht telt niet als nul gram.
    select id into v_p2 from chef_porties_maken(v_run3, null, '[{"aantal": 1}]', gen_random_uuid());
    insert into chef_metingen (organization_id, run_id, portie_id, moment, grootheid, ruw, getal, eenheid, bruto_netto, sleutel) values (v_org, v_run3, v_p2, 'vullen', 'gewicht', '200', 200, 'g', 'bruto', gen_random_uuid());
    perform pg_temp.weigert(format('insert into chef_afstamming (organization_id, van_run_id, naar_run_id, gram, sleutel) values (%L, %L, %L, 10, gen_random_uuid())', v_org, v_run3, v_run2), 'lege bak');

    -- ── De volgorde verraadt de variant niet: over veel proeven begint de eerste proever niet steeds met A ──
    n := 0;
    for i in 1..24 loop
        insert into chef_proeven (organization_id, product_id, titel, vraag, hoofdmaat) values (v_org, v_prod, 'volgorde ' || i, 'x', 'x') returning id into v_proef;
        insert into chef_varianten (organization_id, proef_id, letter, naam) values (v_org, v_proef, 'A', 'a') returning id into v_a;
        insert into chef_varianten (organization_id, proef_id, letter, naam) values (v_org, v_proef, 'B', 'b') returning id into v_b;
        perform chef_porties_maken(v_run3, v_proef, jsonb_build_array(jsonb_build_object('variant_id', v_a, 'aantal', 1), jsonb_build_object('variant_id', v_b, 'aantal', 1)), gen_random_uuid());
        insert into chef_voorspellingen (organization_id, proef_id, verwachting) values (v_org, v_proef, 'x');
        update chef_proeven set status = 'bezig' where id = v_proef;
        select portie_id into v_p from chef_presentatie(v_proef, 'Eik') order by volgorde limit 1;
        update chef_proeven set status = 'gestopt', status_reden = 'klaar' where id = v_proef;
        select n + (letter = 'A')::int into n from chef_sleutel(v_proef) where portie_id = v_p;
    end loop;
    if n < 2 or n > 22 then raise exception 'FOUT: de volgorde is te raden, % van 24 keer begon met A', n; end if;

    -- ── Bronnen en zoeken ──
    insert into chef_bronnen (organization_id, code, soort, titel, inhoud_hash) values (v_org, 'R13', 'recept', 'Testkaart azijn', 'h1') returning id into v_bron;
    perform pg_temp.weigert(format('insert into chef_bronnen (organization_id, code, soort, titel, inhoud_hash) values (%L, ''R13'', ''recept'', ''Anders'', ''h2'')', v_org), 'duplicate key');
    insert into chef_passages (organization_id, bron_id, nr, vindplaats, tekst, soort, sterkte, trefwoorden) values (v_org, v_bron, 1, 'kaart', 'Een dunne azijnsaus na het trekken van de procureur', 'B', 'oranje', 'varkensnek nek');
    perform pg_temp.weigert(format('insert into chef_passages (organization_id, bron_id, nr, vindplaats, tekst, soort, sterkte) values (%L, %L, 2, ''x'', ''zonder bron'', ''B'', ''geen'')', v_org, v_bron), 'check');
    select count(*) into n from chef_zoek(v_org, 'r13', array[]::text[]) where score >= 100; if n <> 1 then raise exception 'FOUT: zoeken op code'; end if;
    select count(*) into n from chef_zoek(v_org, null, array['procureurs']); if n <> 1 then raise exception 'FOUT: zoeken op woord'; end if;
    select count(*) into n from chef_zoek(v_org, null, array['bosbessen']); if n <> 0 then raise exception 'FOUT: zoeken vindt onzin'; end if;
    select count(*) into n from chef_zoek(v_org, null, array[''' | ! (', '''; drop']); -- vreemde tekens breken niets

    -- ── Een ander en een bezoeker zien niets ──
    perform pg_temp.wie(v_ander);
    for t in select tablename from pg_tables where schemaname = 'public' and tablename like 'chef\_%' and tablename <> 'chef_sleutels' loop
        execute format('select count(*) from %I', t) into n;
        if n <> 0 then raise exception 'FOUT: een vreemde ziet % rijen in %', n, t; end if;
    end loop;
    perform pg_temp.weigert(format('select * from chef_sleutel(%L)', v_proef), 'niet gevonden');
    perform pg_temp.weigert(format('select * from chef_presentatie(%L, ''x'')', v_proef), 'niet gevonden');
    perform pg_temp.weigert(format('select * from chef_porties_maken(%L, null, ''[{"aantal": 1}]'', gen_random_uuid())', v_run2), 'niet gevonden');
    select count(*) into n from chef_zoek(v_org, 'R13', array['azijn']); if n <> 0 then raise exception 'FOUT: een vreemde vindt bronnen'; end if;
    perform pg_temp.weigert(format('insert into chef_versies (organization_id, product_id) values (%L, %L)', v_vreemd, v_prod), 'niet gevonden');
    perform pg_temp.weigert(format('insert into chef_afstamming (organization_id, van_run_id, naar_run_id, gram, sleutel) values (%L, %L, %L, 10, gen_random_uuid())', v_vreemd, v_run2, v_run3), 'niet gevonden');
    perform pg_temp.weigert(format('insert into chef_metingen (organization_id, run_id, moment, grootheid, ruw, getal, eenheid, sleutel) values (%L, %L, ''kern'', ''temperatuur'', ''70'', 70, ''C'', gen_random_uuid())', v_vreemd, v_run2), 'niet gevonden');
    perform pg_temp.weigert(format('insert into chef_besluiten (organization_id, product_id, uitkomst, reden) values (%L, %L, ''door'', ''x'')', v_vreemd, v_prod), 'foreign key');
    perform set_config('request.jwt.claims', '{"role":"anon"}', true); perform set_config('role', 'anon', true);
    for t in select tablename from pg_tables where schemaname = 'public' and tablename like 'chef\_%' loop
        perform pg_temp.weigert(format('select 1 from %I', t), 'permission denied');
    end loop;
    perform pg_temp.weigert(format('select * from chef_sleutel(%L)', v_proef), 'permission denied');
    perform set_config('role', 'service_role', true);
    perform pg_temp.weigert('select * from chef_sleutels', 'permission denied');
    -- Ook de eigenaar van de database wijzigt niets dat vastligt.
    perform set_config('role', 'postgres', true);
    foreach t in array array['metingen','voorspellingen','beoordelingen','besluiten','standen','controles','bronnen','passages','sleutels','afstamming'] loop
        perform pg_temp.weigert(format('update chef_%s set organization_id = organization_id', t), 'ligt vast');
        perform pg_temp.weigert(format('delete from chef_%s', t), 'ligt vast');
    end loop;
    -- Een hele organisatie opheffen kan nog wel, ook met een vol dossier.
    delete from organizations where id = v_vreemd;
    begin
        delete from organizations where id = v_org;
        select count(*) into n from chef_metingen where organization_id = v_org; if n <> 0 then raise exception 'FOUT: er bleef iets achter'; end if;
        raise exception 'WEG_GELUKT';
    exception when others then if sqlerrm <> 'WEG_GELUKT' then raise exception 'FOUT: organisatie met chefgegevens kan niet weg: %', sqlerrm; end if;
    end;
    raise exception 'GESLAAGD: chef';
end $$;
