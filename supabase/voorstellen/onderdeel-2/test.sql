-- Tests voor voorstel.sql. Alleen op een eigen Postgres (draai.sh).
\set ON_ERROR_STOP 1
CREATE OR REPLACE FUNCTION pg_temp.eis(ok BOOLEAN, naam TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN IF ok IS NOT TRUE THEN RAISE EXCEPTION 'MISLUKT: %', naam; END IF; RAISE NOTICE 'GESLAAGD: %', naam; END $$;
CREATE OR REPLACE FUNCTION pg_temp.weigert(q TEXT, naam TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    BEGIN EXECUTE q; EXCEPTION WHEN check_violation OR unique_violation OR invalid_parameter_value OR insufficient_privilege OR no_data_found THEN RAISE NOTICE 'GESLAAGD: %', naam; RETURN; END;
    RAISE EXCEPTION 'MISLUKT: %', naam;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.prijs(s TEXT, c INTEGER, d DATE DEFAULT '2026-12-22') RETURNS JSONB LANGUAGE sql AS $$
    SELECT public.kantoor_prijs_activeer('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000002b1', 'drank', s, c, 21, ARRAY['toonbank', 'webshop'], d, 'b-1', 260) $$;

INSERT INTO organizations (id, name) VALUES ('00000000-0000-0000-0000-0000000000d2', 'Test onderdeel 2');
INSERT INTO winkel_producten (id, organization_id, naam, winkelprijs_incl_cents) VALUES ('00000000-0000-0000-0000-0000000002b1', '00000000-0000-0000-0000-0000000000d2', 'Schoonoorder Blond', 450);
INSERT INTO personeel (id, organization_id, naam) VALUES ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000d2', 'Jan Test');
INSERT INTO leveranciers (id, organization_id, naam) VALUES (951, '00000000-0000-0000-0000-0000000000d2', 'Brouwerij Test');
INSERT INTO kantoor_dossiers (id, organization_id, status, leverancier_id, factuurnummer) VALUES ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d2', 'open', 951, 'F-TEST-001');

SELECT pg_temp.eis(pg_temp.prijs('k0', 495)->>'status' = 'schaduw' AND (SELECT count(*) = 0 FROM kantoor_prijsversies), 'Prijs: in schaduw wordt niets geschreven');
UPDATE kantoor_kettingsoorten SET modus = 'echt' WHERE soort = 'drank';
SELECT pg_temp.eis(pg_temp.prijs('k1', 450)->>'versie' = '1', 'Prijs: eerste versie');
SELECT pg_temp.eis(pg_temp.prijs('k2', 495, '2026-12-23')->>'vorige_cents' = '450', 'Prijs: nieuwe versie noemt de vorige prijs');
SELECT pg_temp.eis((pg_temp.prijs('k2', 495, '2026-12-23')->>'bestond')::boolean AND (SELECT count(*) = 2 FROM kantoor_prijsversies), 'Prijs: zelfde sleutel twee keer = één versie');
SELECT pg_temp.eis((SELECT count(*) = 1 FROM kantoor_prijsversies WHERE tot IS NULL AND prijs_incl_cents = 495) AND (SELECT tot = '2026-12-23' FROM kantoor_prijsversies WHERE versie = 1), 'Prijs: één geldige, de oude met einddatum in de historie');
SELECT pg_temp.eis((SELECT winkelprijs_incl_cents = 450 FROM winkel_producten WHERE id = '00000000-0000-0000-0000-0000000002b1'), 'Prijs: de winkelprijs zelf verandert niet');
SELECT pg_temp.eis((SELECT statiegeld_cents IS NULL FROM kantoor_prijsversies WHERE versie = 2), 'Statiegeld: onbekend blijft leeg');
SELECT pg_temp.weigert($q$UPDATE kantoor_prijsversies SET prijs_incl_cents = 1 WHERE versie = 2$q$, 'Prijs: een versie aanpassen wordt geweigerd');
SELECT pg_temp.weigert($q$SELECT pg_temp.prijs('k3', 0)$q$, 'Prijs: nul wordt geweigerd');
SELECT pg_temp.weigert($q$SELECT public.kantoor_prijs_activeer('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000002b1', 'drank', 'x', 495, 21, ARRAY['toonbank'], '2026-12-22', 'b')$q$, 'Prijs: product van een andere organisatie wordt geweigerd');
UPDATE kantoor_kettingsoorten SET modus = 'schaduw' WHERE soort = 'drank';

INSERT INTO kantoor_publicaties (organization_id, product_id, kanaal, sleutel, artikelversie, status, besluit_id) VALUES ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000002b1', 'kassa', 'cat|1', 1, 'uitgevoerd', 'b-2');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_publicaties (organization_id, product_id, kanaal, sleutel, artikelversie, status, besluit_id) VALUES ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000002b1', 'kassa', 'cat|1', 1, 'uitgevoerd', 'b-2')$q$, 'Publicatie: zelfde sleutel twee keer wordt geweigerd');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_publicaties (organization_id, product_id, kanaal, sleutel, artikelversie, status, besluit_id) VALUES ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000002b1', 'webshop', 'w|1', 1, 'uitgevoerd', '')$q$, 'Publicatie: zonder besluit wordt geweigerd');

INSERT INTO kantoor_regels (organization_id, onderwerp, versie, tekst, vanaf) VALUES ('00000000-0000-0000-0000-0000000000d2', 'winkelprijs', 1, 'nooit ,99', '2026-12-22');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_regels (organization_id, onderwerp, versie, tekst, vanaf) VALUES ('00000000-0000-0000-0000-0000000000d2', 'winkelprijs', 2, 'x', '2026-12-22')$q$, 'Regels: twee actieve versies wordt geweigerd');
UPDATE kantoor_regels SET actief = false, teruggenomen_at = now();
SELECT pg_temp.eis((SELECT count(*) = 1 FROM kantoor_regels WHERE NOT actief), 'Regels: teruggenomen blijft in de historie');

INSERT INTO kantoor_rechten (organization_id, personeel_id, versie, rechten, vanaf) VALUES ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000a1', 1, ARRAY['tellen', 'afronden'], '2027-01-01');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_rechten (organization_id, personeel_id, versie, rechten, vanaf) VALUES ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000a1', 2, ARRAY['vrijgeven'], '2027-01-01')$q$, 'Rechten: vrijgeven is niet uit te delen');

INSERT INTO kantoor_claims (id, organization_id, dossier_id, regel, aantal) VALUES ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000c1', 'R-1', 2);
INSERT INTO kantoor_claim_bewijzen VALUES ('00000000-0000-0000-0000-0000000000e1', 'O2', 'nalevering', 1);
SELECT pg_temp.weigert($q$INSERT INTO kantoor_claim_bewijzen VALUES ('00000000-0000-0000-0000-0000000000e1', 'O2', 'nalevering', 1)$q$, 'Claim: hetzelfde bewijs telt één keer');
SELECT pg_temp.eis((SELECT c.aantal - sum(b.aantal) = 1 FROM kantoor_claims c JOIN kantoor_claim_bewijzen b ON b.claim_id = c.id GROUP BY c.aantal), 'Claim: nalevering van 1 laat 1 open');
INSERT INTO kantoor_grenzen (organization_id) VALUES ('00000000-0000-0000-0000-0000000000d2');
SELECT pg_temp.eis((SELECT tablet_wachttijd_sec IS NULL AND foto_scherpte_min IS NULL FROM kantoor_grenzen), 'Grenzen: niet ingesteld blijft leeg');

SELECT pg_temp.eis((SELECT count(*) = 10 FROM pg_class WHERE relname IN ('kantoor_prijsversies', 'kantoor_publicaties', 'kantoor_correcties', 'kantoor_regelvoorstellen', 'kantoor_regels', 'kantoor_rechten', 'kantoor_koppelingen', 'kantoor_claims', 'kantoor_claim_bewijzen', 'kantoor_grenzen') AND relrowsecurity), 'Beveiliging: RLS staat aan op alle tien tabellen');
SET ROLE authenticated;
SELECT pg_temp.weigert('SELECT * FROM public.kantoor_prijsversies', 'Beveiliging: een ingelogde medewerker leest geen kostprijs');
SELECT pg_temp.weigert($q$SELECT public.kantoor_prijs_activeer(NULL, NULL, 'drank', 'x', 1, 21, ARRAY['toonbank'], '2026-12-22', 'b')$q$, 'Beveiliging: een ingelogde medewerker activeert geen prijs');
RESET ROLE;
