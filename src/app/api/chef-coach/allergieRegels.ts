/** Wat Rook over allergieën te lezen krijgt. Niets gelezen of niets ingevuld is nooit "geen": dat staat er altijd bij. */
export interface RookAllergie { person: string; issue: string; severity: string; table?: number; allergens?: string[] }

export function allergieRegels({ allergieGelezen, allergies }: { allergieGelezen?: boolean; allergies?: RookAllergie[] }): string[] {
    const uit: string[] = [];
    if (allergieGelezen === false) {
        uit.push('\nALLERGIEËN: NIET GELEZEN. Zeg nooit dat er geen allergieën zijn; laat het navragen voor het serveren.');
    } else if (!allergies?.length) {
        uit.push('\nALLERGIEËN: NIETS INGEVULD. Dat is niet hetzelfde als geen allergieën. Zeg nooit dat er geen zijn; laat het navragen voor het serveren.');
    }
    if (allergies?.length) {
        uit.push('\nALLERGIE-TABEL (per gast):');
        for (const a of allergies) {
            const codes = a.allergens?.length ? ` [${a.allergens.join(',')}]` : '';
            uit.push(`  ${a.table ? `T${a.table} ` : '(tafel onbekend) '}${a.person}: ${a.issue}${codes} (${a.severity})`);
        }
    }
    return uit;
}
