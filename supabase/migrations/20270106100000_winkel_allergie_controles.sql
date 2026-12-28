-- ════════════════════════════════════════════════════════════════════════════
--  Het allergieslot: wie keek de allergie op een bestelling na, en wanneer?
--  NOG NIET LIVE. Alleen draaien na apart akkoord van Mathijs.
--  Draai dit bestand in één transactie: alles of niets. Ook de wachttijd (lock_timeout) werkt alleen dan.
--  Alleen toevoegen. De code werkt ook zonder deze migratie: dan vraagt het
--  scherm het wel, maar wordt het niet bewaard.
-- ════════════════════════════════════════════════════════════════════════════
SET LOCAL lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS public.winkel_allergie_controles (
    id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id  UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    order_id         BIGINT      NOT NULL REFERENCES public.winkel_orders(id) ON DELETE CASCADE,
    -- Precies wat er toen op de bestelling stond. Verandert dat, dan telt deze controle niet meer.
    punten           JSONB       NOT NULL,
    -- Waar het over ging: de dag, en de regels van die dag (id, artikel, naam, aantal, toelichting). Een andere dag of inhoud is niet nagekeken.
    inhoud           JSONB       NOT NULL,
    nagekeken_door   UUID        NOT NULL DEFAULT auth.uid(),
    nagekeken_naam   TEXT        NOT NULL,
    nagekeken_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS winkel_allergie_controles_order_idx ON public.winkel_allergie_controles (organization_id, order_id, nagekeken_at DESC);
CREATE INDEX IF NOT EXISTS winkel_allergie_controles_orderfk_idx ON public.winkel_allergie_controles (order_id);
COMMENT ON TABLE public.winkel_allergie_controles IS
    'Allergieslot: per bestelling en dag wie de allergie nakeek, wanneer, en op welke inhoud. Alleen toevoegen, nooit wijzigen.';

ALTER TABLE public.winkel_allergie_controles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS winkel_allergie_controles_select ON public.winkel_allergie_controles;
CREATE POLICY winkel_allergie_controles_select ON public.winkel_allergie_controles FOR SELECT TO authenticated
    USING (organization_id IN (SELECT private.user_org_ids()));
DROP POLICY IF EXISTS winkel_allergie_controles_insert ON public.winkel_allergie_controles;
CREATE POLICY winkel_allergie_controles_insert ON public.winkel_allergie_controles FOR INSERT TO authenticated
    WITH CHECK (organization_id IN (SELECT private.user_org_ids()) AND nagekeken_door = (SELECT auth.uid())
        AND EXISTS (SELECT 1 FROM public.winkel_orders o WHERE o.id = order_id AND o.organization_id = winkel_allergie_controles.organization_id));

REVOKE ALL ON TABLE public.winkel_allergie_controles FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON TABLE public.winkel_allergie_controles TO authenticated, service_role;
