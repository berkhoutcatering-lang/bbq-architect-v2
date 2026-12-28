-- Test voor migratie 20270104110000_opslag_per_bedrijf.
-- Draait in een transactie die aan het eind wordt teruggedraaid.
-- ALLEEN op de dev-database, nooit op live. Vereist seed_vier_naober.sql.
-- Verwacht: "GESLAAGD: ..." als EXCEPTION. Elke andere foutmelding is een fout.
do $$
declare
    v_mappen constant text[] := array['bonnen', 'brand-assets', 'gerechten-fotos', 'website-images', 'materieel', 'pricelists'];
    v_los    constant text[] := array['website-images', 'materieel']; -- hier staat alles los, zonder map per bedrijf
    v_org    uuid;
    v_ander  uuid := gen_random_uuid();
    v_wie    jsonb := '{}';
    v_naam   text;
    v_map    text;
    v_wil    text;
    v_kan    text;
    v_n      int;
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
    insert into storage.buckets (id, name, public) select b, b, true from unnest(v_mappen) b on conflict (id) do nothing;
    -- Zoals op live: deze leesregel uit 003 staat daar niet.
    drop policy if exists brand_assets_public_read on storage.objects;
    insert into storage.objects (bucket_id, name) select b, v_org || '/oud.jpg' from unnest(v_mappen) b;

    foreach v_naam in array array['lid', 'oud', 'buur', 'teller', 'anon'] loop
        foreach v_map in array v_mappen loop
            perform set_config('request.jwt.claims', case when v_naam = 'anon' then '{"role":"anon"}' else json_build_object('sub', v_wie ->> v_naam, 'role', 'authenticated')::text end, true);
            perform set_config('role', case when v_naam = 'anon' then 'anon' else 'authenticated' end, true);
            v_kan := '';
            begin
                -- Zoals de opslagdienst het doet: toevoegen of vervangen, en de rij terugvragen.
                begin
                    insert into storage.objects (bucket_id, name) values (v_map, v_org || '/oud.jpg') on conflict (bucket_id, name) do update set updated_at = now() returning 1 into v_n;
                    v_kan := v_kan || 'vervangen ';
                exception when insufficient_privilege then null; end;
                begin
                    insert into storage.objects (bucket_id, name) values (v_map, v_org || '/nieuw.jpg');
                    v_kan := v_kan || 'toevoegen ';
                exception when insufficient_privilege then null; end;
                begin
                    insert into storage.objects (bucket_id, name) values (v_map, 'zomaar.jpg');
                    v_kan := v_kan || 'buiten-elke-map ';
                exception when insufficient_privilege then null; end;
                update storage.objects set metadata = '{"door":"proef"}' where bucket_id = v_map;
                get diagnostics v_n = row_count;
                if v_n > 0 then v_kan := v_kan || 'wijzigen '; end if;
                delete from storage.objects where bucket_id = v_map;
                get diagnostics v_n = row_count;
                if v_n > 0 then v_kan := v_kan || 'wissen '; end if;
                raise exception using errcode = 'ZZ001';
            exception when sqlstate 'ZZ001' then null; end;
            perform set_config('role', 'none', true);
            v_wil := case when v_naam in ('lid', 'buur') and v_map = any (v_los) then 'vervangen toevoegen buiten-elke-map wijzigen wissen '
                          when v_naam = 'lid' then 'vervangen toevoegen wijzigen wissen ' else '' end;
            if v_kan <> v_wil then v_fouten := v_fouten || E'\n- ' || v_naam || ' in ' || v_map || ' kan: ' || v_kan || '(verwacht: ' || v_wil || ')'; end if;
        end loop;
    end loop;

    -- Een lid blijft in zijn eigen map.
    perform set_config('request.jwt.claims', json_build_object('sub', v_wie ->> 'lid', 'role', 'authenticated')::text, true);
    foreach v_map in array array['bonnen', 'brand-assets', 'gerechten-fotos', 'pricelists'] loop
        perform set_config('role', 'authenticated', true);
        begin
            insert into storage.objects (bucket_id, name) values (v_map, v_ander || '/x.jpg');
            v_fouten := v_fouten || E'\n- een lid zet iets bij het buurbedrijf in ' || v_map;
        exception when insufficient_privilege then null; end;
        perform set_config('role', 'none', true);
    end loop;

    if v_fouten <> '' then raise exception 'MISLUKT:%', v_fouten; end if;
    raise exception 'GESLAAGD: in de opslag zet, vervangt en wist alleen een lid, en waar mappen zijn in die van zijn eigen bedrijf';
end $$;
