/**
 * Receptenkaarten klaarzetten als concept. Schrijft zelf nooit in een database: het maakt één SQL-bestand.
 *
 *   node --import tsx scripts/chef-recepten.ts --in <kaarten.json> --org <slug> --uit <bestand.sql>   # proef: draait alles terug
 *   node --import tsx scripts/chef-recepten.ts ... --echt                                             # schrijft echt als je het draait
 *
 * Invoer én uitvoer staan buiten git (docs/chef/), want er staat receptuur in.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { keurRecept, maakReceptSql, type ReceptKaart } from '../src/lib/chef/recepten';

const arg = (naam: string) => { const i = process.argv.indexOf(naam); return i < 0 ? undefined : process.argv[i + 1]; };
const stop = (tekst: string): never => { console.error(tekst); process.exit(1); };
const bestand = arg('--in') ?? stop('--in ontbreekt'), org = arg('--org') ?? stop('--org ontbreekt'), uit = path.resolve(arg('--uit') ?? stop('--uit ontbreekt'));
const echt = process.argv.includes('--echt');

// De repo is openbaar: weiger een uitvoerpad dat in git terecht kan komen.
let inGit = false;
try { inGit = Boolean(execFileSync('git', ['-C', path.dirname(uit), 'rev-parse', '--show-toplevel'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()); } catch { /* geen git-map */ }
if (inGit) try { execFileSync('git', ['-C', path.dirname(uit), 'check-ignore', '-q', uit]); } catch { stop('Dit pad kan in git komen. Kies een pad dat git negeert, of buiten de repo.'); }

const kaarten = JSON.parse(fs.readFileSync(bestand, 'utf8')) as ReceptKaart[];
const fouten = kaarten.flatMap((k) => keurRecept(k).map((f) => `${k.naam}: ${f}`));
const namen = kaarten.map((k) => k.naam.trim().toLowerCase());
for (const n of new Set(namen.filter((x, i) => namen.indexOf(x) !== i))) fouten.push(`${n}: staat er twee keer in`);
if (fouten.length) stop(`Niets gemaakt:\n  ${fouten.join('\n  ')}`);
fs.writeFileSync(uit, maakReceptSql(kaarten, org, echt));
console.log(`${kaarten.length} kaarten, ${kaarten.reduce((n, k) => n + k.regels.length, 0)} ingrediënten. ${echt ? 'ECHT' : 'PROEF (draait terug)'}: ${uit}`);
