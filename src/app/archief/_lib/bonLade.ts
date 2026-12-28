/** Het bonnummer uit een link (?bon=12), of `null` als het geen nummer is dat een bon kan hebben. Een te groot getal laat de database struikelen. */
export function bonUitLink(v: string | string[] | undefined): number | null {
    const n = typeof v === 'string' ? Number(v) : NaN;
    return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** De bon in de lade zoals de server hem nu geeft. De kopie van het moment waarop hij tikte klopt na "Toch niet" niet meer. */
export function verseBon<B extends { id: number }>(open: B | null, lijst: readonly B[], uitLink: B | null): B | null {
    /* De bon uit de link eerst: een lijst met zoekresultaten zegt niet of de btw bevestigd is. */
    return open && ([uitLink, ...lijst].find((b) => b?.id === open.id) ?? open);
}
