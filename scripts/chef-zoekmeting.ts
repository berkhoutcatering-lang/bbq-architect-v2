/**
 * Vindt de chef het juiste bewijs? Maakt één SQL-bestand dat de zoekvragen draait en telt hoe vaak
 * het verwachte stuk in de eerste vijf (of een ander aantal) staat. Alleen lezen. De vragen staan buiten git.
 *   node --import tsx scripts/chef-zoekmeting.ts <zoekvragen.json> <org-slug> <uit.sql> [aantal]
 * Vorm: [{ "soort": "code", "vraag": "R13", "goed": ["R13"] }, { "vraag": "...", "goed": ["D-ZOUT#4"] }]
 */
import fs from 'node:fs';
import { zoekopdracht } from '../src/lib/chef/zoek';

const [bestand, org, uit, max = '5'] = process.argv.slice(2);
if (!bestand || !org || !uit) { console.error('Gebruik: <zoekvragen.json> <org-slug> <uit.sql>'); process.exit(1); }
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
const vragen = JSON.parse(fs.readFileSync(bestand, 'utf8')) as { soort: string; vraag: string; goed: string[] }[];
const rijen = vragen.map((v, i) => { const o = zoekopdracht(v.vraag); return `(${i + 1}, ${q(v.soort)}, ${q(v.vraag)}, ${o.code ? q(o.code) : 'NULL'}, ARRAY[${o.termen.map(q).join(',')}]::text[], ARRAY[${v.goed.map(q).join(',')}]::text[])`; });
fs.writeFileSync(uit, `WITH v(nr, soort, vraag, code, termen, goed) AS (VALUES ${rijen.join(',\n')}),
r AS (SELECT v.*, coalesce((SELECT array_agg(b.code || '#' || p.nr ORDER BY z.score DESC, z.passage_id) FROM chef_zoek((SELECT id FROM organizations WHERE slug = ${q(org)}), v.code, v.termen, ${Number(max)}) z JOIN chef_passages p ON p.id = z.passage_id JOIN chef_bronnen b ON b.id = p.bron_id), '{}') AS vijf FROM v),
s AS (SELECT r.*, EXISTS (SELECT 1 FROM unnest(vijf) x, unnest(goed) g WHERE x = g OR split_part(x, '#', 1) = g) AS raak FROM r)
SELECT soort || ': ' || count(*) FILTER (WHERE raak) || ' van ' || count(*) AS uitslag, string_agg(vraag || ' -> ' || array_to_string(vijf, ' ') || ' (goed: ' || array_to_string(goed, ' ') || ')', E'\\n' ORDER BY nr) FILTER (WHERE NOT raak) AS gemist FROM s GROUP BY soort ORDER BY soort;
`);
