-- Alleen voor dubbel.mjs, in dezelfde proeftransactie als voorstel.sql.
DO $$
BEGIN
    IF current_setting('hopbites.mailproef', true) IS DISTINCT FROM 'lege-testdatabase' THEN
        RAISE EXCEPTION 'Gebruik de lokale bevestigingsproef';
    END IF;
END $$;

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

CREATE OR REPLACE FUNCTION public.mail_aanmelden(p_org uuid,p_email text,p_specials boolean,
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

-- Sluit de oude rechtstreekse bewijsroute. Een losse UUID volstaat niet meer.
REVOKE ALL ON FUNCTION
    public.mail_bevestigen(uuid,uuid,text,uuid),
    mail_intern.bevestigen(uuid,uuid,text,uuid),
    mail_intern.aanmelden(uuid,text,boolean,text,integer,text),
    mail_intern.aanmelden_met_verzoek(uuid,text,boolean,text,integer,text),
    mail_intern.volgende_brief(uuid,text),
    mail_intern.bevestig_via_link(uuid,text,text),
    public.mail_bevestigingsbrief(uuid,text),
    public.mail_bevestig_via_link(uuid,text,text)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION
    mail_intern.aanmelden_met_verzoek(uuid,text,boolean,text,integer,text),
    mail_intern.volgende_brief(uuid,text),
    mail_intern.bevestig_via_link(uuid,text,text),
    public.mail_bevestigingsbrief(uuid,text),
    public.mail_bevestig_via_link(uuid,text,text)
TO service_role;
ROLLBACK;
