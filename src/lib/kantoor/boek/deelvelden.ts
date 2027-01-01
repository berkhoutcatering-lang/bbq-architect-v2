/**
 * Deelvelden per bestemming (boek: overdracht.deelvelden). Elke afdeling krijgt
 * alleen wat ze nodig heeft: de studio ziet geen factuur of kostprijs, wie telt
 * ziet de factuur niet.
 */
export const DEELVELDEN = {
    fotostudio: ['artikel_id', 'variant', 'verpakking', 'fotoversie', 'bronbeeld_id'],
    toonbank: ['verkoopartikel_id', 'kassanaam', 'ean', 'eenheid', 'goedgekeurde_prijsversie', 'kassavoorwaarden', 'beeld_id'],
    ontvangst: ['levering_id', 'artikel_id', 'verwacht', 'eenheid', 'plek', 'eerder_ontvangen'],
    prijs: ['netto_prijs', 'korting', 'verpakking', 'kostencomponenten', 'btw_instelling', 'vorige_prijsversie'],
} as const;

export type Bestemming = keyof typeof DEELVELDEN;

/** Neemt alleen de toegestane velden over. Ontbrekend blijft weg, niets wordt verzonnen. */
export function voorBestemming(bestemming: Bestemming, dossier: Record<string, unknown>): Record<string, unknown> {
    const uit: Record<string, unknown> = {};
    for (const veld of DEELVELDEN[bestemming]) {
        if (Object.prototype.hasOwnProperty.call(dossier, veld)) uit[veld] = dossier[veld];
    }
    return uit;
}
