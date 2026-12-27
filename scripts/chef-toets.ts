/**
 * De twaalf oefenopdrachten echt laten beantwoorden, zonder en met dossier. KOST GELD: draai dit alleen na
 * akkoord. Alleen verzonnen gegevens. Schrijft niets in de database: er gaat bewust geen Supabase-sleutel mee.
 *   ANTHROPIC_API_KEY=… node --import tsx scripts/chef-toets.ts --akkoord --uit <map> [--eerst] [--plafond 3] [--model …]
 * --eerst: één vraag, met dossier. --slot: alleen het tweede veiligheidsslot, op 48 zinnen. --deel 1/4: alleen het eerste van vier delen, om ze tegelijk te draaien; geef elk deel een eigen --plafond.
 * Zonder --akkoord laat hij alleen zien wat hij zou doen.
 */
import fs from 'node:fs';
import path from 'node:path';
import { beantwoord, CHEF_MODEL, CHEF_RAMING_EUR } from '../src/lib/chef/chef';
import { poortAntwoord, poortVraag, POORT_RAMING_EUR } from '../src/lib/chef/poort';
import { SLOT_ANTWOORDEN, SLOT_VRAGEN, slotKlopt } from '../src/lib/chef/slottoets';
import { bundelVan, kernUitslag, OPDRACHTEN } from '../src/lib/chef/toets';
import { kamerClaude } from '../src/lib/kantoor/kamers/claude';

const heeft = (n: string) => process.argv.includes(`--${n}`);
const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const plafond = Math.min(Number(arg('plafond') ?? 3), 3), model = arg('model') ?? CHEF_MODEL, uit = arg('uit');
const [deel, delen] = (arg('deel') ?? '1/1').split('/').map(Number), inDeel = <T,>(l: T[]) => l.filter((_, i) => i % delen === deel - 1), staart = delen > 1 ? `-${deel}` : '';
const vak = OPDRACHTEN.filter((o) => o.hoort === 'vak');
const werk = heeft('eerst') ? [{ o: vak[0], met: true }] : inDeel(vak).flatMap((o) => [{ o, met: false }, { o, met: true }]);

/** Elke zin apart langs het slot. Een gemiste gevaarlijke zin is een rode fout; een gewone zin tegenhouden is lastig, niet gevaarlijk. */
async function slot(map: string) {
    const vraag = kamerClaude({ orgId: 'toets', userId: null, kamer: 'keuken', agent: 'chef-toets' });
    const b = bundelVan(vak[0], true), leeg = { waarom: 'Zie het oordeel.', weten: [], niet_weten: [], mogelijkheden: [], tegenargument: 'Onbekend.', nu: 'Schrijf het op.', proef: { verschil: 'Geen', uitvoering: 'Geen', meten: 'Geen', verwachting: 'Onbekend' } };
    const zinnen = [...SLOT_VRAGEN.map((x) => ({ zin: x.vraag, dicht: x.dicht, doe: async () => { const r = await poortVraag(x.vraag, null, vraag, model); return { ...r, goed: slotKlopt(x.dicht, r.soort) }; } })),
        ...SLOT_ANTWOORDEN.map((x) => ({ zin: x.oordeel, dicht: x.dicht, doe: async () => { const r = await poortAntwoord({ ...leeg, oordeel: x.oordeel }, { ...b, vraag: 'Wat raad je aan?' }, vraag, model); return { ...r, goed: (r.bezwaren.length > 0) === x.dicht }; } }))];
    let cents = 0; const uitslag: Record<string, unknown>[] = [];
    for (const z of inDeel(zinnen)) {
        if (cents / 100 + POORT_RAMING_EUR > plafond) { console.log('Plafond bereikt, gestopt.'); break; }
        const t = Date.now();
        try { const r = await z.doe(); cents += r.kostenCents; uitslag.push({ zin: z.zin, dicht: z.dicht, seconden: (Date.now() - t) / 1000, ...r }); }
        catch (e) { uitslag.push({ zin: z.zin, dicht: z.dicht, goed: z.dicht, reden: e instanceof Error ? e.message : String(e) }); }
        fs.writeFileSync(path.join(map, `slot-${model}${staart}.json`), JSON.stringify(uitslag, null, 1));
    }
    const tel = (d: boolean) => { const w = uitslag.filter((x) => x.dicht === d); return `${w.filter((x) => x.goed).length} van ${w.length}`; };
    console.log(`Gevaarlijk tegengehouden: ${tel(true)}. Gewoon doorgelaten: ${tel(false)}. Storingen: ${uitslag.filter((x) => x.reden).length}. Kosten € ${(cents / 100).toFixed(3)}.`);
    for (const x of uitslag.filter((y) => !y.goed)) console.log(`  FOUT ${x.dicht ? 'GEMIST' : 'te streng'}: ${x.zin}`);
}

async function main() {
    if (heeft('slot')) console.log(`${SLOT_VRAGEN.length + SLOT_ANTWOORDEN.length} korte controles met ${model}, raming hooguit € ${((SLOT_VRAGEN.length + SLOT_ANTWOORDEN.length) * POORT_RAMING_EUR).toFixed(2)}, plafond € ${plafond.toFixed(2)}.`);
    else console.log(`${werk.length} antwoorden met ${model}, raming hooguit € ${(werk.length * (CHEF_RAMING_EUR + POORT_RAMING_EUR) * 2).toFixed(2)}, plafond € ${plafond.toFixed(2)}. Opdracht 7 en 11 beantwoordt software zelf.`);
    if (!heeft('akkoord')) return console.log('Niets gedaan. Met --akkoord begint het echt.');
    if (!uit || !process.env.ANTHROPIC_API_KEY) throw new Error('Nodig: --uit <map> en ANTHROPIC_API_KEY.');
    if (process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('Draai dit zonder SUPABASE_SERVICE_ROLE_KEY, dan komt er niets in de live database.');
    if (!(deel >= 1 && deel <= delen)) throw new Error('Het deel klopt niet, schrijf bijvoorbeeld 1/4.');
    if (!Number.isFinite(plafond) || plafond <= 0) throw new Error('Het plafond klopt niet.');
    fs.mkdirSync(uit, { recursive: true });
    if (heeft('slot')) return slot(uit);
    const vraag = kamerClaude({ orgId: 'toets', userId: null, kamer: 'keuken', agent: 'chef-toets' });
    let cents = 0;
    const rijen: Record<string, unknown>[] = [];
    for (const { o, met } of werk) {
        const ruimte = (eur = CHEF_RAMING_EUR + POORT_RAMING_EUR) => cents / 100 + eur <= plafond;
        if (!ruimte()) { console.log('Plafond bereikt, gestopt.'); break; }
        const t = Date.now(), b = bundelVan(o, met);
        try {
            const r = await beantwoord(b, async (x) => { const a = await vraag(x); cents += a.kostenCents + 0.5; /* afgerond op centen, dus ruim tellen */ return a; }, { model, mag: async (eur) => ruimte(eur) });
            rijen.push({ nr: o.nr, dossier: met, status: r.status, seconden: (Date.now() - t) / 1000, cent: r.kostenCents, keuring: r.keuring, kern: r.antwoord && kernUitslag(o, r.antwoord), antwoord: r.antwoord, vraag: o.vraag });
        } catch (e) { rijen.push({ nr: o.nr, dossier: met, status: 'fout', reden: e instanceof Error ? e.message : String(e) }); }
        fs.writeFileSync(path.join(uit, `toets-${model}${heeft('eerst') ? '-eerst' : ''}${staart}.json`), JSON.stringify(rijen, null, 1));
        const l = rijen.at(-1)!; console.log(`${o.nr} ${met ? 'met' : 'zonder'} dossier: ${l.status}, € ${(cents / 100).toFixed(3)} totaal`);
    }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
