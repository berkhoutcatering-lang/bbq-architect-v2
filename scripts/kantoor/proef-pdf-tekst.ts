/**
 * Proef LEES-05 test 2: haal de tekst uit één pdf met dezelfde code als de bonnenlezer (gratis, geen AI).
 * Gebruik: npx tsx scripts/kantoor/proef-pdf-tekst.ts <pad-naar-pdf> <uitvoerbestand>
 * Pagina's gescheiden door \f, regels door \n. Het resultaat gaat NIET in git.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { extractPdfPageLines } from '../../src/lib/server/pdfTextLayer';

async function main() {
const [pdf, uit] = process.argv.slice(2);
const paginas = await extractPdfPageLines(readFileSync(pdf));
if (!paginas) { console.error('Geen tekstlaag: dit is een scan. Dan is het test 3 (beeld).'); process.exit(2); }
const tekst = paginas.map((p) => p.lines.join('\n')).join('\f');
writeFileSync(uit, tekst);
console.log(`pagina's: ${paginas.length}, regels: ${paginas.reduce((n, p) => n + p.lines.length, 0)}, tekens: ${tekst.length}`);
}
main();
