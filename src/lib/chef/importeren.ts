/**
 * Kennis inladen: van invoerbestanden naar één SQL-bestand. De bestanden zelf staan buiten git,
 * want er staat receptuur in. Dezelfde SQL draait op de testdatabase en later op live; de
 * proefstand is dezelfde SQL met terugdraaien aan het eind.
 */
import { createHash } from 'node:crypto';
import type { KennisSoort, Sterkte } from './types';

export interface KaartPassage {
    nr: number; vindplaats: string; tekst: string; soort: KennisSoort; sterkte: Sterkte;
    dier: string | null; bereiding: string | null; beperking: string | null; trefwoorden: string;
}
export interface Kaart {
    code: string; versie: number; soort: string; titel: string; auteur: string | null; url: string | null; geraadpleegd_op: string | null; familie: string | null; passages: KaartPassage[];
}
const SOORTEN = ['recept', 'dossier', 'onderzoek', 'overheid', 'eigen', 'boek'];
const STERK: Record<KennisSoort, Sterkte[]> = { B: ['groen', 'oranje', 'officieel'], H: ['geen'], M: ['eigen'], S: ['eigen'] };

const tekst = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ') : null);

/** Eén kaart nakijken. Wat niet klopt is een fout met uitleg; er wordt niets stil verbeterd. */
export function leesKaart(ruw: unknown): { kaart: Kaart } | { fout: string } {
    const r = (ruw ?? {}) as Record<string, unknown>;
    const code = tekst(r.code)?.toUpperCase(), titel = tekst(r.titel);
    if (!code || !/^[A-Z0-9][A-Z0-9-]*$/.test(code)) return { fout: 'Kaart zonder geldige code.' };
    if (!titel) return { fout: `${code}: titel ontbreekt.` };
    const versie = r.versie === undefined ? 1 : Number(r.versie);
    if (!Number.isInteger(versie) || versie < 1) return { fout: `${code}: versie klopt niet.` };
    if (!SOORTEN.includes(String(r.soort))) return { fout: `${code}: onbekende soort bron.` };
    const url = tekst(r.url);
    if (url && !/^https:\/\/[^\s"'<>]+$/.test(url)) return { fout: `${code}: link klopt niet.` };
    const datum = tekst(r.geraadpleegd_op);
    if (datum && !/^\d{4}-\d{2}-\d{2}$/.test(datum)) return { fout: `${code}: datum klopt niet.` };
    if (!Array.isArray(r.passages) || r.passages.length === 0) return { fout: `${code}: geen passages.` };
    const passages: KaartPassage[] = [];
    const nrs = new Set<number>();
    for (const x of r.passages as Record<string, unknown>[]) {
        const nr = Number(x.nr), t = tekst(x.tekst), vind = tekst(x.vindplaats);
        const waar = `${code} nr ${x.nr}`;
        if (!Number.isInteger(nr) || nr < 1 || nrs.has(nr)) return { fout: `${waar}: nummer ontbreekt of is dubbel.` };
        if (!t || !vind) return { fout: `${waar}: tekst of vindplaats ontbreekt.` };
        const soort = x.soort as KennisSoort, sterkte = x.sterkte as Sterkte;
        if (!STERK[soort]?.includes(sterkte)) return { fout: `${waar}: ${String(x.soort)} met ${String(x.sterkte)} kan niet.` };
        nrs.add(nr);
        passages.push({ nr, vindplaats: vind, tekst: t, soort, sterkte, dier: tekst(x.dier)?.toLowerCase() ?? null, bereiding: tekst(x.bereiding)?.toLowerCase() ?? null, beperking: tekst(x.beperking), trefwoorden: tekst(x.trefwoorden) ?? '' });
    }
    passages.sort((a, b) => a.nr - b.nr);
    return { kaart: { code, versie, soort: String(r.soort), titel, auteur: tekst(r.auteur), url, geraadpleegd_op: datum, familie: tekst(r.familie), passages } };
}

/** Vingerafdruk van de inhoud. De datum van raadplegen telt niet mee: opnieuw kijken is geen andere inhoud. */
export function kaartHash(k: Kaart): string {
    const { geraadpleegd_op: _datum, ...rest } = k;
    void _datum;
    return createHash('sha256').update(JSON.stringify(rest, Object.keys({ ...rest, ...k.passages[0] }).sort())).digest('hex');
}

/** Dezelfde kaart uit twee bestanden is één kaart. Andere inhoud onder dezelfde code: geen van beide. */
export function voegSamen(kaarten: Kaart[]): { kaarten: Kaart[]; dubbel: string[]; conflicten: string[] } {
    const per = new Map<string, { kaart: Kaart; hash: string }>();
    const dubbel: string[] = [], conflicten = new Set<string>();
    for (const kaart of kaarten) {
        const sleutel = `${kaart.code} v${kaart.versie}`, hash = kaartHash(kaart), al = per.get(sleutel);
        if (!al) per.set(sleutel, { kaart, hash });
        else if (al.hash === hash) dubbel.push(sleutel);
        else conflicten.add(sleutel);
    }
    return { kaarten: [...per].filter(([s]) => !conflicten.has(s)).map(([, v]) => v.kaart).sort((a, b) => a.code.localeCompare(b.code)), dubbel, conflicten: [...conflicten] };
}

const ontHtml = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
/** Alleen als het woord er echt staat. Een mengsoort ("Kalkoen en eend") blijft zonder dier. */
const DIEREN: [RegExp, string][] = [[/kip|chicken|wings|\bdij\b/i, 'kip'], [/pulled pork|buikspek|\bnek\b|\bham\b|ribs|karbonade/i, 'varken'], [/steak|runderrib/i, 'rund'], [/\bvis\b|garnalen/i, 'vis']];

/** De receptkaarten R01 tot en met R40 uit het BBQ-Masterplan. Status van alles: nog niet in eigen keuken getest. */
export function leesMasterplan(html: string, gezien: string): unknown[] {
    return [...html.matchAll(/<article id="(R\d+)" data-kind="([^"]*)"[^>]*>([\s\S]*?)<\/article>/g)].map(([, code, soortRuw, in_]) => {
        const soort = ontHtml(soortRuw);
        const auteur = ontHtml(in_.match(/class="eyebrow">([\s\S]*?)<\/div>/)?.[1] ?? '').split('·').slice(1).join('·').trim() || null;
        const titel = ontHtml(in_.match(/<h3>([\s\S]*?)<\/h3>/)?.[1] ?? '');
        const links = [...in_.matchAll(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => ({ url: m[1].replace(/&amp;/g, '&'), naam: ontHtml(m[2]) }));
        const dier = DIEREN.find(([re]) => re.test(soort))?.[1] ?? null;
        const passages = [...in_.matchAll(/<p>\s*<b>([^<]+)<\/b>([\s\S]*?)<\/p>/g)].map(([, kopRuw, inhoud], i) => {
            const kop = ontHtml(kopRuw), feit = kop === 'Basis' || kop === 'Afwerking';
            return {
                nr: i + 1, tekst: ontHtml(inhoud), vindplaats: feit ? [kop, ...links.map((l) => l.naam)].join(', ') : `${kop}, BBQ-Masterplan`,
                soort: feit ? 'B' : 'H', sterkte: feit ? 'oranje' : 'geen', dier, bereiding: null,
                beperking: feit ? 'Zo doet deze bron het. Nog niet in je eigen keuken getest.' : 'Nog niet getest.', trefwoorden: [soort, titel, auteur].filter(Boolean).join(' '),
            };
        });
        return { code, soort: 'recept', titel: `${titel} (${soort})`, auteur, url: links[0]?.url ?? null, geraadpleegd_op: gezien, familie: null, passages };
    });
}

const q = (v: string | number | null) => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v.replace(/'/g, "''")}'`);

/**
 * Eén transactie voor alles. Staat een code met dezelfde inhoud er al, dan gebeurt er niets;
 * staat er andere inhoud, dan is dat een conflict en blijft de oude staan. Opnieuw draaien mag dus altijd.
 */
export function maakSql(kaarten: Kaart[], orgSlug: string, echt: boolean): string {
    const b = kaarten.map((k) => `(${[k.code, k.versie, k.soort, k.titel, k.auteur, k.url, k.geraadpleegd_op, k.familie, kaartHash(k)].map(q).join(', ')})`);
    const p = kaarten.flatMap((k) => k.passages.map((x) => `(${[k.code, k.versie, x.nr, x.vindplaats, x.tekst, x.soort, x.sterkte, x.dier, x.bereiding, x.beperking, x.trefwoorden].map(q).join(', ')})`));
    return `BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL standard_conforming_strings = on;
CREATE TEMP TABLE chef_in_bron (code text, versie int, soort text, titel text, auteur text, url text, geraadpleegd_op date, familie text, hash text, stand text) ON COMMIT DROP;
CREATE TEMP TABLE chef_in_passage (code text, versie int, nr int, vindplaats text, tekst text, soort text, sterkte text, dier text, bereiding text, beperking text, trefwoorden text) ON COMMIT DROP;
INSERT INTO chef_in_bron (code, versie, soort, titel, auteur, url, geraadpleegd_op, familie, hash) VALUES
${b.join(',\n')};
INSERT INTO chef_in_passage VALUES
${p.join(',\n')};
DO $import$
DECLARE v_org uuid; n_nieuw int; n_gelijk int; n_pas int; v_conflict text;
BEGIN
    SELECT id INTO STRICT v_org FROM public.organizations WHERE slug = ${q(orgSlug)};
    UPDATE chef_in_bron i SET stand = coalesce((SELECT CASE WHEN x.inhoud_hash = i.hash THEN 'gelijk' ELSE 'conflict' END FROM public.chef_bronnen x WHERE x.organization_id = v_org AND x.code = i.code AND x.versie = i.versie), 'nieuw');
    INSERT INTO public.chef_bronnen (organization_id, code, versie, soort, titel, auteur, url, geraadpleegd_op, familie, inhoud_hash)
        SELECT v_org, code, versie, soort, titel, auteur, url, geraadpleegd_op, familie, hash FROM chef_in_bron WHERE stand = 'nieuw';
    INSERT INTO public.chef_passages (organization_id, bron_id, nr, vindplaats, tekst, soort, sterkte, dier, bereiding, beperking, trefwoorden)
        SELECT v_org, x.id, p.nr, p.vindplaats, p.tekst, p.soort, p.sterkte, p.dier, p.bereiding, p.beperking, p.trefwoorden
          FROM chef_in_passage p JOIN chef_in_bron i USING (code, versie) JOIN public.chef_bronnen x ON x.organization_id = v_org AND x.code = i.code AND x.versie = i.versie WHERE i.stand = 'nieuw';
    GET DIAGNOSTICS n_pas = ROW_COUNT;
    SELECT count(*) FILTER (WHERE stand = 'nieuw'), count(*) FILTER (WHERE stand = 'gelijk'), string_agg(code || ' v' || versie, ', ') FILTER (WHERE stand = 'conflict') INTO n_nieuw, n_gelijk, v_conflict FROM chef_in_bron;
    RAISE NOTICE '${echt ? 'ECHT' : 'PROEF'}: % bronnen nieuw met % passages, % stonden er al, conflicten: %', n_nieuw, n_pas, n_gelijk, coalesce(v_conflict, 'geen');
END $import$;
SELECT count(*) FILTER (WHERE stand = 'nieuw') AS nieuw, count(*) FILTER (WHERE stand = 'gelijk') AS gelijk, coalesce(string_agg(code || ' v' || versie, ', ') FILTER (WHERE stand = 'conflict'), 'geen') AS conflicten,
       (SELECT count(*) FROM chef_in_passage p JOIN chef_in_bron i USING (code, versie) WHERE i.stand = 'nieuw') AS passages FROM chef_in_bron;
${echt ? 'COMMIT' : 'ROLLBACK'};
`;
}
