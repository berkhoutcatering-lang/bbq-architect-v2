-- ============================================================================
-- Agentenkantoor 1k: tellen, artikelkoppelingen en rechten.
-- Akkoord Mathijs 22-12-2026 ("maak alles af van het plan").
-- Bouwt voort op 20261231090000_kantoor_opslag. Terugweg:
-- supabase/terugweg/20270101090000_kantoor_tellen_terug.sql
--
-- 1. Een gelezen factuur wordt een levering om te tellen (kantoor_telling_klaarzetten).
--    De voorraad verandert niet: er komt een concept met een plafond per regel.
-- 2. Het artikel van een leverancier hoort bij een product, met het aantal stuks per
--    doos. Alleen de eigenaar bevestigt dat; oude koppelingen blijven bewaard.
-- 3. Een levering van het kantoor ligt vast: een ingelogde gebruiker mag er alleen op
--    tellen, en alleen met het recht daarvoor. Gewone ontvangsten veranderen niet.
--
-- Alleen toevoegen: twee tabellen, vijf lege kolommen, twee triggers, zeven functies.
-- Draai dit in één transactie: de kassa wacht zolang op winkel_producten.
-- ============================================================================
SET LOCAL lock_timeout = '3s';
DO $$ BEGIN
    IF to_regclass('public.kantoor_post') IS NULL OR to_regprocedure('public.kantoor_plafond_zet(uuid, uuid, integer, text, numeric, uuid)') IS NULL THEN
        RAISE EXCEPTION 'kantoor_tellen: eerst kantoor_opslag en kantoor_plafond';
    END IF;
END $$;

-- Wat er geteld is: dozen × inhoud + los − kapot = ontvangen_aantal.
ALTER TABLE public.voorraad_invoer_regels
    ADD COLUMN IF NOT EXISTS geteld_dozen  NUMERIC CHECK (geteld_dozen >= 0 AND geteld_dozen < 'Infinity'),
    ADD COLUMN IF NOT EXISTS geteld_inhoud NUMERIC CHECK (geteld_inhoud > 0 AND geteld_inhoud < 'Infinity'),
    ADD COLUMN IF NOT EXISTS geteld_los    NUMERIC CHECK (geteld_los >= 0 AND geteld_los < 'Infinity'),
    ADD COLUMN IF NOT EXISTS geteld_kapot  NUMERIC CHECK (geteld_kapot >= 0 AND geteld_kapot < 'Infinity'),
    ADD COLUMN IF NOT EXISTS kapot_foto    TEXT;

-- ── Koppelingen ─────────────────────────────────────────────────────────────
-- Een product of leverancier met een koppeling kan niet gewist worden: dan zou de koppeling mee verdwijnen.
CREATE TABLE IF NOT EXISTS public.kantoor_artikelkoppelingen (
    id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id   UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    leverancier_id    INTEGER     NOT NULL REFERENCES public.leveranciers(id),
    sleutel           TEXT        NOT NULL CHECK (btrim(sleutel) <> ''),
    winkel_product_id UUID        NOT NULL REFERENCES public.winkel_producten(id),
    factor            NUMERIC     NOT NULL CHECK (factor > 0),
    actief            BOOLEAN     NOT NULL DEFAULT true,
    bevestigd_door    UUID        NOT NULL,
    bevestigd_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    vervallen_at      TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS kantoor_artikelkoppelingen_actief ON public.kantoor_artikelkoppelingen (organization_id, leverancier_id, sleutel) WHERE actief;
CREATE INDEX IF NOT EXISTS kantoor_artikelkoppelingen_product ON public.kantoor_artikelkoppelingen (winkel_product_id);
CREATE INDEX IF NOT EXISTS kantoor_artikelkoppelingen_leverancier ON public.kantoor_artikelkoppelingen (leverancier_id);

-- ── Rechten ─────────────────────────────────────────────────────────────────
-- De eigenaar mag altijd tellen. Een ander alleen als hij hier staat.
CREATE TABLE IF NOT EXISTS public.kantoor_rechten (
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    user_id         UUID        NOT NULL,
    recht           TEXT        NOT NULL CHECK (recht IN ('tellen')),
    actief          BOOLEAN     NOT NULL,
    gezet_door      UUID        NOT NULL,
    gezet_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (organization_id, user_id, recht)
);
ALTER TABLE public.kantoor_artikelkoppelingen ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kantoor_rechten ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.kantoor_artikelkoppelingen, public.kantoor_rechten FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.kantoor_artikelkoppelingen, public.kantoor_rechten TO service_role;

CREATE OR REPLACE FUNCTION public.kantoor_mag_tellen(p_org UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT public.kantoor_is_eigenaar(p_org) OR EXISTS (
        SELECT 1 FROM public.kantoor_rechten r JOIN public.organization_members m ON m.organization_id = r.organization_id AND m.user_id = r.user_id AND m.status = 'active'
         WHERE r.organization_id = p_org AND r.user_id = auth.uid() AND r.recht = 'tellen' AND r.actief)
$$;

CREATE OR REPLACE FUNCTION public.kantoor_recht_zet(p_org UUID, p_user UUID, p_recht TEXT, p_actief BOOLEAN) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF NOT public.kantoor_is_eigenaar(p_org) THEN RAISE EXCEPTION 'alleen de eigenaar geeft rechten' USING ERRCODE = '42501'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.organization_members WHERE organization_id = p_org AND user_id = p_user) THEN
        RAISE EXCEPTION 'deze persoon hoort niet bij de organisatie' USING ERRCODE = 'P0002';
    END IF;
    INSERT INTO public.kantoor_rechten (organization_id, user_id, recht, actief, gezet_door) VALUES (p_org, p_user, p_recht, p_actief, auth.uid())
    ON CONFLICT (organization_id, user_id, recht) DO UPDATE SET actief = EXCLUDED.actief, gezet_door = EXCLUDED.gezet_door, gezet_at = now();
END $$;

-- ── Slot op leveringen van het kantoor ──────────────────────────────────────
-- Hoort deze ontvangst bij het kantoor? Ook te beantwoorden als de vrager hem zelf niet mag zien.
CREATE OR REPLACE FUNCTION public.kantoor_is_levering(p_invoer UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM public.voorraad_invoer WHERE id = p_invoer AND (ketting_id IS NOT NULL OR dossier_id IS NOT NULL))
$$;

-- Geldt alleen voor wie zelf ingelogd schrijft. Onze functies draaien als eigenaar van de
-- tabel, en de server als service_role; die gaan door.
CREATE OR REPLACE FUNCTION public.kantoor_tel_slot() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    c_tel CONSTANT TEXT[] := ARRAY['geteld_dozen', 'geteld_inhoud', 'geteld_los', 'geteld_kapot', 'kapot_foto', 'ontvangen_aantal', 'afwijking', 'afwijking_notitie', 'afgetikt_at', 'afgetikt_door', 'ean', 'ean_gescand'];
    v_kantoor BOOLEAN;
BEGIN
    IF current_user NOT IN ('authenticated', 'anon') THEN RETURN COALESCE(NEW, OLD); END IF;
    IF TG_TABLE_NAME = 'voorraad_invoer' THEN
        v_kantoor := (TG_OP <> 'INSERT' AND (OLD.ketting_id IS NOT NULL OR OLD.dossier_id IS NOT NULL))
                  OR (TG_OP <> 'DELETE' AND (NEW.ketting_id IS NOT NULL OR NEW.dossier_id IS NOT NULL));
        IF v_kantoor THEN RAISE EXCEPTION 'deze levering is van het kantoor en verandert hier niet' USING ERRCODE = 'WV031'; END IF;
        RETURN COALESCE(NEW, OLD);
    END IF;
    v_kantoor := (TG_OP <> 'INSERT' AND public.kantoor_is_levering(OLD.invoer_id)) OR (TG_OP <> 'DELETE' AND public.kantoor_is_levering(NEW.invoer_id));
    IF NOT v_kantoor THEN RETURN COALESCE(NEW, OLD); END IF;
    IF TG_OP <> 'UPDATE' OR (to_jsonb(NEW) - c_tel) IS DISTINCT FROM (to_jsonb(OLD) - c_tel) THEN
        RAISE EXCEPTION 'op een levering van het kantoor kun je alleen tellen' USING ERRCODE = 'WV031';
    END IF;
    IF NOT public.kantoor_mag_tellen(OLD.organization_id) THEN
        RAISE EXCEPTION 'je mag deze levering niet tellen' USING ERRCODE = '42501';
    END IF;
    IF NEW.ontvangen_aantal IS NOT NULL AND NOT (NEW.ontvangen_aantal >= 0 AND NEW.ontvangen_aantal < 'Infinity') THEN
        RAISE EXCEPTION 'dit is geen aantal' USING ERRCODE = '22023';
    END IF;
    IF NEW.geteld_kapot > 0 AND (NEW.kapot_foto IS NULL OR NEW.kapot_foto NOT LIKE OLD.organization_id || '/%') THEN
        RAISE EXCEPTION 'bij kapot hoort een foto' USING ERRCODE = '22023';
    END IF;
    IF NEW.ontvangen_aantal IS NOT NULL AND COALESCE(NEW.geteld_dozen, NEW.geteld_los, NEW.geteld_kapot) IS NOT NULL
       AND NEW.ontvangen_aantal IS DISTINCT FROM COALESCE(NEW.geteld_dozen, 0) * COALESCE(NEW.geteld_inhoud, 0) + COALESCE(NEW.geteld_los, 0) - COALESCE(NEW.geteld_kapot, 0) THEN
        RAISE EXCEPTION 'de telling telt niet op' USING ERRCODE = '22023';
    END IF;
    -- Wie telt en wanneer vult de database zelf in. Alleen een barcode scannen is niet tellen.
    IF (to_jsonb(NEW) - ARRAY['ean', 'ean_gescand']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['ean', 'ean_gescand']) THEN
        NEW.afgetikt_door := CASE WHEN NEW.ontvangen_aantal IS NOT NULL THEN auth.uid() END;
        NEW.afgetikt_at := CASE WHEN NEW.ontvangen_aantal IS NOT NULL THEN now() END;
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS kantoor_tel_slot ON public.voorraad_invoer;
CREATE TRIGGER kantoor_tel_slot BEFORE INSERT OR UPDATE OR DELETE ON public.voorraad_invoer FOR EACH ROW EXECUTE FUNCTION public.kantoor_tel_slot();
DROP TRIGGER IF EXISTS kantoor_tel_slot ON public.voorraad_invoer_regels;
CREATE TRIGGER kantoor_tel_slot BEFORE INSERT OR UPDATE OR DELETE ON public.voorraad_invoer_regels FOR EACH ROW EXECUTE FUNCTION public.kantoor_tel_slot();

-- ── Een factuur klaarzetten om te tellen ────────────────────────────────────
-- Waaraan je een artikel van een leverancier herkent: zijn artikelcode, anders de naam. De
-- eenheid hoort erbij, want een doos en een los blik zijn niet hetzelfde aantal.
CREATE OR REPLACE FUNCTION public.kantoor_artikelsleutel(p_code TEXT, p_naam TEXT, p_eenheid TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
    SELECT COALESCE(NULLIF(upper(regexp_replace(COALESCE(p_code, ''), '\s', '', 'g')), ''), 'NAAM:' || upper(regexp_replace(btrim(p_naam), '\s+', ' ', 'g')))
           || '|' || upper(btrim(COALESCE(p_eenheid, '')))
$$;

-- p_regels: [{nr, naam, code, aantal, eenheid, inhoud, prijs_cents, btw_pct}]. inhoud = wat de
-- factuur zelf zegt; een bevestigde koppeling gaat voor. Alleen de server. Eén keer per dossier.
CREATE OR REPLACE FUNCTION public.kantoor_telling_klaarzetten(p_org UUID, p_dossier UUID, p_ketting UUID, p_leverancier_naam TEXT, p_datum DATE, p_totaal_cents INTEGER, p_regels JSONB)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_d      public.kantoor_dossiers%ROWTYPE;
    v_k      public.kantoor_artikelkoppelingen%ROWTYPE;
    v_invoer UUID;
    r        RECORD;
    v_lev    INTEGER;
    v_factor NUMERIC;
    v_stuks  NUMERIC;
BEGIN
    -- Zelfde slot als koppelen, en vóór het dossier: anders krijgt een nieuwe levering een koppeling die net vervalt.
    SELECT leverancier_id INTO v_lev FROM public.kantoor_dossiers WHERE id = p_dossier AND organization_id = p_org;
    PERFORM pg_advisory_xact_lock(hashtextextended('kantoor_koppeling:' || p_org || ':' || COALESCE(v_lev, 0), 0));
    SELECT * INTO v_d FROM public.kantoor_dossiers WHERE id = p_dossier AND organization_id = p_org FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'dossier niet gevonden' USING ERRCODE = 'P0002'; END IF;
    IF v_d.leverancier_id IS DISTINCT FROM v_lev THEN RETURN jsonb_build_object('ok', false, 'reden', 'de leverancier is net veranderd'); END IF;
    IF NOT EXISTS (SELECT 1 FROM public.kantoor_ketens WHERE id = p_ketting AND organization_id = p_org AND soort = 'levering' AND plan ->> 'dossier_id' = p_dossier::TEXT) THEN
        RAISE EXCEPTION 'deze ketting hoort niet bij het dossier' USING ERRCODE = '22023';
    END IF;
    SELECT id INTO v_invoer FROM public.voorraad_invoer WHERE organization_id = p_org AND dossier_id = p_dossier LIMIT 1;
    IF FOUND THEN RETURN jsonb_build_object('ok', true, 'invoer_id', v_invoer, 'nieuw', false); END IF;
    IF v_d.status <> 'open' OR v_d.soort <> 'inkoopfactuur' OR v_d.hoort_bij IS NOT NULL OR v_d.leverancier_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'reden', 'dit dossier wordt niet geteld');
    END IF;
    IF jsonb_typeof(p_regels) IS DISTINCT FROM 'array' OR jsonb_array_length(p_regels) = 0 THEN
        RETURN jsonb_build_object('ok', false, 'reden', 'er staat niets op om te tellen');
    END IF;
    -- Een regel met product houdt dat product even vast. In dezelfde volgorde als de kassa, anders kunnen ze op elkaar blijven wachten.
    PERFORM 1 FROM public.winkel_producten w WHERE w.id IN (
        SELECT k.winkel_product_id FROM jsonb_to_recordset(p_regels) AS x(naam TEXT, code TEXT, eenheid TEXT)
          JOIN public.kantoor_artikelkoppelingen k ON k.organization_id = p_org AND k.leverancier_id = v_d.leverancier_id AND k.actief
           AND k.sleutel = public.kantoor_artikelsleutel(x.code, x.naam, x.eenheid)) ORDER BY w.id FOR KEY SHARE;
    INSERT INTO public.voorraad_invoer (organization_id, bron, status, leverancier_id, leverancier_naam, factuurnummer, datum, totaal_cents, ketting_id, dossier_id, notitie)
    VALUES (p_org, 'mail', 'concept', v_d.leverancier_id, p_leverancier_naam, v_d.factuurnummer, p_datum, p_totaal_cents, p_ketting, p_dossier, 'Agentenkantoor: klaar om uit te pakken en te tellen.')
    RETURNING id INTO v_invoer;
    FOR r IN SELECT * FROM jsonb_to_recordset(p_regels) AS x(nr INTEGER, naam TEXT, code TEXT, aantal NUMERIC, eenheid TEXT, inhoud NUMERIC, prijs_cents INTEGER, btw_pct INTEGER)
    LOOP
        IF r.nr IS NULL OR NULLIF(btrim(r.naam), '') IS NULL THEN RAISE EXCEPTION 'een regel heeft een nummer en een naam nodig' USING ERRCODE = '22023'; END IF;
        SELECT * INTO v_k FROM public.kantoor_artikelkoppelingen WHERE organization_id = p_org AND leverancier_id = v_d.leverancier_id AND actief
           AND sleutel = public.kantoor_artikelsleutel(r.code, r.naam, r.eenheid);
        v_factor := COALESCE(v_k.factor, r.inhoud);
        v_stuks := r.aantal * v_factor;
        INSERT INTO public.voorraad_invoer_regels (organization_id, invoer_id, volgorde, bron_naam, bron_aantal, bron_eenheid, bron_prijs_cents, btw_pct, leverancier_code,
            winkel_product_id, plek, omrekening, gefactureerd_aantal, voorstel, concept)
        VALUES (p_org, v_invoer, r.nr, btrim(r.naam), r.aantal, r.eenheid, r.prijs_cents, CASE WHEN r.btw_pct IN (0, 9, 21) THEN r.btw_pct END, r.code,
            v_k.winkel_product_id, CASE WHEN v_k.id IS NOT NULL THEN 'winkel' END, v_factor, v_stuks, CASE WHEN v_k.id IS NOT NULL THEN 'onthouden' ELSE 'geen' END, '{}');
        -- Weten we de stuks niet, dan is er nog geen plafond en kan er niets geboekt worden.
        IF v_stuks IS NOT NULL THEN PERFORM public.kantoor_plafond_zet(p_org, p_dossier, r.nr, 'factuur', v_stuks, v_k.winkel_product_id); END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM public.voorraad_invoer_regels WHERE invoer_id = v_invoer GROUP BY volgorde HAVING count(*) > 1) THEN
        RAISE EXCEPTION 'twee regels met hetzelfde regelnummer' USING ERRCODE = '22023';
    END IF;
    RETURN jsonb_build_object('ok', true, 'invoer_id', v_invoer, 'nieuw', true);
END $$;

-- ── De eigenaar koppelt een regel aan een product ───────────────────────────
-- Geldt meteen voor elke open levering met hetzelfde artikel, en voor de volgende facturen.
-- Nog eens met iets anders = verbeteren: de oude koppeling vervalt maar blijft bewaard, en
-- een eerder akkoord op een verschil vervalt mee. Wat al geboekt is verandert nooit.
CREATE OR REPLACE FUNCTION public.kantoor_koppeling_zet(p_org UUID, p_regel UUID, p_product UUID, p_factor NUMERIC) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_lev     INTEGER;
    v_sleutel TEXT;
    v_n       INTEGER := 0;
    v_stuks   NUMERIC;
    v_aantal  NUMERIC;
    v_pl      public.kantoor_plafonds%ROWTYPE;
    l         RECORD;
    r         RECORD;
BEGIN
    IF NOT public.kantoor_is_eigenaar(p_org) THEN RAISE EXCEPTION 'alleen de eigenaar koppelt' USING ERRCODE = '42501'; END IF;
    IF p_factor IS NULL OR p_factor <= 0 OR p_factor > 10000 OR p_factor = 'NaN' THEN RAISE EXCEPTION 'hoeveel stuks per eenheid?' USING ERRCODE = '22023'; END IF;
    SELECT d.leverancier_id, public.kantoor_artikelsleutel(x.leverancier_code, x.bron_naam, x.bron_eenheid) INTO v_lev, v_sleutel
      FROM public.voorraad_invoer_regels x JOIN public.voorraad_invoer i ON i.id = x.invoer_id JOIN public.kantoor_dossiers d ON d.id = i.dossier_id
     WHERE x.id = p_regel AND i.organization_id = p_org AND i.status = 'concept';
    IF v_lev IS NULL OR NOT EXISTS (SELECT 1 FROM public.winkel_producten WHERE id = p_product AND organization_id = p_org) THEN
        RAISE EXCEPTION 'regel of product niet gevonden' USING ERRCODE = 'P0002';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('kantoor_koppeling:' || p_org || ':' || v_lev, 0));
    -- Zelfde volgorde als het boeken: eerst alle ontvangsten en dossiers, dan pas het product.
    PERFORM 1 FROM public.voorraad_invoer i JOIN public.kantoor_dossiers d ON d.id = i.dossier_id
      WHERE i.organization_id = p_org AND i.status = 'concept' AND d.leverancier_id = v_lev ORDER BY i.id FOR UPDATE OF i, d;
    IF NOT EXISTS (SELECT 1 FROM public.kantoor_artikelkoppelingen WHERE organization_id = p_org AND leverancier_id = v_lev AND sleutel = v_sleutel AND actief
                    AND winkel_product_id = p_product AND factor = p_factor) THEN
        UPDATE public.kantoor_artikelkoppelingen SET actief = false, vervallen_at = now() WHERE organization_id = p_org AND leverancier_id = v_lev AND sleutel = v_sleutel AND actief;
        INSERT INTO public.kantoor_artikelkoppelingen (organization_id, leverancier_id, sleutel, winkel_product_id, factor, bevestigd_door) VALUES (p_org, v_lev, v_sleutel, p_product, p_factor, auth.uid());
    END IF;
    FOR l IN SELECT i.id AS invoer, i.dossier_id FROM public.voorraad_invoer i JOIN public.kantoor_dossiers d ON d.id = i.dossier_id
              WHERE i.organization_id = p_org AND i.status = 'concept' AND d.leverancier_id = v_lev ORDER BY i.id
    LOOP
        FOR r IN SELECT x.id, x.volgorde, x.bron_aantal, x.ontvangen_aantal FROM public.voorraad_invoer_regels x
                  WHERE x.invoer_id = l.invoer AND public.kantoor_artikelsleutel(x.leverancier_code, x.bron_naam, x.bron_eenheid) = v_sleutel ORDER BY x.id FOR UPDATE
        LOOP
            v_stuks := r.bron_aantal * p_factor;
            SELECT * INTO v_pl FROM public.kantoor_plafonds WHERE dossier_id = l.dossier_id AND regel = r.volgorde FOR UPDATE;
            IF FOUND THEN
                CONTINUE WHEN v_pl.geboekt > 0;
                -- Zette je zelf een aantal, of komt het van de pakbon, dan blijft dat staan.
                v_aantal := CASE WHEN v_pl.bron = 'factuur' THEN COALESCE(v_stuks, v_pl.aantal) ELSE v_pl.aantal END;
                IF v_aantal IS DISTINCT FROM v_pl.aantal OR v_pl.winkel_product_id IS DISTINCT FROM p_product THEN
                    UPDATE public.kantoor_plafonds SET aantal = v_aantal, winkel_product_id = p_product, updated_at = now(),
                           akkoord_invoer_id = NULL, akkoord_aantal = NULL, akkoord_rest = NULL, akkoord_product = NULL, akkoord_door = NULL, akkoord_at = NULL
                     WHERE id = v_pl.id;
                END IF;
            ELSIF v_stuks IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.kantoor_plafonds WHERE dossier_id = l.dossier_id AND geboekt > 0) THEN
                PERFORM public.kantoor_plafond_zet(p_org, l.dossier_id, r.volgorde, 'factuur', v_stuks, p_product);
            END IF;
            UPDATE public.voorraad_invoer_regels SET winkel_product_id = p_product, plek = 'winkel', omrekening = p_factor, voorstel = 'onthouden', gefactureerd_aantal = v_stuks,
                   afwijking = CASE WHEN ontvangen_aantal IS NULL OR v_stuks IS NULL THEN afwijking WHEN geteld_kapot > 0 THEN 'kapot' WHEN ontvangen_aantal = v_stuks THEN NULL
                                    WHEN ontvangen_aantal = 0 THEN 'niet_geleverd' WHEN ontvangen_aantal < v_stuks THEN 'te_weinig' ELSE 'te_veel' END
             WHERE id = r.id;
            v_n := v_n + 1;
        END LOOP;
    END LOOP;
    RETURN v_n;
END $$;

REVOKE ALL ON FUNCTION public.kantoor_mag_tellen(UUID), public.kantoor_is_levering(UUID), public.kantoor_recht_zet(UUID, UUID, TEXT, BOOLEAN), public.kantoor_tel_slot(),
    public.kantoor_artikelsleutel(TEXT, TEXT, TEXT), public.kantoor_koppeling_zet(UUID, UUID, UUID, NUMERIC),
    public.kantoor_telling_klaarzetten(UUID, UUID, UUID, TEXT, DATE, INTEGER, JSONB) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kantoor_mag_tellen(UUID), public.kantoor_is_levering(UUID) TO authenticated;
-- Het slot kijkt bij elke schrijver; een niet-ingelogde bezoeker krijgt dan het gewone antwoord.
GRANT EXECUTE ON FUNCTION public.kantoor_is_levering(UUID) TO anon;
GRANT EXECUTE ON FUNCTION public.kantoor_recht_zet(UUID, UUID, TEXT, BOOLEAN), public.kantoor_koppeling_zet(UUID, UUID, UUID, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.kantoor_telling_klaarzetten(UUID, UUID, UUID, TEXT, DATE, INTEGER, JSONB) TO service_role;
