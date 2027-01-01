-- Alleen in de lege, tijdelijke proeftransactie na voorstel.sql, dubbel.sql en campagne.sql.
DO $$
BEGIN
    IF current_setting('hopbites.mailproef', true) IS DISTINCT FROM 'lege-testdatabase' THEN
        RAISE EXCEPTION 'Gebruik de lokale inhoudsproef';
    END IF;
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

CREATE FUNCTION public.mail_selectie(p_org uuid,p_door uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT mail_intern.selectie($1,$2) $$;
CREATE FUNCTION public.mail_inplannen(p_org uuid,p_door uuid,p_campagne uuid,p_op timestamptz,
    p_sluit timestamptz,p_regels jsonb,p_inhoud jsonb)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT mail_intern.inplannen($1,$2,$3,$4,$5,$6,$7) $$;
CREATE FUNCTION public.mail_inhoud(p_org uuid,p_campagne uuid,p_inschrijving uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT mail_intern.lees_inhoud($1,$2,$3) $$;
CREATE FUNCTION public.mail_planning(p_org uuid,p_door uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT mail_intern.planning($1,$2) $$;
CREATE FUNCTION mail_intern.eigen_intrekken(p_org uuid,p_door uuid,p_campagne uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    SELECT CASE WHEN mail_intern.beheer($1,$2) THEN mail_intern.intrekken($1,$2,$3) ELSE false END
$$;
CREATE OR REPLACE FUNCTION public.mail_intrekken(p_org uuid,p_door uuid,p_campagne uuid)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
    SELECT mail_intern.eigen_intrekken($1,$2,$3)
$$;

-- Het voorontwerp kon ook losse, vooraf gekoppelde regels vastleggen. De service
-- kan nu uitsluitend de volledige selectie met inhoud in één transactie boeken.
REVOKE ALL ON FUNCTION mail_intern.intrekken(uuid,uuid,uuid),mail_intern.plan(uuid,uuid,uuid,timestamptz,timestamptz,jsonb),
    public.mail_plan(uuid,uuid,uuid,timestamptz,timestamptz,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION mail_intern.beheer(uuid,uuid),mail_intern.eigen_intrekken(uuid,uuid,uuid),mail_intern.selectie(uuid,uuid),
    mail_intern.inplannen(uuid,uuid,uuid,timestamptz,timestamptz,jsonb,jsonb),
    mail_intern.lees_inhoud(uuid,uuid,uuid),mail_intern.planning(uuid,uuid),
    public.mail_selectie(uuid,uuid),public.mail_inplannen(uuid,uuid,uuid,timestamptz,timestamptz,jsonb,jsonb),
    public.mail_inhoud(uuid,uuid,uuid),public.mail_planning(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION mail_intern.beheer(uuid,uuid),mail_intern.eigen_intrekken(uuid,uuid,uuid),mail_intern.selectie(uuid,uuid),
    mail_intern.inplannen(uuid,uuid,uuid,timestamptz,timestamptz,jsonb,jsonb),
    mail_intern.lees_inhoud(uuid,uuid,uuid),mail_intern.planning(uuid,uuid),
    public.mail_selectie(uuid,uuid),public.mail_inplannen(uuid,uuid,uuid,timestamptz,timestamptz,jsonb,jsonb),
    public.mail_inhoud(uuid,uuid,uuid),public.mail_planning(uuid,uuid) TO service_role;
ROLLBACK;
