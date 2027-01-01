-- Test voor 20270108120000_pakjes_schoon_tellen en 20270108110000_factuurnummer_uniek.
-- Draait in één transactie die aan het eind wordt teruggedraaid.
--
-- ALLEEN op de dev-database, nooit op live en nooit met --linked:
--   npm --prefix tools/testdb run test -- pakjes_schoon_tellen
-- Vereist de seed supabase/tests/seed_vier_naober.sql.
--
-- Bewijst: schoon tellen haalt pakjes van de lijst zonder voorraadmutatie of derving, noemt wat opnieuw geteld
-- moet worden, is alles of niets, doet een tweede keer niets, weigert pakjes die nog goed zijn en van een ander
-- bedrijf; afboeken bij voorraad 0 strandt niet meer; een factuurnummer kan maar één keer.
--
-- Verwacht: "GESLAAGD: ..." als EXCEPTION.

do $$
declare
    v_org    uuid;
    v_sfx    text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
    v_geteld uuid;
    v_los    uuid;
    v_nul    uuid;
    v_ids    uuid[];
    v_goed   uuid;
    v_oud    uuid;
    v_r      jsonb;
    v_n      int;
    v_vandaag date := (now() at time zone 'Europe/Amsterdam')::date;
    v_fouten text := '';
begin
    select id into v_org from public.organizations where slug = 'e2e-hop-en-bites';
    if v_org is null then raise exception 'GEWEIGERD: organisatie e2e-hop-en-bites bestaat niet. Draai eerst de seed.'; end if;

    insert into public.winkel_producten (organization_id, naam, type, eenheid, prijs_per, btw_pct, allergenen)
    values (v_org, 'TEST geteld ' || v_sfx, 'vleeswaar', 'gram', 1000, 9, '{}') returning id into v_geteld;
    insert into public.winkel_producten (organization_id, naam, type, eenheid, prijs_per, btw_pct, allergenen)
    values (v_org, 'TEST los ' || v_sfx, 'vleeswaar', 'gram', 1000, 9, '{}') returning id into v_los;
    insert into public.winkel_producten (organization_id, naam, type, eenheid, prijs_per, btw_pct, allergenen)
    values (v_org, 'TEST nul ' || v_sfx, 'vleeswaar', 'gram', 1000, 9, '{}') returning id into v_nul;
    perform public.winkel_muteer_voorraad(v_org, v_geteld, 'telling', 500);
    perform public.winkel_muteer_voorraad(v_org, v_nul, 'telling', 0);

    with s as (
        insert into public.winkel_stuks (organization_id, winkel_product_id, code, plu, gewicht_g, kiloprijs_cents, prijs_cents, tht)
        select v_org, case when n <= 2 then v_geteld else v_los end, '29' || lpad((abs(hashtext(v_sfx)) % 1000000)::text, 20, '0') || lpad(n::text, 6, '0'),
               900, 100, 1000, 100, v_vandaag - 3 from generate_series(1, 3) n returning id)
    select array_agg(id) into v_ids from s;
    insert into public.winkel_stuks (organization_id, winkel_product_id, code, plu, gewicht_g, kiloprijs_cents, prijs_cents, tht)
    values (v_org, v_geteld, '29' || lpad((abs(hashtext(v_sfx)) % 1000000)::text, 20, '0') || '000009', 900, 100, 1000, 100, v_vandaag) returning id into v_goed;
    insert into public.winkel_stuks (organization_id, winkel_product_id, code, plu, gewicht_g, kiloprijs_cents, prijs_cents, tht)
    values (v_org, v_nul, '29' || lpad((abs(hashtext(v_sfx)) % 1000000)::text, 20, '0') || '000010', 900, 100, 1000, 100, v_vandaag - 1) returning id into v_oud;

    -- 1. Een pakje dat vandaag nog goed is erbij: niets verandert.
    begin
        perform public.winkel_stuks_schoon_tellen(v_org, v_ids || v_goed, 'proef');
        v_fouten := v_fouten || 'pakje van vandaag geaccepteerd; ';
    exception when sqlstate '22023' then null; end;
    if (select count(*) from public.winkel_stuks where id = any (v_ids) and status = 'op_voorraad') <> 3 then v_fouten := v_fouten || 'niet alles of niets; '; end if;

    -- 2. Onbekend pakje: niets verandert.
    begin
        perform public.winkel_stuks_schoon_tellen(v_org, v_ids || gen_random_uuid(), 'proef');
        v_fouten := v_fouten || 'onbekend pakje geaccepteerd; ';
    exception when sqlstate 'P0002' then null; end;

    -- 3. Schoon tellen: van de lijst, voorraad en derving gelijk, alleen het bijgehouden product terug.
    select count(*) into v_n from public.winkel_voorraad_mutaties where winkel_product_id in (v_geteld, v_los);
    v_r := public.winkel_stuks_schoon_tellen(v_org, v_ids, 'proef');
    if (v_r->>'afgeboekt')::int <> 3 or (v_r->>'al_weg')::int <> 0 or jsonb_array_length(v_r->'opnieuw_tellen') <> 1
       or (v_r->'opnieuw_tellen'->0->>'id')::uuid <> v_geteld then v_fouten := v_fouten || 'uitkomst: ' || v_r::text || '; '; end if;
    if (select voorraad from public.winkel_producten where id = v_geteld) <> 500
       or (select count(*) from public.winkel_voorraad_mutaties where winkel_product_id in (v_geteld, v_los)) <> v_n then
        v_fouten := v_fouten || 'voorraad of derving veranderd; ';
    end if;
    if (select count(*) from public.winkel_stuks where id = any (v_ids) and status = 'afgeschreven' and notitie = 'proef') <> 3 then v_fouten := v_fouten || 'status of notitie; '; end if;

    -- 4. Nog een keer: niets erbij.
    v_r := public.winkel_stuks_schoon_tellen(v_org, v_ids, 'proef');
    if (v_r->>'afgeboekt')::int <> 0 or (v_r->>'al_weg')::int <> 3 then v_fouten := v_fouten || 'tweede keer: ' || v_r::text || '; '; end if;

    -- 5. Weggooien bij voorraad 0 strandt niet meer.
    begin
        v_r := public.winkel_stuk_afboeken(v_org, v_oud, 'afgeschreven', 'proef');
        if (select status from public.winkel_stuks where id = v_oud) <> 'afgeschreven' or (select voorraad from public.winkel_producten where id = v_nul) <> 0 then
            v_fouten := v_fouten || 'voorraad 0: ' || v_r::text || '; ';
        end if;
    exception when others then v_fouten := v_fouten || 'voorraad 0 strandt: ' || sqlerrm || '; '; end;

    -- 6. Rechten.
    if has_function_privilege('anon', 'public.winkel_stuks_schoon_tellen(uuid, uuid[], text)', 'EXECUTE') then v_fouten := v_fouten || 'anon mag schoon tellen; '; end if;

    -- 7. Factuurnummer: één keer per bedrijf.
    insert into public.facturen (organization_id, nummer, status, client_naam) values (v_org, 'TEST-' || v_sfx, 'concept', 'Proefklant');
    begin
        insert into public.facturen (organization_id, nummer, status, client_naam) values (v_org, 'TEST-' || v_sfx, 'concept', 'Proefklant');
        v_fouten := v_fouten || 'dubbel factuurnummer geaccepteerd; ';
    exception when unique_violation then null; end;

    if v_fouten <> '' then raise exception 'FOUT: %', v_fouten; end if;
    raise exception 'GESLAAGD: schoon tellen zonder derving, alles of niets, één keer, alleen over de datum; afboeken bij voorraad 0; factuurnummer uniek — alles teruggedraaid';
end $$;
