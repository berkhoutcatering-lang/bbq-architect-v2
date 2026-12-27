/**
 * Kennis voor de chef klaarzetten. Schrijft zelf nooit in een database: het maakt één SQL-bestand.
 *
 *   node --import tsx scripts/chef-importeer.ts --map <map met .json> [--masterplan <html>] --org <slug> --uit <bestand.sql>          # proef: draait alles terug
 *   node --import tsx scripts/chef-importeer.ts ... --echt                                                                            # schrijft echt als je het draait
 *
 * Invoer én uitvoer staan buiten git (docs/chef/), want er staat receptuur in.
 * Opwarmkaarten en achtergrondregels kunnen later in dezelfde vorm als extra .json in de map.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { leesKaart, leesMasterplan, maakSql, voegSamen, type Kaart } from '../src/lib/chef/importeren';

const arg = (naam: string) => { const i = process.argv.indexOf(naam); return i < 0 ? undefined : process.argv[i + 1]; };
const stop = (tekst: string): never => { console.error(tekst); process.exit(1); };
const map = arg('--map') ?? stop('--map ontbreekt'), org = arg('--org') ?? stop('--org ontbreekt'), uit = path.resolve(arg('--uit') ?? stop('--uit ontbreekt'));
const plan = arg('--masterplan'), echt = process.argv.includes('--echt');

// De repo is openbaar: weiger een uitvoerpad dat in git terecht kan komen.
try {
    const top = execFileSync('git', ['-C', path.dirname(uit), 'rev-parse', '--show-toplevel'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    if (top) try { execFileSync('git', ['-C', path.dirname(uit), 'check-ignore', '-q', uit]); } catch { stop('Dit pad kan in git komen. Kies een pad dat git negeert, of buiten de repo.'); }
} catch { /* geen git-map */ }

const ruw: { van: string; kaart: unknown }[] = [];
for (const f of fs.readdirSync(map).filter((n) => n.endsWith('.json') && !n.startsWith('zoekvragen')).sort()) {
    const inhoud = JSON.parse(fs.readFileSync(path.join(map, f), 'utf8')) as unknown;
    for (const k of Array.isArray(inhoud) ? inhoud : [inhoud]) ruw.push({ van: f, kaart: k });
}
if (plan) for (const k of leesMasterplan(fs.readFileSync(plan, 'utf8'), fs.statSync(plan).mtime.toISOString().slice(0, 10))) ruw.push({ van: path.basename(plan), kaart: k });

const goed: Kaart[] = [], fouten: string[] = [];
for (const r of ruw) { const k = leesKaart(r.kaart); if ('fout' in k) fouten.push(`${r.van}: ${k.fout}`); else goed.push(k.kaart); }
const { kaarten, dubbel, conflicten } = voegSamen(goed);
console.log(`${ruw.length} kaarten gelezen, ${kaarten.length} goed, ${kaarten.reduce((n, k) => n + k.passages.length, 0)} passages. Dubbel: ${dubbel.length}.`);
if (conflicten.length) console.log(`CONFLICT, niet meegenomen: ${conflicten.join(', ')}`);
if (fouten.length) console.log(`FOUT, niet meegenomen:\n  ${fouten.join('\n  ')}`);
if (!kaarten.length) stop('Niets om te laden.');
fs.writeFileSync(uit, maakSql(kaarten, org, echt));
console.log(`${echt ? 'ECHT' : 'PROEF (draait terug)'}: ${uit}`);
if (fouten.length || conflicten.length) process.exitCode = 2;
