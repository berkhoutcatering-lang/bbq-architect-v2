/**
 * Maakt SQL die de bieren van de website compleet in de winkel zet, zodat de site ze voortaan uit BBQ Architect kan lezen.
 * Schrijft zelf niets naar een database.
 *
 *   node --import tsx scripts/studio/vul-sitebieren.ts <sitebieren.json> <org-id> > site.sql
 *
 * Invoer: { bieren: [{ slug, alcohol_pct, kenmerken, allergenen, ingredienten, kaart_goed, foto, live, volgorde }], eraf: [slug] }.
 * Allergenen en ingrediënten zijn die van de site en vullen alleen een leeg vak. De prijs verandert nooit: die van de kassa geldt.
 * `eraf`: staat in de winkel als live, maar niet op de site. Die gaan van live naar concept, met het merk "met opzet uit".
 */
import { readFileSync } from 'node:fs';
import { bierKenmerkenSchema, fotoOpslagSchema } from '../../src/lib/winkel/productsoorten';

interface Sitebier {
    slug: string; alcohol_pct: number | null; kenmerken: unknown; allergenen: string[] | null; ingredienten: string[] | null;
    kaart_goed: boolean; foto: unknown | null; live: boolean; volgorde: number;
}
const [, , pad, org] = process.argv;
if (!pad || !/^[0-9a-f-]{36}$/.test(org ?? '')) throw new Error('gebruik: vul-sitebieren.ts <sitebieren.json> <org-id>');

const { bieren, eraf } = JSON.parse(readFileSync(pad, 'utf8')) as { bieren: Sitebier[]; eraf: string[] };
for (const b of bieren) {
    const k = bierKenmerkenSchema.parse(b.kenmerken);
    if (!k.proefkaart || !k.verpakking) throw new Error(`${b.slug}: proefkaart of verpakking mist`);
    b.kenmerken = k;
    if (b.foto) b.foto = fotoOpslagSchema.parse({ ...(b.foto as object), basis: `${org}/${b.slug}-v1` });
    if (b.live && b.alcohol_pct == null) throw new Error(`${b.slug}: live vraagt een alcoholpercentage`);
}
const dubbel = eraf.filter((s) => bieren.some((b) => b.slug === s));
if (dubbel.length || new Set(bieren.map((b) => b.slug)).size !== bieren.length) throw new Error(`dubbel in de lijst: ${dubbel.join(', ')}`);
const json = JSON.stringify({ bieren, eraf });
if (json.includes('$site$')) throw new Error('de tekst botst met het aanhalingsteken van de SQL');

process.stdout.write(`-- Gemaakt met scripts/studio/vul-sitebieren.ts. ${bieren.length} bieren gelijk met de site, ${eraf.length} van de site af. In één transactie: alles of niets.
SET LOCAL lock_timeout = '3s';
DO $vul$
DECLARE
    v_org UUID := '${org}';
    d JSONB := $site$${json}$site$;
    b JSONB;
    s TEXT;
    p public.winkel_producten;
    v_pct NUMERIC;
BEGIN
    FOR b IN SELECT * FROM jsonb_array_elements(d -> 'bieren') LOOP
        SELECT * INTO p FROM public.winkel_producten WHERE organization_id = v_org AND slug = b ->> 'slug' AND type = 'bier' AND actief FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'bier % niet gevonden', b ->> 'slug'; END IF;
        IF p.goedgekeurd -> 'uit' IS NOT NULL THEN RAISE EXCEPTION '% is met opzet van de site', p.slug; END IF;
        v_pct := COALESCE((b ->> 'alcohol_pct')::NUMERIC, p.alcohol_pct);
        IF (v_pct > 0.5) IS DISTINCT FROM p.alcohol AND v_pct IS NOT NULL THEN RAISE EXCEPTION '%: alcohol ja of nee klopt niet', p.slug; END IF;
        IF (b ->> 'live')::BOOLEAN AND NOT EXISTS (
            SELECT 1 FROM public.winkel_artikelen a WHERE a.organization_id = v_org AND a.actief AND a.prijs_cents IS NOT NULL AND b ->> 'slug' IN (a.website_slug, a.slug)
        ) THEN RAISE EXCEPTION '%: geen prijs op de kassa', p.slug; END IF;

        UPDATE public.winkel_producten SET
               kenmerken = b -> 'kenmerken',
               alcohol_pct = v_pct,
               allergenen = CASE WHEN COALESCE(cardinality(p.allergenen), 0) = 0 AND jsonb_typeof(b -> 'allergenen') = 'array' THEN ARRAY(SELECT jsonb_array_elements_text(b -> 'allergenen')) ELSE p.allergenen END,
               ingredienten = CASE WHEN COALESCE(cardinality(p.ingredienten), 0) = 0 AND jsonb_typeof(b -> 'ingredienten') = 'array' THEN ARRAY(SELECT jsonb_array_elements_text(b -> 'ingredienten')) ELSE p.ingredienten END,
               foto = COALESCE(p.foto, NULLIF(b -> 'foto', 'null'::JSONB)),
               pagina_volgorde = COALESCE(p.pagina_volgorde, (b ->> 'volgorde')::INT),
               pagina_status = CASE WHEN (b ->> 'live')::BOOLEAN THEN 'live' ELSE p.pagina_status END,
               goedgekeurd = CASE WHEN (b ->> 'kaart_goed')::BOOLEAN AND p.goedgekeurd -> 'proefkaart' IS NULL
                                  THEN COALESCE(p.goedgekeurd, '{}'::JSONB) || jsonb_build_object('proefkaart', jsonb_build_object('door', 'website', 'op', now()))
                                  ELSE COALESCE(p.goedgekeurd, '{}'::JSONB) END
         WHERE id = p.id;
    END LOOP;

    FOR s IN SELECT * FROM jsonb_array_elements_text(d -> 'eraf') LOOP
        UPDATE public.winkel_producten SET pagina_status = 'concept',
               goedgekeurd = COALESCE(goedgekeurd, '{}'::JSONB) || jsonb_build_object('uit', jsonb_build_object('door', 'website', 'op', now()))
         WHERE organization_id = v_org AND slug = s AND type = 'bier' AND pagina_status = 'live';
        IF NOT FOUND THEN RAISE EXCEPTION '% staat niet live', s; END IF;
    END LOOP;
END $vul$;
`);
