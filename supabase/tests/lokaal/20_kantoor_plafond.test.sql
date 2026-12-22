-- Tests voor migratie 20261221210000_kantoor_plafond (voorstel).
-- Levering vóór de factuur, plafond uit de beste bron, factuur later koppelen.
\set ON_ERROR_STOP 1
\set QUIET 1

CREATE OR REPLACE FUNCTION pg_temp.eis(ok BOOLEAN, naam TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF ok IS NOT TRUE THEN RAISE EXCEPTION 'MISLUKT: %', naam; END IF;
    RAISE NOTICE 'GESLAAGD: %', naam;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.fout(q TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN EXECUTE q; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE; END $$;

INSERT INTO organizations (id, name) VALUES ('00000000-0000-0000-0000-00000000000b', 'Test plafond') ON CONFLICT DO NOTHING;
INSERT INTO voorraad_plekken (organization_id, soort, naam) VALUES ('00000000-0000-0000-0000-00000000000b', 'winkel', 'Winkel') ON CONFLICT DO NOTHING;
INSERT INTO leveranciers (id, organization_id, naam) VALUES (911, '00000000-0000-0000-0000-00000000000b', 'Brouwerij Test') ON CONFLICT DO NOTHING;
INSERT INTO winkel_producten (id, organization_id, naam, type, btw_pct, alcohol) VALUES
    ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-00000000000b', 'Schoonoorder Blond', 'bier', 21, true),
    ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-00000000000b', 'Schoonoorder Dubbel', 'bier', 21, true),
    ('00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-00000000000b', 'Schoonoorder Tripel', 'bier', 21, true)
ON CONFLICT DO NOTHING;
INSERT INTO auth.users (id) VALUES ('00000000-0000-0000-0000-0000000000c1'), ('00000000-0000-0000-0000-0000000000c2') ON CONFLICT DO NOTHING;
INSERT INTO organization_members (organization_id, user_id, role, status) VALUES
    ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000c1', 'Admin', 'active'),
    ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000c2', 'Medewerker', 'active');

CREATE OR REPLACE FUNCTION pg_temp.concept(p_dossier UUID, p_product UUID, p_gefact NUMERIC, p_ontvangen NUMERIC, p_plafond NUMERIC, p_bron TEXT) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v UUID; r UUID;
BEGIN
    INSERT INTO voorraad_invoer (organization_id, bron, status, leverancier_id, dossier_id)
    VALUES ('00000000-0000-0000-0000-00000000000b', 'pdf', 'concept', 911, p_dossier) RETURNING id INTO v;
    INSERT INTO voorraad_invoer_regels (organization_id, invoer_id, volgorde, bron_naam, winkel_product_id, omrekening,
                                        gefactureerd_aantal, ontvangen_aantal, afgetikt_at)
    VALUES ('00000000-0000-0000-0000-00000000000b', v, 1, 'Schoonoorder', p_product, 1, p_gefact, p_ontvangen, now());
    UPDATE kantoor_dossiers SET modus = 'echt' WHERE id = p_dossier;
    IF COALESCE(p_plafond, p_gefact) IS NOT NULL THEN
        PERFORM kantoor_plafond_zet('00000000-0000-0000-0000-00000000000b', p_dossier, 1, COALESCE(p_bron, 'factuur'), COALESCE(p_plafond, p_gefact));
    END IF;
    RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.plaats(p_id TEXT, p_soort TEXT, p_nr TEXT) RETURNS JSONB LANGUAGE sql AS $$
    SELECT kantoor_dossier_plaats('00000000-0000-0000-0000-00000000000b', 'upload', p_id, p_soort, 911, p_nr) $$;
-- Mathijs: dit is een andere levering dan wat er al geboekt is.
CREATE OR REPLACE FUNCTION pg_temp.los(d UUID) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', true);
    PERFORM kantoor_dossier_los('00000000-0000-0000-0000-00000000000b', d, ARRAY(SELECT (x->>'dossier')::uuid FROM jsonb_array_elements(kantoor_dossier_vragen('00000000-0000-0000-0000-00000000000b', d)) x));
    PERFORM set_config('request.jwt.claim.sub', '', true);
END $$;
CREATE OR REPLACE FUNCTION pg_temp.stand(p UUID) RETURNS NUMERIC LANGUAGE sql AS $$ SELECT voorraad FROM winkel_producten WHERE id = p $$;
CREATE OR REPLACE FUNCTION pg_temp.boek(o UUID) RETURNS TEXT LANGUAGE sql AS $$
    SELECT pg_temp.fout(format('SELECT kantoor_ontvangst_boek_v2(%L, %L)', '00000000-0000-0000-0000-00000000000b', o)) $$;

-- Levering eerst (pakbon), factuur later.
DO $$
DECLARE lev UUID; fac JSONB; o UUID; v JSONB;
BEGIN
    lev := (pg_temp.plaats('pakbon-10', 'pakbon', NULL)->>'dossier_id')::uuid;
    o := pg_temp.concept(lev, '00000000-0000-0000-0000-0000000000b1', NULL, 46, 48, 'pakbon');
    PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', true);
    PERFORM kantoor_verschil_akkoord('00000000-0000-0000-0000-00000000000b', o, 1, 46);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    PERFORM pg_temp.eis(pg_temp.boek(o) IS NULL AND pg_temp.stand('00000000-0000-0000-0000-0000000000b1') = 46,
        'Plafond: levering vóór de factuur boekt op de pakbon (48), 46 geteld = stand 46');

    fac := pg_temp.plaats('factuur-10', 'pdf', 'F-TEST-010');
    PERFORM pg_temp.eis(fac->>'status' = 'voorlopig' AND fac->>'vraag' LIKE 'hoort factuur F-TEST-010 bij de levering%',
        'Plafond: de factuur komt later = vraag aan Mathijs of hij bij de geboekte levering hoort');
    o := pg_temp.concept((fac->>'dossier_id')::uuid, '00000000-0000-0000-0000-0000000000b1', 48, 48, NULL, NULL);
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV020' AND pg_temp.stand('00000000-0000-0000-0000-0000000000b1') = 46,
        'Plafond: zolang de factuur niet gekoppeld is, boekt hij niet zelf (geen tweede keer voorraad)');
    DELETE FROM voorraad_invoer WHERE id = o;

    PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', true);
    o := pg_temp.concept((fac->>'dossier_id')::uuid, '00000000-0000-0000-0000-0000000000b1', 48, 0, NULL, NULL);
    v := kantoor_dossier_koppel('00000000-0000-0000-0000-00000000000b', (fac->>'dossier_id')::uuid, lev);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    PERFORM pg_temp.eis(jsonb_array_length(v->'verschillen') = 1 AND (v->'verschillen'->0->>'verschil')::numeric = 2
                        AND (v->'verschillen'->0->>'geboekt')::numeric = 46 AND (v->'verschillen'->0->>'gefactureerd')::numeric = 48,
        'Plafond: na de tik van Mathijs wordt achteraf vergeleken: geboekt 46, gefactureerd 48, verschil 2 gemeld');
    DELETE FROM voorraad_invoer WHERE id = o;
    o := pg_temp.concept((fac->>'dossier_id')::uuid, '00000000-0000-0000-0000-0000000000b1', 48, 48, NULL, NULL);
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV025' AND pg_temp.stand('00000000-0000-0000-0000-0000000000b1') = 46,
        'Plafond: een gekoppelde factuur boekt nooit zelf; de stand blijft 46');
    DELETE FROM voorraad_invoer WHERE id = o;
END $$;

-- Bestelling als bron, en boven het plafond.
DO $$
DECLARE d UUID; o UUID;
BEGIN
    d := (pg_temp.plaats('pakbon-11', 'pakbon', NULL)->>'dossier_id')::uuid;
    PERFORM pg_temp.los(d);
    o := pg_temp.concept(d, '00000000-0000-0000-0000-0000000000b2', NULL, 13, 12, 'bestelling');
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV022' AND pg_temp.stand('00000000-0000-0000-0000-0000000000b2') IS NULL,
        'Plafond: bestelling van 12, geteld 13 = boven het plafond, stop, niets geboekt');
    UPDATE voorraad_invoer_regels SET ontvangen_aantal = 12 WHERE invoer_id = o;
    PERFORM pg_temp.eis(pg_temp.boek(o) IS NULL AND pg_temp.stand('00000000-0000-0000-0000-0000000000b2') = 12,
        'Plafond: zonder factuur en pakbon geldt de bestelling (12)');
END $$;

-- Geen bron: één tik van Mathijs.
DO $$
DECLARE d UUID; o UUID; r UUID;
BEGIN
    d := (pg_temp.plaats('foto-12', 'foto', NULL)->>'dossier_id')::uuid;
    PERFORM pg_temp.los(d);
    o := pg_temp.concept(d, '00000000-0000-0000-0000-0000000000b3', NULL, 24, NULL, NULL);
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV020' AND pg_temp.stand('00000000-0000-0000-0000-0000000000b3') IS NULL,
        'Plafond: geen factuur, pakbon of bestelling = niet boeken, eerst jouw tik');
    SELECT id INTO r FROM voorraad_invoer_regels WHERE invoer_id = o;
    PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c2', true);
    PERFORM pg_temp.eis(pg_temp.fout(format('SELECT kantoor_regel_plafond_tik(%L, %L, 24)', '00000000-0000-0000-0000-00000000000b', r)) = '42501',
        'Plafond: een medewerker kan het plafond niet zetten');
    PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', true);
    PERFORM kantoor_regel_plafond_tik('00000000-0000-0000-0000-00000000000b', r, 24);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    PERFORM pg_temp.eis(pg_temp.boek(o) IS NULL AND pg_temp.stand('00000000-0000-0000-0000-0000000000b3') = 24,
        'Plafond: na één tik van Mathijs (24) wordt er geboekt');
END $$;

DO $$
BEGIN
    PERFORM pg_temp.eis((SELECT count(*) FROM winkel_orders) = 0 AND (SELECT count(*) FROM winkel_order_regels) = 0, 'Plafond: geen ordertabel geraakt');
END $$;
