-- Test voor 20270109090000_productkaarten: ingekocht product → receptuur → etiket.
-- Draait in één transactie die aan het eind wordt teruggedraaid.
--   npm --prefix tools/testdb run test -- productkaarten
-- Vereist de seed supabase/tests/seed_vier_naober.sql.
--
-- Bewijst: een receptuur gaat in één keer over (fout = de oude blijft staan);
-- een etiket komt op het winkelproduct en overschrijft niets dat intussen veranderde;
-- onbekende allergeenwoorden, bevestigen zonder bron of namens een ander, en gegevens
-- van een ander bedrijf worden geweigerd; anon kan niets, service_role alleen lezen.
-- Verwacht: "GESLAAGD: ..." als EXCEPTION.
do $$
declare
    v_org uuid; v_ander uuid; v_ik uuid := gen_random_uuid(); v_vreemd uuid := gen_random_uuid();
    v_product uuid; v_product_ander uuid; v_kaart uuid; v_comp bigint; v_comp_ander bigint; v_n int; v_ok boolean;
    v_ingr text[]; v_all text[];
begin
    select id into strict v_org from public.organizations where slug = 'e2e-hop-en-bites';
    insert into public.organizations (name, slug) values ('Test Ander', 'test-ander-kaarten') returning id into v_ander;
    insert into auth.users (id, email) values (v_ik, 'ik@test.invalid'), (v_vreemd, 'vreemd@test.invalid');
    insert into public.organization_members (organization_id, user_id, role, status) values (v_org, v_ik, 'Admin', 'active'), (v_ander, v_vreemd, 'Admin', 'active');
    insert into public.winkel_producten (organization_id, naam, type, eenheid, prijs_per, btw_pct) values (v_org, 'TEST nek met saus', 'overig', 'gram', 1000, 9) returning id into v_product;
    insert into public.winkel_producten (organization_id, naam, type, eenheid, prijs_per, btw_pct) values (v_ander, 'TEST ander', 'overig', 'gram', 1000, 9) returning id into v_product_ander;
    insert into public.components (organization_id, name, type, base_quantity, base_unit, base_cost_cents) values (v_org, 'TEST rub', 'prepared', 100, 'g', 10) returning id into v_comp;
    insert into public.components (organization_id, name, type, base_quantity, base_unit, base_cost_cents) values (v_ander, 'TEST rub ander', 'prepared', 100, 'g', 10) returning id into v_comp_ander;

    -- De testdatabase heeft een oudere regel op de ledentabel dan live (die loopt rond). Hier even zoals live; wordt teruggedraaid.
    drop policy if exists org_members_admin_manage on public.organization_members;
    drop policy if exists org_members_select on public.organization_members;
    drop policy if exists members_own_select on public.organization_members;
    create policy members_own_select on public.organization_members for select using (user_id = (select auth.uid()));

    perform set_config('request.jwt.claims', json_build_object('sub', v_ik, 'role', 'authenticated')::text, true);
    set local role authenticated;

    insert into public.productkaarten (organization_id, naam, etiketnaam, ingredienten, bevat, bron_soort, bevestigd_at, bevestigd_door)
    values (v_org, 'TEST saus', 'saus', 'water, melk', '{melk,mosterd}', 'verpakking', now(), v_ik) returning id into v_kaart;

    begin insert into public.productkaarten (organization_id, naam, etiketnaam, bevat) values (v_org, 'x', 'x', '{zuivel}'); raise exception 'FOUT: onbekend allergeen mocht';
    exception when check_violation then null; end;
    begin insert into public.productkaarten (organization_id, naam, etiketnaam, bevestigd_at, bevestigd_door) values (v_org, 'x', 'x', now(), v_ik); raise exception 'FOUT: bevestigen zonder bron mocht';
    exception when check_violation then null; end;
    begin insert into public.productkaarten (organization_id, naam, etiketnaam, bron_soort, bevestigd_at, bevestigd_door) values (v_org, 'x', 'x', 'puur', now(), v_vreemd); raise exception 'FOUT: bevestigen namens een ander mocht';
    exception when insufficient_privilege then null; end;
    begin insert into public.productkaarten (organization_id, naam, etiketnaam, component_id) values (v_org, 'x', 'x', v_comp_ander); raise exception 'FOUT: bouwsteen van een ander bedrijf mocht';
    exception when insufficient_privilege then null; end;

    v_n := public.etiket_onderdelen_zetten(v_product, null, jsonb_build_array(
        jsonb_build_object('naam', 'saus', 'gram', 100, 'kaart_id', v_kaart), jsonb_build_object('naam', 'rub', 'component_id', v_comp), jsonb_build_object('naam', 'iets onbekends')));
    if v_n <> 3 then raise exception 'FOUT: % regels in plaats van 3', v_n; end if;
    -- Een foute regel: niets verandert.
    begin perform public.etiket_onderdelen_zetten(v_product, null, '[{"naam":"goed"},{"naam":""}]'); raise exception 'FOUT: lege naam mocht';
    exception when check_violation then null; end;
    select count(*) into v_n from public.etiket_onderdelen where winkel_product_id = v_product;
    if v_n <> 3 then raise exception 'FOUT: oude receptuur weg na een fout (% regels)', v_n; end if;
    begin perform public.etiket_onderdelen_zetten(null, v_comp, jsonb_build_array(jsonb_build_object('naam', 'zelf', 'component_id', v_comp))); raise exception 'FOUT: zichzelf als onderdeel mocht';
    exception when check_violation then null; end;
    begin perform public.etiket_onderdelen_zetten(v_product, null, jsonb_build_array(jsonb_build_object('naam', 'x', 'component_id', v_comp_ander))); raise exception 'FOUT: onderdeel van een ander bedrijf mocht';
    exception when insufficient_privilege then null; end;
    begin perform public.etiket_onderdelen_zetten(v_product_ander, null, '[]'); raise exception 'FOUT: product van een ander bedrijf mocht';
    exception when no_data_found then null; end;
    begin perform public.etiket_onderdelen_zetten(v_product, v_comp, '[]'); raise exception 'FOUT: twee ouders mocht';
    exception when invalid_parameter_value then null; end;
    begin delete from public.productkaarten where id = v_kaart; raise exception 'FOUT: kaart weggooien mocht';
    exception when insufficient_privilege then null; end;

    v_ok := public.winkel_etiket_zetten(v_product, '{"*melk*",zout}', '{melk}', null, null);
    if not v_ok then raise exception 'FOUT: etiket niet gezet'; end if;
    -- Het scherm zag nog het oude etiket: niets doen.
    v_ok := public.winkel_etiket_zetten(v_product, '{zout}', '{geen}', null, null);
    if v_ok then raise exception 'FOUT: overschreef een etiket dat intussen veranderd was'; end if;
    select ingredienten, allergenen into v_ingr, v_all from public.winkel_producten where id = v_product;
    if v_ingr <> '{"*melk*",zout}' or v_all <> '{melk}' then raise exception 'FOUT: etiket is % / %', v_ingr, v_all; end if;
    select count(*) into v_n from public.winkel_etiketten where winkel_product_id = v_product and allergenen = '{melk}' and gezet_door = v_ik;
    if v_n <> 1 then raise exception 'FOUT: gezet etiket niet onthouden'; end if;
    if public.winkel_etiket_zetten(v_product_ander, '{x}', '{geen}', null, null) then raise exception 'FOUT: etiket van een ander bedrijf gezet'; end if;

    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', v_vreemd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select (select count(*) from public.productkaarten) + (select count(*) from public.etiket_onderdelen) + (select count(*) from public.winkel_etiketten) into v_n;
    if v_n <> 0 then raise exception 'FOUT: ander bedrijf ziet % rijen', v_n; end if;
    reset role;
    perform set_config('request.jwt.claims', '', true);

    if has_table_privilege('anon', 'public.productkaarten', 'select') or has_table_privilege('anon', 'public.etiket_onderdelen', 'select') or has_table_privilege('anon', 'public.winkel_etiketten', 'select')
        or has_function_privilege('anon', 'public.winkel_etiket_zetten(uuid,text[],text[],text[],text[])', 'execute') or has_function_privilege('anon', 'public.etiket_onderdelen_zetten(uuid,bigint,jsonb)', 'execute')
        then raise exception 'FOUT: anon kan erbij'; end if;
    if has_table_privilege('service_role', 'public.productkaarten', 'insert') or has_table_privilege('service_role', 'public.productkaarten', 'update') then raise exception 'FOUT: een achtergrondtaak kan allergenen schrijven'; end if;
    raise exception 'GESLAAGD: productkaarten, receptuur en etiket';
end $$;
