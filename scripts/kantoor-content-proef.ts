/**
 * Proef van Content: één test-levering, alle concepten naar een map op schijf.
 * Schrijft niets in de database en zet niets live.
 *
 *   npx tsx scripts/kantoor-content-proef.ts [uitmap]          opgenomen antwoorden, gratis
 *   npx tsx scripts/kantoor-content-proef.ts [uitmap] --echt   één echte Claude-aanroep per maker
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { maakLevering } from '../src/lib/kantoor/content/ketting';
import { opgenomenClaude } from '../src/lib/kantoor/content/opgenomen';
import { claudeAanroep } from '../src/lib/kantoor/content/quiz';
import { TESTLEVERING } from '../src/lib/kantoor/content/testlevering';
import { testfoto } from '../src/lib/kantoor/content/testfoto';

async function main() {
    const uit = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'tmp/content-proef';
    const echt = process.argv.includes('--echt');
    await mkdir(uit, { recursive: true });

    const uitslag = await maakLevering(TESTLEVERING, {
        vraagClaude: echt ? claudeAanroep() : opgenomenClaude,
        laadFoto: async (pad) => {
            const p = TESTLEVERING.find((x) => x.foto.waarde?.pad === pad)!;
            return testfoto(p.naam.waarde!, p.verpakking.waarde!);
        },
    });

    for (const c of uitslag.concepten) {
        const basis = `${c.soort}-${c.product_sleutel ?? 'levering'}`;
        await writeFile(join(uit, `${basis}.json`), JSON.stringify({ titel: c.titel, inhoud: c.inhoud, opmerkingen: c.opmerkingen, ai: c.ai }, null, 2));
        for (const b of c.bestanden) await writeFile(join(uit, b.naam), b.bytes);
    }
    await writeFile(join(uit, 'review.json'), JSON.stringify({ review: uitslag.review, overgeslagen: uitslag.overgeslagen }, null, 2));

    console.log(`${uitslag.concepten.length} concepten in ${uit}`);
    for (const c of uitslag.concepten) console.log(`  ${c.soort.padEnd(9)} ${c.titel}`);
    console.log(uitslag.review.length ? `Reviewer: ${uitslag.review.join(' | ')}` : 'Reviewer: in orde, niets live.');
    if (uitslag.overgeslagen.length) console.log('Overgeslagen:', uitslag.overgeslagen);
    process.exit(uitslag.review.length ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
