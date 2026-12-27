/**
 * Receptenkaarten: de toelichting bij een versie, de indeling per fase, opschalen, en het inladen
 * van uitgeschreven kaarten als concept. De kaarten zelf staan buiten git (docs/chef/kaarten/).
 */
import { getal, schaalRegel, type Schaalregel } from './rekenen';
import type { Stap, Versieregel } from './types';

export interface Notitie { kop: string; tekst: string }
/** `reden` van een versie: de eerste regel is de titel, daarna één regel per punt als "Kop: tekst". */
export function leesReden(reden: string | null): { titel: string | null; notities: Notitie[] } {
    const [titel, ...rest] = (reden ?? '').split('\n').map((r) => r.trim()).filter(Boolean);
    return { titel: titel ?? null, notities: rest.map((r) => { const m = /^([^:]{2,30}): (.+)$/.exec(r); return m ? { kop: m[1], tekst: m[2] } : { kop: '', tekst: r }; }) };
}

/** Regels bij elkaar per fase, in de volgorde van het recept. */
export function perFase<T extends Pick<Versieregel, 'fase' | 'volgorde'>>(regels: T[]): { fase: string | null; regels: T[] }[] {
    const uit: { fase: string | null; regels: T[] }[] = [];
    for (const r of [...regels].sort((a, b) => a.volgorde - b.volgorde)) {
        const groep = uit.find((g) => g.fase === r.fase);
        if (groep) groep.regels.push(r); else uit.push({ fase: r.fase, regels: [r] });
    }
    return uit;
}

/** Een ingetikt gewicht in kilo's als gram, of null als het geen bruikbaar gewicht is. */
export function kiloNaarGram(tekst: string | null | undefined): number | null {
    const n = getal(tekst);
    return n !== null && n > 0 && n <= 1000 ? n * 1000 : null;
}

export interface Geschaald { gram: number | null; perKilo: number | null; /** Schaalt niet vanzelf mee: dan staat hier het gewicht uit het recept. */ vast: number | null }
/** Hoeveel van deze regel bij een ander gewicht. Wat per bak gaat rekent de app niet om: het aantal bakken weet zij niet. */
export function opschalen(r: Pick<Versieregel, 'gram' | 'schaalregel'>, basisGram: number | null, naarGram: number | null): Geschaald {
    const perKilo = r.gram !== null && basisGram ? r.gram / basisGram * 1000 : null;
    if (!basisGram || !naarGram || naarGram === basisGram) return { gram: r.gram, perKilo, vast: null };
    const u = schaalRegel(r.gram, r.schaalregel as Schaalregel, { factor: naarGram / basisGram });
    return { gram: u.waarde, perKilo, vast: u.waarde === null ? r.gram : null };
}

/* ── Inladen ─────────────────────────────────────────────────────────────── */

export interface ReceptRegel { naam: string; gram: number | null; fase: string; functie: string | null; basis: string; schaalregel: string; zout_per_100g: number | null; ontbreekt: string | null }
export interface ReceptKaart {
    naam: string; belofte: string; kanaal: string; status: 'actief' | 'later'; volgorde: number; basis_gram: number; titel: string; notities: string[];
    verpakking: string | null; thuis: string | null; stappen: Stap[]; bron: string | null; regels: ReceptRegel[];
}
const BELOOFT = /houdbaar|\bTHT\b|\bTGT\b|ten minste|te gebruiken tot|\b(vrij van|allergeenvrij|glutenvrij|lactosevrij|notenvrij)\b|allergen/i;

/** Eén kaart nakijken. Geeft de fouten terug; een kaart met een fout wordt niet geladen. */
export function keurRecept(k: ReceptKaart): string[] {
    const fout: string[] = [];
    if (!k.naam?.trim() || k.naam.length > 80) fout.push('naam ontbreekt of is te lang');
    if (!['actief', 'later'].includes(k.status)) fout.push('status klopt niet');
    if (!(k.basis_gram > 0)) fout.push('rekenbasis ontbreekt');
    if (!k.titel?.trim() || [k.titel, ...k.notities].some((n) => n.includes('\n'))) fout.push('titel of toelichting klopt niet');
    if (!k.stappen?.length || k.stappen.some((s) => !s.tekst?.trim())) fout.push('werkwijze ontbreekt');
    if (!k.regels?.length) fout.push('ingrediënten ontbreken');
    for (const r of k.regels ?? []) {
        if (!r.naam?.trim() || r.naam.length > 80) fout.push('ingrediënt zonder goede naam');
        if (r.gram === null ? !r.ontbreekt : !(r.gram > 0)) fout.push(`${r.naam}: gewicht klopt niet`);
        if (r.zout_per_100g !== null && !(r.zout_per_100g >= 0 && r.zout_per_100g <= 100)) fout.push(`${r.naam}: zout klopt niet`);
        if (!r.fase?.trim() || r.fase.length > 60 || (r.functie?.length ?? 0) > 120) fout.push(`${r.naam}: fase of taak klopt niet`);
    }
    if ((k.verpakking?.length ?? 0) > 200 || (k.thuis?.length ?? 0) > 1500) fout.push('verpakking of thuisuitleg is te lang');
    if (BELOOFT.test(JSON.stringify(k))) fout.push('belooft iets over houdbaarheid of allergenen; dat vult de chef nooit in');
    return fout;
}

const q = (v: string) => `'${v.replace(/'/g, "''")}'`;
/**
 * Alle kaarten in één transactie. Elke kaart wordt een product met één concept; vastleggen doet Mathijs.
 * Staat er al een product met die naam, dan blijft dat staan zoals het is. Een etiket is nooit gelezen.
 */
export function maakReceptSql(kaarten: ReceptKaart[], orgSlug: string, echt: boolean): string {
    const rij = kaarten.map((k) => ({ ...k, reden: [k.titel, ...k.notities].join('\n'), regels: k.regels.map((r, i) => ({ ...r, volgorde: i, ruw: r.gram === null ? null : String(r.gram).replace('.', ',') })) }));
    return `BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL standard_conforming_strings = on;
CREATE TEMP TABLE chef_uit (naam text, uitslag text) ON COMMIT DROP;
DO $recepten$
DECLARE v_org uuid; k jsonb; v_product uuid; v_versie uuid;
BEGIN
    SELECT id INTO STRICT v_org FROM public.organizations WHERE slug = ${q(orgSlug)};
    FOR k IN SELECT * FROM jsonb_array_elements(${q(JSON.stringify(rij))}::jsonb) LOOP
        IF EXISTS (SELECT 1 FROM public.chef_producten WHERE organization_id = v_org AND lower(btrim(naam)) = lower(btrim(k->>'naam'))) THEN
            INSERT INTO chef_uit VALUES (k->>'naam', 'stond er al'); CONTINUE;
        END IF;
        INSERT INTO public.chef_producten (organization_id, naam, belofte, kanaal, status, volgorde)
            VALUES (v_org, k->>'naam', k->>'belofte', k->>'kanaal', k->>'status', (k->>'volgorde')::int) RETURNING id INTO v_product;
        INSERT INTO public.chef_versies (organization_id, product_id, reden, basis_gram, stappen, verpakking, kanaal, thuis)
            VALUES (v_org, v_product, k->>'reden', (k->>'basis_gram')::numeric, k->'stappen', k->>'verpakking', k->>'kanaal', k->>'thuis') RETURNING id INTO v_versie;
        INSERT INTO public.chef_versieregels (organization_id, versie_id, volgorde, naam, ruw, gram, basis, fase, functie, schaalregel, zout_per_100g, ontbreekt)
            SELECT v_org, v_versie, r.volgorde, r.naam, r.ruw, r.gram, r.basis, r.fase, r.functie, r.schaalregel, r.zout_per_100g, r.ontbreekt
              FROM jsonb_to_recordset(k->'regels') AS r(volgorde int, naam text, ruw text, gram numeric, basis text, fase text, functie text, schaalregel text, zout_per_100g numeric, ontbreekt text);
        INSERT INTO public.chef_beweringen (organization_id, product_id, passage_id, verhouding, tekst)
            SELECT v_org, v_product, p.id, 'steunt', 'Hier komt het idee vandaan' FROM public.chef_passages p JOIN public.chef_bronnen b ON b.id = p.bron_id AND b.organization_id = v_org
             WHERE b.code = k->>'bron' AND p.soort = 'B';
        INSERT INTO chef_uit VALUES (k->>'naam', 'nieuw');
    END LOOP;
END $recepten$;
SELECT ${q(echt ? 'ECHT' : 'PROEF')} AS soort, count(*) FILTER (WHERE uitslag = 'nieuw') AS nieuw, count(*) FILTER (WHERE uitslag <> 'nieuw') AS stond_er_al FROM chef_uit;
${echt ? 'COMMIT' : 'ROLLBACK'};
`;
}
