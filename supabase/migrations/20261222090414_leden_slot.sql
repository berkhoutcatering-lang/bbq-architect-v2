-- Ledentabel op slot: niemand kan zichzelf nog lid of beheerder maken.
-- De app schrijft leden en uitnodigingen alleen via de server (service_role).
-- SELECT op organization_members blijft: ruim honderd leesregels leunen erop.
SET LOCAL lock_timeout = '5s';

DROP POLICY IF EXISTS members_insert ON public.organization_members;
DROP POLICY IF EXISTS members_update ON public.organization_members;
DROP POLICY IF EXISTS members_delete ON public.organization_members;
REVOKE ALL ON TABLE public.organization_members FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.organization_members TO anon, authenticated;

-- Een gewone medewerker kon hier een uitnodiging als Admin maken of het token lezen.
DROP POLICY IF EXISTS invitations_org ON public.invitations;
REVOKE ALL ON TABLE public.invitations FROM PUBLIC, anon, authenticated;
