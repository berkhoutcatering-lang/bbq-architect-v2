-- Alleen voor proef.mjs in een lege database. Buiten het migratiepad houden.
BEGIN;
DO $$
BEGIN
    IF current_setting('hopbites.mailproef', true) IS DISTINCT FROM 'lege-testdatabase' THEN
        RAISE EXCEPTION 'Gebruik de lokale mailproef';
    END IF;
END $$;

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

CREATE FUNCTION mail_intern.inschrijving_id(p_org uuid, p_email text, p_doel text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT i.id FROM mail_intern.inschrijving i
      JOIN mail_intern.adres a ON a.org = i.org AND a.id = i.adres
     WHERE a.org = p_org AND a.email = lower(btrim(p_email)) AND i.doel = p_doel
       AND i.afgemeld_op IS NULL AND a.klacht_op IS NULL AND a.harde_bounce_op IS NULL
       AND mail_intern.eerste_afmelding(i.org,i.adres,i.doel) IS NULL
$$;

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

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mail_intern FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA mail_intern TO service_role;
REVOKE EXECUTE ON FUNCTION mail_intern.eerste_afmelding(uuid,uuid,text) FROM service_role;

CREATE FUNCTION public.mail_aanmelden(p_org uuid,p_email text,p_specials boolean,p_herkomst text,p_versie integer,p_tekst text)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
    SELECT mail_intern.aanmelden($1,$2,$3,$4,$5,$6)
$$;
CREATE FUNCTION public.mail_inschrijving(p_org uuid,p_email text,p_doel text)
RETURNS uuid LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
    SELECT mail_intern.inschrijving_id($1,$2,$3)
$$;
CREATE FUNCTION public.mail_bevestigen(p_org uuid,p_inschrijving uuid,p_doel text,p_bewijs uuid)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
    SELECT mail_intern.bevestigen($1,$2,$3,$4)
$$;
CREATE FUNCTION public.mail_bind_token(p_org uuid,p_inschrijving uuid,p_doel text,p_token_hash text)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
    SELECT mail_intern.bind_token($1,$2,$3,$4)
$$;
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

REVOKE ALL ON FUNCTION
    public.mail_aanmelden(uuid,text,boolean,text,integer,text),
    public.mail_inschrijving(uuid,text,text),
    public.mail_bevestigen(uuid,uuid,text,uuid),
    public.mail_bind_token(uuid,uuid,text,text),
    public.mail_afmelden(uuid,text,text),
    public.mail_blokkeren(uuid,text,text),
    public.mail_mag_verzenden(uuid,uuid,text,text,text,integer)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION
    public.mail_aanmelden(uuid,text,boolean,text,integer,text),
    public.mail_inschrijving(uuid,text,text),
    public.mail_bevestigen(uuid,uuid,text,uuid),
    public.mail_bind_token(uuid,uuid,text,text),
    public.mail_afmelden(uuid,text,text),
    public.mail_blokkeren(uuid,text,text),
    public.mail_mag_verzenden(uuid,uuid,text,text,text,integer)
TO service_role;

-- De tester onderbreekt vóór de terugweg en controleert daarna dat niets achterblijft.
ROLLBACK;
