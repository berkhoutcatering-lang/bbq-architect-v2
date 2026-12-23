import { jsPDF } from 'jspdf';
import { expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { extractPdfPageLines } from './pdfTextLayer';

/* Verzonnen factuur: het bedrag staat een halve punt lager dan het woord ervoor, zoals op echte facturen. */
const pdf = () => {
    const d = new jsPDF({ unit: 'pt' });
    d.setFontSize(9);
    d.text('Testfactuur van een verzonnen brouwerij', 80, 80);
    d.text('BTW 21%', 80, 100.2); d.text('49,44', 200, 100.8);
    d.text('BTW 9%', 80, 114.2); d.text('1,68', 200, 116);
    return Buffer.from(d.output('arraybuffer'));
};

it('voor facturen hoort tekst die een haar lager staat bij dezelfde regel; volgende regels blijven los', async () => {
    expect((await extractPdfPageLines(pdf(), undefined, undefined, { regelsSamen: true }))![0].lines).toEqual(['Testfactuur van een verzonnen brouwerij', 'BTW 21% 49,44', 'BTW 9% 1,68']);
});
it('voor bonnen en prijslijsten verandert er niets', async () => {
    expect((await extractPdfPageLines(pdf()))![0].lines).toEqual(['Testfactuur van een verzonnen brouwerij', 'BTW 21%', '49,44', 'BTW 9%', '1,68']);
});
