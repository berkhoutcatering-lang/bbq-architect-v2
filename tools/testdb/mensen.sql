-- Extra testmensen naast de eigenaar uit live-aanvulling.sql: een medewerker en een ander bedrijf.
-- Zonder hen bewijst een proef niet dat rechten werken. Alleen voor de eigen testdatabase; mag vaker draaien.
INSERT INTO auth.users (id, aud, role, email) VALUES
    ('00000000-0000-4000-8000-0000000000e3', 'authenticated', 'authenticated', 'medewerker@proef.test'),
    ('00000000-0000-4000-8000-0000000000e4', 'authenticated', 'authenticated', 'ander@proef.test'),
    ('00000000-0000-4000-8000-0000000000e5', 'authenticated', 'authenticated', 'schap@proef.test')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.organizations (id, name, slug) VALUES
    ('00000000-0000-4000-8000-0000000000a4', 'Ander Proefbedrijf', 'e2e-ander-bedrijf'),
    -- Eigen bedrijf voor de proef van levering naar schap (schapServer.db.test.ts), zodat proeven elkaar niet raken.
    ('00000000-0000-4000-8000-0000000000a5', 'Schap Proefbedrijf', 'e2e-schap-bedrijf')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.organization_members (organization_id, user_id, role, status)
SELECT id, '00000000-0000-4000-8000-0000000000e3'::uuid, 'Medewerker', 'active' FROM public.organizations WHERE slug = 'e2e-hop-en-bites'
UNION ALL SELECT '00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-0000000000e4', 'Admin', 'active'
UNION ALL SELECT '00000000-0000-4000-8000-0000000000a5', '00000000-0000-4000-8000-0000000000e5', 'Admin', 'active'
ON CONFLICT (organization_id, user_id) DO NOTHING;
