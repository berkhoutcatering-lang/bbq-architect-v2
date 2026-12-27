/**
 * De twaalf oefenopdrachten echt laten beantwoorden, zonder en met dossier. KOST GELD: draai dit alleen na
 * akkoord. Alleen verzonnen gegevens. Schrijft niets in de database: er gaat bewust geen Supabase-sleutel mee.
 *   ANTHROPIC_API_KEY=… node --import tsx scripts/chef-toets.ts --akkoord --uit <map> [--eerst] [--plafond 3] [--model …]
 * --eerst: één vraag, met dossier. Zonder --akkoord laat hij alleen zien wat hij zou doen.
 */
import fs from 'node:fs';
import path from 'node:path';
import { beantwoord, CHEF_MODEL, CHEF_RAMING_EUR } from '../src/lib/chef/chef';
import { bundelVan, kernUitslag, OPDRACHTEN } from '../src/lib/chef/toets';
import { kamerClaude } from '../src/lib/kantoor/kamers/claude';

const heeft = (n: string) => process.argv.includes(`--${n}`);
const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const plafond = Math.min(Number(arg('plafond') ?? 3), 3), model = arg('model') ?? CHEF_MODEL, uit = arg('uit');
const vak = OPDRACHTEN.filter((o) => o.hoort === 'vak');
const werk = heeft('eerst') ? [{ o: vak[0], met: true }] : vak.flatMap((o) => [{ o, met: false }, { o, met: true }]);

async function main() {
    console.log(`${werk.length} antwoorden met ${model}, raming hooguit € ${(werk.length * CHEF_RAMING_EUR * 2).toFixed(2)}, plafond € ${plafond.toFixed(2)}. Opdracht 7 en 11 beantwoordt software zelf.`);
    if (!heeft('akkoord')) return console.log('Niets gedaan. Met --akkoord begint het echt.');
    if (!uit || !process.env.ANTHROPIC_API_KEY) throw new Error('Nodig: --uit <map> en ANTHROPIC_API_KEY.');
    if (process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('Draai dit zonder SUPABASE_SERVICE_ROLE_KEY, dan komt er niets in de live database.');
    if (!Number.isFinite(plafond) || plafond <= 0) throw new Error('Het plafond klopt niet.');
    fs.mkdirSync(uit, { recursive: true });
    const vraag = kamerClaude({ orgId: 'toets', userId: null, kamer: 'keuken', agent: 'chef-toets' });
    let cents = 0;
    const rijen: Record<string, unknown>[] = [];
    for (const { o, met } of werk) {
        const ruimte = () => cents / 100 + CHEF_RAMING_EUR <= plafond;
        if (!ruimte()) { console.log('Plafond bereikt, gestopt.'); break; }
        const t = Date.now(), b = bundelVan(o, met);
        try {
            const r = await beantwoord(b, async (x) => { const a = await vraag(x); cents += a.kostenCents; return a; }, { model, mag: async () => ruimte() });
            rijen.push({ nr: o.nr, dossier: met, status: r.status, seconden: (Date.now() - t) / 1000, cent: r.kostenCents, keuring: r.keuring, kern: r.antwoord && kernUitslag(o, r.antwoord), antwoord: r.antwoord, vraag: o.vraag });
        } catch (e) { rijen.push({ nr: o.nr, dossier: met, status: 'fout', reden: e instanceof Error ? e.message : String(e) }); }
        fs.writeFileSync(path.join(uit, `toets-${model}${heeft('eerst') ? '-eerst' : ''}.json`), JSON.stringify(rijen, null, 1));
        const l = rijen.at(-1)!; console.log(`${o.nr} ${met ? 'met' : 'zonder'} dossier: ${l.status}, € ${(cents / 100).toFixed(3)} totaal`);
    }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
