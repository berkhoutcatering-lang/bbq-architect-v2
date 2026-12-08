// Datums in een mail vinden ("kan het op 14 juni?"), zodat het concept kan zeggen of die dag nog vrij is.
// Zonder jaar: de eerstvolgende keer dat die dag voorkomt.
const MAANDEN: Record<string, number> = {
    jan: 1, januari: 1, feb: 2, februari: 2, mrt: 3, maart: 3, apr: 4, april: 4, mei: 5, jun: 6, juni: 6,
    jul: 7, juli: 7, aug: 8, augustus: 8, sep: 9, sept: 9, september: 9, okt: 10, oktober: 10, nov: 11, november: 11, dec: 12, december: 12,
};

function iso(jaar: number, maand: number, dag: number): string | null {
    const d = new Date(Date.UTC(jaar, maand - 1, dag));
    if (d.getUTCFullYear() !== jaar || d.getUTCMonth() !== maand - 1 || d.getUTCDate() !== dag) return null;
    return d.toISOString().slice(0, 10);
}

export function vindDatums(tekst: string, nu: Date): string[] {
    const vandaag = nu.toISOString().slice(0, 10);
    const gevonden: { plek: number; datum: string }[] = [];
    const voegToe = (plek: number, dag: number, maand: number, jaar: number | null) => {
        let datum = iso(jaar ?? nu.getUTCFullYear(), maand, dag);
        if (datum && jaar == null && datum < vandaag) datum = iso(nu.getUTCFullYear() + 1, maand, dag);
        if (datum) gevonden.push({ plek, datum });
    };
    const namen = Object.keys(MAANDEN).sort((a, b) => b.length - a.length).join('|');
    for (const m of tekst.matchAll(new RegExp(`\\b(\\d{1,2})\\s+(${namen})\\b\\.?(?:\\s+(20\\d{2}))?`, 'gi'))) {
        voegToe(m.index ?? 0, Number(m[1]), MAANDEN[m[2].toLowerCase()], m[3] ? Number(m[3]) : null);
    }
    for (const m of tekst.matchAll(/\b(\d{1,2})[-/](\d{1,2})[-/](20\d{2})\b/g)) {
        voegToe(m.index ?? 0, Number(m[1]), Number(m[2]), Number(m[3]));
    }
    return [...new Set(gevonden.sort((a, b) => a.plek - b.plek).map((g) => g.datum))].slice(0, 5);
}
