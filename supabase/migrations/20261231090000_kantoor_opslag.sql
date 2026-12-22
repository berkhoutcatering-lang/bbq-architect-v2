-- ============================================================================
-- Agentenkantoor: opslag voor post, taken en besluiten (masterplan H5, POST-01
-- t/m 06, SYNC-02 t/m 08, BESLUIT-01 t/m 07). Dossiers bestaan al.
--
-- Alleen draaien na akkoord van Mathijs, in één transactie met lock_timeout 3s. Terugweg:
-- supabase/terugweg/20261231090000_kantoor_opslag_terug.sql
--
--  1. kantoor_post       elk binnengekomen bestand, één keer, ook als er nog geen
--                        dossier is. Verandert nooit. Hangt via
--                        kantoor_dossier_bronnen (bron_type 'post') aan een dossier.
--  2. kantoor_opdrachten + voorgangers, en de lopende uitvoering. Een taak
--                        verandert alleen nog via de functies hieronder.
--  3. kantoor_logboek    elke stap van een taak: wie, wat, wanneer. Alleen
--                        aanvullen. Er is geen plek voor de inhoud van een document.
--  4. kantoor_keuzes     de ene lijst op de telefoon (besluit Mathijs, 21-12-2026)
--                        krijgt er een tweede soort regel bij: een besluit bij een
--                        taak. De ochtendlijst houdt precies dezelfde eisen.
--
-- Een besluit heeft geen eigen status: die staat bij zijn taak.
--    akkoord_nodig = open, goedgekeurd = akkoord, uitvoering_onzeker = onzeker,
--    uitgevoerd, bevestigd = dicht, afgewezen, teruggestuurd, verouderd.
--
-- Bestaande gegevens veranderen niet. Wel: datum, positie en ketting van
-- kantoor_keuzes mogen leeg zijn, maar alleen bij een besluit.
--
--  Foutcodes:  WV040 dit stuk is niet te openen
--              WV041 deze stap mag niet (volgorde of rol)
--              WV042 een voorganger is nog niet klaar
--              WV043 reden, bewijs of naam ontbreekt
--              WV044 de taak is intussen veranderd
--              WV045 het maximum van drie pogingen is bereikt
--              WV046 er is geen geldig akkoord om uit te voeren
--              WV047 dit voorstel kan nu niet wijzigen
--              WV048 de uitvoering kan nog lopen: wacht met teruglezen
-- ============================================================================

-- ── 1. Post ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.kantoor_post (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    bericht_id      TEXT        NOT NULL CHECK (btrim(bericht_id) <> ''),
    kanaal          TEXT        NOT NULL CHECK (kanaal IN ('mail', 'upload', 'scan')),
    afzender        TEXT        NOT NULL,
    aankomst        TIMESTAMPTZ NOT NULL,
    naam            TEXT        NOT NULL,
    soort           TEXT        NOT NULL CHECK (soort IN ('pdf', 'ubl', 'foto', 'pakbon', 'overig')),
    hash            TEXT        NOT NULL CHECK (btrim(hash) <> ''),
    status          TEXT        NOT NULL CHECK (status IN ('ok', 'onleesbaar')),
    -- Waar het originele bestand staat. Nooit de inhoud zelf.
    vindplaats      TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, bericht_id, hash)
);
COMMENT ON TABLE public.kantoor_post IS 'Agentenkantoor: elk binnengekomen bestand, één keer. Verandert nooit (src/lib/kantoor/dossier/opslag.ts).';
DROP TRIGGER IF EXISTS kantoor_post_vast ON public.kantoor_post;
CREATE TRIGGER kantoor_post_vast BEFORE UPDATE ON public.kantoor_post
    FOR EACH ROW EXECUTE FUNCTION public.kantoor_bron_onveranderd();

-- ── 2. Taken ────────────────────────────────────────────────────────────────
ALTER TABLE public.kantoor_opdrachten
    ADD COLUMN IF NOT EXISTS voorgangers   TEXT[] NOT NULL DEFAULT '{}',
    -- Wie de lopende uitvoering startte; alleen die mag klaar melden.
    ADD COLUMN IF NOT EXISTS uitvoering    UUID,
    ADD COLUMN IF NOT EXISTS uitvoering_at TIMESTAMPTZ;

-- ── 3. Logboek ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.kantoor_logboek (
    id              BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    organization_id UUID        NOT NULL,
    -- Met RESTRICT: een taak (en zijn dossier) waar iets mee gebeurd is, kan niet weg.
    opdracht_id     UUID        NOT NULL REFERENCES public.kantoor_opdrachten(id) ON DELETE RESTRICT,
    dossier_id      UUID        NOT NULL,
    taak_id         TEXT        NOT NULL,
    versie          INTEGER     NOT NULL,
    van             TEXT        NOT NULL,
    naar            TEXT        NOT NULL,
    wie             TEXT        NOT NULL,
    door            UUID,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS kantoor_logboek_opdracht ON public.kantoor_logboek (opdracht_id, id);
COMMENT ON TABLE public.kantoor_logboek IS 'Agentenkantoor: elke stap van een taak. Alleen aanvullen; nooit de inhoud van een document (SYNC-08).';
DROP TRIGGER IF EXISTS kantoor_logboek_vast ON public.kantoor_logboek;
CREATE TRIGGER kantoor_logboek_vast BEFORE UPDATE OR DELETE ON public.kantoor_logboek
    FOR EACH ROW EXECUTE FUNCTION public.kantoor_bron_onveranderd();

-- ── 4. De ene besluitenlijst ────────────────────────────────────────────────
ALTER TABLE public.kantoor_keuzes
    -- Met RESTRICT: een dossier met besluiten kan niet weg. Historie blijft.
    ADD COLUMN IF NOT EXISTS opdracht_id  UUID REFERENCES public.kantoor_opdrachten(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS versie       INTEGER CHECK (versie >= 1),
    ADD COLUMN IF NOT EXISTS actie        TEXT,
    ADD COLUMN IF NOT EXISTS bestemming   TEXT,
    -- Precies wat er na akkoord wordt uitgevoerd.
    ADD COLUMN IF NOT EXISTS voorstel     JSONB,
    ADD COLUMN IF NOT EXISTS waarschuwing TEXT,
    ADD COLUMN IF NOT EXISTS urgentie     TEXT CHECK (urgentie IN ('voedselveiligheid', 'kassa_plat', 'geld', 'klant_wacht', 'vandaag', 'later')),
    ADD COLUMN IF NOT EXISTS uiterlijk    TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS reden        TEXT,
    ADD COLUMN IF NOT EXISTS gekozen_door UUID,
    -- De echt-periode waarin het akkoord gegeven is; leeg = in schaduw. Buiten die periode telt het niet.
    ADD COLUMN IF NOT EXISTS echt_periode TIMESTAMPTZ,
    ALTER COLUMN datum DROP NOT NULL, ALTER COLUMN positie DROP NOT NULL, ALTER COLUMN keten_id DROP NOT NULL;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'kantoor_keuze_soort') THEN
        ALTER TABLE public.kantoor_keuzes ADD CONSTRAINT kantoor_keuze_soort CHECK (CASE WHEN opdracht_id IS NULL
            THEN datum IS NOT NULL AND positie IS NOT NULL AND keten_id IS NOT NULL
            ELSE datum IS NULL AND positie IS NULL AND keten_id IS NULL AND versie IS NOT NULL AND urgentie IS NOT NULL
                 AND COALESCE(btrim(vraag) <> '' AND btrim(actie) <> '' AND btrim(bestemming) <> '' AND jsonb_typeof(voorstel) = 'object', false) END);
    END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS kantoor_keuzes_besluit ON public.kantoor_keuzes (opdracht_id, versie) WHERE opdracht_id IS NOT NULL;

-- ── Slot: taken en besluiten veranderen alleen via de functies ──────────────
-- De functies draaien als eigenaar van de tabel; ieder ander, ook de server,
-- wordt geweigerd. Gewone bordregels en de ochtendlijst merken er niets van.
CREATE OR REPLACE FUNCTION public.kantoor_alleen_functie() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF current_user <> (SELECT pg_catalog.pg_get_userbyid(relowner) FROM pg_catalog.pg_class WHERE oid = TG_RELID)
       AND ((TG_OP <> 'INSERT' AND to_jsonb(OLD) ->> TG_ARGV[0] IS NOT NULL) OR (TG_OP <> 'DELETE' AND to_jsonb(NEW) ->> TG_ARGV[0] IS NOT NULL)) THEN
        RAISE EXCEPTION 'taken en besluiten veranderen alleen via hun functie' USING ERRCODE = '42501';
    END IF;
    RETURN COALESCE(NEW, OLD);
END $$;
DROP TRIGGER IF EXISTS kantoor_alleen_functie ON public.kantoor_opdrachten;
CREATE TRIGGER kantoor_alleen_functie BEFORE INSERT OR UPDATE OR DELETE ON public.kantoor_opdrachten
    FOR EACH ROW EXECUTE FUNCTION public.kantoor_alleen_functie('taak_id');
DROP TRIGGER IF EXISTS kantoor_alleen_functie ON public.kantoor_keuzes;
CREATE TRIGGER kantoor_alleen_functie BEFORE INSERT OR UPDATE OR DELETE ON public.kantoor_keuzes
    FOR EACH ROW EXECUTE FUNCTION public.kantoor_alleen_functie('opdracht_id');

-- ── Intern ──────────────────────────────────────────────────────────────────
-- De overgangen uit H5. Gelijk aan OVERGANGEN in src/lib/kantoor/dossier/register.ts;
-- opslag.test.ts vergelijkt ze.
CREATE OR REPLACE FUNCTION public.kantoor_overgang_mag(p_van TEXT, p_naar TEXT, p_wie TEXT) RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
    SELECT EXISTS (SELECT 1 FROM (VALUES
        ('nieuw', 'wacht_op_bron', 'manager'),
        ('nieuw', 'gereed', 'manager'),
        ('wacht_op_bron', 'gereed', 'manager'),
        ('gereed', 'overgeslagen', 'manager'),
        ('gereed', 'bezig', 'rol'),
        ('bezig', 'mens_nodig', 'rol'),
        ('mens_nodig', 'controle_nodig', 'mens'),
        ('bezig', 'controle_nodig', 'rol'),
        ('controle_nodig', 'bevestigd', 'reviewer'),
        ('controle_nodig', 'akkoord_nodig', 'reviewer'),
        ('controle_nodig', 'teruggestuurd', 'reviewer'),
        ('teruggestuurd', 'bezig', 'manager'),
        ('teruggestuurd', 'mens_nodig', 'manager'),
        ('akkoord_nodig', 'goedgekeurd', 'mathijs'),
        ('akkoord_nodig', 'goedgekeurd', 'regel'),
        ('akkoord_nodig', 'afgewezen', 'mathijs'),
        ('akkoord_nodig', 'teruggestuurd', 'mathijs'),
        ('goedgekeurd', 'uitgevoerd', 'uitvoerder'),
        ('goedgekeurd', 'uitvoering_onzeker', 'uitvoerder'),
        ('uitvoering_onzeker', 'uitgevoerd', 'uitvoerder'),
        ('uitvoering_onzeker', 'uitgevoerd', 'herstelbewaker'),
        ('uitvoering_onzeker', 'goedgekeurd', 'herstelbewaker'),
        ('uitgevoerd', 'bevestigd', 'reviewer'),
        ('uitgevoerd', 'bevestigd', 'standlezer'),
        ('wacht_op_bron', 'verouderd', 'registerbeheerder'),
        ('gereed', 'verouderd', 'registerbeheerder'),
        ('bezig', 'verouderd', 'registerbeheerder'),
        ('mens_nodig', 'verouderd', 'registerbeheerder'),
        ('controle_nodig', 'verouderd', 'registerbeheerder'),
        ('akkoord_nodig', 'verouderd', 'registerbeheerder'),
        ('goedgekeurd', 'verouderd', 'registerbeheerder'),
        ('teruggestuurd', 'verouderd', 'registerbeheerder')
    ) AS o(van, naar, wie) WHERE o.van = p_van AND o.naar = p_naar AND o.wie = p_wie)
$$;

-- Zijn alle voorgangers klaar? Een ontbrekende voorganger is niet klaar; een vervallen versie telt niet.
CREATE OR REPLACE FUNCTION public.kantoor_taak_mag_starten(t public.kantoor_opdrachten) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT NOT EXISTS (SELECT 1 FROM unnest(t.voorgangers) v WHERE NOT COALESCE((
        SELECT bool_and(o.taakstatus IN ('bevestigd', 'overgeslagen')) FROM public.kantoor_opdrachten o
         WHERE o.organization_id = t.organization_id AND o.dossier_id = t.dossier_id AND o.taak_id = v AND o.taakstatus <> 'verouderd'), false))
$$;

-- Pakt een taak op slot. Altijd eerst het dossier en dan de taak, in dezelfde volgorde als
-- kantoor_post_plaats; anders lopen twee aanroepen elkaar vast. Het slot op het dossier laat
-- ook de schakelaar naar schaduw wachten, of is er al na.
CREATE OR REPLACE FUNCTION public.kantoor_taak_pak(p_org UUID, p_opdracht UUID) RETURNS public.kantoor_opdrachten
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t public.kantoor_opdrachten%ROWTYPE;
BEGIN
    PERFORM 1 FROM public.kantoor_dossiers WHERE id = (SELECT dossier_id FROM public.kantoor_opdrachten WHERE id = p_opdracht) FOR SHARE;
    SELECT * INTO t FROM public.kantoor_opdrachten WHERE id = p_opdracht AND organization_id = p_org AND taak_id IS NOT NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'taak niet gevonden' USING ERRCODE = 'P0002'; END IF;
    RETURN t;
END $$;

-- De enige plek die de status van een taak verandert: overgang nakijken, eisen
-- nakijken, wegschrijven, logboek. De aanroeper heeft de taak al op slot.
CREATE OR REPLACE FUNCTION public.kantoor_taak_stap(
    t public.kantoor_opdrachten, p_naar TEXT, p_wie TEXT, p_uitkomst JSONB, p_bewijs JSONB, p_fout TEXT, p_door UUID
) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_bewijs JSONB := CASE WHEN p_bewijs IN ('null'::jsonb, '{}'::jsonb, '[]'::jsonb, '""'::jsonb) THEN NULL ELSE p_bewijs END;
    v_fout   TEXT := NULLIF(btrim(p_fout), '');
BEGIN
    IF NOT public.kantoor_overgang_mag(t.taakstatus, p_naar, p_wie) THEN
        RAISE EXCEPTION 'overgang % naar % door % mag niet', t.taakstatus, p_naar, p_wie USING ERRCODE = 'WV041';
    END IF;
    IF p_naar IN ('teruggestuurd', 'overgeslagen', 'afgewezen') AND v_fout IS NULL THEN
        RAISE EXCEPTION 'geef een reden' USING ERRCODE = 'WV043';
    END IF;
    IF v_bewijs IS NULL AND (p_naar = 'uitgevoerd' OR t.taakstatus = 'uitvoering_onzeker' OR (t.taakstatus = 'uitgevoerd' AND p_naar = 'bevestigd')) THEN
        RAISE EXCEPTION 'geef het bewijs' USING ERRCODE = 'WV043';
    END IF;
    IF p_wie = 'mens' AND p_door IS NULL THEN
        RAISE EXCEPTION 'zeg wie dit deed' USING ERRCODE = 'WV043';
    END IF;
    IF t.taakstatus = 'gereed' AND p_naar = 'bezig' AND NOT public.kantoor_taak_mag_starten(t) THEN
        RAISE EXCEPTION 'een voorganger is nog niet klaar' USING ERRCODE = 'WV042';
    END IF;
    IF t.taakstatus = 'teruggestuurd' AND p_naar = 'bezig' AND t.poging >= 3 THEN
        RAISE EXCEPTION 'drie pogingen gedaan: een mens is aan zet' USING ERRCODE = 'WV045';
    END IF;

    UPDATE public.kantoor_opdrachten SET
        taakstatus = p_naar,
        -- De vijf lampjes van het bord (H5).
        status = CASE p_naar WHEN 'wacht_op_bron' THEN 'wacht' WHEN 'gereed' THEN 'wacht' WHEN 'mens_nodig' THEN 'wacht_op_jou'
            WHEN 'akkoord_nodig' THEN 'wacht_op_jou' WHEN 'uitvoering_onzeker' THEN 'vast' WHEN 'bevestigd' THEN 'klaar'
            WHEN 'afgewezen' THEN 'klaar' WHEN 'overgeslagen' THEN 'klaar' WHEN 'verouderd' THEN 'klaar' ELSE 'bezig' END,
        poging = CASE WHEN t.taakstatus = 'teruggestuurd' AND p_naar = 'bezig' THEN t.poging + 1 ELSE t.poging END,
        uitkomst = COALESCE(p_uitkomst, t.uitkomst),
        bewijs = CASE WHEN v_bewijs IS NULL THEN t.bewijs ELSE COALESCE(t.bewijs, '{}') || jsonb_build_object(p_naar, v_bewijs) END,
        fout = COALESCE(v_fout, t.fout),
        uitvoering = CASE WHEN p_naar = 'uitvoering_onzeker' THEN gen_random_uuid() END,
        uitvoering_at = CASE WHEN p_naar = 'uitvoering_onzeker' THEN now() END,
        gestart_at = CASE WHEN p_naar = 'bezig' THEN now() ELSE t.gestart_at END,
        klaar_at = CASE WHEN p_naar IN ('bevestigd', 'afgewezen', 'overgeslagen', 'verouderd') THEN now() END,
        updated_at = now()
     WHERE id = t.id;
    INSERT INTO public.kantoor_logboek (organization_id, opdracht_id, dossier_id, taak_id, versie, van, naar, wie, door)
    VALUES (t.organization_id, t.id, t.dossier_id, t.taak_id, t.versie, t.taakstatus, p_naar, p_wie, p_door);
    RETURN p_naar;
END $$;

-- Zet een voorstel op de lijst. De versie telt door over alle voorstellen van deze taak.
CREATE OR REPLACE FUNCTION public.kantoor_besluit_rij(
    t public.kantoor_opdrachten, p_actie TEXT, p_bestemming TEXT, p_vraag TEXT, p_voorstel JSONB, p_waarschuwing TEXT, p_urgentie TEXT, p_uiterlijk TIMESTAMPTZ
) RETURNS UUID
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    INSERT INTO public.kantoor_keuzes (organization_id, opdracht_id, versie, actie, bestemming, vraag, voorstel, waarschuwing, urgentie, uiterlijk, opties)
    VALUES (t.organization_id, t.id,
        1 + COALESCE((SELECT max(k.versie) FROM public.kantoor_keuzes k JOIN public.kantoor_opdrachten o ON o.id = k.opdracht_id
                       WHERE o.organization_id = t.organization_id AND o.dossier_id = t.dossier_id AND o.object = t.object AND o.taak_id = t.taak_id), 0),
        p_actie, p_bestemming, p_vraag, p_voorstel, NULLIF(btrim(p_waarschuwing), ''), p_urgentie, p_uiterlijk,
        '[{"letter":"A","tekst":"Akkoord"},{"letter":"B","tekst":"Terugsturen"},{"letter":"C","tekst":"Afwijzen"}]')
    RETURNING id
$$;

-- ── Voor de server ──────────────────────────────────────────────────────────
-- POST-01: één regel per bestand. Hetzelfde bericht opnieuw: dezelfde regel terug.
CREATE OR REPLACE FUNCTION public.kantoor_post_ontvang(
    p_org UUID, p_bericht_id TEXT, p_kanaal TEXT, p_afzender TEXT, p_aankomst TIMESTAMPTZ, p_naam TEXT, p_soort TEXT, p_hash TEXT, p_leesbaar BOOLEAN, p_vindplaats TEXT
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_id     UUID;
    v_status TEXT;
BEGIN
    INSERT INTO public.kantoor_post (organization_id, bericht_id, kanaal, afzender, aankomst, naam, soort, hash, status, vindplaats)
    VALUES (p_org, p_bericht_id, p_kanaal, p_afzender, p_aankomst, p_naam, p_soort, p_hash, CASE WHEN p_leesbaar THEN 'ok' ELSE 'onleesbaar' END, p_vindplaats)
    ON CONFLICT (organization_id, bericht_id, hash) DO NOTHING RETURNING id, status INTO v_id, v_status;
    IF v_id IS NOT NULL THEN RETURN jsonb_build_object('id', v_id, 'nieuw', true, 'leesbaar', v_status = 'ok'); END IF;
    SELECT id, status INTO v_id, v_status FROM public.kantoor_post WHERE organization_id = p_org AND bericht_id = p_bericht_id AND hash = p_hash;
    RETURN jsonb_build_object('id', v_id, 'nieuw', false, 'leesbaar', v_status = 'ok');
END $$;

-- POST-06 en SYNC-02: de taken van een open dossier. Bestaat een taak al, dan blijft die staan.
--   p_taken: [{"taak_id", "team", "voorgangers"?, "object"?, "gereed"?}]
-- Altijd versie 1: een volgende versie komt alleen van kantoor_besluit_wijzig, die de vorige laat vervallen.
-- Aanroepen zodra een dossier open gaat: na plaatsen, leverancier bevestigen, losmaken of koppelen.
CREATE OR REPLACE FUNCTION public.kantoor_taken_maak(p_org UUID, p_dossier UUID, p_taken JSONB) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_d public.kantoor_dossiers%ROWTYPE;
    v_n INTEGER;
BEGIN
    SELECT * INTO v_d FROM public.kantoor_dossiers WHERE id = p_dossier AND organization_id = p_org FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'dossier niet gevonden' USING ERRCODE = 'P0002'; END IF;
    IF v_d.status <> 'open' THEN RAISE EXCEPTION 'dossier is %: nog geen taken', v_d.status USING ERRCODE = 'WV020'; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_taken) e WHERE e ->> 'taak_id' IS NULL OR e ->> 'team' IS NULL) THEN
        RAISE EXCEPTION 'een taak heeft een nummer en een team nodig' USING ERRCODE = '22023';
    END IF;
    WITH nieuw AS (
        INSERT INTO public.kantoor_opdrachten (organization_id, dossier_id, kamer, wie, taak_id, object, versie, taakstatus, voorgangers, status, modus)
        SELECT p_org, p_dossier, e ->> 'team', e ->> 'taak_id', e ->> 'taak_id', COALESCE(e ->> 'object', 'factuur'),
               1, CASE WHEN (e ->> 'gereed')::BOOLEAN IS FALSE THEN 'wacht_op_bron' ELSE 'gereed' END,
               ARRAY(SELECT jsonb_array_elements_text(COALESCE(e -> 'voorgangers', '[]'))), 'wacht', v_d.modus
          FROM jsonb_array_elements(p_taken) e
        ON CONFLICT (organization_id, dossier_id, object, taak_id, versie) WHERE taak_id IS NOT NULL DO NOTHING
        RETURNING id, taak_id, versie, taakstatus
    ), log AS (
        INSERT INTO public.kantoor_logboek (organization_id, opdracht_id, dossier_id, taak_id, versie, van, naar, wie)
        SELECT p_org, id, p_dossier, taak_id, versie, 'nieuw', taakstatus, 'manager' FROM nieuw RETURNING 1
    ) SELECT count(*) INTO v_n FROM log;
    RETURN v_n;
END $$;

-- SYNC-03: taken die nu kunnen beginnen, oudste eerst, hooguit 200 per keer.
-- p_taken: de taaknummers die de aanroeper zelf kan doen. Zo verdringt werk dat blijft liggen de rest niet.
CREATE OR REPLACE FUNCTION public.kantoor_taken_startbaar(p_org UUID, p_taken TEXT[])
RETURNS TABLE (id UUID, dossier_id UUID, taak_id TEXT, object TEXT, versie INTEGER, kamer TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT o.id, o.dossier_id, o.taak_id, o.object, o.versie, o.kamer
      FROM public.kantoor_opdrachten o JOIN public.kantoor_dossiers d ON d.id = o.dossier_id
     WHERE o.organization_id = p_org AND o.taak_id = ANY (p_taken) AND o.taakstatus = 'gereed' AND d.status = 'open' AND public.kantoor_taak_mag_starten(o)
     ORDER BY o.created_at, o.taak_id LIMIT 200
$$;

-- POST-05 en 06 samen: een stuk post in het juiste dossier, met de eerste taken.
CREATE OR REPLACE FUNCTION public.kantoor_post_plaats(
    p_org UUID, p_post UUID, p_leverancier_id INTEGER, p_factuurnummer TEXT, p_leverancier_gelezen TEXT, p_dossiersoort TEXT, p_taken JSONB
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_p      public.kantoor_post%ROWTYPE;
    v_r      JSONB;
    v_status TEXT;
BEGIN
    SELECT * INTO v_p FROM public.kantoor_post WHERE id = p_post AND organization_id = p_org;
    IF NOT FOUND THEN RAISE EXCEPTION 'dit stuk bestaat niet' USING ERRCODE = 'P0002'; END IF;
    IF v_p.status <> 'ok' THEN RAISE EXCEPTION '% is niet te openen', v_p.naam USING ERRCODE = 'WV040'; END IF;
    v_r := public.kantoor_dossier_plaats(p_org, 'post', v_p.id::text, v_p.soort, p_leverancier_id, p_factuurnummer, p_leverancier_gelezen, v_p.hash, p_dossiersoort);
    SELECT status INTO v_status FROM public.kantoor_dossiers WHERE id = (v_r ->> 'dossier_id')::uuid;
    RETURN v_r || jsonb_build_object('status', v_status, 'taken',
        CASE WHEN v_status = 'open' THEN public.kantoor_taken_maak(p_org, (v_r ->> 'dossier_id')::uuid, p_taken) ELSE 0 END);
END $$;

-- Eén stap van een taak. p_van is wat de aanroeper zag: is dat veranderd, dan gebeurt er niets.
-- Vragen, beslissen en uitvoeren van een besluit gaan niet hierlangs.
CREATE OR REPLACE FUNCTION public.kantoor_taak_zet(
    p_org UUID, p_opdracht UUID, p_van TEXT, p_naar TEXT, p_wie TEXT, p_uitkomst JSONB DEFAULT NULL, p_bewijs JSONB DEFAULT NULL, p_fout TEXT DEFAULT NULL, p_door UUID DEFAULT NULL
) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t public.kantoor_opdrachten%ROWTYPE;
BEGIN
    t := public.kantoor_taak_pak(p_org, p_opdracht);
    IF t.taakstatus IS DISTINCT FROM p_van THEN
        RAISE EXCEPTION 'de taak is intussen %', t.taakstatus USING ERRCODE = 'WV044';
    END IF;
    IF p_naar = 'akkoord_nodig' OR (p_van IN ('akkoord_nodig', 'goedgekeurd', 'uitvoering_onzeker') AND p_naar <> 'verouderd') THEN
        RAISE EXCEPTION 'dit gaat via het besluit' USING ERRCODE = 'WV041';
    END IF;
    RETURN public.kantoor_taak_stap(t, p_naar, p_wie, p_uitkomst, p_bewijs, p_fout, p_door);
END $$;

-- BESLUIT-01: de reviewer keurde de taak goed, en het gevolg vraagt akkoord van Mathijs.
CREATE OR REPLACE FUNCTION public.kantoor_besluit_vraag(
    p_org UUID, p_opdracht UUID, p_actie TEXT, p_bestemming TEXT, p_vraag TEXT, p_voorstel JSONB, p_waarschuwing TEXT, p_urgentie TEXT, p_uiterlijk TIMESTAMPTZ DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t public.kantoor_opdrachten%ROWTYPE;
BEGIN
    t := public.kantoor_taak_pak(p_org, p_opdracht);
    PERFORM public.kantoor_taak_stap(t, 'akkoord_nodig', 'reviewer', NULL, NULL, NULL, NULL);
    RETURN public.kantoor_besluit_rij(t, p_actie, p_bestemming, p_vraag, p_voorstel, p_waarschuwing, p_urgentie, p_uiterlijk);
END $$;

-- Het voorstel verandert (SYNC-04): de oude taak wordt verouderd, een nieuwe versie vraagt
-- opnieuw akkoord. Loopt de uitvoering of is die gebeurd, dan verandert er niets.
CREATE OR REPLACE FUNCTION public.kantoor_besluit_wijzig(p_org UUID, p_opdracht UUID, p_vraag TEXT, p_voorstel JSONB, p_waarschuwing TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    t   public.kantoor_opdrachten%ROWTYPE;
    n   public.kantoor_opdrachten%ROWTYPE;
    oud public.kantoor_keuzes%ROWTYPE;
BEGIN
    t := public.kantoor_taak_pak(p_org, p_opdracht);
    IF t.taakstatus NOT IN ('akkoord_nodig', 'goedgekeurd') THEN
        RAISE EXCEPTION 'dit voorstel is %', t.taakstatus USING ERRCODE = 'WV047';
    END IF;
    SELECT * INTO oud FROM public.kantoor_keuzes WHERE opdracht_id = t.id ORDER BY versie DESC LIMIT 1;
    PERFORM public.kantoor_taak_stap(t, 'verouderd', 'registerbeheerder', NULL, NULL, NULL, NULL);
    INSERT INTO public.kantoor_opdrachten (organization_id, dossier_id, kamer, wie, taak_id, object, versie, taakstatus, voorgangers, status, modus, uitkomst)
    VALUES (t.organization_id, t.dossier_id, t.kamer, t.wie, t.taak_id, t.object,
        1 + (SELECT max(versie) FROM public.kantoor_opdrachten WHERE organization_id = t.organization_id AND dossier_id = t.dossier_id AND object = t.object AND taak_id = t.taak_id),
        'akkoord_nodig', t.voorgangers, 'wacht_op_jou', t.modus, t.uitkomst)
    RETURNING * INTO n;
    INSERT INTO public.kantoor_logboek (organization_id, opdracht_id, dossier_id, taak_id, versie, van, naar, wie)
    VALUES (n.organization_id, n.id, n.dossier_id, n.taak_id, n.versie, 'nieuw', 'akkoord_nodig', 'registerbeheerder');
    RETURN jsonb_build_object('opdracht_id', n.id, 'besluit_id',
        public.kantoor_besluit_rij(n, oud.actie, oud.bestemming, p_vraag, p_voorstel, p_waarschuwing, oud.urgentie, oud.uiterlijk));
END $$;

-- Uitvoeren begint hier. De taak staat meteen op onzeker: valt de verbinding weg, dan
-- weet iedereen dat er eerst teruggelezen moet worden. besluit_id is de vaste sleutel
-- voor de bestemming en blijft gelijk bij een nieuwe start.
CREATE OR REPLACE FUNCTION public.kantoor_besluit_start(p_org UUID, p_opdracht UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    t public.kantoor_opdrachten%ROWTYPE;
    d public.kantoor_dossiers%ROWTYPE;
    k public.kantoor_keuzes%ROWTYPE;
BEGIN
    t := public.kantoor_taak_pak(p_org, p_opdracht);
    SELECT * INTO k FROM public.kantoor_keuzes WHERE opdracht_id = t.id ORDER BY versie DESC LIMIT 1;
    IF t.taakstatus <> 'goedgekeurd' OR k.gekozen IS DISTINCT FROM 'A' THEN
        RAISE EXCEPTION 'geen geldig akkoord (taak is %)', t.taakstatus USING ERRCODE = 'WV046';
    END IF;
    SELECT * INTO d FROM public.kantoor_dossiers WHERE id = t.dossier_id;
    IF d.status <> 'open' THEN RAISE EXCEPTION 'dossier is %', d.status USING ERRCODE = 'WV020'; END IF;
    IF d.modus IS DISTINCT FROM 'echt' THEN RAISE EXCEPTION 'dit dossier staat op schaduw: er wordt niets uitgevoerd' USING ERRCODE = 'WV026'; END IF;
    -- Alleen een akkoord uit deze echt-periode telt. In schaduw gegeven, of vóór uit en weer aan: opnieuw vragen.
    IF NOT EXISTS (SELECT 1 FROM public.kantoor_kettingsoorten WHERE soort = 'levering' AND modus = 'echt' AND echt_periode = k.echt_periode) THEN
        RAISE EXCEPTION 'dit akkoord is niet in deze echt-periode gegeven: vraag het opnieuw' USING ERRCODE = 'WV026';
    END IF;
    IF k.actie = 'boek' AND d.hoort_bij IS NOT NULL THEN
        RAISE EXCEPTION 'deze factuur hoort bij een levering en boekt niet zelf' USING ERRCODE = 'WV025';
    END IF;
    PERFORM public.kantoor_taak_stap(t, 'uitvoering_onzeker', 'uitvoerder', NULL, NULL, NULL, NULL);
    RETURN jsonb_build_object('besluit_id', k.id, 'versie', k.versie, 'actie', k.actie, 'bestemming', k.bestemming, 'voorstel', k.voorstel,
        'uitvoering', (SELECT uitvoering FROM public.kantoor_opdrachten WHERE id = t.id));
END $$;

-- Gelukt, met bewijs. Alleen wie startte kan dit melden.
CREATE OR REPLACE FUNCTION public.kantoor_besluit_klaar(p_org UUID, p_opdracht UUID, p_uitvoering UUID, p_bewijs JSONB) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t public.kantoor_opdrachten%ROWTYPE;
BEGIN
    t := public.kantoor_taak_pak(p_org, p_opdracht);
    IF t.taakstatus <> 'uitvoering_onzeker' OR t.uitvoering IS DISTINCT FROM p_uitvoering THEN
        RAISE EXCEPTION 'deze uitvoering loopt niet meer (taak is %)', t.taakstatus USING ERRCODE = 'WV046';
    END IF;
    RETURN public.kantoor_taak_stap(t, 'uitgevoerd', 'uitvoerder', NULL, p_bewijs, NULL, NULL);
END $$;

-- SYNC-06: eerst teruglezen. Gebeurd: uitgevoerd. Niet gebeurd: alleen terug naar goedgekeurd.
-- Er wordt hier nooit iets uitgevoerd; zo kan het voorstel eerst nog wijzigen.
CREATE OR REPLACE FUNCTION public.kantoor_besluit_teruggelezen(p_org UUID, p_opdracht UUID, p_gebeurd BOOLEAN, p_bewijs JSONB) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE t public.kantoor_opdrachten%ROWTYPE;
BEGIN
    t := public.kantoor_taak_pak(p_org, p_opdracht);
    IF t.taakstatus <> 'uitvoering_onzeker' THEN RAISE EXCEPTION 'de taak is %', t.taakstatus USING ERRCODE = 'WV044'; END IF;
    IF p_gebeurd IS NULL THEN RAISE EXCEPTION 'zeg wat er teruggelezen is' USING ERRCODE = 'WV043'; END IF;
    -- Een servertaak leeft hooguit 800 seconden. Daarvoor kan hij nog bezig zijn.
    IF NOT p_gebeurd AND t.uitvoering_at > now() - interval '15 minutes' THEN
        RAISE EXCEPTION 'de uitvoering kan nog lopen' USING ERRCODE = 'WV048';
    END IF;
    RETURN public.kantoor_taak_stap(t, CASE WHEN p_gebeurd THEN 'uitgevoerd' ELSE 'goedgekeurd' END, 'herstelbewaker', NULL, p_bewijs, NULL, NULL);
END $$;

-- ── Voor Mathijs ────────────────────────────────────────────────────────────
-- BESLUIT-05: de tik geldt voor precies deze versie. Alleen de eigenaar, met zijn eigen login.
CREATE OR REPLACE FUNCTION public.kantoor_besluit_kies(p_org UUID, p_besluit UUID, p_versie INTEGER, p_keuze TEXT, p_reden TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    k       public.kantoor_keuzes%ROWTYPE;
    t       public.kantoor_opdrachten%ROWTYPE;
    v_reden TEXT := NULLIF(btrim(p_reden), '');
BEGIN
    IF NOT public.kantoor_is_eigenaar(p_org) THEN RAISE EXCEPTION 'alleen de eigenaar beslist' USING ERRCODE = '42501'; END IF;
    IF p_keuze IS NULL OR p_keuze NOT IN ('goedkeuren', 'terugsturen', 'afwijzen') THEN RAISE EXCEPTION 'onbekende keuze' USING ERRCODE = '22023'; END IF;
    SELECT * INTO k FROM public.kantoor_keuzes WHERE id = p_besluit AND organization_id = p_org AND opdracht_id IS NOT NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'besluit niet gevonden' USING ERRCODE = 'P0002'; END IF;
    t := public.kantoor_taak_pak(p_org, k.opdracht_id);
    IF t.taakstatus = 'verouderd' OR k.versie IS DISTINCT FROM p_versie
       OR EXISTS (SELECT 1 FROM public.kantoor_keuzes WHERE opdracht_id = t.id AND versie > k.versie) THEN
        RETURN jsonb_build_object('ok', false, 'reden', 'veranderd');
    END IF;
    IF t.taakstatus <> 'akkoord_nodig' THEN RETURN jsonb_build_object('ok', false, 'reden', 'al_beslist'); END IF;
    IF p_keuze <> 'goedkeuren' AND v_reden IS NULL THEN RETURN jsonb_build_object('ok', false, 'reden', 'reden_nodig'); END IF;
    PERFORM public.kantoor_taak_stap(t, CASE p_keuze WHEN 'goedkeuren' THEN 'goedgekeurd' WHEN 'afwijzen' THEN 'afgewezen' ELSE 'teruggestuurd' END,
        'mathijs', NULL, NULL, CASE WHEN p_keuze <> 'goedkeuren' THEN v_reden END, auth.uid());
    UPDATE public.kantoor_keuzes SET gekozen = CASE p_keuze WHEN 'goedkeuren' THEN 'A' WHEN 'terugsturen' THEN 'B' ELSE 'C' END,
        gekozen_at = now(), gekozen_door = auth.uid(), reden = v_reden,
        echt_periode = (SELECT s.echt_periode FROM public.kantoor_kettingsoorten s, public.kantoor_dossiers d
                         WHERE s.soort = 'levering' AND s.modus = 'echt' AND d.id = t.dossier_id AND d.modus = 'echt')
     WHERE id = k.id;
    RETURN jsonb_build_object('ok', true);
END $$;

-- ── Rechten ─────────────────────────────────────────────────────────────────
ALTER TABLE public.kantoor_post ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kantoor_logboek ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.kantoor_post, public.kantoor_logboek FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.kantoor_post, public.kantoor_logboek TO service_role;
-- Aan deze tabellen hangt nu historie: niemand wist ze nog, ook de server niet.
REVOKE DELETE, TRUNCATE ON TABLE public.kantoor_dossiers, public.kantoor_dossier_bronnen FROM anon, authenticated, service_role;
REVOKE TRUNCATE ON TABLE public.kantoor_opdrachten, public.kantoor_keuzes FROM anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.kantoor_taak_mag_starten(public.kantoor_opdrachten) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.kantoor_taak_pak(UUID, UUID) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.kantoor_taken_startbaar(UUID, TEXT[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_alleen_functie() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.kantoor_overgang_mag(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.kantoor_taak_stap(public.kantoor_opdrachten, TEXT, TEXT, JSONB, JSONB, TEXT, UUID) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.kantoor_besluit_rij(public.kantoor_opdrachten, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.kantoor_post_ontvang(UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_taken_maak(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_post_plaats(UUID, UUID, INTEGER, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_taak_zet(UUID, UUID, TEXT, TEXT, TEXT, JSONB, JSONB, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_besluit_vraag(UUID, UUID, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_besluit_wijzig(UUID, UUID, TEXT, JSONB, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_besluit_start(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_besluit_klaar(UUID, UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_besluit_teruggelezen(UUID, UUID, BOOLEAN, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_besluit_kies(UUID, UUID, INTEGER, TEXT, TEXT) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.kantoor_post_ontvang(UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, BOOLEAN, TEXT),
    public.kantoor_taken_startbaar(UUID, TEXT[]), public.kantoor_taken_maak(UUID, UUID, JSONB), public.kantoor_post_plaats(UUID, UUID, INTEGER, TEXT, TEXT, TEXT, JSONB),
    public.kantoor_taak_zet(UUID, UUID, TEXT, TEXT, TEXT, JSONB, JSONB, TEXT, UUID),
    public.kantoor_besluit_vraag(UUID, UUID, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, TIMESTAMPTZ), public.kantoor_besluit_wijzig(UUID, UUID, TEXT, JSONB, TEXT),
    public.kantoor_besluit_start(UUID, UUID), public.kantoor_besluit_klaar(UUID, UUID, UUID, JSONB),
    public.kantoor_besluit_teruggelezen(UUID, UUID, BOOLEAN, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.kantoor_besluit_kies(UUID, UUID, INTEGER, TEXT, TEXT) TO authenticated;
