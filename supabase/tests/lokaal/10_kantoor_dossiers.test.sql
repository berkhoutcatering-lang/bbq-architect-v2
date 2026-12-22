-- Tests voor migratie 20261221200000_kantoor_dossiers (SYNC-02, POST-05,
-- ONTV-07, ONTV-08). Alleen op de lokale test-Postgres; zie draai.sh.
-- Elke test zegt GESLAAGD of breekt af met de reden. Alle gegevens verzonnen.
\set ON_ERROR_STOP 1
\set QUIET 1

CREATE OR REPLACE FUNCTION pg_temp.eis(ok BOOLEAN, naam TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF ok IS NOT TRUE THEN RAISE EXCEPTION 'MISLUKT: %', naam; END IF;
    RAISE NOTICE 'GESLAAGD: %', naam;
END $$;

-- Voert sql uit en geeft de foutcode terug (NULL = geen fout).
CREATE OR REPLACE FUNCTION pg_temp.fout(q TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
    EXECUTE q;
    RETURN NULL;
EXCEPTION WHEN OTHERS THEN
    RETURN SQLSTATE;
END $$;

-- ── Testgegevens ───────────────────────────────────────────────────────────
INSERT INTO organizations (id, name) VALUES ('00000000-0000-0000-0000-00000000000a', 'Test Hop & Bites');
INSERT INTO winkel_instellingen (organization_id) VALUES ('00000000-0000-0000-0000-00000000000a');
INSERT INTO voorraad_plekken (organization_id, soort, naam) VALUES ('00000000-0000-0000-0000-00000000000a', 'winkel', 'Winkel');
INSERT INTO leveranciers (id, organization_id, naam) VALUES
    (901, '00000000-0000-0000-0000-00000000000a', 'Brouwerij Test'),
    (902, '00000000-0000-0000-0000-00000000000a', 'Bierhandel Proef');
-- De hoofdschakelaar voor leveringen aan; zonder dat kan geen dossier op echt.
UPDATE kantoor_kettingsoorten SET modus = 'echt' WHERE soort = 'levering';
-- Producten die in geen enkele bestelling zitten.
INSERT INTO winkel_producten (id, organization_id, naam, type, btw_pct, alcohol) VALUES
    ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000000a', 'Schoonoorder Blond', 'bier', 21, true),
    ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-00000000000a', 'Schoonoorder Dubbel', 'bier', 21, true),
    ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-00000000000a', 'Schoonoorder Tripel', 'bier', 21, true);

INSERT INTO auth.users (id) VALUES ('00000000-0000-0000-0000-0000000000e1');
INSERT INTO organization_members (organization_id, user_id, role, status) VALUES ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000e1', 'Admin', 'active');

-- Een concept-ontvangst met één afgetikte regel.
CREATE OR REPLACE FUNCTION pg_temp.concept(p_dossier UUID, p_product UUID, p_gefact NUMERIC, p_ontvangen NUMERIC) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v UUID;
BEGIN
    INSERT INTO voorraad_invoer (organization_id, bron, status, leverancier_id, leverancier_naam, dossier_id)
    VALUES ('00000000-0000-0000-0000-00000000000a', 'pdf', 'concept', 901, 'Brouwerij Test', p_dossier) RETURNING id INTO v;
    INSERT INTO voorraad_invoer_regels (organization_id, invoer_id, volgorde, bron_naam, bron_aantal, bron_eenheid, bron_prijs_cents, btw_pct,
                                        winkel_product_id, omrekening, gefactureerd_aantal, ontvangen_aantal, afgetikt_at)
    VALUES ('00000000-0000-0000-0000-00000000000a', v, 1, 'Schoonoorder Blond 24x33cl', 2, 'doos', 6240, 21,
            p_product, 24, p_gefact, p_ontvangen, now());
    UPDATE kantoor_dossiers SET modus = 'echt' WHERE id = p_dossier;
    IF p_gefact IS NOT NULL THEN PERFORM kantoor_plafond_zet('00000000-0000-0000-0000-00000000000a', p_dossier, 1, 'factuur', p_gefact); END IF;
    RETURN v;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.plaats(p_type TEXT, p_id TEXT, p_soort TEXT, p_lev INTEGER, p_nr TEXT) RETURNS JSONB LANGUAGE sql AS $$
    SELECT kantoor_dossier_plaats('00000000-0000-0000-0000-00000000000a', p_type, p_id, p_soort, p_lev, p_nr)
$$;

CREATE OR REPLACE FUNCTION pg_temp.stand(p UUID) RETURNS NUMERIC LANGUAGE sql AS $$ SELECT voorraad FROM winkel_producten WHERE id = p $$;

-- ── SYNC-02 Taakregisterbeheerder ──────────────────────────────────────────
DO $$
DECLARE d UUID;
BEGIN
    d := (pg_temp.plaats('mail_bijlage', 'sync-1', 'pdf', 901, 'S-1')->>'dossier_id')::uuid;
    INSERT INTO kantoor_opdrachten (organization_id, kamer, wie, dossier_id, taak_id, object, versie, taakstatus)
    VALUES ('00000000-0000-0000-0000-00000000000a', 'T03', 'Lezer', d, 'LEES-05', 'factuur:S-1', 1, 'gereed');
    PERFORM pg_temp.eis(pg_temp.fout(format($q$INSERT INTO kantoor_opdrachten (organization_id, kamer, wie, dossier_id, taak_id, object, versie, taakstatus)
        VALUES ('00000000-0000-0000-0000-00000000000a', 'T03', 'Lezer', %L, 'LEES-05', 'factuur:S-1', 1, 'gereed')$q$, d)) = '23505',
        'SYNC-02 slaagt: dezelfde sleutel wordt geweigerd, er blijft één taak');
    PERFORM pg_temp.eis(pg_temp.fout(format($q$INSERT INTO kantoor_opdrachten (organization_id, kamer, wie, dossier_id, taak_id, object, versie, taakstatus)
        VALUES ('00000000-0000-0000-0000-00000000000a', 'T03', 'Lezer', %L, 'LEES-05', 'factuur:S-1', 2, 'gereed')$q$, d)) IS NULL,
        'SYNC-02 faalt: een nieuwe bronversie is een nieuwe taak');
    PERFORM pg_temp.eis(pg_temp.fout($q$INSERT INTO kantoor_opdrachten (organization_id, kamer, wie, taak_id, taakstatus)
        VALUES ('00000000-0000-0000-0000-00000000000a', 'T03', 'Lezer', 'LEES-05', 'gereed')$q$) = '23514',
        'SYNC-02: een taak zonder dossier, object of versie kan niet');
    PERFORM pg_temp.eis(pg_temp.fout($q$INSERT INTO kantoor_opdrachten (organization_id, kamer, wie) VALUES ('00000000-0000-0000-0000-00000000000a', 'post', 'Postbode')$q$) IS NULL,
        'SYNC-02: het bestaande opdrachtenbord werkt zonder taak-ID gewoon door');
END $$;

-- ── POST-05 Dubbelcontroleur ───────────────────────────────────────────────
DO $$
DECLARE a JSONB; b JSONB; c JSONB; x JSONB; y JSONB;
BEGIN
    a := pg_temp.plaats('mail_bijlage', 'pdf-001', 'pdf', 901, 'F-TEST-001');
    b := pg_temp.plaats('mail_bijlage', 'ubl-001', 'ubl', 901, ' f-test-001 ');
    c := pg_temp.plaats('upload', 'foto-001', 'foto', 901, 'F-TEST-001');
    PERFORM pg_temp.eis((a->>'nieuw')::bool AND NOT (b->>'nieuw')::bool AND a->>'dossier_id' = b->>'dossier_id' AND a->>'dossier_id' = c->>'dossier_id'
        AND (SELECT count(*) FROM kantoor_dossier_bronnen WHERE dossier_id = (a->>'dossier_id')::uuid) = 3,
        'POST-05 slaagt: pdf, UBL en later een foto van F-TEST-001 = 1 dossier met 3 bronnen');
    PERFORM pg_temp.eis((pg_temp.plaats('mail_bijlage', 'pdf-001', 'pdf', 901, 'F-TEST-001')->>'bron_bestond')::bool,
        'POST-05: dezelfde bron opnieuw geeft het bestaande dossier en geen nieuwe bron');
    x := pg_temp.plaats('mail_bijlage', 'pdf-a', 'pdf', 901, 'F-TEST-100');
    y := pg_temp.plaats('mail_bijlage', 'pdf-b', 'pdf', 901, 'F-TEST-101');
    PERFORM pg_temp.eis(x->>'dossier_id' <> y->>'dossier_id',
        'POST-05 faalt: twee facturen met hetzelfde bedrag en dezelfde datum maar andere nummers = 2 dossiers');
    x := pg_temp.plaats('mail_bijlage', 'lev1', 'pdf', 901, '2026-77');
    y := pg_temp.plaats('mail_bijlage', 'lev2', 'pdf', 902, '2026-77');
    PERFORM pg_temp.eis(x->>'dossier_id' <> y->>'dossier_id' AND x->>'status' = 'open' AND y->>'status' = 'open',
        'Extra: twee leveranciers met hetzelfde factuurnummer = twee dossiers');
    x := pg_temp.plaats('upload', 'pakbon-1', 'pakbon', 901, NULL);
    y := pg_temp.plaats('upload', 'pakbon-2', 'pakbon', 901, NULL);
    PERFORM pg_temp.eis(x->>'status' = 'voorlopig' AND y->>'status' = 'voorlopig' AND x->>'dossier_id' <> y->>'dossier_id',
        'Extra: een document zonder nummer = voorlopig dossier, nooit samengevoegd');
    x := pg_temp.plaats('mail_bijlage', 'bijna', 'pdf', 901, 'FTEST001');
    PERFORM pg_temp.eis(x->>'status' = 'voorlopig' AND x->>'dossier_id' <> a->>'dossier_id' AND x->>'vraag' LIKE '%lijkt op%',
        'POST-05: meer verschil dan spaties en hoofdletters (FTEST001 tegen F-TEST-001) = vraag aan Mathijs, niet samenvoegen');
    x := pg_temp.plaats('mail_bijlage', 'onbekend', 'pdf', NULL, 'F-TEST-001');
    PERFORM pg_temp.eis(x->>'status' = 'wacht_op_leverancier' AND x->>'dossier_id' <> a->>'dossier_id',
        'POST-05: leverancier nog niet bevestigd = dossier wacht, ook al leest AI dezelfde naam');
    y := kantoor_dossier_leverancier('00000000-0000-0000-0000-00000000000a', (x->>'dossier_id')::uuid, 901);
    PERFORM pg_temp.eis(NOT (y->>'ok')::bool AND y->>'botst_met' = a->>'dossier_id'
        AND (SELECT status FROM kantoor_dossiers WHERE id = (x->>'dossier_id')::uuid) = 'wacht_op_leverancier',
        'POST-05: na bevestigen botst hij met D van F-TEST-001: niets samengevoegd, vraag aan Mathijs');
    PERFORM pg_temp.eis(pg_temp.fout($q$UPDATE kantoor_dossier_bronnen SET hash = 'x'$q$) = '22023',
        'POST-05: een bron verandert nooit');
END $$;

-- ── ONTV-07 Voorraadboeker en ONTV-08 Nacontroleur ─────────────────────────
DO $$
DECLARE d UUID; o1 UUID; o2 UUID; r JSONB; c JSONB;
BEGIN
    d := (pg_temp.plaats('mail_bijlage', 'pdf-001', 'pdf', 901, 'F-TEST-001')->>'dossier_id')::uuid;
    o1 := pg_temp.concept(d, '00000000-0000-0000-0000-0000000000a1', 48, 46);
    PERFORM pg_temp.eis(pg_temp.fout(format('SELECT pg_temp.concept(%L, %L, 48, 48)', d, '00000000-0000-0000-0000-0000000000a1')) = '23505',
        'ONTV-07: per dossier hooguit één open concept');
    PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', true);
    PERFORM kantoor_verschil_akkoord('00000000-0000-0000-0000-00000000000a', o1, 1, 46);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    r := kantoor_ontvangst_boek_v2('00000000-0000-0000-0000-00000000000a', o1);
    PERFORM pg_temp.eis(pg_temp.stand('00000000-0000-0000-0000-0000000000a1') = 46
        AND (SELECT count(*) FROM winkel_voorraad_mutaties WHERE type = 'ontvangst' AND winkel_product_id = '00000000-0000-0000-0000-0000000000a1') = 1
        AND (r->'bewijs'->0->>'voor')::numeric = 0 AND (r->'bewijs'->0->>'na')::numeric = 46,
        'ONTV-07 slaagt: akkoord op 46 = stand 46 met één mutatiebewijs (voor 0, na 46)');
    r := kantoor_ontvangst_boek_v2('00000000-0000-0000-0000-00000000000a', o1);
    PERFORM pg_temp.eis((r->>'al_geboekt')::bool AND pg_temp.stand('00000000-0000-0000-0000-0000000000a1') = 46,
        'ONTV-07 faalt: twee keer Klaar = stand blijft 46, bewijs van de eerste keer terug');
    c := kantoor_ontvangst_controleer('00000000-0000-0000-0000-00000000000a', d);
    PERFORM pg_temp.eis((c->>'ok')::bool, 'ONTV-08 slaagt: stand 0 en mutatie 46 = bevestigd; sleutel één keer, stand = som logboek');

    o2 := pg_temp.concept(d, '00000000-0000-0000-0000-0000000000a1', 48, 2);
    r := kantoor_ontvangst_boek_v2('00000000-0000-0000-0000-00000000000a', o2);
    PERFORM pg_temp.eis(pg_temp.stand('00000000-0000-0000-0000-0000000000a1') = 48,
        'Extra: echte nalevering, eerst 46 en later 2, samen 48 = mag');
    o2 := pg_temp.concept(d, '00000000-0000-0000-0000-0000000000a1', 48, 1);
    PERFORM pg_temp.eis(pg_temp.fout(format('SELECT kantoor_ontvangst_boek_v2(%L, %L)', '00000000-0000-0000-0000-00000000000a', o2)) = 'WV022'
        AND pg_temp.stand('00000000-0000-0000-0000-0000000000a1') = 48,
        'ONTV-07: boven het plafond (48 + 1 > 48) = stop, niets geboekt, jij beslist');
    DELETE FROM voorraad_invoer WHERE id = o2;

    -- Stand na de boeking wijkt af (iemand zette 92): de nacontrole slaat alarm.
    PERFORM set_config('app.winkel_logboek', 'aan', true);
    UPDATE winkel_producten SET voorraad = 92 WHERE id = '00000000-0000-0000-0000-0000000000a1';
    PERFORM set_config('app.winkel_logboek', '', true);
    c := kantoor_ontvangst_controleer('00000000-0000-0000-0000-00000000000a', d);
    PERFORM pg_temp.eis(NOT (c->>'ok')::bool AND jsonb_array_length(c->'stand_wijkt_af') = 1,
        'ONTV-08 faalt: een stand erna van 92 geeft een herstelmelding');
    PERFORM set_config('app.winkel_logboek', 'aan', true);
    UPDATE winkel_producten SET voorraad = 48 WHERE id = '00000000-0000-0000-0000-0000000000a1';
    PERFORM set_config('app.winkel_logboek', '', true);
END $$;

-- Dezelfde factuur komt een week later nog een keer binnen, na een afgeronde telling.
DO $$
DECLARE d UUID; d2 UUID; o UUID;
BEGIN
    d := (pg_temp.plaats('mail_bijlage', 'pdf-002', 'pdf', 901, 'F-TEST-002')->>'dossier_id')::uuid;
    o := pg_temp.concept(d, '00000000-0000-0000-0000-0000000000a2', 48, 48);
    PERFORM kantoor_ontvangst_boek_v2('00000000-0000-0000-0000-00000000000a', o);
    d2 := (pg_temp.plaats('mail_bijlage', 'pdf-002-week-later', 'pdf', 901, 'F-TEST-002')->>'dossier_id')::uuid;
    o := pg_temp.concept(d2, '00000000-0000-0000-0000-0000000000a2', 48, 48);
    PERFORM pg_temp.eis(d = d2
        AND pg_temp.fout(format('SELECT kantoor_ontvangst_boek_v2(%L, %L)', '00000000-0000-0000-0000-00000000000a', o)) = 'WV022'
        AND pg_temp.stand('00000000-0000-0000-0000-0000000000a2') = 48,
        'Extra: dezelfde factuur een week later, na een afgeronde telling = zelfde dossier, er wordt niets geboekt');
    DELETE FROM voorraad_invoer WHERE id = o;
END $$;

-- De pakbon is er en de factuur nog niet: geen plafond, dus niet boeken.
DO $$
DECLARE d UUID; o UUID;
BEGIN
    d := (pg_temp.plaats('upload', 'pakbon-3', 'pakbon', 901, NULL)->>'dossier_id')::uuid;
    o := pg_temp.concept(d, '00000000-0000-0000-0000-0000000000a3', NULL, 24);
    PERFORM pg_temp.eis(pg_temp.fout(format('SELECT kantoor_ontvangst_boek_v2(%L, %L)', '00000000-0000-0000-0000-00000000000a', o)) = 'WV020'
        AND pg_temp.stand('00000000-0000-0000-0000-0000000000a3') IS NULL,
        'Pakbon zonder factuur: voorlopig dossier, geen plafond, niets geboekt');
END $$;

-- Geen ordertabel geraakt.
DO $$
BEGIN
    PERFORM pg_temp.eis((SELECT count(*) FROM winkel_orders) = 0 AND (SELECT count(*) FROM winkel_order_regels) = 0,
        'Geen ordertabel geraakt');
END $$;
