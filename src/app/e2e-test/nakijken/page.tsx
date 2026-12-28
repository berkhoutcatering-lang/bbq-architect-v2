/** Test-only: bonnen nakijken met verzonnen bonnen, zonder login of database. Alleen met NEXT_PUBLIC_E2E=1. ?stand=leeg | fout */
import { notFound } from 'next/navigation';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import Proef from './Proef';

export const dynamic = 'force-dynamic';

async function proefPdf() {
    const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica);
    for (const regels of [['Proefgroothandel', 'Factuur P-1', 'Vlees 100,00', 'Zie bladzijde 2'], ['Bladzijde 2', 'Btw 9% 9,00', 'Totaal 109,00']]) {
        const blad = doc.addPage([420, 595]);
        regels.forEach((r, i) => blad.drawText(r, { x: 40, y: 520 - i * 34, size: 20, font }));
    }
    return `data:application/pdf;base64,${await doc.saveAsBase64()}`;
}

export default async function NakijkProef({ searchParams }: { searchParams: Promise<{ stand?: string; k?: string; bon?: string }> }) {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    const q = await searchParams;
    return <div style={{ background: 'var(--bg)', color: 'var(--text)', minHeight: '100vh', padding: 16 }}><Proef stand={q.stand ?? ''} kwartaal={q.k ?? null} bon={Number(q.bon) || null} pdf={await proefPdf()} /></div>;
}
