-- Uitsluitend een lokale repetitie. Nooit opnemen in supabase/migrations.
-- De proef maakt eerst een afgeschermde in-memory database met testgegevens.
BEGIN;
DO $controle$
BEGIN
    IF current_setting('hopbites.lokale_proef', true) IS DISTINCT FROM 'alleen-testdata' THEN
        RAISE EXCEPTION 'Gebruik de geïsoleerde proef uit deze map';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_proc p
         WHERE p.oid = to_regprocedure('public.winkel_vrij_artikelen(uuid)')
           AND p.provolatile = 's' AND NOT p.prosecdef
           AND p.proconfig = ARRAY['search_path=public, pg_temp']
           AND position('per_kiesvak AS (' IN p.prosrc) > 0
           AND position('floor(round(pr.pvrij / q.per_stuk, 3))' IN p.prosrc) > 0
    ) THEN
        RAISE EXCEPTION 'Verwachte referentiefunctie met keuzevakken ontbreekt';
    END IF;
END $controle$;

CREATE OR REPLACE FUNCTION public.winkel_vrij_artikelen(p_org uuid)
 RETURNS TABLE(artikel_id uuid, slug text, vrij integer, beperkend_product_id uuid, bijgehouden boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
    PERFORM private.vereis_org(p_org);

    RETURN QUERY
    WITH RECURSIVE art AS (
        SELECT a.id AS aid, a.slug AS aslug, a.voorraad AS quotum
          FROM public.winkel_artikelen a
         WHERE a.organization_id = p_org
    ),
    prod AS (
        SELECT vp.product_id AS pid, vp.vrij AS pvrij
          FROM public.winkel_vrij_producten(p_org) vp
    ),
    optie_telling AS (
        SELECT o.slot_id AS sid, COUNT(*) AS n, array_agg(o.product_id ORDER BY o.product_id) AS pids
          FROM public.winkel_slot_opties o
         WHERE o.organization_id = p_org
         GROUP BY o.slot_id
    ),
    leeg AS (
        SELECT DISTINCT s.artikel_id AS aid
          FROM public.winkel_artikel_slots s
          JOIN art ON art.aid = s.artikel_id
          LEFT JOIN optie_telling ot ON ot.sid = s.id
         WHERE (s.keuze = 'vast' AND s.standaard_product_id IS NULL)
            OR (s.keuze = 'kies' AND COALESCE(ot.n, 0) < CASE WHEN s.verschillend THEN s.keuzes ELSE 1 END)
    ),
    vraag AS (
        SELECT s.artikel_id AS aid, s.standaard_product_id AS pid,
               SUM(s.hoeveelheid) AS per_stuk, MIN(s.volgorde) AS eerste
          FROM public.winkel_artikel_slots s
          JOIN art ON art.aid = s.artikel_id
         WHERE s.keuze = 'vast' AND s.standaard_product_id IS NOT NULL
         GROUP BY s.artikel_id, s.standaard_product_id
    ),
    per_product AS (
        SELECT q.aid, q.pid, q.eerste, false AS kies,
               -- div kapt af naar nul. Bij een negatief restant blijft de grootste
               -- achterstand het beperkende product, ook voordat we op nul begrenzen.
               div(pr.pvrij, q.per_stuk)
                 - CASE WHEN pr.pvrij < 0 AND mod(pr.pvrij, q.per_stuk) <> 0 THEN 1 ELSE 0 END AS n
          FROM vraag q
          JOIN prod pr ON pr.pid = q.pid
         WHERE pr.pvrij IS NOT NULL
    ),
    vakgroepen AS (
        -- Identieke vakken kunnen dezelfde voorraad verdelen. Voor twee
        -- identieke vakken per doos halveren we het aantal vulbare vakken.
        SELECT s.artikel_id AS aid, MIN(s.volgorde) AS eerste,
               s.keuzes, s.verschillend, s.hoeveelheid, ot.pids,
               (array_agg(s.id ORDER BY s.id))[1] AS sid, COUNT(*) AS vakken
          FROM public.winkel_artikel_slots s
          JOIN art ON art.aid = s.artikel_id
          JOIN optie_telling ot ON ot.sid = s.id
         WHERE s.keuze = 'kies'
         GROUP BY s.artikel_id, s.keuzes, s.verschillend, s.hoeveelheid, ot.pids
    ),
    opties AS (
        -- Uniek per (slot_id, product_id). Restjes van verschillende producten
        -- vormen geen hele portie. Een niet bijgehouden optie houdt het vak open.
        SELECT s.aid, s.sid, s.eerste, s.vakken, s.keuzes, s.verschillend,
               s.hoeveelheid, o.product_id AS pid, pr.pvrij,
               div(GREATEST(pr.pvrij, 0), s.hoeveelheid) AS porties,
               bool_and(pr.pvrij IS NOT NULL) OVER (PARTITION BY s.sid) AS bekend
          FROM vakgroepen s
          CROSS JOIN LATERAL unnest(s.pids) AS o(product_id)
          LEFT JOIN prod pr ON pr.pid = o.product_id
    ),
    gedeeld AS (
        -- Voorraad kan in meerdere vakken terugkomen. Voor elk gedeeld product
        -- berekenen we hoeveel dozen zelfs bij de grootste afname zouden passen.
        SELECT v.aid, v.pid,
               div(GREATEST(MAX(v.pvrij), 0),
                   COALESCE(q.per_stuk, 0) +
                   SUM(v.hoeveelheid * v.vakken * CASE WHEN v.verschillend THEN 1 ELSE v.keuzes END)) AS zeker
          FROM opties v
          LEFT JOIN vraag q ON q.aid = v.aid AND q.pid = v.pid
         WHERE v.pvrij IS NOT NULL
         GROUP BY v.aid, v.pid, q.per_stuk
        HAVING COUNT(*) > 1 OR q.per_stuk IS NOT NULL
    ),
    eenvoudig AS (
        -- Voor kleine groepen met dezelfde portiegrootte
        -- kunnen we exact rekenen. Beperk de deelverzamelingen tot 2^6 - 1.
        SELECT v.aid
          FROM opties v
          LEFT JOIN vraag q ON q.aid = v.aid AND q.pid = v.pid
         WHERE EXISTS (SELECT 1 FROM gedeeld g WHERE g.aid = v.aid)
         GROUP BY v.aid
        HAVING COUNT(DISTINCT v.sid) <= 6 AND MIN(v.hoeveelheid) = MAX(v.hoeveelheid)
           AND bool_and(v.bekend
                        AND mod(COALESCE(q.per_stuk, 0), v.hoeveelheid) = 0)
    ),
    genummerd AS (
        SELECT v.*, row_number() OVER (PARTITION BY v.aid ORDER BY v.sid)::int AS nr,
               count(*) OVER (PARTITION BY v.aid)::int AS totaal
          FROM vakgroepen v JOIN eenvoudig e ON e.aid = v.aid
    ),
    deelgroepen AS (
        SELECT v.aid, m.masker, array_agg(v.sid) AS ids, SUM(v.vakken * v.keuzes) AS nodig
          FROM genummerd v
          CROSS JOIN LATERAL generate_series(1, (1 << v.totaal) - 1) m(masker)
         WHERE (m.masker & (1 << (v.nr - 1))) <> 0
         GROUP BY v.aid, m.masker
    ),
    deelproducten AS (
        -- Voor iedere deelgroep moeten alle gevraagde porties passen in de
        -- gezamenlijke opties. Tel een product één keer en betaal de vaste
        -- afname uit diezelfde voorraad (voorwaarde van Hall).
        SELECT g.aid, g.masker, g.nodig, v.pid, v.porties,
               div(COALESCE(q.per_stuk, 0), v.hoeveelheid) AS vast,
               CASE WHEN bool_and(v.verschillend) THEN SUM(v.vakken) END AS maximum
          FROM deelgroepen g
          JOIN opties v ON v.aid = g.aid AND v.sid = ANY(g.ids)
          LEFT JOIN vraag q ON q.aid = v.aid AND q.pid = v.pid
         GROUP BY g.aid, g.masker, g.nodig, v.pid, v.porties, q.per_stuk, v.hoeveelheid
    ),
    deelgrenzen AS (
        -- Een product met een maximum levert per doos hooguit dat maximum
        -- plus de vaste afname. Laat in die volgorde de ruimste voorraden weg.
        -- Onbegrensde opties blijven altijd meetellen. Gehele drempels volstaan
        -- omdat alleen hele dozen worden toegezegd.
        SELECT d.aid, d.masker,
               SUM(d.porties) OVER (PARTITION BY d.aid, d.masker)
                   - COALESCE(SUM(d.porties) FILTER (WHERE d.maximum IS NOT NULL) OVER (
                       w ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS rest,
               d.nodig + SUM(d.vast) OVER (PARTITION BY d.aid, d.masker)
                   - COALESCE(SUM(d.vast + d.maximum) OVER (
                       w ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS vereist
          FROM deelproducten d
        WINDOW w AS (PARTITION BY d.aid, d.masker
                     ORDER BY div(d.porties, d.vast + d.maximum) DESC NULLS LAST, d.pid)
    ),
    per_deelgroep AS (
        SELECT aid, masker, MIN(div(rest, vereist)) AS n
          FROM deelgrenzen
         WHERE vereist > 0
         GROUP BY aid, masker
    ),
    maten AS (
        SELECT v.*,
               lag(v.hoeveelheid) OVER (PARTITION BY v.aid ORDER BY v.hoeveelheid) AS kleiner,
               SUM(v.hoeveelheid * v.vakken * v.keuzes) OVER (
                   PARTITION BY v.aid ORDER BY v.hoeveelheid DESC
                   RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS nodig
          FROM vakgroepen v
         WHERE EXISTS (SELECT 1 FROM gedeeld g WHERE g.aid = v.aid)
           AND NOT EXISTS (SELECT 1 FROM eenvoudig e WHERE e.aid = v.aid)
    ),
    stapelbaar AS (
        -- Dezelfde opties in alle vakken met in elkaar passende porties.
        -- Eerst de grootste porties vullen. Elke grote portie kost dan overal
        -- evenveel hele kleine porties. Geen vaste afname uit diezelfde opties.
        SELECT m.aid
          FROM maten m
         WHERE NOT EXISTS (SELECT 1 FROM opties o JOIN vraag q ON q.aid = o.aid AND q.pid = o.pid
                            WHERE o.aid = m.aid)
           AND NOT EXISTS (SELECT 1 FROM opties o WHERE o.aid = m.aid AND NOT o.bekend)
         GROUP BY m.aid
        HAVING COUNT(DISTINCT m.pids) = 1 AND bool_and(NOT m.verschillend OR m.keuzes = 1)
           AND bool_and(m.kleiner IS NULL OR mod(m.hoeveelheid, m.kleiner) = 0)
    ),
    per_maat AS (
        SELECT v.aid, v.sid, div(SUM(v.porties), div(m.nodig, m.hoeveelheid)) AS n
          FROM opties v
          JOIN stapelbaar t ON t.aid = v.aid
          JOIN maten m ON m.sid = v.sid
         GROUP BY v.aid, v.sid, m.nodig, m.hoeveelheid
    ),
    eigen_voorraad AS (
        -- Twee groepen die één product delen. Gebruik eerst de producten
        -- die uitsluitend binnen de eigen groep passen. Alleen de ontbrekende
        -- porties moeten dan nog uit de gedeelde voorraad komen.
        SELECT v.aid, v.sid, v.hoeveelheid * v.keuzes * v.vakken AS vraag,
               COALESCE(SUM(v.porties * v.hoeveelheid) FILTER (WHERE g.pid IS NULL), 0) AS eigen,
               MAX(v.pvrij) FILTER (WHERE g.pid IS NOT NULL) AS samen,
               COALESCE(MAX(q.per_stuk), 0) AS vast
          FROM opties v
          LEFT JOIN gedeeld g ON g.aid = v.aid AND g.pid = v.pid
          LEFT JOIN vraag q ON q.aid = v.aid AND q.pid = v.pid
         WHERE v.aid IN (SELECT aid FROM gedeeld GROUP BY aid HAVING COUNT(*) = 1)
           AND v.aid IN (SELECT aid FROM vakgroepen GROUP BY aid HAVING COUNT(*) = 2)
           AND NOT EXISTS (SELECT 1 FROM eenvoudig e WHERE e.aid = v.aid)
           AND NOT EXISTS (SELECT 1 FROM stapelbaar t WHERE t.aid = v.aid)
         GROUP BY v.aid, v.sid, v.hoeveelheid, v.keuzes, v.vakken
        HAVING bool_and(v.bekend AND (NOT v.verschillend OR v.keuzes = 1))
           AND COUNT(g.pid) = 1
    ),
    tweetal AS (
        -- De gedeelde voorraad moet zowel het tekort van ieder afzonderlijk
        -- als het gezamenlijke tekort kunnen aanvullen, naast de vaste vraag.
        SELECT aid, LEAST(MIN(div(GREATEST(samen, 0) + eigen, vraag + vast)),
                          div(GREATEST(MAX(samen), 0) + SUM(eigen), SUM(vraag) + MAX(vast))) AS n
          FROM eigen_voorraad
         GROUP BY aid
        HAVING COUNT(*) = 2
    ),
    verdeling AS (
        -- Tweede scenario alleen voor artikelen met overlap. We laten gedeelde
        -- producten daar volledig vrij voor de vaste vakken.
        SELECT v.aid, v.sid, v.eerste, v.vakken, v.keuzes, v.verschillend, v.pid, z.zonder,
               CASE WHEN z.zonder AND g.pid IS NOT NULL THEN 0 ELSE v.porties END AS aantal
          FROM opties v
          LEFT JOIN gedeeld g ON (g.aid, g.pid) = (v.aid, v.pid)
          CROSS JOIN (VALUES (false), (true)) z(zonder)
         WHERE v.bekend AND NOT EXISTS (SELECT 1 FROM eenvoudig e WHERE e.aid = v.aid)
           AND NOT EXISTS (SELECT 1 FROM stapelbaar t WHERE t.aid = v.aid)
           AND NOT EXISTS (SELECT 1 FROM tweetal t WHERE t.aid = v.aid)
           AND (NOT z.zonder OR EXISTS (SELECT 1 FROM gedeeld h WHERE h.aid = v.aid))
    ),
    rang AS (
        SELECT v.*, row_number() OVER w - 1 AS weggelaten,
               SUM(v.aantal) OVER (w ROWS BETWEEN CURRENT ROW AND UNBOUNDED FOLLOWING) AS rest
          FROM verdeling v
        WINDOW w AS (PARTITION BY v.sid, v.zonder ORDER BY v.aantal DESC, v.pid)
    ),
    per_kiesvak AS (
        -- Bij k verschillende producten moeten na weglaten van de i grootste
        -- voorraden nog k-i porties per doos uit de overige producten komen.
        -- Zonder variatie-eis is alleen de totale portievoorraad bepalend.
        SELECT r.aid, r.sid, r.eerste, r.zonder,
               MIN(div(r.rest, r.vakken * (r.keuzes - r.weggelaten))) AS n
          FROM rang r
         WHERE r.weggelaten < CASE WHEN r.verschillend THEN r.keuzes ELSE 1 END
         GROUP BY r.aid, r.sid, r.eerste, r.zonder
    ),
    ring_kandidaten AS (
        -- Elke grondstof van een gesloten ring hoort bij exact twee vakken.
        -- Hoogstens zes vakken, twee opties per vak en één portie per keuze.
        SELECT k.aid, (array_agg(v.sid ORDER BY v.sid))[1] AS beginvak,
               COUNT(*) AS lengte, MIN(k.n) AS bovengrens
          FROM per_kiesvak k
          JOIN vakgroepen v ON v.sid = k.sid
         WHERE NOT k.zonder AND NOT EXISTS (SELECT 1 FROM vraag q WHERE q.aid = k.aid)
         GROUP BY k.aid
        HAVING COUNT(*) BETWEEN 3 AND 6 AND MIN(k.n) <= 24
           AND COUNT(*) = (SELECT COUNT(*) FROM vakgroepen alle WHERE alle.aid = k.aid)
           AND bool_and(v.keuzes = 1 AND v.vakken = 1 AND cardinality(v.pids) = 2)
           AND NOT EXISTS (SELECT 1 FROM opties o WHERE o.aid = k.aid GROUP BY o.pid HAVING COUNT(*) <> 2)
    ),
    kanten AS (
        -- Beide looprichtingen per vak. Een eenmaal afgelegd vak valt af.
        SELECT a.aid, a.sid, a.pid AS links, b.pid AS rechts, a.hoeveelheid AS maat,
               GREATEST(a.pvrij, 0) AS vrij_links, GREATEST(b.pvrij, 0) AS vrij_rechts
          FROM opties a JOIN ring_kandidaten k ON k.aid = a.aid
          JOIN opties b ON b.sid = a.sid AND b.pid <> a.pid
    ),
    rondgang AS (
        -- Probeer hooguit 325 verdelingen van het eerste vak. Gebruik daarna
        -- telkens eerst het restant van de vorige grondstof. Die komt verderop
        -- nooit terug. Bewaar het beginrestant voor het sluiten van de ring.
        SELECT v.aid, t.n, k.lengte, ARRAY[v.sid] AS gehad, v.links AS startpid,
               v.vrij_links - u.aantal * v.maat AS beginrest, v.rechts AS pid,
               v.vrij_rechts - (t.n - u.aantal) * v.maat AS over
          FROM ring_kandidaten k JOIN kanten v ON v.sid = k.beginvak
          CROSS JOIN LATERAL generate_series(0, LEAST(k.bovengrens, 24)::int) AS t(n)
          CROSS JOIN LATERAL generate_series(0, t.n) AS u(aantal)
         WHERE v.links < v.rechts AND u.aantal * v.maat <= v.vrij_links
           AND (t.n - u.aantal) * v.maat <= v.vrij_rechts
        UNION ALL
        SELECT r.aid, r.n, r.lengte, r.gehad || v.sid, r.startpid, r.beginrest, v.rechts,
               CASE WHEN v.rechts = r.startpid THEN r.beginrest ELSE v.vrij_rechts END
                   - GREATEST(r.n - div(r.over, v.maat), 0) * v.maat
          FROM rondgang r JOIN kanten v ON v.aid = r.aid AND v.links = r.pid
         WHERE r.over >= 0 AND r.pid <> r.startpid AND v.sid <> ALL(r.gehad)
           AND cardinality(r.gehad) < r.lengte
    ),
    ring AS (
        -- Twee losse ringen mogen niet als één pakket worden geteld.
        SELECT aid, MAX(n) AS n FROM rondgang
         WHERE pid = startpid AND over >= 0 AND cardinality(gehad) = lengte
         GROUP BY aid
    ),
    keuzegrens AS (
        -- Per artikel het beste van twee veilige scenario's. Dezelfde voorraad
        -- wordt hierdoor nooit twee keer toegekend binnen de getelde vakken.
        -- Bij overlap kan een betere verdeling bestaan dan deze ondergrens.
        SELECT k.aid, NULL::uuid AS pid, MIN(k.eerste) AS eerste, true AS kies,
               CASE WHEN d.n IS NOT NULL THEN d.n
                    WHEN g.zeker IS NULL THEN MIN(k.n)
                    ELSE LEAST(MIN(k.n) FILTER (WHERE NOT k.zonder),
                               GREATEST(g.zeker, MIN(k.n) FILTER (WHERE k.zonder))) END AS n
          FROM per_kiesvak k
          LEFT JOIN (SELECT aid, MIN(zeker) AS zeker FROM gedeeld GROUP BY aid) g ON g.aid = k.aid
          LEFT JOIN ring d ON d.aid = k.aid
         GROUP BY k.aid, g.zeker, d.n
        UNION ALL
        SELECT d.aid, NULL::uuid, 0, true, MIN(d.n)
          FROM per_deelgroep d
         GROUP BY d.aid
        UNION ALL
        SELECT m.aid, NULL::uuid, 0, true, MIN(m.n)
          FROM per_maat m
         GROUP BY m.aid
        UNION ALL
        SELECT t.aid, NULL::uuid, 0, true, t.n FROM tweetal t
    ),
    onderdelen AS (
        SELECT DISTINCT ON (x.aid) x.aid, x.pid, x.n
          FROM (SELECT * FROM per_product UNION ALL SELECT * FROM keuzegrens) x
         ORDER BY x.aid, x.n, x.kies, x.eerste, x.pid
    ),
    quotum_bezet AS (
        SELECT r.artikel_id AS aid, SUM(r.voorraad_eenheden)::NUMERIC AS n
          FROM public.winkel_order_regels r
          JOIN public.winkel_orders o ON o.id = r.order_id
         WHERE r.artikel_id IN (SELECT art.aid FROM art WHERE art.quotum IS NOT NULL)
           AND (o.status = 'betaald' OR (o.status = 'wacht' AND o.reservering_tot > now()))
         GROUP BY r.artikel_id
    ),
    grenzen AS (
        SELECT art.aid, art.aslug,
               CASE WHEN l.aid IS NOT NULL THEN 0::NUMERIC
                    WHEN od.aid IS NULL THEN NULL
                    ELSE GREATEST(od.n, 0) END                                   AS uit_onderdelen,
               CASE WHEN art.quotum IS NULL THEN NULL
                    ELSE GREATEST(art.quotum - COALESCE(qb.n, 0), 0) END          AS uit_quotum,
               CASE WHEN l.aid IS NULL THEN od.pid END                           AS kandidaat
          FROM art
          LEFT JOIN leeg l          ON l.aid = art.aid
          LEFT JOIN onderdelen od   ON od.aid = art.aid
          LEFT JOIN quotum_bezet qb ON qb.aid = art.aid
    )
    SELECT g.aid,
           g.aslug,
           CASE WHEN g.uit_onderdelen IS NOT NULL OR g.uit_quotum IS NOT NULL
                THEN LEAST(g.uit_onderdelen, g.uit_quotum, 2147483647)::INTEGER END,
           CASE WHEN g.kandidaat IS NOT NULL AND (g.uit_quotum IS NULL OR g.uit_onderdelen <= g.uit_quotum)
                THEN g.kandidaat END,
           (g.uit_onderdelen IS NOT NULL OR g.uit_quotum IS NOT NULL)
      FROM grenzen g
     ORDER BY g.aslug, g.aid;
END $function$;

-- Hier controleert proef.mjs de nieuwe uitkomst.
ROLLBACK;
