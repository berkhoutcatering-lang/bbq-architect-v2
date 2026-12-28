-- Test voor migratie 20270104100000_bon_logboek_alleen_leden.
-- Draait in een transactie die aan het eind wordt teruggedraaid.
-- ALLEEN op de dev-database, nooit op live. Vereist seed_vier_naober.sql.
-- Verwacht: "GESLAAGD: ..." als EXCEPTION. Elke andere foutmelding is een fout.
do $$
declare
    v_org    uuid;
    v_ander  uuid := gen_random_uuid();
    v_wie    jsonb := '{}';
    v_naam   text;
    v_bon    bigint;
    v_weg    bigint;
    v_zegt   text;
    v_fouten text := '';
begin
    select id into v_org from public.organizations where slug = 'e2e-hop-en-bites';
    if v_org is null then
        raise exception 'GEWEIGERD: organisatie e2e-hop-en-bites ontbreekt; dit is geen dev-database';
    end if;
    insert into public.organizations (id, name, slug) values (v_ander, 'Buurbedrijf', 'buur-' || v_ander);
    foreach v_naam in array array['lid', 'oud', 'buur', 'teller'] loop
        v_wie := v_wie || jsonb_build_object(v_naam, gen_random_uuid());
        insert into auth.users (id, email) values ((v_wie ->> v_naam)::uuid, v_naam || '-' || (v_wie ->> v_naam) || '@test.invalid');
    end loop;
    insert into public.organization_members (organization_id, user_id, role, status) values
        (v_org, (v_wie ->> 'lid')::uuid, 'Medewerker', 'active'), (v_org, (v_wie ->> 'oud')::uuid, 'Admin', 'inactive'), (v_ander, (v_wie ->> 'buur')::uuid, 'Admin', 'active');
    insert into public.kantoor_rechten (organization_id, user_id, recht, actief, gezet_door, alleen) values (v_org, (v_wie ->> 'teller')::uuid, 'tellen', true, (v_wie ->> 'lid')::uuid, true);
    insert into public.bonnen (organization_id) values (v_org) returning id into v_bon;
    select max(id) + 1000 into v_weg from public.bonnen;

    foreach v_naam in array array['lid', 'server', 'oud', 'buur', 'teller'] loop
        if v_naam = 'server' then
            perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
            set local role service_role;
        else
            perform set_config('request.jwt.claims', json_build_object('sub', v_wie ->> v_naam, 'role', 'authenticated')::text, true);
            set local role authenticated;
        end if;
        begin
            perform public.log_bon_action(v_bon, 'unlock', 'van ' || v_naam);
            v_zegt := 'geschreven';
        exception when others then v_zegt := sqlerrm; end;
        if v_zegt <> (case when v_naam in ('lid', 'server') then 'geschreven' else 'Bon ' || v_bon || ' not found' end) then
            v_fouten := v_fouten || E'\n- ' || v_naam || ' kreeg: ' || v_zegt;
        end if;
        begin
            perform public.log_bon_action(v_weg, 'unlock');
            v_zegt := 'geschreven';
        exception when others then v_zegt := sqlerrm; end;
        if v_zegt <> 'Bon ' || v_weg || ' not found' then v_fouten := v_fouten || E'\n- ' || v_naam || ' bij een onbekende bon: ' || v_zegt; end if;
        -- Nummer 0 hoort niet bij één bon (een deellink). Een lid mag dat, en het komt bij zijn eigen bedrijf.
        begin
            perform public.log_bon_action(0, 'share_created', 'van ' || v_naam);
            v_zegt := 'geschreven';
        exception when others then v_zegt := sqlerrm; end;
        if v_zegt <> (case when v_naam in ('lid', 'buur') then 'geschreven' else 'Bon 0 not found' end) then v_fouten := v_fouten || E'\n- ' || v_naam || ' bij nummer 0: ' || v_zegt; end if;
        reset role;
    end loop;
    perform set_config('request.jwt.claims', '', true);

    select string_agg(changes ->> 'detail', ', ' order by changes ->> 'detail') into v_zegt from public.audit_log where record_table = 'bonnen' and record_id = v_bon and action = 'unlock';
    if v_zegt is distinct from 'van lid, van server' then v_fouten := v_fouten || E'\n- in het logboek staat: ' || coalesce(v_zegt, 'niets'); end if;

    select string_agg((changes ->> 'detail') || case when organization_id = (case changes ->> 'detail' when 'van lid' then v_org else v_ander end) then ' goed' else ' fout' end, ', ' order by changes ->> 'detail') into v_zegt
      from public.audit_log where record_table = 'bonnen' and record_id = 0 and action = 'share_created' and user_id in ((v_wie ->> 'lid')::uuid, (v_wie ->> 'buur')::uuid);
    if v_zegt is distinct from 'van buur goed, van lid goed' then v_fouten := v_fouten || E'\n- bij nummer 0 staat: ' || coalesce(v_zegt, 'niets'); end if;

    if v_fouten <> '' then raise exception 'MISLUKT:%', v_fouten; end if;
    raise exception 'GESLAAGD: alleen een lid van dat bedrijf en de server schrijven in het logboek van een bon';
end $$;
