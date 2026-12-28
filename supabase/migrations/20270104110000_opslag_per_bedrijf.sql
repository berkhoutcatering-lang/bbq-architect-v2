-- ============================================================================
-- Foto's en bestanden: alleen een lid zet er iets bij.
-- NOG NIET LIVE. Alleen draaien na apart akkoord van Mathijs, en voordat er een teller bij komt.
-- Draai dit bestand in één transactie: alles of niets. Ook de wachttijd (lock_timeout) werkt alleen dan.
-- Kijk eerst op live met supabase/checks/verify_teller_leest_niets.sql.
-- Terugweg: supabase/terugweg/20270104110000_opslag_per_bedrijf_terug.sql
--
-- 1. brand-assets, gerechten-fotos en pricelists: lezen, toevoegen, vervangen en wissen in de map
--    van je eigen bedrijf (het eerste deel van het pad), zoals inkoop-orders en haccp-evidence.
-- 2. website-images en materieel: hetzelfde voor een lid, maar zonder map per bedrijf. De schermen
--    zetten de bestanden daar los neer.
-- 3. bonnen heeft de regels per bedrijf al sinds 20260525132000.
-- 4. De oude regels van deze zes opslagmappen gaan weg.
--
-- Lezen hoort erbij: zonder leesregel mislukken "toevoegen of vervangen" en wissen, ook voor een
-- lid. Dat raakte het logo bij Instellingen, de foto van een gerecht en de foto's van de website.
--
-- Kijken via een link verandert niet, en de server (service_role) merkt hier niets van.
-- Blijft er een andere regel over die niet naar het lidmaatschap kijkt, dan stopt de migratie met
-- de naam erbij en verandert er niets.
-- ============================================================================
SET LOCAL lock_timeout = '3s';

DROP POLICY IF EXISTS bonnen_auth_upload ON storage.objects;
DROP POLICY IF EXISTS bonnen_auth_update ON storage.objects;
DROP POLICY IF EXISTS bonnen_auth_delete ON storage.objects;
DROP POLICY IF EXISTS brand_assets_auth_upload ON storage.objects;
DROP POLICY IF EXISTS brand_assets_auth_update ON storage.objects;
DROP POLICY IF EXISTS brand_assets_auth_delete ON storage.objects;
DROP POLICY IF EXISTS gerechten_fotos_auth_upload ON storage.objects;
DROP POLICY IF EXISTS gerechten_fotos_auth_update ON storage.objects;
DROP POLICY IF EXISTS gerechten_fotos_auth_delete ON storage.objects;
-- Op live kan een regel anders heten dan in de repo. Regels die alleen de naam van de map noemen gaan ook weg.
DO $$
DECLARE
    v_naam TEXT;
BEGIN
    FOR v_naam IN SELECT policyname FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND cmd <> 'SELECT' AND roles && ARRAY['public', 'anon', 'authenticated']::NAME[]
        AND COALESCE(qual, with_check) = COALESCE(with_check, qual) AND COALESCE(qual, with_check) ~ '^\(bucket_id = ''(bonnen|brand-assets|gerechten-fotos|website-images|materieel|pricelists)''::text\)$'
    LOOP EXECUTE format('DROP POLICY %I ON storage.objects', v_naam); END LOOP;
END $$;

DROP POLICY IF EXISTS brand_assets_eigen_lezen ON storage.objects;
CREATE POLICY brand_assets_eigen_lezen ON storage.objects FOR SELECT TO authenticated
    USING (bucket_id = 'brand-assets' AND (storage.foldername(name))[1] IN (SELECT private.user_org_ids()::text));
DROP POLICY IF EXISTS brand_assets_eigen_toevoegen ON storage.objects;
CREATE POLICY brand_assets_eigen_toevoegen ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'brand-assets' AND (storage.foldername(name))[1] IN (SELECT private.user_org_ids()::text));
DROP POLICY IF EXISTS brand_assets_eigen_wijzigen ON storage.objects;
CREATE POLICY brand_assets_eigen_wijzigen ON storage.objects FOR UPDATE TO authenticated
    USING (bucket_id = 'brand-assets' AND (storage.foldername(name))[1] IN (SELECT private.user_org_ids()::text));
DROP POLICY IF EXISTS brand_assets_eigen_wissen ON storage.objects;
CREATE POLICY brand_assets_eigen_wissen ON storage.objects FOR DELETE TO authenticated
    USING (bucket_id = 'brand-assets' AND (storage.foldername(name))[1] IN (SELECT private.user_org_ids()::text));

DROP POLICY IF EXISTS gerechten_fotos_eigen_lezen ON storage.objects;
CREATE POLICY gerechten_fotos_eigen_lezen ON storage.objects FOR SELECT TO authenticated
    USING (bucket_id = 'gerechten-fotos' AND (storage.foldername(name))[1] IN (SELECT private.user_org_ids()::text));
DROP POLICY IF EXISTS gerechten_fotos_eigen_toevoegen ON storage.objects;
CREATE POLICY gerechten_fotos_eigen_toevoegen ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'gerechten-fotos' AND (storage.foldername(name))[1] IN (SELECT private.user_org_ids()::text));
DROP POLICY IF EXISTS gerechten_fotos_eigen_wijzigen ON storage.objects;
CREATE POLICY gerechten_fotos_eigen_wijzigen ON storage.objects FOR UPDATE TO authenticated
    USING (bucket_id = 'gerechten-fotos' AND (storage.foldername(name))[1] IN (SELECT private.user_org_ids()::text));
DROP POLICY IF EXISTS gerechten_fotos_eigen_wissen ON storage.objects;
CREATE POLICY gerechten_fotos_eigen_wissen ON storage.objects FOR DELETE TO authenticated
    USING (bucket_id = 'gerechten-fotos' AND (storage.foldername(name))[1] IN (SELECT private.user_org_ids()::text));

DROP POLICY IF EXISTS pricelists_eigen ON storage.objects;
CREATE POLICY pricelists_eigen ON storage.objects FOR ALL TO authenticated
    USING (bucket_id = 'pricelists' AND (storage.foldername(name))[1] IN (SELECT private.user_org_ids()::text))
    WITH CHECK (bucket_id = 'pricelists' AND (storage.foldername(name))[1] IN (SELECT private.user_org_ids()::text));
DROP POLICY IF EXISTS website_en_materieel_leden ON storage.objects;
CREATE POLICY website_en_materieel_leden ON storage.objects FOR ALL TO authenticated
    USING (bucket_id IN ('website-images', 'materieel') AND EXISTS (SELECT 1 FROM private.user_org_ids()))
    WITH CHECK (bucket_id IN ('website-images', 'materieel') AND EXISTS (SELECT 1 FROM private.user_org_ids()));

-- Wat hierna nog overblijft, moet eerst iemand nakijken.
DO $$
DECLARE
    v_los TEXT;
BEGIN
    SELECT string_agg(policyname, ', ' ORDER BY policyname) INTO v_los
      FROM (SELECT policyname, cmd, roles, COALESCE(qual, '') || COALESCE(with_check, '') AS regel FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects') p
     WHERE cmd <> 'SELECT' AND roles && ARRAY['public', 'anon', 'authenticated']::NAME[]
       AND regel !~ 'organization_members|user_org_ids'
       AND (regel ~ '''(bonnen|brand-assets|gerechten-fotos|website-images|materieel|pricelists)''' OR regel !~ 'bucket_id');
    IF v_los IS NOT NULL THEN RAISE EXCEPTION 'opslag: deze regel kijkt nog niet naar het lidmaatschap: %', v_los; END IF;
END $$;
