-- Mail: alleen de server schrijft in de mailtabellen.
--
-- De eerste versie (20261208120000) liet een ingelogde gebruiker zijn eigen rijen wijzigen.
-- Daarmee kon iemand organization_id op zijn mailrij omzetten naar een andere organisatie, of een
-- mail zelf op "afgehandeld" of "open" zetten buiten de app om. De app schrijft overal met de
-- serversleutel (gefilterd op de ingelogde gebruiker); lezen blijft via de eigen-rijen-regel.
--
-- Veilig om vaker te draaien. Terugdraaien: GRANT UPDATE … TO authenticated en de vier
-- *_wijzigen-regels uit 20261208120000 opnieuw aanmaken.

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.mail_berichten, public.mail_concepten, public.mail_stand, public.mail_regels FROM authenticated;

DROP POLICY IF EXISTS mail_berichten_wijzigen ON public.mail_berichten;
DROP POLICY IF EXISTS mail_concepten_wijzigen ON public.mail_concepten;
DROP POLICY IF EXISTS mail_stand_wijzigen ON public.mail_stand;
DROP POLICY IF EXISTS mail_regels_wijzigen ON public.mail_regels;
