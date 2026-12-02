-- Test voor de souschef-notities en de Telegram-bel
-- (migratie 20261202150000_souschef_notities).
-- Draait in een transactie die aan het eind wordt teruggedraaid: er blijft
-- niets achter, ook niet de tijdelijke testgebruiker.
--
-- ALLEEN op de testdatabase, nooit op live:
--
--   npm --prefix tools/testdb run test -- souschef_notities
--
-- Vereist de seed supabase/tests/seed_vier_naober.sql (organisatie
-- e2e-hop-en-bites); zonder die organisatie weigert de test te draaien.
--
-- Verwacht: "GESLAAGD: ..." als EXCEPTION. Elke andere melding is een echte fout.
--
-- Het scenario:
--   1. Maken: zelfde sleutel = zelfde notitie; lege of te lange tekst en een
--      onbekende bron = ongeldig.
--   2. Verzetten naar morgen: zelfde kloktijd (ook over de zomertijdwissel),
--      zonder moment 08:00; de bel-velden worden leeggemaakt.
--   3. Bellen: alleen met een koppeling waarvan de bel aan staat; een claim
--      geldt 10 minuten (twee rondes direct na elkaar = één keer bellen);
--      na 5 pogingen nooit meer; na een gelukt bericht niet nog eens; een
--      moment in het verleden belt in de eerstvolgende ronde; proef claimt niet.
--   4. Afvinken: gedaan (ook twee keer), onbekend bij een andere organisatie.
--   5. Koppelcode: eenmalig, 10 minuten; een nieuwe koppeling vervangt de oude.
--   6. Rechten: anon niets; een lid maakt en ziet notities; een niet-lid ziet
--      niets en krijgt 42501; de belfuncties alleen voor service_role.

do $$
declare
    v_org      uuid;
    v_vreemd   uuid := gen_random_uuid();
    v_user     uuid := gen_random_uuid();
    v_sleutel  uuid := gen_random_uuid();
    v_r        jsonb;
    v_id       uuid;
    v_id2      uuid;
    v_id_oud   uuid;
    v_code     text;
    v_tel      bigint;
    v_n        public.notities%rowtype;
    v_t0       timestamptz := '2026-12-02 19:45+01';
    v_sig      text;
    v_gebruiker_ok boolean := false;
    v_fouten   text := '';
begin
    select id into v_org from public.organizations where slug = 'e2e-hop-en-bites';
    if v_org is null then
        raise exception 'GEWEIGERD: organisatie e2e-hop-en-bites bestaat niet. Deze test draait alleen op de testdatabase, na supabase/tests/seed_vier_naober.sql.';
    end if;
    if to_regclass('public.notities') is null then
        raise exception 'GEWEIGERD: migratie 20261202150000_souschef_notities staat nog niet op deze database.';
    end if;

    -- ── 1. Maken.
    v_r := public.notitie_maken(v_org, v_sleutel, '  Groothandel bestellen  ', v_t0, 'souschef');
    if v_r->>'uitkomst' <> 'aangemaakt' then v_fouten := v_fouten || 'maken: ' || v_r::text || '; '; end if;
    v_id := (v_r->>'id')::uuid;
    v_r := public.notitie_maken(v_org, v_sleutel, 'iets anders', null, 'souschef');
    if (v_r->>'id')::uuid is distinct from v_id then v_fouten := v_fouten || 'zelfde sleutel gaf een andere id; '; end if;
    select count(*) into v_tel from public.notities where organization_id = v_org;
    if v_tel <> 1 then v_fouten := v_fouten || 'zelfde sleutel gaf ' || v_tel || ' notities; '; end if;
    select * into v_n from public.notities where id = v_id;
    if v_n.tekst <> 'Groothandel bestellen' then v_fouten := v_fouten || 'tekst niet getrimd: ' || v_n.tekst || '; '; end if;
    if v_n.status <> 'open' then v_fouten := v_fouten || 'status ' || v_n.status || '; '; end if;

    v_r := public.notitie_maken(v_org, gen_random_uuid(), '   ', null, 'souschef');
    if v_r->>'uitkomst' <> 'ongeldig' then v_fouten := v_fouten || 'lege tekst: ' || v_r::text || '; '; end if;
    v_r := public.notitie_maken(v_org, gen_random_uuid(), repeat('x', 501), null, 'souschef');
    if v_r->>'uitkomst' <> 'ongeldig' then v_fouten := v_fouten || '501 tekens: ' || v_r::text || '; '; end if;
    v_r := public.notitie_maken(v_org, gen_random_uuid(), 'bron?', null, 'mail');
    if v_r->>'uitkomst' <> 'ongeldig' then v_fouten := v_fouten || 'bron mail: ' || v_r::text || '; '; end if;

    -- ── 2. Verzetten.
    v_r := public.notitie_verzetten(v_org, v_id, '2026-12-02 21:00+01');
    if v_r->>'uitkomst' <> 'verzet' or (v_r->>'herinner_at')::timestamptz <> '2026-12-03 19:45+01'::timestamptz then
        v_fouten := v_fouten || 'verzetten gewone dag: ' || v_r::text || '; ';
    end if;
    update public.notities set herinner_at = '2027-03-27 19:45+01' where id = v_id;
    v_r := public.notitie_verzetten(v_org, v_id, '2027-03-27 21:00+01');
    if (v_r->>'herinner_at')::timestamptz <> '2027-03-28 19:45+02'::timestamptz then
        v_fouten := v_fouten || 'verzetten over de zomertijd: ' || v_r::text || '; ';
    end if;
    v_id2 := (public.notitie_maken(v_org, gen_random_uuid(), 'Zonder moment', null, 'app')->>'id')::uuid;
    v_r := public.notitie_verzetten(v_org, v_id2, '2026-12-02 23:30+01');
    if (v_r->>'herinner_at')::timestamptz <> '2026-12-03 08:00+01'::timestamptz then
        v_fouten := v_fouten || 'verzetten zonder moment: ' || v_r::text || '; ';
    end if;
    update public.notities set herinnerd_at = now(), bel_geclaimd_at = now(), bel_pogingen = 3, bel_fout = 'x' where id = v_id;
    perform public.notitie_verzetten(v_org, v_id, '2026-12-02 21:00+01');
    select * into v_n from public.notities where id = v_id;
    if v_n.herinnerd_at is not null or v_n.bel_geclaimd_at is not null or v_n.bel_pogingen <> 0 or v_n.bel_fout is not null then
        v_fouten := v_fouten || 'verzetten maakte de bel-velden niet leeg; ';
    end if;
    v_r := public.notitie_verzetten(v_vreemd, v_id, '2026-12-02 21:00+01');
    if v_r->>'uitkomst' <> 'onbekend' then v_fouten := v_fouten || 'verzetten bij andere organisatie: ' || v_r::text || '; '; end if;

    -- ── 3. Bellen. Eén notitie, moment 2026-12-03 19:45.
    delete from public.notities where id = v_id2;
    update public.notities set herinner_at = '2026-12-03 19:45+01' where id = v_id;

    select count(*) into v_tel from public.notities_te_bellen('2026-12-03 20:00+01') b where b.organization_id = v_org;
    if v_tel <> 0 then v_fouten := v_fouten || 'zonder koppeling ' || v_tel || ' te bellen; '; end if;
    insert into public.telegram_koppeling (organization_id, chat_id, bel_aan, gekoppeld_at) values (v_org, 111, false, now());
    select count(*) into v_tel from public.notities_te_bellen('2026-12-03 20:00+01') b where b.organization_id = v_org;
    if v_tel <> 0 then v_fouten := v_fouten || 'bel uit maar ' || v_tel || ' te bellen; '; end if;
    update public.telegram_koppeling set bel_aan = true where organization_id = v_org;

    select count(*) into v_tel from public.notities_te_bellen('2026-12-03 19:40+01') b where b.organization_id = v_org;
    if v_tel <> 0 then v_fouten := v_fouten || 'vóór het moment al te bellen; '; end if;

    select count(*) into v_tel from public.notities_te_bellen('2026-12-03 20:00+01', 20, true) b where b.organization_id = v_org;
    if v_tel <> 1 then v_fouten := v_fouten || 'proef gaf ' || v_tel || ' i.p.v. 1; '; end if;
    select * into v_n from public.notities where id = v_id;
    if v_n.bel_geclaimd_at is not null or v_n.bel_pogingen <> 0 then v_fouten := v_fouten || 'proef claimde; '; end if;

    select count(*) into v_tel from public.notities_te_bellen('2026-12-03 20:00+01') b where b.organization_id = v_org and b.chat_id = 111 and b.tekst = 'Groothandel bestellen';
    if v_tel <> 1 then v_fouten := v_fouten || 'eerste ronde gaf ' || v_tel || ' i.p.v. 1 (met chat en tekst); '; end if;
    select count(*) into v_tel from public.notities_te_bellen('2026-12-03 20:00+01') b where b.organization_id = v_org;
    if v_tel <> 0 then v_fouten := v_fouten || 'tweede ronde direct erna belde nog eens; '; end if;
    select count(*) into v_tel from public.notities_te_bellen('2026-12-03 20:09+01') b where b.organization_id = v_org;
    if v_tel <> 0 then v_fouten := v_fouten || 'claim na 9 minuten al vervallen; '; end if;
    select count(*) into v_tel from public.notities_te_bellen('2026-12-03 20:11+01') b where b.organization_id = v_org;
    if v_tel <> 1 then v_fouten := v_fouten || 'claim na 11 minuten niet vervallen; '; end if;
    if (select bel_fout from public.notities where id = v_id) is null then
        v_fouten := v_fouten || 'claim zonder resultaat liet geen fout achter; ';
    end if;
    perform public.notitie_bel_resultaat(v_id, false, 'Forbidden: bot was blocked by the user');
    select * into v_n from public.notities where id = v_id;
    if v_n.bel_fout is distinct from 'Forbidden: bot was blocked by the user' or v_n.bel_geclaimd_at is not null or v_n.bel_pogingen <> 2 then
        v_fouten := v_fouten || 'mislukt resultaat: fout ' || coalesce(v_n.bel_fout, 'leeg') || ', pogingen ' || v_n.bel_pogingen || '; ';
    end if;
    perform public.notities_te_bellen('2026-12-03 20:12+01');
    perform public.notitie_bel_resultaat(v_id, false, repeat('y', 400));
    select * into v_n from public.notities where id = v_id;
    if length(v_n.bel_fout) <> 300 then v_fouten := v_fouten || 'lange fout niet afgekapt; '; end if;
    perform public.notities_te_bellen('2026-12-03 20:13+01');
    perform public.notitie_bel_resultaat(v_id, false, 'x');
    select bel_pogingen into v_tel from public.notities where id = v_id;
    if v_tel <> 4 then v_fouten := v_fouten || 'na vier rondes ' || v_tel || ' pogingen; '; end if;
    select count(*) into v_tel from public.notities_te_bellen('2026-12-03 20:15+01') b where b.organization_id = v_org;
    if v_tel <> 1 then v_fouten := v_fouten || 'vijfde poging niet gedaan; '; end if;
    perform public.notitie_bel_resultaat(v_id, false, 'x');
    select count(*) into v_tel from public.notities_te_bellen('2026-12-04 09:00+01') b where b.organization_id = v_org;
    if v_tel <> 0 then v_fouten := v_fouten || 'na 5 pogingen nog gebeld; '; end if;

    -- Gelukt: daarna niet nog eens.
    perform public.notitie_verzetten(v_org, v_id, '2026-12-04 09:00+01');
    select count(*) into v_tel from public.notities_te_bellen('2026-12-05 20:00+01') b where b.organization_id = v_org;
    if v_tel <> 1 then v_fouten := v_fouten || 'na verzetten niet weer gebeld; '; end if;
    perform public.notitie_bel_resultaat(v_id, true, null);
    select * into v_n from public.notities where id = v_id;
    if v_n.herinnerd_at is null or v_n.bel_fout is not null then v_fouten := v_fouten || 'gelukt niet vastgelegd; '; end if;
    select count(*) into v_tel from public.notities_te_bellen('2026-12-05 21:00+01') b where b.organization_id = v_org;
    if v_tel <> 0 then v_fouten := v_fouten || 'na gelukt nog eens gebeld; '; end if;

    -- Moment al voorbij bij het maken: de eerstvolgende ronde.
    v_id2 := (public.notitie_maken(v_org, gen_random_uuid(), 'Te laat ingevoerd', now() - interval '2 hours', 'souschef')->>'id')::uuid;
    select count(*) into v_tel from public.notities_te_bellen(now()) b where b.id = v_id2;
    if v_tel <> 1 then v_fouten := v_fouten || 'moment in het verleden niet gebeld; '; end if;

    -- Zonder moment wordt nooit gebeld.
    v_id_oud := (public.notitie_maken(v_org, gen_random_uuid(), 'Ooit', null, 'souschef')->>'id')::uuid;
    select count(*) into v_tel from public.notities_te_bellen(now() + interval '30 days') b where b.id = v_id_oud;
    if v_tel <> 0 then v_fouten := v_fouten || 'notitie zonder moment gebeld; '; end if;

    -- ── 4. Afvinken.
    v_r := public.notitie_afvinken(v_org, v_id2, 'telegram');
    if v_r->>'uitkomst' <> 'gedaan' then v_fouten := v_fouten || 'afvinken: ' || v_r::text || '; '; end if;
    select * into v_n from public.notities where id = v_id2;
    if v_n.status <> 'gedaan' or v_n.gedaan_at is null or v_n.gedaan_bron <> 'telegram' then v_fouten := v_fouten || 'afvinken niet vastgelegd; '; end if;
    v_r := public.notitie_afvinken(v_org, v_id2, 'app');
    if v_r->>'uitkomst' <> 'gedaan' then v_fouten := v_fouten || 'twee keer afvinken: ' || v_r::text || '; '; end if;
    if (select gedaan_bron from public.notities where id = v_id2) <> 'telegram' then v_fouten := v_fouten || 'tweede keer afvinken overschreef de bron; '; end if;
    v_r := public.notitie_verzetten(v_org, v_id2, now());
    if v_r->>'uitkomst' <> 'onbekend' then v_fouten := v_fouten || 'morgen op een afgevinkte notitie: ' || v_r::text || '; '; end if;
    v_r := public.notitie_afvinken(v_vreemd, v_id_oud, 'app');
    if v_r->>'uitkomst' <> 'onbekend' then v_fouten := v_fouten || 'afvinken bij andere organisatie: ' || v_r::text || '; '; end if;
    update public.notities set herinnerd_at = null, bel_pogingen = 0, herinner_at = now() - interval '1 hour' where id = v_id2;
    select count(*) into v_tel from public.notities_te_bellen(now()) b where b.id = v_id2;
    if v_tel <> 0 then v_fouten := v_fouten || 'afgevinkte notitie gebeld; '; end if;

    -- ── 5. Koppelcode.
    v_r := public.telegram_koppelcode_maken(v_org);
    v_code := v_r->>'code';
    if v_code !~ '^[A-HJ-NP-Z2-9]{8}$' then v_fouten := v_fouten || 'code ' || coalesce(v_code, 'leeg') || ' heeft niet de vorm; '; end if;
    if exists (select 1 from public.telegram_koppelcodes where code_hash = v_code) then v_fouten := v_fouten || 'code onversleuteld opgeslagen; '; end if;
    v_r := public.telegram_koppelen(v_code, 222);
    if v_r->>'uitkomst' <> 'gekoppeld' then v_fouten := v_fouten || 'koppelen: ' || v_r::text || '; '; end if;
    if (select chat_id from public.telegram_koppeling where organization_id = v_org) <> 222 then v_fouten := v_fouten || 'nieuwe koppeling verving de oude niet; '; end if;
    if not (select bel_aan from public.telegram_koppeling where organization_id = v_org) then v_fouten := v_fouten || 'koppelen zette de bel uit; '; end if;
    if public.telegram_org_van_chat(222) is distinct from v_org then v_fouten := v_fouten || 'org_van_chat 222 klopt niet; '; end if;
    if public.telegram_org_van_chat(111) is not null then v_fouten := v_fouten || 'oud gesprek 111 hoort nog bij de organisatie; '; end if;
    v_r := public.telegram_koppelen(v_code, 333);
    if v_r->>'uitkomst' <> 'ongeldig' then v_fouten := v_fouten || 'code twee keer bruikbaar; '; end if;
    v_r := public.telegram_koppelen('ABCDEFGH', 333);
    if v_r->>'uitkomst' <> 'ongeldig' then v_fouten := v_fouten || 'verzonnen code werkte; '; end if;
    v_code := public.telegram_koppelcode_maken(v_org)->>'code';
    update public.telegram_koppelcodes set verloopt_at = now() - interval '1 second' where organization_id = v_org and gebruikt_at is null;
    v_r := public.telegram_koppelen(v_code, 333);
    if v_r->>'uitkomst' <> 'ongeldig' then v_fouten := v_fouten || 'verlopen code werkte; '; end if;
    v_code := public.telegram_koppelcode_maken(v_org)->>'code';
    v_r := public.telegram_koppelen(lower(v_code), 333);
    if v_r->>'uitkomst' <> 'gekoppeld' then v_fouten := v_fouten || 'code in kleine letters werkte niet; '; end if;

    -- ── 6a. In het echt, als lid en als niet-lid (teruggedraaid).
    begin
        insert into auth.users (id, aud, role, email)
        values (v_user, 'authenticated', 'authenticated', 'notities-' || v_user || '@example.invalid');
        insert into public.organization_members (organization_id, user_id, role, status)
        values (v_org, v_user, 'Medewerker', 'active');
        v_gebruiker_ok := true;
    exception when others then
        v_fouten := v_fouten || 'tijdelijke testgebruiker niet aan te maken (' || sqlerrm || '); ';
    end;

    if v_gebruiker_ok then
        begin
            perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
            perform set_config('role', 'authenticated', true);

            v_r := public.notitie_maken(v_org, gen_random_uuid(), 'Van een lid', null, 'app');
            if v_r->>'uitkomst' <> 'aangemaakt' then v_fouten := v_fouten || 'lid: maken ' || v_r::text || '; '; end if;
            select count(*) into v_tel from public.notities;
            if v_tel < 3 then v_fouten := v_fouten || 'lid ziet ' || v_tel || ' notities; '; end if;
            v_r := public.notitie_afvinken(v_org, (v_r->>'id')::uuid, 'app');
            if v_r->>'uitkomst' <> 'gedaan' then v_fouten := v_fouten || 'lid: afvinken ' || v_r::text || '; '; end if;
            begin
                update public.notities set tekst = 'stiekem' where organization_id = v_org;
                if found then v_fouten := v_fouten || 'lid kon direct bijwerken; '; end if;
            exception when insufficient_privilege then null;
            end;
            begin
                perform public.notities_te_bellen(now());
                v_fouten := v_fouten || 'lid mocht notities_te_bellen; ';
            exception when insufficient_privilege then null;
            end;
            begin
                perform public.telegram_koppelen('ABCDEFGH', 444);
                v_fouten := v_fouten || 'lid mocht telegram_koppelen; ';
            exception when insufficient_privilege then null;
            end;
            begin
                perform public.telegram_koppelcode_maken(v_org);
                v_fouten := v_fouten || 'lid mocht een koppelcode maken (dan kan een medewerker de bel kapen); ';
            exception when insufficient_privilege then null;
            end;

            perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
            select count(*) into v_tel from public.notities;
            if v_tel <> 0 then v_fouten := v_fouten || 'niet-lid ziet ' || v_tel || ' notities; '; end if;
            begin
                perform public.notitie_maken(v_org, gen_random_uuid(), 'Van een vreemde', null, 'app');
                v_fouten := v_fouten || 'niet-lid mocht maken; ';
            exception when insufficient_privilege then null;
            end;
            begin
                perform public.telegram_koppelcode_maken(v_org);
                v_fouten := v_fouten || 'niet-lid mocht een koppelcode maken; ';
            exception when insufficient_privilege then null;
            end;

            perform set_config('request.jwt.claims', '{"role":"anon"}', true);
            perform set_config('role', 'anon', true);
            begin
                perform public.notitie_maken(v_org, gen_random_uuid(), 'anon', null, 'app');
                v_fouten := v_fouten || 'anon mocht maken; ';
            exception when insufficient_privilege then
                if sqlerrm not like 'permission denied for function%' then
                    v_fouten := v_fouten || 'anon: verkeerde weigering (' || sqlerrm || '); ';
                end if;
            end;

            raise exception 'terug_naar_postgres';
        exception when others then
            if sqlerrm <> 'terug_naar_postgres' then
                v_fouten := v_fouten || 'als lid/niet-lid/anon: ' || sqlerrm || '; ';
            end if;
        end;
    end if;
    perform set_config('request.jwt.claims', '', true);

    -- ── 6b. Rechten.
    foreach v_sig in array array[
        'public.notitie_maken(uuid, uuid, text, timestamptz, text)',
        'public.notitie_afvinken(uuid, uuid, text)',
        'public.notitie_verzetten(uuid, uuid, timestamptz)'
    ] loop
        if has_function_privilege('anon', v_sig, 'EXECUTE') then v_fouten := v_fouten || 'anon mag ' || v_sig || '; '; end if;
        if not has_function_privilege('authenticated', v_sig, 'EXECUTE') then v_fouten := v_fouten || 'authenticated mist ' || v_sig || '; '; end if;
        if not has_function_privilege('service_role', v_sig, 'EXECUTE') then v_fouten := v_fouten || 'service_role mist ' || v_sig || '; '; end if;
    end loop;
    foreach v_sig in array array[
        'public.telegram_koppelcode_maken(uuid)',
        'public.notities_te_bellen(timestamptz, integer, boolean)',
        'public.notitie_bel_resultaat(uuid, boolean, text)',
        'public.telegram_koppelen(text, bigint)',
        'public.telegram_org_van_chat(bigint)'
    ] loop
        if has_function_privilege('anon', v_sig, 'EXECUTE') then v_fouten := v_fouten || 'anon mag ' || v_sig || '; '; end if;
        if has_function_privilege('authenticated', v_sig, 'EXECUTE') then v_fouten := v_fouten || 'authenticated mag ' || v_sig || '; '; end if;
        if not has_function_privilege('service_role', v_sig, 'EXECUTE') then v_fouten := v_fouten || 'service_role mist ' || v_sig || '; '; end if;
    end loop;
    if has_table_privilege('anon', 'public.notities', 'SELECT') then v_fouten := v_fouten || 'anon mag notities lezen; '; end if;
    foreach v_sig in array array['public.telegram_koppeling', 'public.telegram_koppelcodes'] loop
        if has_table_privilege('anon', v_sig, 'SELECT') or has_table_privilege('authenticated', v_sig, 'SELECT') then
            v_fouten := v_fouten || v_sig || ' leesbaar voor anon/authenticated; ';
        end if;
        if not (select relrowsecurity from pg_class where oid = v_sig::regclass) then v_fouten := v_fouten || v_sig || ' zonder RLS; '; end if;
    end loop;
    if not (select relrowsecurity from pg_class where oid = 'public.notities'::regclass) then v_fouten := v_fouten || 'notities zonder RLS; '; end if;

    if v_fouten <> '' then raise exception 'FOUT: %', v_fouten; end if;
    raise exception 'GESLAAGD: maken idempotent en gecontroleerd; morgen op dezelfde kloktijd (ook over de zomertijd) of 08:00; bellen alleen met bel aan, claim 10 min, max 5 pogingen, niet na gelukt, verleden in de eerstvolgende ronde, proef claimt niet; afvinken idempotent; koppelcode eenmalig en 10 min, vervangt het oude gesprek; lid ja, niet-lid en anon nee; belfuncties alleen service_role — alles teruggedraaid';
end $$;
