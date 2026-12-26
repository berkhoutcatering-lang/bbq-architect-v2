/** Leest de tekst terug uit een gemaakte PDF, zodat een test ziet wat de lezer ziet. Per pagina één regel tekst. */
export async function pdfTekst(base64: string): Promise<string[]> {
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const pdf = await getDocument({ data: new Uint8Array(Buffer.from(base64, 'base64')), useSystemFonts: true, verbosity: 0 }).promise;
    const paginas: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
        const { items } = await (await pdf.getPage(i)).getTextContent();
        paginas.push(items.map((t) => ('str' in t ? t.str : '')).join(' ').replace(/\s+/g, ' '));
    }
    return paginas;
}
