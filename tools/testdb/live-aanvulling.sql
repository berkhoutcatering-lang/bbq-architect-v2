-- Wat live wel heeft maar geen migratie in deze repo maakt, voor de *.db.test.ts. Alleen voor de lokale testdatabase, na de seed:
--   npm --prefix tools/testdb run sql -- "$PWD/tools/testdb/live-aanvulling.sql"
-- Kolommen overgenomen van live op 2026-12-27; wat een test niet nodig heeft, mag hier leeg blijven.

ALTER TABLE public.organizations ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'starter';

-- Live heeft op de leden precies één leesregel; de oude uit de migraties verwijst naar zichzelf en geeft hier een fout.
DO $$ DECLARE r RECORD; BEGIN
    FOR r IN SELECT polname FROM pg_policy WHERE polrelid = 'public.organization_members'::regclass LOOP EXECUTE format('DROP POLICY %I ON public.organization_members', r.polname); END LOOP;
END $$;
CREATE POLICY members_own_select ON public.organization_members FOR SELECT USING (user_id = (SELECT auth.uid()));

-- Op live mag een ingelogde gebruiker de helper van de leesregels aanroepen.
DO $$ DECLARE r RECORD; BEGIN
    FOR r IN SELECT p.oid::regprocedure AS f, n.nspname AS s FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE p.proname = 'user_org_ids' LOOP
        EXECUTE format('GRANT USAGE ON SCHEMA %I TO authenticated', r.s);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.f);
    END LOOP;
END $$;

-- Een verzonnen eigenaar in de e2e-organisatie.
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-4000-8000-0000000000e2', 'eigenaar@voorbeeld.test') ON CONFLICT DO NOTHING;
INSERT INTO public.organization_members (organization_id, user_id, role, status)
SELECT o.id, '00000000-0000-4000-8000-0000000000e2', 'Admin', 'active' FROM public.organizations o
 WHERE o.slug = 'e2e-hop-en-bites'
   AND NOT EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = o.id AND m.user_id = '00000000-0000-4000-8000-0000000000e2');

-- De kassatabellen komen uit de kassa-app; de testopzet kent alleen een lege schets.
DROP TABLE IF EXISTS public.pos_order_items, public.pos_orders CASCADE;
CREATE TABLE public.pos_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'placed',
    source TEXT,
    total_excl_cents INTEGER, total_btw_cents INTEGER, total_incl_cents INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), paid_at TIMESTAMPTZ
);
CREATE TABLE public.pos_order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES public.pos_orders(id) ON DELETE CASCADE,
    org_id UUID NOT NULL,
    name TEXT NOT NULL,
    qty INTEGER NOT NULL DEFAULT 1,
    btw_rate INTEGER NOT NULL CHECK (btw_rate IN (0, 9, 21)),
    line_excl_cents INTEGER NOT NULL, line_btw_cents INTEGER NOT NULL, line_incl_cents INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.pos_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pos_order_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY pos_orders_read_members ON public.pos_orders FOR SELECT USING (EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = org_id AND m.user_id = (SELECT auth.uid()) AND m.status = 'active'));
CREATE POLICY pos_order_items_read_members ON public.pos_order_items FOR SELECT USING (EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = pos_order_items.org_id AND m.user_id = (SELECT auth.uid()) AND m.status = 'active'));
-- De keuken: kolommen die live met de hand gezet zijn. De soort is afgeleid uit wat de code erin schrijft, niet op live nagekeken.
ALTER TABLE public.gerechten ADD COLUMN IF NOT EXISTS battle_plan_steps TEXT[];
ALTER TABLE public.offertes ADD COLUMN IF NOT EXISTS menu_selectie JSONB;
ALTER TABLE public.recipe_steps ADD COLUMN IF NOT EXISTS kunde TEXT;
ALTER TABLE public.prep_tasks ADD COLUMN IF NOT EXISTS recipe_step_id UUID, ADD COLUMN IF NOT EXISTS plaats TEXT, ADD COLUMN IF NOT EXISTS kunde TEXT,
    ADD COLUMN IF NOT EXISTS duur_actief_min INTEGER, ADD COLUMN IF NOT EXISTS duur_passief_min INTEGER, ADD COLUMN IF NOT EXISTS toezicht_nodig BOOLEAN;
-- Het bestelvoorstel van de keuken leest het streefniveau en het rendement. Ook dit is uit de code afgeleid, niet op live nagekeken.
ALTER TABLE public.inventory ADD COLUMN IF NOT EXISTS par_level NUMERIC, ADD COLUMN IF NOT EXISTS yield_factor NUMERIC;
NOTIFY pgrst, 'reload schema';
