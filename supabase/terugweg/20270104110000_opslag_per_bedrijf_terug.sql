-- Terugweg van migratie 20270104110000_opslag_per_bedrijf. Alleen na akkoord van Mathijs.
-- LET OP: bonnen, brand-assets en gerechten-fotos letten daarna alleen weer op inloggen, zoals in 003 en
-- 20260528020000. Doe dit dus niet als er een teller is. Bestanden blijven staan.
-- website-images, materieel en pricelists houden de regel voor leden, en regels die alleen op live
-- stonden komen niet terug. De vorige versie van de app werkt daar gewoon mee: iedereen die daar iets
-- toevoegt is ingelogd en lid.
BEGIN;
SET LOCAL lock_timeout = '3s';
DROP POLICY brand_assets_eigen_lezen ON storage.objects;
DROP POLICY brand_assets_eigen_toevoegen ON storage.objects;
DROP POLICY brand_assets_eigen_wijzigen ON storage.objects;
DROP POLICY brand_assets_eigen_wissen ON storage.objects;
DROP POLICY gerechten_fotos_eigen_lezen ON storage.objects;
DROP POLICY gerechten_fotos_eigen_toevoegen ON storage.objects;
DROP POLICY gerechten_fotos_eigen_wijzigen ON storage.objects;
DROP POLICY gerechten_fotos_eigen_wissen ON storage.objects;
CREATE POLICY bonnen_auth_upload ON storage.objects FOR INSERT WITH CHECK (bucket_id = 'bonnen' AND auth.role() = 'authenticated');
CREATE POLICY bonnen_auth_update ON storage.objects FOR UPDATE USING (bucket_id = 'bonnen' AND auth.role() = 'authenticated');
CREATE POLICY bonnen_auth_delete ON storage.objects FOR DELETE USING (bucket_id = 'bonnen' AND auth.role() = 'authenticated');
CREATE POLICY brand_assets_auth_upload ON storage.objects FOR INSERT WITH CHECK (bucket_id = 'brand-assets' AND auth.role() = 'authenticated');
CREATE POLICY brand_assets_auth_update ON storage.objects FOR UPDATE USING (bucket_id = 'brand-assets' AND auth.role() = 'authenticated');
CREATE POLICY brand_assets_auth_delete ON storage.objects FOR DELETE USING (bucket_id = 'brand-assets' AND auth.role() = 'authenticated');
CREATE POLICY gerechten_fotos_auth_upload ON storage.objects FOR INSERT WITH CHECK (bucket_id = 'gerechten-fotos' AND auth.role() = 'authenticated');
CREATE POLICY gerechten_fotos_auth_update ON storage.objects FOR UPDATE USING (bucket_id = 'gerechten-fotos' AND auth.role() = 'authenticated');
CREATE POLICY gerechten_fotos_auth_delete ON storage.objects FOR DELETE USING (bucket_id = 'gerechten-fotos' AND auth.role() = 'authenticated');
COMMIT;
