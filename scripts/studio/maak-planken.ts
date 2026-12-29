/**
 * Alle bieren uit public/studio op de vaste plank, in één keer. Geen AI, € 0.
 *   node --import tsx scripts/studio/maak-planken.ts <uitvoermap>
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BASIS_IDS, type BasisId } from '../../src/lib/kantoor/studio/keten/plakker';
import { blikOpPlank, opPlank, strak } from '../../src/lib/kantoor/studio/keten/opPlank';

const FLESSEN = { 'la-corne-triple': 23, papegaei: 23, 'tank-7': 23.1 };
async function main() {
    const map = process.argv[2];
    if (!map) throw new Error('geef een uitvoermap');
    mkdirSync(map, { recursive: true });
    const lijst = JSON.parse(readFileSync('public/studio/etiketten/etiketten.json', 'utf8')) as { slug: string; basis: string; etiket: string }[];
    const blikken = lijst.filter((e) => (BASIS_IDS as readonly string[]).includes(e.basis));
    await Promise.all([
        ...blikken.map(async (e) => writeFileSync(join(map, `${e.slug}.png`), await blikOpPlank(readFileSync(join('public', e.etiket)), e.basis as BasisId))),
        ...Object.entries(FLESSEN).map(async ([slug, cm]) => writeFileSync(join(map, `${slug}.png`),
            await opPlank(await strak(readFileSync(`public/studio/flessen/los/${slug}.png`)), { hoogteCm: cm, diameterCm: 6.1 }, false))),
    ]);
    console.log(blikken.length + Object.keys(FLESSEN).length, 'foto\'s in', map);
}
main().catch((e) => { console.error(e); process.exit(1); });
