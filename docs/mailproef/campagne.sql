-- Uitsluitend in de tijdelijke proeftransactie van campagne.mjs. Geen migratie.
DO $$
BEGIN
    IF current_setting('hopbites.mailproef', true) IS DISTINCT FROM 'lege-testdatabase' THEN
        RAISE EXCEPTION 'Gebruik de lokale campagneproef';
    END IF;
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

CREATE FUNCTION public.mail_plan(p_org uuid,p_door uuid,p_campagne uuid,p_op timestamptz,p_sluit timestamptz,p_regels jsonb)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT mail_intern.plan($1,$2,$3,$4,$5,$6) $$;
CREATE FUNCTION public.mail_pak(p_org uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT mail_intern.pak($1) $$;
CREATE FUNCTION public.mail_check_brief(p_org uuid,p_id uuid,p_kenmerk text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT mail_intern.check_brief($1,$2,$3) $$;
CREATE FUNCTION public.mail_boek_brief(p_org uuid,p_id uuid,p_status text)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT mail_intern.boek_brief($1,$2,$3) $$;
CREATE FUNCTION public.mail_intrekken(p_org uuid,p_door uuid,p_campagne uuid)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT mail_intern.intrekken($1,$2,$3) $$;

REVOKE EXECUTE ON FUNCTION mail_intern.vrijgave(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION
    mail_intern.plan(uuid,uuid,uuid,timestamptz,timestamptz,jsonb),mail_intern.pak(uuid),
    mail_intern.check_brief(uuid,uuid,text),mail_intern.boek_brief(uuid,uuid,text),mail_intern.intrekken(uuid,uuid,uuid),
    public.mail_plan(uuid,uuid,uuid,timestamptz,timestamptz,jsonb),public.mail_pak(uuid),
    public.mail_check_brief(uuid,uuid,text),public.mail_boek_brief(uuid,uuid,text),public.mail_intrekken(uuid,uuid,uuid)
FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION
    mail_intern.plan(uuid,uuid,uuid,timestamptz,timestamptz,jsonb),mail_intern.pak(uuid),
    mail_intern.check_brief(uuid,uuid,text),mail_intern.boek_brief(uuid,uuid,text),mail_intern.intrekken(uuid,uuid,uuid),
    public.mail_plan(uuid,uuid,uuid,timestamptz,timestamptz,jsonb),public.mail_pak(uuid),
    public.mail_check_brief(uuid,uuid,text),public.mail_boek_brief(uuid,uuid,text),public.mail_intrekken(uuid,uuid,uuid)
TO service_role;
