/** Wat Rook over de tijd moet weten voordat hij iets over op tijd lopen zegt. */
export function tijdRegels({ klusVandaag, startBekend }: { klusVandaag?: boolean; startBekend?: boolean }): string[] {
    if (klusVandaag === false) return ['LET OP: deze klus is NIET vandaag. Zeg niets over op tijd of te laat lopen; meld dat de klus op een andere dag is.'];
    if (startBekend === false) return ['LET OP: er is GEEN STARTTIJD ingevuld. Zeg niets over op tijd of te laat lopen; meld dat de starttijd ontbreekt.'];
    return [];
}
