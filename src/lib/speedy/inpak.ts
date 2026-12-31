/** Fysieke telling van één bewaarde productdag. Een herdruk is nooit een extra bakje. */
export function telInpak(gemaakt: number, perBakje: number | undefined, eenheid: string, stickers: string, apart: string) {
    if (!Number.isSafeInteger(gemaakt) || gemaakt <= 0) return { melding: 'Bewaar eerst hoeveel je hebt gemaakt.' };
    if (!perBakje || !Number.isSafeInteger(perBakje) || perBakje < 1) return { melding: 'Controleer eerst de inhoud per bakje.' };
    if (perBakje > 1 && eenheid !== 'stuks' && eenheid !== 'bakjes') return { melding: 'Kies wat je hebt geteld bij Gemaakt.' };
    if (!stickers || !apart) return { melding: 'Vul beide tellingen in. Vul 0 in als er niets ligt.' };
    if (![stickers, apart].every(v => /^\d+$/.test(v) && Number.isSafeInteger(Number(v)))) {
        return { melding: 'Gebruik hele aantallen vanaf 0.' };
    }
    const factor = eenheid === 'bakjes' ? 1 : perBakje;
    const verdeeld = Number(stickers) * factor + Number(apart);
    if (!Number.isSafeInteger(verdeeld)) return { melding: 'Controleer de aantallen.' };
    return { verschil: gemaakt - verdeeld };
}
