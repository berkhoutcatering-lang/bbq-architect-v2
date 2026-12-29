/**
 * Maakt van een lijst bieren (JSON) één SQL-bestand dat de gegevens in de winkel zet. Schrijft zelf niets naar een database.
 *
 *   node --import tsx scripts/studio/vul-bieren.ts <bieren.json> <org-id> > vul.sql
 *
 * Per bier: { slug, naam, alcohol_pct, kenmerken, lekker_bij?, etiket?, markt? }. naam is de naam zoals hij in de winkel staat.
 * Allergenen, ingrediënten, barcode en prijs zet dit script nooit. Klopt er iets niet (verboden woord, ander percentage, geen
 * bier gevonden), dan stopt het, of de SQL draait alles terug.
 */
import { readFileSync } from 'node:fs';
import { sleutel } from '../../src/lib/kantoor/drankketen';
import { tekstFouten } from '../../src/lib/kantoor/paspoort/agents';
import { bierKenmerkenSchema } from '../../src/lib/winkel/productsoorten';

interface Bier {
    slug: string; naam: string; alcohol_pct: number; kenmerken: unknown; lekker_bij?: string;
    etiket?: { soort: 'blik' | 'fles'; basis: string | null; pad: string };
    markt?: { winkel: string; url: string; prijs_cents: number; inhoud_cl: number }[];
}
/** Hoogte en doorsnee in cm, zoals bij de basisblikken in public/studio/basis. */
const MATEN: Record<string, [number, number]> = { '33-bedrukt': [11.5, 6.6], '44-bedrukt': [15, 6.6], '44-papier': [15, 6.6], '50-bedrukt': [16.8, 6.6], 'sleek-bedrukt': [14.5, 5.8], 'sleek-papier': [14.5, 5.8] };
const FLES: [number, number] = [23, 6.1];

const [, , pad, org] = process.argv;
if (!pad || !/^[0-9a-f-]{36}$/.test(org ?? '')) throw new Error('gebruik: vul-bieren.ts <bieren.json> <org-id>');

const bieren = (JSON.parse(readFileSync(pad, 'utf8')) as Bier[]).map((b) => {
    const k = bierKenmerkenSchema.parse(b.kenmerken), p = k.proefkaart, fout: string[] = [];
    if (p) {
        fout.push(...tekstFouten([p.smaak, p.brouwerij, p.oorsprong, b.lekker_bij ?? ''].join(' ')));
        for (const v of ['smaak', 'brouwerij', 'oorsprong'] as const) if (p[v].length < 30 || p[v].length > 450) fout.push(`${v}: ${p[v].length} tekens`);
    }
    if (b.etiket?.basis && !MATEN[b.etiket.basis]) fout.push('onbekend basisblik');
    if (b.etiket && !k.verpakking) fout.push('een etiket zonder verpakking');
    if (fout.length) throw new Error(`${b.slug}: ${fout.join(', ')}`);
    const [h, d] = b.etiket?.basis ? MATEN[b.etiket.basis] : FLES;
    return {
        slug: b.slug, naam: b.naam, pct: b.alcohol_pct, kenmerken: k, lekker_bij: b.lekker_bij ?? null,
        etiket: b.etiket ? { ...b.etiket, cl: k.verpakking!.cl, h, d } : null,
        markt: (b.markt ?? []).map((m) => ({ bier: sleutel(b.naam), winkel: m.winkel, url: m.url, prijs_cents: m.prijs_cents, inhoud_cl: m.inhoud_cl })),
    };
});
const json = JSON.stringify(bieren);
if (json.includes('$bieren$')) throw new Error('de tekst botst met het aanhalingsteken van de SQL');

process.stdout.write(`-- Gemaakt met scripts/studio/vul-bieren.ts. ${bieren.length} bieren. Draai dit in één transactie: alles of niets.
SET LOCAL lock_timeout = '3s';
DO $vul$
DECLARE
    v_org UUID := '${org}';
    b JSONB;
    p public.winkel_producten;
    v_art UUID;
    v_n INT;
BEGIN
    FOR b IN SELECT * FROM jsonb_array_elements($bieren$${json}$bieren$::JSONB) LOOP
        SELECT * INTO p FROM public.winkel_producten WHERE organization_id = v_org AND slug = b ->> 'slug' AND type = 'bier' AND actief FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'bier % niet gevonden', b ->> 'slug'; END IF;
        IF p.naam <> b ->> 'naam' THEN RAISE EXCEPTION '% heet bij ons %', p.slug, p.naam; END IF;
        IF p.alcohol_pct IS DISTINCT FROM (b ->> 'pct')::NUMERIC THEN RAISE EXCEPTION '%: bij ons % procent, in de lijst %', p.slug, p.alcohol_pct, b ->> 'pct'; END IF;
        IF p.pagina_status = 'live' THEN RAISE EXCEPTION '% staat al op de site', p.slug; END IF;

        UPDATE public.winkel_producten
           SET kenmerken = b -> 'kenmerken', lekker_bij = COALESCE(NULLIF(lekker_bij, ''), b ->> 'lekker_bij'), alcohol = p.alcohol_pct > 0.5, pagina_status = 'concept',
               goedgekeurd = COALESCE(goedgekeurd, '{}'::JSONB) || jsonb_build_object('proefkaart', jsonb_build_object('door', 'kantoor', 'op', now()))
         WHERE id = p.id;

        -- Het losse artikel op de kassa: één stuk van precies dit product.
        SELECT count(*), (array_agg(a.id))[1] INTO v_n, v_art
          FROM public.winkel_artikelen a JOIN public.winkel_artikel_slots s ON s.artikel_id = a.id
         WHERE a.organization_id = v_org AND s.standaard_product_id = p.id AND s.hoeveelheid = 1 AND s.per = 'stuk' AND 'toonbank' = ANY (a.kanalen)
           AND (SELECT count(*) FROM public.winkel_artikel_slots x WHERE x.artikel_id = a.id) = 1;
        IF v_n <> 1 THEN RAISE EXCEPTION '%: % losse artikelen op de kassa', p.slug, v_n; END IF;
        UPDATE public.winkel_artikelen SET alcohol = p.alcohol_pct > 0.5, slug = CASE WHEN publiek THEN slug ELSE p.slug END WHERE id = v_art;

        IF jsonb_typeof(b -> 'etiket') = 'object' THEN
            INSERT INTO public.studio_etiketten (organization_id, product_id, soort, basis, pad, inhoud_cl, hoogte_cm, diameter_cm, variant, stand)
            VALUES (v_org, p.id, b #>> '{etiket,soort}', b #>> '{etiket,basis}', b #>> '{etiket,pad}', (b #>> '{etiket,cl}')::NUMERIC,
                    (b #>> '{etiket,h}')::NUMERIC, (b #>> '{etiket,d}')::NUMERIC, 'EU', 'goedgekeurd')
            ON CONFLICT (product_id) DO NOTHING;
        END IF;

        INSERT INTO public.winkel_prijsbronnen (organization_id, bier, winkel, url, prijs_cents, inhoud_cl)
        SELECT v_org, m.bier, m.winkel, m.url, m.prijs_cents, m.inhoud_cl
          FROM jsonb_to_recordset(b -> 'markt') AS m(bier TEXT, winkel TEXT, url TEXT, prijs_cents INT, inhoud_cl NUMERIC)
        ON CONFLICT DO NOTHING;
    END LOOP;
END $vul$;
`);
