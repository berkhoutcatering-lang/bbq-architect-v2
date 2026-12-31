-- Alleen lezen. Voer op een testdatabase uit vóór een nieuwe migratie.
-- Controleer eerst of de actuele functie nog dezelfde berekening bevat.
SELECT CASE
    WHEN to_regprocedure('public.winkel_vrij_artikelen(uuid)') IS NULL THEN 'functie ontbreekt'
    WHEN position('floor(round(pr.pvrij / q.per_stuk, 3))' IN
        pg_get_functiondef(to_regprocedure('public.winkel_vrij_artikelen(uuid)'))) > 0
        THEN 'oude berekening herkend'
    ELSE 'vergelijk de actieve definitie handmatig'
END AS controle;

-- Een lege uitkomst van de tweede query betekent geen afwijkingen in de
-- kandidaatregel. Dit bewijst nog niet dat de functie al bijgewerkt is.
WITH proef(vrij, nodig, verwacht) AS (
    VALUES (2499::numeric, 2500::numeric, 0), (2500, 2500, 1),
           (0.6, 0.2, 3), (0.599, 0.3, 1), (300, 200 + 200, 0),
           (400, 200 + 200, 1), (-1, 2500, 0), (0, 1, 0)
), uitkomst AS (
    SELECT *, GREATEST(0, div(vrij, nodig)) AS berekend FROM proef
)
SELECT * FROM uitkomst WHERE berekend IS DISTINCT FROM verwacht;
