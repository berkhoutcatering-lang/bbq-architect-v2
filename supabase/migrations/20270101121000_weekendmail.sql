-- Weekendmail. Eén atomaire installatie. Geen proefgegevens, externe oproep of automatische toestemming.
-- De server benadert alleen de expliciet toegestane RPC’s via de service_role.
DO $installatie$
DECLARE
    f regprocedure;
    aantal integer;
BEGIN
    PERFORM pg_advisory_xact_lock(19777412,121000);
    IF to_regnamespace('mail_intern') IS NOT NULL THEN
        IF to_regclass('mail_intern.weekendmail_20270101121000') IS NULL THEN
            RAISE EXCEPTION 'Onbekend mailregister. Vergelijk eerst de bestaande structuur.';
        END IF;
        IF NOT EXISTS (SELECT FROM mail_intern.weekendmail_20270101121000 WHERE gereed) THEN
            RAISE EXCEPTION 'Controleer de mailmigratie.';
        END IF;
        RETURN;
    END IF;
    IF to_regclass('public.organizations') IS NULL OR to_regclass('public.organization_members') IS NULL THEN
        RAISE EXCEPTION 'Er is een bestaande Architect-winkeldatabase nodig.';
    END IF;

-- Gescheiden van klanten, bestellingen, aanbiedingen en de bestaande wachtlijst.
-- Geen automatische vervanging bij een naamconflict.
CREATE SCHEMA mail_intern;
REVOKE ALL ON SCHEMA mail_intern FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA mail_intern TO service_role;

CREATE TABLE mail_intern.adres (
    org uuid NOT NULL REFERENCES public.organizations(id),
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    email text NOT NULL,
    klacht_op timestamptz,
    harde_bounce_op timestamptz,
    PRIMARY KEY (org, id),
    UNIQUE (org, email)
);
CREATE TABLE mail_intern.inschrijving (
    org uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    adres uuid NOT NULL,
    doel text NOT NULL CHECK (doel IN ('afhaalmoment','specials')),
    herkomst text NOT NULL,
    versie integer NOT NULL CHECK (versie = 3),
    tekst text NOT NULL,
    ontvangen_op timestamptz NOT NULL DEFAULT statement_timestamp(),
    bewijs uuid,
    bevestigd_op timestamptz,
    afgemeld_op timestamptz,
    status text GENERATED ALWAYS AS (
        CASE WHEN afgemeld_op IS NOT NULL THEN 'afgemeld'
             WHEN bevestigd_op IS NOT NULL THEN 'bevestigd' ELSE 'wacht' END
    ) STORED,
    PRIMARY KEY (org, id),
    UNIQUE (org, adres, doel),
    UNIQUE (org, id, doel),
    UNIQUE (org, bewijs),
    FOREIGN KEY (org, adres) REFERENCES mail_intern.adres(org,id),
    CHECK ((bewijs IS NULL) = (bevestigd_op IS NULL))
);
-- Een token kan twee afzonderlijke doelen voor hetzelfde adres bedienen.
-- Een nog onbekende hash kan wel een afmelding ontvangen, nooit een toestemming.
CREATE TABLE mail_intern.token (
    org uuid NOT NULL REFERENCES public.organizations(id),
    hash text NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
    adres uuid,
    PRIMARY KEY (org, hash),
    FOREIGN KEY (org, adres) REFERENCES mail_intern.adres(org,id)
);
CREATE UNIQUE INDEX mail_token_eigenaar ON mail_intern.token(hash) WHERE adres IS NOT NULL;
CREATE INDEX mail_token_per_adres ON mail_intern.token(org,adres);
CREATE TABLE mail_intern.koppeling (
    org uuid NOT NULL,
    hash text NOT NULL,
    doel text NOT NULL CHECK (doel IN ('afhaalmoment','specials')),
    inschrijving uuid,
    verzoek_op timestamptz,
    PRIMARY KEY (org,hash,doel),
    FOREIGN KEY (org,hash) REFERENCES mail_intern.token(org,hash),
    FOREIGN KEY (org,inschrijving,doel) REFERENCES mail_intern.inschrijving(org,id,doel),
    CHECK (inschrijving IS NOT NULL OR verzoek_op IS NOT NULL)
);
CREATE INDEX mail_koppeling_per_inschrijving ON mail_intern.koppeling(org,inschrijving,doel);

ALTER TABLE mail_intern.adres ENABLE ROW LEVEL SECURITY;
ALTER TABLE mail_intern.inschrijving ENABLE ROW LEVEL SECURITY;
ALTER TABLE mail_intern.token ENABLE ROW LEVEL SECURITY;
ALTER TABLE mail_intern.koppeling ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA mail_intern FROM PUBLIC, anon, authenticated, service_role;

-- Alleen interne routines mogen de tabellen lezen of wijzigen. De publieke
-- RPC's draaien met de rechten van de aanroeper, zonder vrije SQL of vrije filters.
CREATE FUNCTION mail_intern.geldig(p_email text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
    SELECT coalesce(length(p_email) BETWEEN 1 AND 200 AND
        p_email ~ '^[^@[:space:][:cntrl:]]+@[^@[:space:][:cntrl:]]+\.[^@[:space:][:cntrl:]]+$', false)
$$;

-- Een hash identificeert de ontvanger. De afmelding geldt voor het gekozen
-- doel op alle links van dat adres, ook als de afmeldlink voor een ander doel
-- is uitgegeven en ook wanneer de hash pas later een eigenaar heeft gekregen.
CREATE FUNCTION mail_intern.eerste_afmelding(p_org uuid, p_adres uuid, p_doel text)
RETURNS timestamptz LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
    SELECT min(k.verzoek_op)
      FROM mail_intern.token t
      JOIN mail_intern.koppeling k ON k.org = t.org AND k.hash = t.hash
     WHERE t.org = p_org AND t.adres = p_adres AND k.doel = p_doel AND k.verzoek_op IS NOT NULL
$$;

CREATE FUNCTION mail_intern.aanmelden(p_org uuid, p_email text, p_specials boolean,
    p_herkomst text, p_versie integer, p_tekst text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    e text := lower(btrim(p_email));
    a mail_intern.adres%ROWTYPE;
BEGIN
    IF NOT mail_intern.geldig(e) OR p_specials IS NULL OR p_versie IS DISTINCT FROM 3
       OR p_herkomst IS NULL OR length(p_herkomst) NOT BETWEEN 1 AND 120
       OR p_herkomst ~ '[[:cntrl:]]' OR p_herkomst !~ '[^[:space:]]'
       OR p_tekst IS NULL OR length(p_tekst) NOT BETWEEN 1 AND 1000 OR p_tekst !~ '[^[:space:]]'
       OR NOT EXISTS (SELECT FROM public.organizations WHERE id = p_org) THEN RETURN false; END IF;

    INSERT INTO mail_intern.adres(org,email) VALUES (p_org,e) ON CONFLICT DO NOTHING;
    SELECT * INTO STRICT a FROM mail_intern.adres WHERE org = p_org AND email = e FOR UPDATE;
    IF a.klacht_op IS NOT NULL OR a.harde_bounce_op IS NOT NULL THEN RETURN true; END IF;
    -- Een bestaande inschrijving behoudt eerste dossier, bewijs en afmelding.
    INSERT INTO mail_intern.inschrijving(org,adres,doel,herkomst,versie,tekst,afgemeld_op)
        SELECT p_org, a.id, d.doel, p_herkomst, p_versie, p_tekst,
               mail_intern.eerste_afmelding(p_org,a.id,d.doel)
        FROM (VALUES ('afhaalmoment'),('specials')) d(doel)
        WHERE d.doel = 'afhaalmoment' OR p_specials
        ON CONFLICT (org,adres,doel) DO NOTHING;
    RETURN true;
END $$;

-- Bevestiging vereist een extern gecontroleerde, unieke bewijsreferentie
-- voor exact dit doel en deze inschrijving. Nooit aan een openbare route hangen.
CREATE FUNCTION mail_intern.bevestigen(p_org uuid, p_inschrijving uuid, p_doel text, p_bewijs uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF p_bewijs IS NULL OR p_bewijs = '00000000-0000-0000-0000-000000000000' THEN RETURN false; END IF;
    PERFORM a.id FROM mail_intern.adres a
      JOIN mail_intern.inschrijving i ON i.org = a.org AND i.adres = a.id
     WHERE a.org = p_org AND i.id = p_inschrijving AND i.doel = p_doel
       AND a.klacht_op IS NULL AND a.harde_bounce_op IS NULL FOR UPDATE OF a;
    IF NOT FOUND THEN RETURN false; END IF;
    UPDATE mail_intern.inschrijving
       SET bewijs = p_bewijs, bevestigd_op = coalesce(bevestigd_op, statement_timestamp())
     WHERE org = p_org AND id = p_inschrijving AND doel = p_doel
       AND afgemeld_op IS NULL AND (bewijs IS NULL OR bewijs = p_bewijs)
       AND mail_intern.eerste_afmelding(org,adres,doel) IS NULL;
    RETURN FOUND;
EXCEPTION WHEN unique_violation THEN RETURN false;
END $$;

-- Dezelfde vergrendeling voor binden en afmelden, ook als het token nieuw is.
-- De eerste koppeling kiest het adres. Een herhaling kan het nooit wijzigen.
CREATE FUNCTION mail_intern.bind_token(p_org uuid, p_inschrijving uuid, p_doel text, p_token_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    a uuid;
    eigenaar uuid;
BEGIN
    IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN RETURN false; END IF;
    SELECT adres INTO a FROM mail_intern.inschrijving
     WHERE org = p_org AND id = p_inschrijving AND doel = p_doel;
    IF NOT FOUND THEN RETURN false; END IF;

    INSERT INTO mail_intern.token(org,hash) VALUES (p_org,p_token_hash) ON CONFLICT DO NOTHING;
    SELECT adres INTO STRICT eigenaar FROM mail_intern.token
     WHERE org = p_org AND hash = p_token_hash FOR UPDATE;
    IF eigenaar IS NOT NULL AND eigenaar <> a THEN RETURN false; END IF;
    -- Altijd eerst het token, daarna het adres. Aanmelden en bevestigen
    -- vergrendelen hetzelfde adres voordat ze de intrekkingen controleren.
    PERFORM 1 FROM mail_intern.adres WHERE org = p_org AND id = a FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
    IF eigenaar IS NULL THEN
        UPDATE mail_intern.token SET adres = a WHERE org = p_org AND hash = p_token_hash;
        IF NOT FOUND THEN RETURN false; END IF;
    END IF;
    INSERT INTO mail_intern.koppeling AS k(org,hash,doel,inschrijving)
        VALUES (p_org,p_token_hash,p_doel,p_inschrijving)
        ON CONFLICT (org,hash,doel) DO UPDATE SET inschrijving = excluded.inschrijving
        WHERE k.inschrijving IS NULL OR k.inschrijving = excluded.inschrijving;
    IF NOT FOUND THEN RETURN false; END IF;
    -- Verwerk alle oude intrekkingen op deze hash, ongeacht het doel dat nu
    -- gekoppeld wordt. Dit verleent geen nieuwe verzendrechten aan de link.
    UPDATE mail_intern.inschrijving i SET afgemeld_op = least(i.afgemeld_op, k.verzoek_op)
      FROM mail_intern.koppeling k
     WHERE k.org = p_org AND k.hash = p_token_hash AND k.verzoek_op IS NOT NULL
       AND i.org = k.org AND i.adres = a AND i.doel = k.doel;
    RETURN true;
EXCEPTION WHEN unique_violation THEN RETURN false;
END $$;

CREATE FUNCTION mail_intern.afmelden(p_org uuid, p_token_hash text, p_doel text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    eigenaar uuid;
    op timestamptz;
BEGIN
    IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$'
       OR p_doel IS NULL OR p_doel NOT IN ('afhaalmoment','specials')
       OR NOT EXISTS (SELECT FROM public.organizations WHERE id = p_org) THEN RETURN NULL; END IF;
    INSERT INTO mail_intern.token(org,hash) VALUES (p_org,p_token_hash) ON CONFLICT DO NOTHING;
    SELECT adres INTO eigenaar FROM mail_intern.token WHERE org = p_org AND hash = p_token_hash FOR UPDATE;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF eigenaar IS NOT NULL THEN
        PERFORM 1 FROM mail_intern.adres WHERE org = p_org AND id = eigenaar FOR UPDATE;
        IF NOT FOUND THEN RETURN NULL; END IF;
    END IF;
    -- Ook bij false blijft de eerste afmelding voor deze hash en dit doel bewaard.
    INSERT INTO mail_intern.koppeling AS k(org,hash,doel,verzoek_op)
        VALUES (p_org,p_token_hash,p_doel,statement_timestamp())
        ON CONFLICT (org,hash,doel) DO UPDATE SET verzoek_op = coalesce(k.verzoek_op, excluded.verzoek_op)
        RETURNING verzoek_op INTO op;
    -- Alleen een opgeslagen verzoek zonder bekende eigenaar levert false.
    IF NOT FOUND OR op IS NULL THEN RETURN NULL; END IF;
    IF eigenaar IS NULL THEN RETURN false; END IF;
    -- Ook zonder eerdere inschrijving geldt het verzoek voor latere aanmeldingen.
    IF NOT EXISTS (SELECT FROM mail_intern.inschrijving
                    WHERE org = p_org AND adres = eigenaar AND doel = p_doel) THEN RETURN true; END IF;
    UPDATE mail_intern.inschrijving SET afgemeld_op = least(afgemeld_op, op)
     WHERE org = p_org AND adres = eigenaar AND doel = p_doel
     RETURNING afgemeld_op INTO op;
    IF NOT FOUND OR op IS NULL THEN RETURN NULL; END IF;
    RETURN true;
END $$;

-- Een uitsluiting mag al bestaan vóór de eerste aanmelding.
CREATE FUNCTION mail_intern.blokkeren(p_org uuid, p_email text, p_reden text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE e text := lower(btrim(p_email));
BEGIN
    IF NOT mail_intern.geldig(e) OR p_reden IS NULL OR p_reden NOT IN ('klacht','harde_bounce')
       OR NOT EXISTS (SELECT FROM public.organizations WHERE id = p_org) THEN RETURN false; END IF;
    INSERT INTO mail_intern.adres AS a(org,email,klacht_op,harde_bounce_op)
        VALUES (p_org,e,CASE WHEN p_reden = 'klacht' THEN statement_timestamp() END,
                        CASE WHEN p_reden = 'harde_bounce' THEN statement_timestamp() END)
        ON CONFLICT (org,email) DO UPDATE
           SET klacht_op = coalesce(a.klacht_op, excluded.klacht_op),
               harde_bounce_op = coalesce(a.harde_bounce_op, excluded.harde_bounce_op);
    RETURN true;
END $$;

-- Deze controle geeft uitsluitend een momentopname terug. Geen verzending,
-- reservering of vrijstelling van de overige voorwaarden voor een campagne.
CREATE FUNCTION mail_intern.mag_verzenden(p_org uuid, p_inschrijving uuid, p_doel text,
    p_email text, p_token_hash text, p_versie integer) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT EXISTS (
        SELECT FROM mail_intern.inschrijving i
          JOIN mail_intern.adres a ON a.org = i.org AND a.id = i.adres
          JOIN mail_intern.koppeling k ON k.org = i.org AND k.inschrijving = i.id AND k.doel = i.doel
          JOIN mail_intern.token t ON t.org = k.org AND t.hash = k.hash AND t.adres = a.id
         WHERE i.org = p_org AND i.id = p_inschrijving AND i.doel = p_doel
           AND i.versie = p_versie AND a.email = lower(btrim(p_email)) AND k.hash = p_token_hash
           AND i.bewijs IS NOT NULL AND i.bevestigd_op IS NOT NULL AND i.afgemeld_op IS NULL
           AND k.verzoek_op IS NULL AND a.klacht_op IS NULL AND a.harde_bounce_op IS NULL
           AND mail_intern.eerste_afmelding(i.org,i.adres,i.doel) IS NULL
    )
$$;

CREATE TABLE mail_intern.bevestigingsverzoek (
    org uuid NOT NULL,
    kenmerk uuid NOT NULL DEFAULT gen_random_uuid(),
    inschrijving uuid NOT NULL,
    doel text NOT NULL,
    aangevraagd_op timestamptz NOT NULL DEFAULT clock_timestamp(),
    uitgegeven_op timestamptz,
    code_hash text UNIQUE CHECK (code_hash ~ '^[0-9a-f]{64}$'),
    gebruikt_op timestamptz,
    PRIMARY KEY (org,kenmerk),
    FOREIGN KEY (org,inschrijving,doel) REFERENCES mail_intern.inschrijving(org,id,doel),
    CHECK ((uitgegeven_op IS NULL) = (code_hash IS NULL)),
    CHECK (gebruikt_op IS NULL OR uitgegeven_op IS NOT NULL)
);
CREATE INDEX bevestiging_open ON mail_intern.bevestigingsverzoek(org,aangevraagd_op,kenmerk)
    WHERE uitgegeven_op IS NULL;
CREATE INDEX bevestiging_per_keuze ON mail_intern.bevestigingsverzoek(org,inschrijving,aangevraagd_op);
ALTER TABLE mail_intern.bevestigingsverzoek ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mail_intern.bevestigingsverzoek FROM PUBLIC, anon, authenticated, service_role;

-- De oorspronkelijke routine vergrendelt het adres tot het einde van deze
-- transactie. Geen automatische opname van bestaande dossiers of andere doelen.
CREATE FUNCTION mail_intern.aanmelden_met_verzoek(p_org uuid,p_email text,p_specials boolean,
    p_herkomst text,p_versie integer,p_tekst text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF mail_intern.aanmelden(p_org,p_email,p_specials,p_herkomst,p_versie,p_tekst) IS NOT TRUE
        THEN RETURN false; END IF;
    INSERT INTO mail_intern.bevestigingsverzoek(org,inschrijving,doel)
        SELECT i.org,i.id,i.doel FROM mail_intern.inschrijving i
        JOIN mail_intern.adres a ON a.org = i.org AND a.id = i.adres
        WHERE i.org = p_org AND a.email = lower(btrim(p_email))
          AND (i.doel = 'afhaalmoment' OR p_specials) AND i.status = 'wacht' AND i.versie = 3
          AND a.klacht_op IS NULL AND a.harde_bounce_op IS NULL
          AND mail_intern.eerste_afmelding(i.org,i.adres,i.doel) IS NULL
          AND NOT EXISTS (
              SELECT FROM mail_intern.bevestigingsverzoek b
               WHERE b.org = i.org AND b.inschrijving = i.id
                 AND coalesce(b.uitgegeven_op,b.aangevraagd_op) > clock_timestamp() - interval '24 hours'
          );
    RETURN true;
END $$;

-- Eerst het adres vergrendelen, net als de andere routines. Na een wachttijd
-- alle voorwaarden opnieuw lezen. Een afhaalpoging geeft hoogstens één brief.
CREATE FUNCTION mail_intern.volgende_brief(p_org uuid,p_code_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    gevonden uuid;
    bestemd text;
    gekozen text;
BEGIN
    IF p_code_hash IS NULL OR p_code_hash !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
    SELECT b.kenmerk,a.email,b.doel INTO gevonden,bestemd,gekozen
      FROM mail_intern.bevestigingsverzoek b
      JOIN mail_intern.inschrijving i ON i.org=b.org AND i.id=b.inschrijving AND i.doel=b.doel
      JOIN mail_intern.adres a ON a.org=i.org AND a.id=i.adres
     WHERE b.org=p_org AND b.uitgegeven_op IS NULL
       AND b.aangevraagd_op > clock_timestamp() - interval '24 hours'
       AND i.status='wacht' AND i.versie=3 AND a.klacht_op IS NULL AND a.harde_bounce_op IS NULL
       AND mail_intern.eerste_afmelding(i.org,i.adres,i.doel) IS NULL
     ORDER BY b.aangevraagd_op,b.kenmerk LIMIT 1 FOR UPDATE OF a SKIP LOCKED;
    IF NOT FOUND THEN RETURN NULL; END IF;
    UPDATE mail_intern.bevestigingsverzoek b SET uitgegeven_op=clock_timestamp(), code_hash=p_code_hash
      FROM mail_intern.inschrijving i
      JOIN mail_intern.adres a ON a.org=i.org AND a.id=i.adres
     WHERE b.org=p_org AND b.kenmerk=gevonden AND b.uitgegeven_op IS NULL
       AND b.aangevraagd_op > clock_timestamp() - interval '24 hours'
       AND b.org=i.org AND b.inschrijving=i.id AND b.doel=i.doel AND a.email=bestemd
       AND i.status='wacht' AND i.versie=3 AND a.klacht_op IS NULL AND a.harde_bounce_op IS NULL
       AND mail_intern.eerste_afmelding(i.org,i.adres,i.doel) IS NULL;
    IF NOT FOUND THEN RETURN NULL; END IF;
    RETURN jsonb_build_object('aan',bestemd,'doel',gekozen,'kenmerk',gevonden);
END $$;

-- De code koppelt aan één inschrijving in één organisatie. De bezoeker
-- levert geen e-mailadres, bewijs-ID, klantnummer of organisatie aan.
CREATE FUNCTION mail_intern.bevestig_via_link(p_org uuid,p_doel text,p_code_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    gekozen uuid;
    bewijs uuid;
BEGIN
    PERFORM a.id FROM mail_intern.bevestigingsverzoek b
      JOIN mail_intern.inschrijving i ON i.org=b.org AND i.id=b.inschrijving AND i.doel=b.doel
      JOIN mail_intern.adres a ON a.org=i.org AND a.id=i.adres
     WHERE b.org=p_org AND b.doel=p_doel AND b.code_hash=p_code_hash
       AND b.gebruikt_op IS NULL AND i.status='wacht' AND i.versie=3
       AND b.uitgegeven_op > clock_timestamp() - interval '24 hours'
       FOR UPDATE OF a;
    IF NOT FOUND THEN RETURN false; END IF;

    UPDATE mail_intern.bevestigingsverzoek b SET gebruikt_op=clock_timestamp()
      FROM mail_intern.inschrijving i
     WHERE b.org=p_org AND b.doel=p_doel AND b.code_hash=p_code_hash AND b.gebruikt_op IS NULL
       AND b.uitgegeven_op > clock_timestamp() - interval '24 hours'
       AND b.org=i.org AND b.inschrijving=i.id AND b.doel=i.doel AND i.status='wacht' AND i.versie=3
     RETURNING b.inschrijving,b.kenmerk INTO gekozen,bewijs;
    IF NOT FOUND THEN RETURN false; END IF;
    -- Ook bij een tussentijdse blokkade is het verzoek opgebruikt. Een
    -- klacht, bounce of afmelding blijft altijd zwaarder wegen dan de code.
    RETURN mail_intern.bevestigen(p_org,gekozen,p_doel,bewijs);
END $$;
-- Alleen een vooraf aangewezen eigenaar, met toegang tot de gekozen winkel,
-- na afzonderlijke controle van alle oude aanvragen. Standaard niemand.
CREATE TABLE mail_intern.vrijgever (
    org uuid PRIMARY KEY REFERENCES public.organizations(id),
    eigenaar uuid NOT NULL,
    historie_nagekeken_op timestamptz,
    UNIQUE (org,eigenaar)
);
CREATE TABLE mail_intern.campagne (
    org uuid NOT NULL,
    id uuid NOT NULL,
    door uuid NOT NULL,
    tempo smallint NOT NULL DEFAULT 1 CHECK (tempo BETWEEN 1 AND 8),
    minuut timestamptz,
    pogingen smallint NOT NULL DEFAULT 0 CHECK (pogingen BETWEEN 0 AND 8),
    akkoord_op timestamptz NOT NULL DEFAULT clock_timestamp(),
    gepland_op timestamptz NOT NULL,
    sluit_op timestamptz NOT NULL,
    ingetrokken_op timestamptz,
    PRIMARY KEY (org,id),
    FOREIGN KEY (org,door) REFERENCES mail_intern.vrijgever(org,eigenaar),
    CHECK (akkoord_op < gepland_op AND gepland_op < sluit_op)
);
-- Geen adressen, afmeldlinks of berichtinhoud in de wachtrij. De goedgekeurde
-- gegevens moeten uit een aparte vertrouwde, onveranderlijke bron komen.
CREATE TABLE mail_intern.campagnebrief (
    org uuid NOT NULL,
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    campagne uuid NOT NULL,
    inschrijving uuid NOT NULL,
    kenmerk text NOT NULL CHECK (kenmerk ~ '^[0-9a-f]{64}$'),
    token_hash text NOT NULL CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    status text NOT NULL DEFAULT 'wacht' CHECK (status IN ('wacht','bezig','geblokkeerd','overgedragen','onzeker')),
    gewijzigd_op timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (org,campagne,inschrijving),
    FOREIGN KEY (org,campagne) REFERENCES mail_intern.campagne(org,id),
    FOREIGN KEY (org,inschrijving) REFERENCES mail_intern.inschrijving(org,id)
);
-- inschrijving is uniek per adres en doel. Alleen specials worden toegelaten.
CREATE INDEX klaar_voor_campagne ON mail_intern.campagnebrief(org,campagne,id) WHERE status = 'wacht';
ALTER TABLE mail_intern.vrijgever ENABLE ROW LEVEL SECURITY;
ALTER TABLE mail_intern.campagne ENABLE ROW LEVEL SECURITY;
ALTER TABLE mail_intern.campagnebrief ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mail_intern.vrijgever,mail_intern.campagne,mail_intern.campagnebrief FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION mail_intern.vrijgave(p_org uuid, p_door uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT EXISTS (
        SELECT FROM mail_intern.vrijgever v
          JOIN public.organization_members m ON m.organization_id = v.org AND m.user_id = v.eigenaar
         WHERE v.org = p_org AND v.eigenaar = p_door AND v.historie_nagekeken_op IS NOT NULL
           AND m.role = 'Admin' AND m.status = 'active'
    ) AND NOT EXISTS (
        SELECT FROM mail_intern.token t
          JOIN mail_intern.koppeling k ON k.org = t.org AND k.hash = t.hash
         WHERE t.org = p_org AND t.adres IS NULL AND k.verzoek_op IS NOT NULL
    )
$$;

-- De server geeft uitsluitend het eigen account uit de geverifieerde sessie door.
-- Eén transactie voor de volledige bevroren selectie. Een fout rolt ook de kop terug.
CREATE FUNCTION mail_intern.plan(p_org uuid,p_door uuid,p_campagne uuid,p_op timestamptz,p_sluit timestamptz,p_regels jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    aantal integer;
BEGIN
    IF NOT mail_intern.vrijgave(p_org,p_door) OR jsonb_typeof(p_regels) IS DISTINCT FROM 'array'
       OR p_op IS NULL OR p_sluit IS NULL OR NOT isfinite(p_op) OR NOT isfinite(p_sluit)
       OR p_op <= clock_timestamp() OR p_op >= p_sluit THEN RETURN false; END IF;
    IF jsonb_array_length(p_regels) = 0 THEN RETURN false; END IF;
    INSERT INTO mail_intern.campagne(org,id,door,gepland_op,sluit_op)
        VALUES (p_org,p_campagne,p_door,p_op,p_sluit);
    INSERT INTO mail_intern.campagnebrief(org,campagne,inschrijving,kenmerk,token_hash)
        SELECT p_org,p_campagne,i.id,r.kenmerk,r.token_hash
          FROM jsonb_to_recordset(p_regels) r(inschrijving uuid,kenmerk text,token_hash text)
          JOIN mail_intern.inschrijving i ON i.org = p_org AND i.id = r.inschrijving
          JOIN mail_intern.adres a ON a.org = i.org AND a.id = i.adres
         WHERE i.doel = 'specials' AND mail_intern.mag_verzenden(p_org,i.id,'specials',a.email,r.token_hash,3);
    GET DIAGNOSTICS aantal = ROW_COUNT;
    IF aantal <> jsonb_array_length(p_regels) THEN RAISE EXCEPTION 'Selectie afgekeurd'; END IF;
    RETURN true;
EXCEPTION WHEN integrity_constraint_violation OR data_exception OR raise_exception THEN RETURN false;
END $$;

CREATE FUNCTION mail_intern.pak(p_org uuid)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    WITH verlopen AS (
        UPDATE mail_intern.campagnebrief b SET status='geblokkeerd',gewijzigd_op=clock_timestamp()
          FROM mail_intern.campagne c
         WHERE b.org=p_org AND c.org=b.org AND c.id=b.campagne AND b.status='wacht'
           AND statement_timestamp() >= least(c.sluit_op,c.gepland_op + interval '15 minutes')
    ), keuze AS (
        SELECT b.id,b.campagne FROM mail_intern.campagnebrief b
          JOIN mail_intern.campagne c ON c.org = b.org AND c.id = b.campagne
         WHERE b.org = p_org AND b.status = 'wacht' AND c.gepland_op <= statement_timestamp()
           AND c.ingetrokken_op IS NULL
           AND statement_timestamp() < least(c.sluit_op,c.gepland_op + interval '15 minutes')
           AND NOT EXISTS (SELECT FROM mail_intern.campagnebrief x WHERE x.org=b.org
               AND x.campagne=b.campagne AND x.status IN ('bezig','onzeker'))
         ORDER BY c.gepland_op,b.id LIMIT 1 FOR UPDATE OF c,b SKIP LOCKED
    ), ruimte AS (
        -- Ook handmatige of overlappende taakstarts delen het goedgekeurde tempo.
        UPDATE mail_intern.campagne c SET minuut=date_trunc('minute',statement_timestamp()),
            pogingen=CASE WHEN c.minuut=date_trunc('minute',statement_timestamp()) THEN c.pogingen+1 ELSE 1 END
          FROM keuze k WHERE c.org=p_org AND c.id=k.campagne AND c.ingetrokken_op IS NULL
            AND (c.minuut IS DISTINCT FROM date_trunc('minute',statement_timestamp()) OR c.pogingen<c.tempo)
        RETURNING k.id
    )
    UPDATE mail_intern.campagnebrief b SET status='bezig',gewijzigd_op=clock_timestamp()
      FROM ruimte WHERE b.org=p_org AND b.id=ruimte.id AND b.status='wacht'
    RETURNING jsonb_build_object('id',b.id,'campagne',b.campagne,'inschrijving',b.inschrijving)
$$;

CREATE FUNCTION mail_intern.check_brief(p_org uuid,p_id uuid,p_kenmerk text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT EXISTS (
        SELECT FROM mail_intern.campagnebrief b
          JOIN mail_intern.campagne c ON c.org = b.org AND c.id = b.campagne
          JOIN mail_intern.inschrijving i ON i.org=b.org AND i.id=b.inschrijving
          JOIN mail_intern.adres a ON a.org=i.org AND a.id=i.adres
         WHERE b.org = p_org AND b.id = p_id AND b.kenmerk = p_kenmerk AND b.status = 'bezig'
           AND c.ingetrokken_op IS NULL AND c.gepland_op <= statement_timestamp()
           AND statement_timestamp() < least(c.sluit_op,c.gepland_op + interval '15 minutes')
           AND mail_intern.vrijgave(c.org,c.door)
           AND mail_intern.mag_verzenden(i.org,i.id,'specials',a.email,b.token_hash,3)
    )
$$;

CREATE FUNCTION mail_intern.boek_brief(p_org uuid,p_id uuid,p_status text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    UPDATE mail_intern.campagnebrief SET status=p_status,gewijzigd_op=clock_timestamp()
     WHERE org=p_org AND id=p_id AND status='bezig' AND p_status IN ('geblokkeerd','overgedragen','onzeker');
    RETURN FOUND;
END $$;

CREATE FUNCTION mail_intern.intrekken(p_org uuid,p_door uuid,p_campagne uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    UPDATE mail_intern.campagne SET ingetrokken_op=clock_timestamp()
     WHERE org=p_org AND id=p_campagne AND door=p_door AND ingetrokken_op IS NULL;
    IF NOT FOUND THEN RETURN false; END IF;
    UPDATE mail_intern.campagnebrief SET status='geblokkeerd',gewijzigd_op=clock_timestamp()
     WHERE org=p_org AND campagne=p_campagne AND status='wacht';
    RETURN true;
END $$;

CREATE TABLE mail_intern.inhoud (
    org uuid NOT NULL,
    campagne uuid NOT NULL,
    onderwerp text NOT NULL CHECK (length(onderwerp) BETWEEN 1 AND 135 AND onderwerp !~ '[[:cntrl:]]'),
    tekst text NOT NULL CHECK (length(tekst) BETWEEN 1 AND 4000),
    van text NOT NULL,
    website text NOT NULL,
    op_ms bigint NOT NULL,
    PRIMARY KEY (org,campagne),
    FOREIGN KEY (org,campagne) REFERENCES mail_intern.campagne(org,id)
);
ALTER TABLE mail_intern.inhoud ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mail_intern.inhoud FROM PUBLIC,anon,authenticated,service_role;

-- Een binnengekomen onbekende afmelding blokkeert verzending. Inzien en intrekken
-- blijven voor de aangewezen actieve beheerder mogelijk.
CREATE FUNCTION mail_intern.beheer(p_org uuid,p_door uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT EXISTS (SELECT FROM mail_intern.vrijgever v
        JOIN public.organization_members m ON m.organization_id=v.org AND m.user_id=v.eigenaar
        WHERE v.org=p_org AND v.eigenaar=p_door AND m.role='Admin' AND m.status='active')
$$;
CREATE FUNCTION mail_intern.selectie(p_org uuid,p_door uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT CASE WHEN mail_intern.vrijgave(p_org,p_door) THEN (
        SELECT coalesce(jsonb_agg(jsonb_build_object('id',i.id,'email',a.email) ORDER BY i.id),'[]'::jsonb)
          FROM mail_intern.inschrijving i
          JOIN mail_intern.adres a ON a.org=i.org AND a.id=i.adres
         WHERE i.org=p_org AND i.status='bevestigd' AND i.doel='specials' AND i.versie=3
           AND i.bewijs IS NOT NULL AND i.afgemeld_op IS NULL AND a.klacht_op IS NULL AND a.harde_bounce_op IS NULL
           AND mail_intern.eerste_afmelding(i.org,i.adres,i.doel) IS NULL
    ) END
$$;

-- Nooit een deelplan opslaan. Bij een veranderde selectie, een dubbel akkoord of
-- een ongeldige koppeling worden ook de aangemaakte tokenhashes teruggedraaid.
CREATE FUNCTION mail_intern.inplannen(p_org uuid,p_door uuid,p_campagne uuid,p_op timestamptz,
    p_sluit timestamptz,p_regels jsonb,p_inhoud jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    r record;
    selectie jsonb;
BEGIN
    PERFORM 1 FROM mail_intern.vrijgever WHERE org=p_org AND eigenaar=p_door FOR UPDATE;
    IF NOT FOUND OR jsonb_typeof(p_regels) IS DISTINCT FROM 'array'
       OR jsonb_typeof(p_inhoud) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
    selectie := mail_intern.selectie(p_org,p_door);
    IF selectie IS NULL OR jsonb_array_length(selectie)=0 OR
       (SELECT jsonb_agg(e->>'id' ORDER BY nr) FROM jsonb_array_elements(selectie) WITH ORDINALITY AS x(e,nr))
       IS DISTINCT FROM
       (SELECT jsonb_agg(e->>'inschrijving' ORDER BY nr) FROM jsonb_array_elements(p_regels) WITH ORDINALITY AS x(e,nr))
       THEN RETURN false; END IF;
    -- Maximaal acht campagnebrieven per minuut en één campagne per tijdvak. De vrijgeverrij
    -- hierboven serialiseert ook twee gelijktijdige akkoorden voor dezelfde winkel.
    IF jsonb_typeof(p_inhoud->'tempo') IS DISTINCT FROM 'number'
       OR p_inhoud->>'tempo' !~ '^[1-8]$' THEN RETURN false; END IF;
    IF jsonb_array_length(selectie) > (p_inhoud->>'tempo')::integer * floor(extract(epoch FROM least(p_sluit-p_op,interval '15 minutes'))/60)
       OR EXISTS (SELECT FROM mail_intern.campagne c WHERE c.org=p_org AND c.ingetrokken_op IS NULL
           AND p_op < least(c.sluit_op,c.gepland_op + interval '15 minutes')
           AND c.gepland_op < least(p_sluit,p_op + interval '15 minutes')) THEN RETURN false; END IF;
    FOR r IN SELECT * FROM jsonb_to_recordset(p_regels) AS x(inschrijving uuid,token_hash text) ORDER BY inschrijving
    LOOP
        IF mail_intern.bind_token(p_org,r.inschrijving,'specials',r.token_hash) IS NOT TRUE
            THEN RAISE EXCEPTION 'Koppeling afgekeurd'; END IF;
    END LOOP;
    IF mail_intern.plan(p_org,p_door,p_campagne,p_op,p_sluit,p_regels) IS NOT TRUE
        THEN RAISE EXCEPTION 'Plan afgekeurd'; END IF;
    UPDATE mail_intern.campagne SET tempo=(p_inhoud->>'tempo')::smallint WHERE org=p_org AND id=p_campagne;
    INSERT INTO mail_intern.inhoud(org,campagne,onderwerp,tekst,van,website,op_ms)
        VALUES (p_org,p_campagne,p_inhoud->>'onderwerp',p_inhoud->>'tekst',p_inhoud->>'van',
                p_inhoud->>'website',(extract(epoch FROM p_op)*1000)::bigint);
    RETURN true;
EXCEPTION WHEN integrity_constraint_violation OR data_exception OR raise_exception THEN RETURN false;
END $$;

CREATE FUNCTION mail_intern.lees_inhoud(p_org uuid,p_campagne uuid,p_inschrijving uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT jsonb_build_object('onderwerp',h.onderwerp,'tekst',h.tekst,'van',h.van,'website',h.website,
        'op',h.op_ms,'email',a.email,'kenmerk',b.kenmerk)
      FROM mail_intern.inhoud h
      JOIN mail_intern.campagnebrief b ON b.org=h.org AND b.campagne=h.campagne
      JOIN mail_intern.inschrijving i ON i.org=b.org AND i.id=b.inschrijving
      JOIN mail_intern.adres a ON a.org=i.org AND a.id=i.adres
     WHERE h.org=p_org AND h.campagne=p_campagne AND b.inschrijving=p_inschrijving
       AND b.status='bezig' AND mail_intern.check_brief(b.org,b.id,b.kenmerk)
$$;

CREATE FUNCTION mail_intern.planning(p_org uuid,p_door uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT CASE WHEN mail_intern.beheer(p_org,p_door) THEN (
        SELECT coalesce(jsonb_agg(jsonb_build_object('id',h.campagne,'onderwerp',h.onderwerp,
              'op',h.op_ms,'aantal',n.aantal,'onzeker',n.onzeker,'bezig',n.bezig) ORDER BY h.op_ms,h.campagne),'[]'::jsonb)
        FROM mail_intern.inhoud h JOIN mail_intern.campagne c ON c.org=h.org AND c.id=h.campagne
        CROSS JOIN LATERAL (
            SELECT count(*) AS aantal, count(*) FILTER (WHERE b.status='onzeker') AS onzeker,
                   count(*) FILTER (WHERE b.status='bezig') AS bezig FROM mail_intern.campagnebrief b
             WHERE b.org=c.org AND b.campagne=c.id AND b.status IN ('wacht','bezig','onzeker')
        ) n
        WHERE c.org=p_org AND c.door=p_door AND c.ingetrokken_op IS NULL AND n.aantal>0
    ) END
$$;

CREATE FUNCTION mail_intern.eigen_intrekken(p_org uuid,p_door uuid,p_campagne uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    SELECT CASE WHEN mail_intern.beheer($1,$2) THEN mail_intern.intrekken($1,$2,$3) ELSE false END
$$;
-- De eigenaar bevestigt apart dat oude aanmeldingen en uitsluitingen verwerkt zijn.
-- Alleen de databasebeheerder kan aanwijzen, intrekken of een open overdracht afhandelen.
CREATE FUNCTION mail_intern.eigenaar(p_org uuid, p_gebruiker uuid, p_historie_gecontroleerd boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
    IF p_historie_gecontroleerd IS NULL THEN RETURN false; END IF;
    IF p_historie_gecontroleerd THEN
        PERFORM 1 FROM public.organization_members WHERE organization_id=p_org
            AND user_id=p_gebruiker AND role='Admin' AND status='active' FOR SHARE;
        IF NOT FOUND THEN RETURN false; END IF;
        INSERT INTO mail_intern.vrijgever(org,eigenaar,historie_nagekeken_op)
        VALUES (p_org,p_gebruiker,clock_timestamp())
        ON CONFLICT(org) DO UPDATE SET historie_nagekeken_op=excluded.historie_nagekeken_op
            WHERE mail_intern.vrijgever.eigenaar=excluded.eigenaar;
    ELSE
        UPDATE mail_intern.vrijgever SET historie_nagekeken_op=NULL
          WHERE org=p_org AND eigenaar=p_gebruiker;
        IF NOT FOUND THEN RETURN false; END IF;
        UPDATE mail_intern.campagne SET ingetrokken_op=clock_timestamp()
          WHERE org=p_org AND door=p_gebruiker AND ingetrokken_op IS NULL AND EXISTS (
             SELECT 1 FROM mail_intern.campagnebrief b WHERE b.org=p_org AND b.campagne=mail_intern.campagne.id
                AND b.status IN ('wacht','bezig','onzeker'));
        UPDATE mail_intern.campagnebrief SET status='geblokkeerd',gewijzigd_op=clock_timestamp()
          WHERE org=p_org AND status='wacht';
        RETURN true;
    END IF;
    RETURN FOUND;
END $$;

-- Alleen voor een gecontroleerd oud verzoek. Dit maakt geen inschrijving of toestemming.
-- Eerst de hash vergrendelen, daarna het adres, in dezelfde volgorde als afmelden.
CREATE FUNCTION mail_intern.historische_afmelding(
    p_org uuid,p_email text,p_doel text,p_hash text,p_op timestamptz
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    e text := lower(btrim(p_email));
    bestaand uuid;
    gekozen uuid;
BEGIN
    IF NOT mail_intern.geldig(e) OR p_doel IS NULL OR p_doel NOT IN ('specials','afhaalmoment')
       OR p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' OR p_op IS NULL OR NOT isfinite(p_op)
       OR p_op > clock_timestamp() OR NOT EXISTS (SELECT FROM public.organizations WHERE id=p_org)
       THEN RETURN false; END IF;
    INSERT INTO mail_intern.token(org,hash) VALUES (p_org,p_hash) ON CONFLICT DO NOTHING;
    SELECT adres INTO STRICT bestaand FROM mail_intern.token
      WHERE org=p_org AND hash=p_hash FOR UPDATE;
    IF bestaand IS NOT NULL AND NOT EXISTS (
        SELECT FROM mail_intern.adres WHERE org=p_org AND id=bestaand AND email=e
    ) THEN RETURN false; END IF;
    INSERT INTO mail_intern.adres(org,email) VALUES(p_org,e) ON CONFLICT(org,email) DO NOTHING;
    SELECT id INTO STRICT gekozen FROM mail_intern.adres WHERE org=p_org AND email=e FOR UPDATE;
    UPDATE mail_intern.token SET adres=gekozen WHERE org=p_org AND hash=p_hash AND adres IS NULL;
    INSERT INTO mail_intern.koppeling AS k(org,hash,doel,verzoek_op)
       VALUES(p_org,p_hash,p_doel,p_op)
       ON CONFLICT (org,hash,doel) DO UPDATE SET verzoek_op=least(k.verzoek_op,excluded.verzoek_op);
    UPDATE mail_intern.inschrijving i SET afgemeld_op=least(i.afgemeld_op,k.verzoek_op)
      FROM mail_intern.koppeling k
      WHERE k.org=p_org AND k.hash=p_hash AND k.verzoek_op IS NOT NULL
       AND i.org=k.org AND i.adres=gekozen AND i.doel=k.doel;
    RETURN true;
EXCEPTION WHEN unique_violation THEN RETURN false;
END $$;

CREATE TABLE mail_intern.reconciliatie (
    brief uuid PRIMARY KEY REFERENCES mail_intern.campagnebrief(id),
    uitkomst text NOT NULL CHECK (uitkomst IN ('geblokkeerd','overgedragen')),
    gecontroleerd_op timestamptz NOT NULL DEFAULT clock_timestamp(),
    door name NOT NULL DEFAULT session_user
);
ALTER TABLE mail_intern.reconciliatie ENABLE ROW LEVEL SECURITY;
-- Nooit opnieuw in de wachtrij zetten. Een onderbroken taak krijgt ten minste vijf minuten rust.
CREATE FUNCTION mail_intern.afhandelen(p_org uuid, p_id uuid, p_uitkomst text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
    UPDATE mail_intern.campagnebrief SET status=p_uitkomst, gewijzigd_op=clock_timestamp()
    WHERE org=p_org AND id=p_id AND p_uitkomst IN ('geblokkeerd','overgedragen') AND
        (status='onzeker' OR (status='bezig' AND gewijzigd_op < clock_timestamp()-interval '5 minutes'));
    IF NOT FOUND THEN RETURN false; END IF;
    INSERT INTO mail_intern.reconciliatie(brief,uitkomst) VALUES (p_id,p_uitkomst);
    RETURN true;
END $$;

-- Publieke functies uitsluitend voor de vertrouwde server. Geen directe bevestigingsroute,
-- geen vrije ontvangerslijst en geen los afdwingbare wijziging van de wachtrij.
CREATE FUNCTION public.mail_afmelden(p_org uuid,p_token_hash text,p_doel text)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
    SELECT mail_intern.afmelden($1,$2,$3)
$$;
CREATE FUNCTION public.mail_blokkeren(p_org uuid,p_email text,p_reden text)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
    SELECT mail_intern.blokkeren($1,$2,$3)
$$;
CREATE FUNCTION public.mail_mag_verzenden(p_org uuid,p_inschrijving uuid,p_doel text,p_email text,p_token_hash text,p_versie integer)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
    SELECT mail_intern.mag_verzenden($1,$2,$3,$4,$5,$6)
$$;
CREATE FUNCTION public.mail_aanmelden(p_org uuid,p_email text,p_specials boolean,
    p_herkomst text,p_versie integer,p_tekst text)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
    SELECT mail_intern.aanmelden_met_verzoek($1,$2,$3,$4,$5,$6)
$$;
CREATE FUNCTION public.mail_bevestigingsbrief(p_org uuid,p_code_hash text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
    SELECT mail_intern.volgende_brief($1,$2)
$$;
CREATE FUNCTION public.mail_bevestig_via_link(p_org uuid,p_doel text,p_code_hash text)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
    SELECT mail_intern.bevestig_via_link($1,$2,$3)
$$;
CREATE FUNCTION public.mail_pak(p_org uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT mail_intern.pak($1) $$;
CREATE FUNCTION public.mail_check_brief(p_org uuid,p_id uuid,p_kenmerk text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT mail_intern.check_brief($1,$2,$3) $$;
CREATE FUNCTION public.mail_boek_brief(p_org uuid,p_id uuid,p_status text)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT mail_intern.boek_brief($1,$2,$3) $$;
CREATE FUNCTION public.mail_selectie(p_org uuid,p_door uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT mail_intern.selectie($1,$2) $$;
CREATE FUNCTION public.mail_inplannen(p_org uuid,p_door uuid,p_campagne uuid,p_op timestamptz,
    p_sluit timestamptz,p_regels jsonb,p_inhoud jsonb)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT mail_intern.inplannen($1,$2,$3,$4,$5,$6,$7) $$;
CREATE FUNCTION public.mail_inhoud(p_org uuid,p_campagne uuid,p_inschrijving uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT mail_intern.lees_inhoud($1,$2,$3) $$;
CREATE FUNCTION public.mail_planning(p_org uuid,p_door uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT mail_intern.planning($1,$2) $$;
CREATE FUNCTION public.mail_intrekken(p_org uuid,p_door uuid,p_campagne uuid)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
    SELECT mail_intern.eigen_intrekken($1,$2,$3)
$$;

CREATE TABLE mail_intern.weekendmail_20270101121000 (
    gereed boolean PRIMARY KEY CHECK (gereed)
);
ALTER TABLE mail_intern.weekendmail_20270101121000 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA mail_intern FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mail_intern FROM PUBLIC, anon, authenticated, service_role;

    -- Weiger afwijkende overloads. De interne hulpfuncties zijn alleen via hun ingang bereikbaar.
    aantal := 0;
    FOR f IN SELECT p.oid::regprocedure FROM pg_catalog.pg_proc p
        WHERE (p.pronamespace='public'::regnamespace AND p.proname IN (
           'mail_afmelden',
           'mail_blokkeren',
           'mail_mag_verzenden',
           'mail_aanmelden',
           'mail_bevestigingsbrief',
           'mail_bevestig_via_link',
           'mail_pak',
           'mail_check_brief',
           'mail_boek_brief',
           'mail_selectie',
           'mail_inplannen',
           'mail_inhoud',
           'mail_planning',
           'mail_intrekken'))
           OR (p.pronamespace='mail_intern'::regnamespace AND p.proname IN (
           'afmelden',
           'blokkeren',
           'mag_verzenden',
           'aanmelden_met_verzoek',
           'volgende_brief',
           'bevestig_via_link',
           'pak',
           'check_brief',
           'boek_brief',
           'selectie',
           'inplannen',
           'lees_inhoud',
           'planning',
           'eigen_intrekken'))
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role',f);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',f);
        aantal := aantal+1;
    END LOOP;
    IF aantal<>28 THEN RAISE EXCEPTION 'Controleer de ingangen van het mailregister.'; END IF;
    INSERT INTO mail_intern.weekendmail_20270101121000 VALUES (true);
    NOTIFY pgrst, 'reload schema';
END
$installatie$;
