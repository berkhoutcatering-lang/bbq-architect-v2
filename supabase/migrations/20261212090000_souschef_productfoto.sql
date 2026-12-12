-- Nieuw kaartje in de souschef: een foto uit het gesprek bij een product in de winkel zetten.
-- Alleen de lijst met toegestane soorten wordt een woord langer; bestaande rijen blijven geldig.
ALTER TABLE public.souschef_voorstellen DROP CONSTRAINT IF EXISTS souschef_voorstellen_soort;
ALTER TABLE public.souschef_voorstellen ADD CONSTRAINT souschef_voorstellen_soort
    CHECK (soort IN ('bestelling', 'klus', 'notitie', 'scherm', 'mailbon', 'productfoto'));
