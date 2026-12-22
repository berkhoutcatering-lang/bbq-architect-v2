-- Test voor migratie 20261222090414_leden_slot.
-- Draait in een transactie die aan het eind wordt teruggedraaid.
-- ALLEEN op de dev-database, nooit op live. Vereist seed_vier_naober.sql.
-- Verwacht: "GESLAAGD: ..." als EXCEPTION. Elke andere foutmelding is een fout.
do $$
declare
    v_org    uuid;
    v_vreemd uuid := gen_random_uuid();
    v_lid    uuid := gen_random_uuid();
    v_n      int;
    v_fouten text := '';
    v_poging text;
begin
    select id into v_org from public.organizations where slug = 'e2e-hop-en-bites';
    if v_org is null then
        raise exception 'GEWEIGERD: organisatie e2e-hop-en-bites ontbreekt; dit is geen dev-database';
    end if;

    insert into auth.users (id, email) values
        (v_vreemd, 'vreemd-' || v_vreemd || '@test.invalid'),
        (v_lid, 'lid-' || v_lid || '@test.invalid');

    -- De server mag een lid toevoegen.
    set local role service_role;
    insert into public.organization_members (organization_id, user_id, role, status)
    values (v_org, v_lid, 'Medewerker', 'active');
    reset role;

    -- Een vreemde en een medewerker mogen niets schrijven en geen uitnodiging lezen.
    foreach v_poging in array array[
        format('insert into public.organization_members (organization_id, user_id, role, status) values (%L, %L, ''Admin'', ''active'')', v_org, v_vreemd),
        format('update public.organization_members set role = ''Admin'' where user_id = %L', v_lid),
        format('delete from public.organization_members where user_id = %L', v_lid),
        format('insert into public.invitations (organization_id, email, role, invited_by) values (%L, ''x@test.invalid'', ''Admin'', %L)', v_org, v_lid),
        'select token from public.invitations'
    ] loop
        perform set_config('request.jwt.claim.sub', case when v_poging like 'insert into public.organization_members%' then v_vreemd else v_lid end::text, true);
        perform set_config('request.jwt.claims', json_build_object('sub', current_setting('request.jwt.claim.sub'), 'role', 'authenticated')::text, true);
        begin
            set local role authenticated;
            execute v_poging;
            v_fouten := v_fouten || E'\n- mocht wel: ' || v_poging;
        exception when insufficient_privilege then
            null;
        end;
        reset role;
    end loop;

    -- Het lid ziet zijn eigen lidmaatschap nog, en alleen dat.
    set local role authenticated;
    select count(*) into v_n from public.organization_members;
    reset role;
    if v_n <> 1 then v_fouten := v_fouten || E'\n- lid ziet ' || v_n || ' lidmaatschappen, verwacht 1'; end if;

    if v_fouten <> '' then raise exception 'MISLUKT:%', v_fouten; end if;
    raise exception 'GESLAAGD: alleen de server schrijft leden en uitnodigingen';
end $$;
