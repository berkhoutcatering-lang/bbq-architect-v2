-- Test voor contract 1.4 (migratie 20261202120000_toonbank_bestellingen):
-- kadopakketten en bestellingen aan de toonbank. Pakket maken (goedkeuring van
-- de eigenaar, btw-verdeling naar winkelwaarde, alcoholgrens, idempotent),
-- bestelling maken (vrij over alle onderdelen samen, te_weinig_vrij legt niets
-- vast, momentopname van prijs, btw en statiegeld, idempotent), de reservering
-- tot ophalen of annuleren, de afhaallijst met bestellingen, verlengen,
-- annuleren, ophalen met de bon, en de controles op de bon (dubbel, geannuleerd,
-- afwijkende prijs, geen 75%-toets tegen de catalogus). Draait in één
-- transactie die aan het eind wordt teruggedraaid.
--
-- ALLEEN op de dev-database, nooit op live en nooit met --linked:
--
--   npx supabase db query --db-url "$DEV_DB_URL" -o table -f supabase/tests/toonbank_bestellingen.sql
--
-- of lokaal: npm --prefix tools/testdb run test -- toonbank_bestellingen
-- Vereist de seed supabase/tests/seed_vier_naober.sql.
--
-- Verwacht: "GESLAAGD: ..." als EXCEPTION.

create function pg_temp.tb_bon(p_gid uuid, p_volgnr bigint, p_bonnummer text, p_regels jsonb, p_extra jsonb default '{}')
returns jsonb language sql as $$
    select jsonb_build_object('soort', 'bon', 'gebeurtenis_id', p_gid, 'volgnummer', p_volgnr, 'moment', now(),
        'medewerker_id', null, 'bon_id', p_gid, 'bonnummer', p_bonnummer, 'bon_volgnummer', split_part(p_bonnummer, '-', 2)::int,
        'status', 'afgerond', 'kanaal', 'winkel', 'catalogus_versie', 1,
        'leeftijd', jsonb_build_object('uitkomst', 'vastgesteld', 'at', now()),
        'regels', p_regels || jsonb_build_array(jsonb_build_object('regelnr', 99, 'soort', 'betaling', 'betaalmethode', 'pin',
            'betaal_bevestiging', 'handmatig', 'bedrag_cents', (select coalesce(sum((r->>'bedrag_cents')::int), 0) from jsonb_array_elements(p_regels) r))),
        'totaal_cents', (select coalesce(sum((r->>'bedrag_cents')::int), 0) from jsonb_array_elements(p_regels) r),
        'afronding_cents', 0) || p_extra
$$;

-- Een verkoopregel van een bestelling (prijs_bron bestelling).
create function pg_temp.tb_regel(p_nr int, p_artikel uuid, p_naam text, p_aantal int, p_stuk int, p_btw jsonb, p_alcohol boolean, p_onderdelen jsonb, p_order bigint)
returns jsonb language sql as $$
    select jsonb_build_object('regelnr', p_nr, 'soort', 'verkoop', 'artikel_id', p_artikel, 'naam', p_naam, 'aantal', p_aantal,
        'stuk_cents', p_stuk, 'korting_cents', 0, 'bedrag_cents', p_aantal * p_stuk, 'btw', p_btw,
        'alcohol', p_alcohol, 'onderdelen', p_onderdelen, 'prijs_bron', 'bestelling', 'order_id', p_order)
$$;

create function pg_temp.tb_stuur(p_org uuid, p_app uuid, p_m jsonb)
returns public.toonbank_journaal language plpgsql as $$
declare
    v public.toonbank_journaal;
begin
    perform public.toonbank_journaal_opslaan(p_org, p_app, jsonb_build_array(p_m), '1.4.0');
    perform public.toonbank_verwerk_wachtrij(p_org, p_app);
    select * into v from public.toonbank_journaal where organization_id = p_org and gebeurtenis_id = (p_m->>'gebeurtenis_id')::uuid;
    return v;
end $$;

-- Ophalen vanaf de tablet; geeft het resultaat.
create function pg_temp.ophaal(p_org uuid, p_app uuid, p_order bigint, p_mw uuid, p_bon uuid, p_leeftijd text)
returns jsonb language sql as $$
    select (public.toonbank_ophaal_vraag(p_org, p_app, 'order', p_order, null, gen_random_uuid(), now(), p_mw, p_bon, null, null,
                                         p_leeftijd, '1.4.0', now()))->'resultaat'
$$;

do $$
declare
    v_org      uuid;
    v_sfx      text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
    v_hash     text := repeat('a', 32) || ':' || repeat('b', 128);
    v_vandaag  date := (now() at time zone 'Europe/Amsterdam')::date;
    v_app      uuid;
    v_code     text;
    v_eig      uuid;
    v_mw       uuid;
    v_bier     uuid;
    v_kaas     uuid;
    v_worst    uuid;
    v_a_bier   uuid;
    v_a_kaas   uuid;
    v_a_worst  uuid;
    v_pak      uuid;
    v_gk       uuid;
    v_g        uuid;
    v_r        jsonb;
    v_r2       jsonb;
    v_rij      record;
    v_o1       bigint;
    v_o2       bigint;
    v_o3       bigint;
    v_o4       bigint;
    v_pak_tb   uuid;
    v_lijst    jsonb;
    v_best     jsonb;
    v_j        public.toonbank_journaal;
    v_b1       uuid := gen_random_uuid();
    v_b2       uuid := gen_random_uuid();
    v_b3       uuid := gen_random_uuid();
    v_b4       uuid := gen_random_uuid();
    v_b5       uuid := gen_random_uuid();
    v_b6       uuid := gen_random_uuid();
    v_n        int;
    v_fouten   text := '';
begin
    select id into v_org from public.organizations where slug = 'e2e-hop-en-bites';
    if v_org is null then
        raise exception 'GEWEIGERD: organisatie e2e-hop-en-bites bestaat niet. Deze test draait alleen op de dev-database, na supabase/tests/seed_vier_naober.sql.';
    end if;
    update public.winkel_instellingen set toonbank_alcohol_toegestaan = true where organization_id = v_org;

    v_r := public.toonbank_apparaat_nieuw(v_org, 'TEST bestellingen ' || v_sfx, 'winkel', v_hash);
    v_app := (v_r->>'apparaat_id')::uuid; v_code := v_r->>'code';
    insert into public.personeel (organization_id, naam, toonbank_rol) values (v_org, 'TEST Eigenaar', 'eigenaar') returning id into v_eig;
    insert into public.personeel (organization_id, naam, toonbank_rol) values (v_org, 'TEST Sanne', 'medewerker') returning id into v_mw;

    -- Producten: bier (21%, alcohol, statiegeld 15 ct, 10 stuks), kaas (9%, 5 stuks), worst (9%, niet bijgehouden).
    insert into public.winkel_producten (organization_id, naam, type, eenheid, prijs_per, btw_pct, alcohol, statiegeld_cents, winkelprijs_incl_cents)
    values (v_org, 'TEST bier ' || v_sfx, 'bier', 'stuk', 1, 21, true, 15, 300) returning id into v_bier;
    insert into public.winkel_producten (organization_id, naam, type, eenheid, prijs_per, btw_pct, alcohol, winkelprijs_incl_cents)
    values (v_org, 'TEST kaas ' || v_sfx, 'overig', 'stuk', 1, 9, false, 650) returning id into v_kaas;
    insert into public.winkel_producten (organization_id, naam, type, eenheid, prijs_per, btw_pct, alcohol, winkelprijs_incl_cents)
    values (v_org, 'TEST worst ' || v_sfx, 'overig', 'stuk', 1, 9, false, 500) returning id into v_worst;
    perform public.winkel_muteer_voorraad(v_org, v_bier, 'telling', 10);
    perform public.winkel_muteer_voorraad(v_org, v_kaas, 'telling', 5);

    -- Artikelen aan de toonbank, elk één product.
    insert into public.winkel_artikelen (organization_id, slug, naam, prijs_cents, btw_pct, actief, publiek, kanalen, alcohol)
    values (v_org, 'test-tbb-bier-' || v_sfx, 'TEST Bier', 300, 21, true, false, array['toonbank'], true) returning id into v_a_bier;
    insert into public.winkel_artikelen (organization_id, slug, naam, prijs_cents, btw_pct, actief, publiek, kanalen)
    values (v_org, 'test-tbb-kaas-' || v_sfx, 'TEST Kaas', 650, 9, true, false, array['toonbank']) returning id into v_a_kaas;
    insert into public.winkel_artikelen (organization_id, slug, naam, prijs_cents, btw_pct, actief, publiek, kanalen)
    values (v_org, 'test-tbb-worst-' || v_sfx, 'TEST Worst', 500, 9, true, false, array['toonbank']) returning id into v_a_worst;
    insert into public.winkel_artikel_slots (organization_id, artikel_id, volgorde, slot_type, naam, hoeveelheid, eenheid, standaard_product_id) values
        (v_org, v_a_bier, 1, 'bier', 'Bier', 1, 'stuk', v_bier),
        (v_org, v_a_kaas, 1, 'kaas', 'Kaas', 1, 'stuk', v_kaas),
        (v_org, v_a_worst, 1, 'worst', 'Worst', 1, 'stuk', v_worst);

    -- ── 1. Pakket maken ──────────────────────────────────────────────────────
    v_r := public.toonbank_pakket_maken(v_org, v_app, gen_random_uuid(), gen_random_uuid(), 'Bierpakket', 1000,
        jsonb_build_array(jsonb_build_object('artikel_id', v_a_bier, 'aantal', 2), jsonb_build_object('artikel_id', v_a_kaas, 'aantal', 1)));
    if v_r->>'uitkomst' <> 'goedkeuring_onjuist' then v_fouten := v_fouten || 'pakket zonder goedkeuring: ' || v_r::text || '; '; end if;

    begin
        insert into public.toonbank_sessies (organization_id, apparaat_id, medewerker_id, token_hash, rol, doel, geldig_tot)
        values (v_org, v_app, v_mw, repeat('c', 64), 'medewerker', 'pakket_maken', now() + interval '60 seconds');
        v_fouten := v_fouten || 'pakket_maken door een medewerker toegestaan; ';
    exception when check_violation then null;
    end;

    insert into public.toonbank_sessies (organization_id, apparaat_id, medewerker_id, token_hash, rol, doel, geldig_tot)
    values (v_org, v_app, v_eig, repeat('d', 64), 'eigenaar', 'pakket_maken', now() + interval '60 seconds') returning id into v_gk;
    v_g := gen_random_uuid();
    -- Bier 2 × 300 (21%) en kaas 650 (9%): inhoud 1250, met alcohol minstens 938.
    v_r := public.toonbank_pakket_maken(v_org, v_app, v_g, v_gk, ' Bierpakket ', 1000,
        jsonb_build_array(jsonb_build_object('artikel_id', v_a_bier, 'aantal', 2), jsonb_build_object('artikel_id', v_a_kaas, 'aantal', 1)));
    v_pak := (v_r->>'artikel_id')::uuid;
    select * into v_rij from public.winkel_artikelen where id = v_pak;
    if v_r->>'uitkomst' <> 'aangemaakt' or v_rij.naam <> 'Bierpakket' or v_rij.prijs_cents <> 1000 or v_rij.btw_pct <> 21 or not v_rij.alcohol
       or v_rij.kanalen <> array['toonbank'] or v_rij.publiek or not v_rij.actief
       or v_rij.btw_verdeling <> '{"21": 600, "9": 650}'::jsonb or v_rij.toonbank_gebeurtenis_id <> v_g then
        v_fouten := v_fouten || 'pakket gemaakt: ' || v_r::text || ' ' || coalesce(row_to_json(v_rij)::text, 'geen artikel') || '; ';
    end if;
    select count(*) into v_n from public.winkel_artikel_slots s
     where s.artikel_id = v_pak and ((s.standaard_product_id = v_bier and s.hoeveelheid = 2) or (s.standaard_product_id = v_kaas and s.hoeveelheid = 1));
    if v_n <> 2 or (select count(*) from public.winkel_artikel_slots where artikel_id = v_pak) <> 2 then
        v_fouten := v_fouten || 'slots van het pakket; ';
    end if;
    select a into v_r2 from jsonb_array_elements(public.toonbank_catalogus(v_org)->'artikelen') a where a->>'artikel_id' = v_pak::text;
    if v_r2 is null or v_r2->'btw_verdeling' <> '[{"pct": 9, "gewicht": 650}, {"pct": 21, "gewicht": 600}]'::jsonb or not (v_r2->>'alcohol')::boolean then
        v_fouten := v_fouten || 'pakket in de catalogus: ' || coalesce(v_r2::text, 'ontbreekt') || '; ';
    end if;
    -- Herhaling, ook na het verlopen van de goedkeuring: hetzelfde artikel.
    update public.toonbank_sessies set geldig_tot = now() - interval '1 hour', aangemaakt_at = now() - interval '2 hours' where id = v_gk;
    v_r := public.toonbank_pakket_maken(v_org, v_app, v_g, v_gk, 'Bierpakket', 1000,
        jsonb_build_array(jsonb_build_object('artikel_id', v_a_bier, 'aantal', 2), jsonb_build_object('artikel_id', v_a_kaas, 'aantal', 1)));
    if v_r->>'artikel_id' is distinct from v_pak::text then v_fouten := v_fouten || 'herhaling pakket: ' || v_r::text || '; '; end if;
    if (select gebruikt_gebeurtenis_id from public.toonbank_sessies where id = v_gk) is distinct from v_g then v_fouten := v_fouten || 'goedkeuring niet als gebruikt gemarkeerd; '; end if;

    -- Een goedkeuring is eenmalig.
    update public.toonbank_sessies set geldig_tot = now() + interval '60 seconds', aangemaakt_at = now() where id = v_gk;
    v_r := public.toonbank_pakket_maken(v_org, v_app, gen_random_uuid(), v_gk, 'Nog een', 1000,
        jsonb_build_array(jsonb_build_object('artikel_id', v_a_kaas, 'aantal', 1)));
    if v_r->>'uitkomst' <> 'goedkeuring_onjuist' then v_fouten := v_fouten || 'goedkeuring twee keer gebruikt: ' || v_r::text || '; '; end if;

    -- Te goedkoop met alcohol (937 < 938), en een pakket in een pakket.
    insert into public.toonbank_sessies (organization_id, apparaat_id, medewerker_id, token_hash, rol, doel, geldig_tot)
    values (v_org, v_app, v_eig, repeat('e', 64), 'eigenaar', 'pakket_maken', now() + interval '60 seconds') returning id into v_gk;
    v_r := public.toonbank_pakket_maken(v_org, v_app, gen_random_uuid(), v_gk, 'Te goedkoop', 937,
        jsonb_build_array(jsonb_build_object('artikel_id', v_a_bier, 'aantal', 2), jsonb_build_object('artikel_id', v_a_kaas, 'aantal', 1)));
    if v_r->>'uitkomst' <> 'ongeldig' or v_r->>'reden' not like '%25\%%' or v_r->>'reden' not like '%€ 9,38%' then
        v_fouten := v_fouten || 'alcoholgrens pakket: ' || v_r::text || '; ';
    end if;
    v_r := public.toonbank_pakket_maken(v_org, v_app, gen_random_uuid(), v_gk, 'Dubbel', 938,
        jsonb_build_array(jsonb_build_object('artikel_id', v_a_bier, 'aantal', 2), jsonb_build_object('artikel_id', v_a_kaas, 'aantal', 1)));
    if v_r->>'uitkomst' <> 'aangemaakt' then v_fouten := v_fouten || 'pakket op precies 75%: ' || v_r::text || '; '; end if;
    insert into public.toonbank_sessies (organization_id, apparaat_id, medewerker_id, token_hash, rol, doel, geldig_tot)
    values (v_org, v_app, v_eig, repeat('f', 64), 'eigenaar', 'pakket_maken', now() + interval '60 seconds') returning id into v_gk;
    v_r := public.toonbank_pakket_maken(v_org, v_app, gen_random_uuid(), v_gk, 'Pakket in pakket', 2000,
        jsonb_build_array(jsonb_build_object('artikel_id', v_pak, 'aantal', 1)));
    if v_r->>'uitkomst' <> 'ongeldig' or v_r->>'reden' not like '%kan niet in een pakket%' then
        v_fouten := v_fouten || 'pakket in een pakket: ' || v_r::text || '; ';
    end if;

    -- ── 2. Bestelling maken ──────────────────────────────────────────────────
    -- Kaas 2 × 650, en een samengesteld pakket: bier 2 × 300 + worst 500 voor 1200.
    v_g := gen_random_uuid();
    v_r := public.toonbank_bestelling_maken(v_org, v_g, 'Jansen', v_vandaag + 2, jsonb_build_array(
        jsonb_build_object('soort', 'artikel', 'artikel_id', v_a_kaas, 'aantal', 2),
        jsonb_build_object('soort', 'pakket', 'naam', 'Kadopakket', 'prijs_cents', 1200, 'inhoud', jsonb_build_array(
            jsonb_build_object('artikel_id', v_a_bier, 'aantal', 2), jsonb_build_object('artikel_id', v_a_worst, 'aantal', 1)))));
    v_o1 := (v_r->>'order_id')::bigint;
    select * into v_rij from public.winkel_orders where id = v_o1;
    -- te betalen 1300 + 1200 + statiegeld 2 × 15 = 2530; btw kaas 9% van 1300 = 107;
    -- pakket 1200 naar 600 : 500 → 655 (21%) en 545 (9%) → 114 en 45.
    if v_r->>'uitkomst' <> 'aangemaakt' or v_rij.status <> 'bestelling' or v_rij.bron <> 'toonbank' or v_rij.leverwijze <> 'afhalen'
       or v_rij.betaalwijze <> 'bij_afhalen' or v_rij.rest_cents <> 0 or v_rij.subtotaal_cents <> 2500 or v_rij.totaal_cents <> 2530
       or v_rij.btw_cents <> '{"9": 152, "21": 114}'::jsonb or v_rij.contact_naam <> 'Jansen' or v_rij.betaald_at is not null
       or v_rij.nummer <> v_r->>'nummer' then
        v_fouten := v_fouten || 'bestelling: ' || v_r::text || ' ' || coalesce(row_to_json(v_rij)::text, 'geen order') || '; ';
    end if;
    select toonbank_artikel_id into v_pak_tb from public.winkel_order_regels where order_id = v_o1 and toonbank_artikel_id is not null;
    select count(*) into v_n from public.winkel_order_regels r
     where r.order_id = v_o1 and r.klaar_op = v_vandaag + 2 and (
           (r.artikel_id = v_a_kaas and r.aantal = 2 and r.stuk_cents = 650 and r.bedrag_cents = 1300 and r.btw_pct = 9 and r.btw_verdeling is null
            and not r.alcohol and r.toonbank_artikel_id is null)
        or (r.naam = 'Kadopakket' and r.aantal = 1 and r.stuk_cents = 1200 and r.btw_pct = 21 and r.alcohol and r.toonbank_artikel_id is not null
            and r.btw_verdeling = '[{"pct": 21, "gewicht": 600}, {"pct": 9, "gewicht": 500}]'::jsonb
            and r.btw_cents = '{"9": 45, "21": 114}'::jsonb
            and r.artikel_id = (select id from public.winkel_artikelen where organization_id = v_org and slug = 'toonbank-kadopakket-op-bestelling')));
    if v_n <> 2 then v_fouten := v_fouten || 'regels van de bestelling; '; end if;
    select count(*) into v_n from public.winkel_order_regel_componenten c join public.winkel_order_regels r on r.id = c.order_regel_id
     where r.order_id = v_o1 and ((c.product_id = v_bier and c.hoeveelheid = 2 and c.statiegeld_cents = 15)
                               or (c.product_id = v_worst and c.hoeveelheid = 1 and c.statiegeld_cents = 0)
                               or (c.product_id = v_kaas and c.hoeveelheid = 2 and c.statiegeld_cents = 0));
    if v_n <> 3 then v_fouten := v_fouten || 'onderdelen en statiegeld van de bestelling; '; end if;
    if (select a.kanalen from public.winkel_artikelen a where a.organization_id = v_org and a.slug = 'toonbank-kadopakket-op-bestelling') <> '{}'::text[] then
        v_fouten := v_fouten || 'verborgen kadopakket-artikel heeft een kanaal; ';
    end if;

    -- Gereserveerd: kaas 2, bier 2; ook als reservering_tot voorbij is (vervalt niet vanzelf).
    update public.winkel_orders set reservering_tot = now() - interval '1 day' where id = v_o1;
    select count(*) into v_n from public.winkel_vrij_producten(v_org) vp
     where (vp.product_id = v_kaas and vp.gereserveerd = 2 and vp.vrij = 3) or (vp.product_id = v_bier and vp.gereserveerd = 2 and vp.vrij = 8);
    if v_n <> 2 then v_fouten := v_fouten || 'reservering in winkel_vrij_producten; '; end if;
    if public.winkel_bezetting_product(v_kaas) <> 2 then v_fouten := v_fouten || 'winkel_bezetting_product; '; end if;
    if not exists (select 1 from public.winkel_reserveringen(v_org, v_kaas) r where r.order_id = v_o1 and r.aantal = 2 and not r.betaald) then
        v_fouten := v_fouten || 'winkel_reserveringen; ';
    end if;

    -- Herhaling: dezelfde order, geen tweede reservering.
    v_r2 := public.toonbank_bestelling_maken(v_org, v_g, 'Jansen', v_vandaag + 2, jsonb_build_array(
        jsonb_build_object('soort', 'artikel', 'artikel_id', v_a_kaas, 'aantal', 2)));
    if v_r2->>'order_id' is distinct from v_o1::text or public.winkel_bezetting_product(v_kaas) <> 2 then
        v_fouten := v_fouten || 'herhaling bestelling: ' || v_r2::text || '; ';
    end if;

    -- Te weinig vrij: kaas 4 (vrij 3) en worst (niet bijgehouden, telt niet). Niets vastgelegd.
    select count(*) into v_n from public.winkel_orders where organization_id = v_org;
    v_r := public.toonbank_bestelling_maken(v_org, gen_random_uuid(), 'De Vries', v_vandaag, jsonb_build_array(
        jsonb_build_object('soort', 'artikel', 'artikel_id', v_a_kaas, 'aantal', 4),
        jsonb_build_object('soort', 'artikel', 'artikel_id', v_a_worst, 'aantal', 50)));
    if v_r->>'uitkomst' <> 'te_weinig_vrij' or jsonb_array_length(v_r->'tekorten') <> 1
       or v_r->'tekorten'->0 <> jsonb_build_object('product_id', v_kaas, 'naam', 'TEST kaas ' || v_sfx, 'vrij', 3, 'nodig', 4)
       or (select count(*) from public.winkel_orders where organization_id = v_org) <> v_n then
        v_fouten := v_fouten || 'te weinig vrij: ' || v_r::text || '; ';
    end if;
    -- Ongeldig: een artikel dat niet aan de toonbank verkocht wordt, en een ophaaldag in het verleden.
    update public.winkel_artikelen set actief = false where id = v_a_worst;
    v_r := public.toonbank_bestelling_maken(v_org, gen_random_uuid(), 'X', v_vandaag, jsonb_build_array(
        jsonb_build_object('soort', 'artikel', 'artikel_id', v_a_worst, 'aantal', 1)));
    if v_r->>'uitkomst' <> 'ongeldig' then v_fouten := v_fouten || 'niet-actief artikel: ' || v_r::text || '; '; end if;
    update public.winkel_artikelen set actief = true where id = v_a_worst;
    v_r := public.toonbank_bestelling_maken(v_org, gen_random_uuid(), 'X', v_vandaag - 1, jsonb_build_array(
        jsonb_build_object('soort', 'artikel', 'artikel_id', v_a_kaas, 'aantal', 1)));
    if v_r->>'uitkomst' <> 'ongeldig' then v_fouten := v_fouten || 'ophaaldag in het verleden: ' || v_r::text || '; '; end if;

    -- ── 3. De afhaallijst ────────────────────────────────────────────────────
    v_lijst := public.toonbank_afhaallijst(v_org, v_vandaag + 2);
    if exists (select 1 from jsonb_array_elements(v_lijst->'orders') o where (o->>'order_id')::bigint = v_o1) then
        v_fouten := v_fouten || 'bestelling in de afhaallijst zonder contract 1.4; ';
    end if;
    v_lijst := public.toonbank_afhaallijst(v_org, v_vandaag, true);
    if exists (select 1 from jsonb_array_elements(v_lijst->'orders') o where (o->>'order_id')::bigint = v_o1) then
        v_fouten := v_fouten || 'bestelling al vóór de ophaaldag in de afhaallijst; ';
    end if;
    v_lijst := public.toonbank_afhaallijst(v_org, v_vandaag + 2, true);
    select o into v_r from jsonb_array_elements(v_lijst->'orders') o where (o->>'order_id')::bigint = v_o1;
    v_best := v_r->'bestelling';
    if v_r is null or v_r->>'status' <> 'bestelling' or (v_r->>'rest_cents')::int <> 0 or not (v_r->>'alcohol')::boolean
       or v_best->>'ophaaldag' <> to_char(v_vandaag + 2, 'YYYY-MM-DD') or (v_best->>'te_betalen_cents')::int <> 2530
       or jsonb_array_length(v_best->'regels') <> 2
       or v_best->'statiegeld' @> jsonb_build_array(jsonb_build_object('product_id', v_bier, 'statiegeld_cents', 15)) is not true
       or jsonb_array_length(v_best->'statiegeld') <> 3 then
        v_fouten := v_fouten || 'bestelling in de afhaallijst: ' || coalesce(v_r::text, 'ontbreekt') || '; ';
    end if;
    select r into v_r2 from jsonb_array_elements(v_best->'regels') r where r->'artikel'->>'artikel_id' = v_pak_tb::text;
    if v_r2 is null or (v_r2->>'aantal')::int <> 1
       or v_r2->'artikel' <> jsonb_build_object('artikel_id', v_pak_tb, 'naam', 'Kadopakket', 'prijs_cents', 1200, 'btw_pct', 21,
              'btw_verdeling', '[{"pct": 21, "gewicht": 600}, {"pct": 9, "gewicht": 500}]'::jsonb, 'alcohol', true, 'groep', null,
              'volgorde', 0, 'favoriet', false, 'foto_url', null,
              'onderdelen', jsonb_build_array(jsonb_build_object('product_id', v_bier, 'hoeveelheid', 2, 'eenheid', 'stuk'),
                                              jsonb_build_object('product_id', v_worst, 'hoeveelheid', 1, 'eenheid', 'stuk')),
              'actief', true, 'kanalen', jsonb_build_array('toonbank')) then
        v_fouten := v_fouten || 'pakket in de afhaallijst: ' || coalesce(v_r2::text, 'ontbreekt') || '; ';
    end if;
    select r into v_r2 from jsonb_array_elements(v_best->'regels') r where r->'artikel'->>'artikel_id' = v_a_kaas::text;
    if v_r2 is null or (v_r2->>'aantal')::int <> 2 or (v_r2->'artikel'->>'prijs_cents')::int <> 650
       or v_r2->'artikel'->'onderdelen' <> jsonb_build_array(jsonb_build_object('product_id', v_kaas, 'hoeveelheid', 1, 'eenheid', 'stuk')) then
        v_fouten := v_fouten || 'artikel in de afhaallijst: ' || coalesce(v_r2::text, 'ontbreekt') || '; ';
    end if;
    -- Ook na de ophaaldag blijft een open bestelling staan.
    v_lijst := public.toonbank_afhaallijst(v_org, v_vandaag + 5, true);
    if not exists (select 1 from jsonb_array_elements(v_lijst->'orders') o where (o->>'order_id')::bigint = v_o1) then
        v_fouten := v_fouten || 'open bestelling na de ophaaldag weg uit de afhaallijst; ';
    end if;

    -- ── 4. Verlengen ─────────────────────────────────────────────────────────
    v_r := public.toonbank_bestelling_wijzigen(v_org, v_o1, 'verlengen', v_vandaag + 1);
    if v_r->>'uitkomst' <> 'verlengd' or exists (select 1 from public.winkel_order_regels where order_id = v_o1 and klaar_op <> v_vandaag + 1) then
        v_fouten := v_fouten || 'verlengen: ' || v_r::text || '; ';
    end if;
    if public.toonbank_bestelling_wijzigen(v_org, 999999999, 'verlengen', v_vandaag)->>'uitkomst' <> 'onbekend' then
        v_fouten := v_fouten || 'verlengen onbekende order; ';
    end if;

    -- ── 5. Ophalen met de bon ────────────────────────────────────────────────
    v_r := pg_temp.ophaal(v_org, v_app, v_o1, v_mw, null, null);
    if v_r->>'uitkomst' <> 'leeftijd_nodig' then v_fouten := v_fouten || 'ophalen zonder leeftijd: ' || v_r::text || '; '; end if;
    v_r := pg_temp.ophaal(v_org, v_app, v_o1, v_mw, null, 'vastgesteld');
    if v_r->>'uitkomst' <> 'rest_nodig' or (v_r->>'rest_cents')::int <> 2530 then v_fouten := v_fouten || 'ophalen zonder bon: ' || v_r::text || '; '; end if;
    v_r := pg_temp.ophaal(v_org, v_app, v_o1, v_mw, v_b1, 'vastgesteld');
    if v_r->>'uitkomst' <> 'niet_betaald' then v_fouten := v_fouten || 'ophalen met een onbekende bon: ' || v_r::text || '; '; end if;

    -- De bon: kaas 2 × 650, het pakket 1200 (655 / 545), statiegeld 2 × 15, pin 2530.
    v_j := pg_temp.tb_stuur(v_org, v_app, pg_temp.tb_bon(v_b1, 1, v_code || '-000001', jsonb_build_array(
        pg_temp.tb_regel(1, v_a_kaas, 'TEST Kaas', 2, 650, '[{"pct": 9, "incl_cents": 1300}]'::jsonb, false,
                         jsonb_build_array(jsonb_build_object('product_id', v_kaas, 'hoeveelheid', 1, 'eenheid', 'stuk')), v_o1),
        pg_temp.tb_regel(2, v_pak_tb, 'Kadopakket', 1, 1200, '[{"pct": 21, "incl_cents": 655}, {"pct": 9, "incl_cents": 545}]'::jsonb, true,
                         jsonb_build_array(jsonb_build_object('product_id', v_bier, 'hoeveelheid', 2, 'eenheid', 'stuk'),
                                           jsonb_build_object('product_id', v_worst, 'hoeveelheid', 1, 'eenheid', 'stuk')), v_o1),
        jsonb_build_object('regelnr', 3, 'soort', 'statiegeld', 'hoort_bij_regelnr', 2, 'product_id', v_bier, 'aantal', 2,
                           'stuk_cents', 15, 'bedrag_cents', 30))));
    if v_j.verwerk_status <> 'verwerkt' then
        v_fouten := v_fouten || 'bon van de bestelling: ' || coalesce(v_j.verwerk_status, '?') || ' ' || coalesce(v_j.fout_melding, '') || ' ' || coalesce(v_j.resultaat::text, '') || '; ';
    end if;
    if (select count(*) from public.toonbank_bon_regels where bon_id = v_b1 and prijs_bron = 'bestelling' and order_id = v_o1) <> 2 then
        v_fouten := v_fouten || 'order_id op de bonregels; ';
    end if;
    if exists (select 1 from public.winkel_order_regels where order_id = v_o1 and (opgehaald_at is null or opgehaald_bron <> 'toonbank')) then
        v_fouten := v_fouten || 'bon zet de bestelling niet op opgehaald; ';
    end if;
    -- De voorraad ging af via de bon; de reservering is weg.
    select count(*) into v_n from public.winkel_vrij_producten(v_org) vp
     where (vp.product_id = v_kaas and vp.ligt_er = 3 and vp.gereserveerd = 0) or (vp.product_id = v_bier and vp.ligt_er = 8 and vp.gereserveerd = 0);
    if v_n <> 2 then v_fouten := v_fouten || 'voorraad en reservering na de bon; '; end if;
    if (select betaald_at from public.winkel_orders where id = v_o1) is not null then v_fouten := v_fouten || 'order als betaald gezet; '; end if;

    v_r := pg_temp.ophaal(v_org, v_app, v_o1, v_mw, v_b1, 'vastgesteld');
    if v_r->>'uitkomst' <> 'opgehaald' or (v_r->>'rest_cents')::int <> 0 or v_r->>'opgehaald_at' is null then
        v_fouten := v_fouten || 'ophalen met de bon: ' || v_r::text || '; ';
    end if;
    if exists (select 1 from public.winkel_order_regels where order_id = v_o1 and (opgehaald_medewerker_id is distinct from v_mw
               or (alcohol and leeftijd_vastgesteld_at is null))) then
        v_fouten := v_fouten || 'medewerker of leeftijd bij ophalen; ';
    end if;
    if (select ligt_er from public.winkel_vrij_producten(v_org) where product_id = v_bier) <> 8 then
        v_fouten := v_fouten || 'ophalen boekte voorraad; ';
    end if;
    v_r := pg_temp.ophaal(v_org, v_app, v_o1, v_mw, v_b1, 'vastgesteld');
    if v_r->>'uitkomst' <> 'al_opgehaald' then v_fouten := v_fouten || 'tweede keer ophalen: ' || v_r::text || '; '; end if;
    if public.toonbank_bestelling_wijzigen(v_org, v_o1, 'verlengen', v_vandaag + 3)->>'uitkomst' <> 'al_opgehaald'
       or public.toonbank_bestelling_wijzigen(v_org, v_o1, 'annuleren')->>'uitkomst' <> 'al_opgehaald' then
        v_fouten := v_fouten || 'verlengen of annuleren na ophalen; ';
    end if;
    v_lijst := public.toonbank_afhaallijst(v_org, v_vandaag + 1, true);
    if not exists (select 1 from jsonb_array_elements(v_lijst->'orders') o where (o->>'order_id')::bigint = v_o1 and o->>'status' = 'opgehaald') then
        v_fouten := v_fouten || 'opgehaalde bestelling niet als opgehaald in de afhaallijst; ';
    end if;

    -- Een tweede bon voor dezelfde bestelling: te controleren.
    v_j := pg_temp.tb_stuur(v_org, v_app, pg_temp.tb_bon(v_b2, 2, v_code || '-000002', jsonb_build_array(
        pg_temp.tb_regel(1, v_a_kaas, 'TEST Kaas', 2, 650, '[{"pct": 9, "incl_cents": 1300}]'::jsonb, false,
                         jsonb_build_array(jsonb_build_object('product_id', v_kaas, 'hoeveelheid', 1, 'eenheid', 'stuk')), v_o1))));
    if v_j.verwerk_status <> 'conflict' or v_j.resultaat->'controles' @> '[{"code": "bestelling_dubbel"}]'::jsonb is not true then
        v_fouten := v_fouten || 'tweede bon: ' || coalesce(v_j.resultaat::text, '') || '; ';
    end if;

    -- ── 6. Annuleren ─────────────────────────────────────────────────────────
    v_r := public.toonbank_bestelling_maken(v_org, gen_random_uuid(), 'Bakker', v_vandaag, jsonb_build_array(
        jsonb_build_object('soort', 'artikel', 'artikel_id', v_a_kaas, 'aantal', 1)));
    v_o2 := (v_r->>'order_id')::bigint;
    if public.winkel_bezetting_product(v_kaas) <> 1 then v_fouten := v_fouten || 'reservering bestelling 2; '; end if;
    v_r := public.toonbank_bestelling_wijzigen(v_org, v_o2, 'annuleren');
    if v_r->>'uitkomst' <> 'geannuleerd' or (select status from public.winkel_orders where id = v_o2) <> 'geannuleerd'
       or public.winkel_bezetting_product(v_kaas) <> 0 then
        v_fouten := v_fouten || 'annuleren: ' || v_r::text || '; ';
    end if;
    if public.toonbank_bestelling_wijzigen(v_org, v_o2, 'annuleren')->>'uitkomst' <> 'geannuleerd'
       or public.toonbank_bestelling_wijzigen(v_org, v_o2, 'verlengen', v_vandaag + 1)->>'uitkomst' <> 'onbekend'
       or pg_temp.ophaal(v_org, v_app, v_o2, v_mw, null, null)->>'uitkomst' <> 'onbekend' then
        v_fouten := v_fouten || 'na annuleren; ';
    end if;
    v_lijst := public.toonbank_afhaallijst(v_org, v_vandaag, true);
    if exists (select 1 from jsonb_array_elements(v_lijst->'orders') o where (o->>'order_id')::bigint = v_o2) then
        v_fouten := v_fouten || 'geannuleerde bestelling in de afhaallijst; ';
    end if;
    v_j := pg_temp.tb_stuur(v_org, v_app, pg_temp.tb_bon(v_b3, 3, v_code || '-000003', jsonb_build_array(
        pg_temp.tb_regel(1, v_a_kaas, 'TEST Kaas', 1, 650, '[{"pct": 9, "incl_cents": 650}]'::jsonb, false,
                         jsonb_build_array(jsonb_build_object('product_id', v_kaas, 'hoeveelheid', 1, 'eenheid', 'stuk')), v_o2))));
    if v_j.verwerk_status <> 'conflict' or v_j.resultaat->'controles' @> '[{"code": "bestelling_geannuleerd"}]'::jsonb is not true then
        v_fouten := v_fouten || 'bon op een geannuleerde bestelling: ' || coalesce(v_j.resultaat::text, '') || '; ';
    end if;

    -- ── 7. Een andere prijs op de bon: te controleren, wel opgehaald ─────────
    -- De eerdere bonnen haalden de kaas op; weer aanvullen.
    perform public.winkel_muteer_voorraad(v_org, v_kaas, 'telling', 20);
    v_r := public.toonbank_bestelling_maken(v_org, gen_random_uuid(), 'Visser', v_vandaag, jsonb_build_array(
        jsonb_build_object('soort', 'artikel', 'artikel_id', v_a_kaas, 'aantal', 1)));
    v_o3 := (v_r->>'order_id')::bigint;
    v_j := pg_temp.tb_stuur(v_org, v_app, pg_temp.tb_bon(v_b4, 4, v_code || '-000004', jsonb_build_array(
        pg_temp.tb_regel(1, v_a_kaas, 'TEST Kaas', 1, 600, '[{"pct": 9, "incl_cents": 600}]'::jsonb, false,
                         jsonb_build_array(jsonb_build_object('product_id', v_kaas, 'hoeveelheid', 1, 'eenheid', 'stuk')), v_o3))));
    if v_j.verwerk_status <> 'conflict' or v_j.resultaat->'controles' @> '[{"code": "bestelling_afwijking"}]'::jsonb is not true
       or exists (select 1 from public.winkel_order_regels where order_id = v_o3 and opgehaald_at is null) then
        v_fouten := v_fouten || 'afwijkende prijs op de bon: ' || coalesce(v_j.verwerk_status, '?') || ' ' || coalesce(v_j.fout_melding, '') || coalesce(v_j.resultaat::text, '') || '; ';
    end if;

    -- ── 8. Alcohol: de prijs van de bestelling, niet die van vandaag ─────────
    v_r := public.toonbank_bestelling_maken(v_org, gen_random_uuid(), 'Kok', v_vandaag, jsonb_build_array(
        jsonb_build_object('soort', 'artikel', 'artikel_id', v_a_bier, 'aantal', 1)));
    v_o4 := (v_r->>'order_id')::bigint;
    update public.winkel_artikelen set prijs_cents = 500 where id = v_a_bier;
    v_j := pg_temp.tb_stuur(v_org, v_app, pg_temp.tb_bon(v_b5, 5, v_code || '-000005', jsonb_build_array(
        pg_temp.tb_regel(1, v_a_bier, 'TEST Bier', 1, 300, '[{"pct": 21, "incl_cents": 300}]'::jsonb, true,
                         jsonb_build_array(jsonb_build_object('product_id', v_bier, 'hoeveelheid', 1, 'eenheid', 'stuk')), v_o4),
        jsonb_build_object('regelnr', 2, 'soort', 'statiegeld', 'hoort_bij_regelnr', 1, 'product_id', v_bier, 'aantal', 1,
                           'stuk_cents', 15, 'bedrag_cents', 15))));
    if v_j.verwerk_status <> 'verwerkt' then
        v_fouten := v_fouten || 'alcohol op bestelling tegen de catalogusprijs getoetst: ' || coalesce(v_j.resultaat::text, '') || '; ';
    end if;

    -- ── 9. De vorm: een bestellingsregel zonder order_id is een fout ─────────
    v_j := pg_temp.tb_stuur(v_org, v_app, pg_temp.tb_bon(v_b6, 6, v_code || '-000006', jsonb_build_array(
        pg_temp.tb_regel(1, v_a_kaas, 'TEST Kaas', 1, 650, '[{"pct": 9, "incl_cents": 650}]'::jsonb, false,
                         jsonb_build_array(jsonb_build_object('product_id', v_kaas, 'hoeveelheid', 1, 'eenheid', 'stuk')), null))));
    if v_j.verwerk_status <> 'fout' then v_fouten := v_fouten || 'bestellingsregel zonder order_id: ' || coalesce(v_j.verwerk_status, '?') || '; '; end if;

    -- ── 10. Rechten ──────────────────────────────────────────────────────────
    if has_function_privilege('anon', 'public.toonbank_pakket_maken(uuid, uuid, uuid, uuid, text, integer, jsonb)', 'EXECUTE')
       or has_function_privilege('authenticated', 'public.toonbank_pakket_maken(uuid, uuid, uuid, uuid, text, integer, jsonb)', 'EXECUTE')
       or has_function_privilege('authenticated', 'public.toonbank_bestelling_maken(uuid, uuid, text, date, jsonb, uuid)', 'EXECUTE')
       or has_function_privilege('authenticated', 'public.toonbank_bestelling_wijzigen(uuid, bigint, text, date)', 'EXECUTE')
       or has_function_privilege('authenticated', 'public.toonbank_afhaallijst(uuid, date, boolean)', 'EXECUTE')
       or not has_function_privilege('service_role', 'public.toonbank_bestelling_maken(uuid, uuid, text, date, jsonb, uuid)', 'EXECUTE')
       or not has_function_privilege('service_role', 'public.toonbank_afhaallijst(uuid, date, boolean)', 'EXECUTE')
       or to_regprocedure('public.toonbank_afhaallijst(uuid, date)') is not null then
        v_fouten := v_fouten || 'rechten of oude handtekeningen kloppen niet; ';
    end if;

    if v_fouten <> '' then raise exception 'FOUT: %', v_fouten; end if;
    raise exception 'GESLAAGD: pakket alleen met eenmalige goedkeuring van de eigenaar, btw-verdeling naar winkelwaarde, alcoholgrens 75%%, geen pakket in een pakket, idempotent; bestelling met momentopname van prijs, btw en statiegeld, vrij over alle onderdelen samen, te_weinig_vrij legt niets vast, reservering vervalt niet vanzelf, idempotent; afhaallijst alleen met contract 1.4, ook na de ophaaldag; verlengen; ophalen leeftijd_nodig, rest_nodig, niet_betaald, opgehaald zonder voorraad te boeken, al_opgehaald; de bon sluit de bestelling, tweede bon, geannuleerde bestelling en andere prijs te controleren, geen 75%%-toets tegen de catalogus; vorm en rechten — alles teruggedraaid';
end $$;
