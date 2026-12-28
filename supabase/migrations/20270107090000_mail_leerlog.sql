-- Mail: vastleggen dát er iets aan een conceptantwoord veranderde, en waarover. Nooit de tekst, een bedrag of een naam:
-- de database laat alleen vaste woorden toe. Eén regel per concept (concept_id is uniek), dus dubbel klikken of
-- dezelfde mail later uit Gmail telt niet dubbel. Verdwijnt de mail of het concept, dan verdwijnt de regel mee.
--
-- Alleen toevoegen: bestaande tabellen veranderen niet. Veilig om vaker te draaien.
-- Terugdraaien: DROP TABLE public.mail_leerlog; DELETE FROM public.kantoor_kettingsoorten WHERE soort = 'klantmail';

CREATE TABLE IF NOT EXISTS public.mail_leerlog (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    user_id         UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    concept_id      UUID NOT NULL UNIQUE REFERENCES public.mail_concepten(id) ON DELETE CASCADE,
    route           TEXT NOT NULL CHECK (route IN ('app', 'gmail')),
    map             TEXT NOT NULL CHECK (map IN ('aanvragen', 'offertes', 'facturen', 'vragen', 'overig', 'verstuurd')),
    verschil        TEXT NOT NULL CHECK (verschil IN ('ongewijzigd', 'ingevuld', 'bijgeschaafd', 'herschreven', 'niet_gebruikt', 'onbekend')),
    geschrapt       TEXT[] NOT NULL DEFAULT '{}' CHECK (geschrapt <@ ARRAY['korting', 'prijs', 'beschikbaarheid', 'allergie']::TEXT[]),
    toegevoegd      TEXT[] NOT NULL DEFAULT '{}' CHECK (toegevoegd <@ ARRAY['korting', 'prijs', 'beschikbaarheid', 'allergie']::TEXT[]),
    bedrag_anders   BOOLEAN NOT NULL DEFAULT false,
    controle        TEXT NOT NULL CHECK (controle IN ('niet_gedraaid', 'niets_te_controleren', 'klopt', 'uit_gesprek', 'let_op')),
    oordeel         TEXT CHECK (oordeel IN ('terecht', 'onterecht')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mail_leerlog_lijst_idx ON public.mail_leerlog (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS mail_leerlog_org_idx ON public.mail_leerlog (organization_id);

ALTER TABLE public.mail_leerlog ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mail_leerlog FROM anon, authenticated;
GRANT SELECT ON public.mail_leerlog TO authenticated;
GRANT ALL ON public.mail_leerlog TO service_role;

DROP POLICY IF EXISTS mail_leerlog_lezen ON public.mail_leerlog;
CREATE POLICY mail_leerlog_lezen ON public.mail_leerlog FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

COMMENT ON TABLE public.mail_leerlog IS 'Per conceptmail: wat er veranderde voordat hij wegging, in vaste woorden. Bevat nooit mailtekst.';

-- De regel onder een concept is pas te zien als deze schakelaar op echt staat. Zonder deze rij is hij ook uit.
INSERT INTO public.kantoor_kettingsoorten (soort, modus, notitie)
VALUES ('klantmail', 'schaduw', 'Controleregel boven Versturen in Mail')
ON CONFLICT (soort) DO NOTHING;
