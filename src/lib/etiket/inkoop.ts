/**
 * De artikelen van de groothandel: een korte naam voor op het etiket, en de
 * catalogus zonder dubbele regels.
 */

const VERPAKKING = '(?:zak|zakje|doos|ds|doosje|overdoos|stuk|stuks|bak|bakje|portie|porties|fles|petfles|flacon|kist|pak|pakje|emmer|pot|potje|bus|strooibus|blik|blikje|tray|schaal|krat|box|can|jerrycan|fust|folie|krimp|silo|tube|bosje|beker|rol|per|net|netje|slof|vat|mand|kuip|staaf|bag|cup|cupje|blok|set|baal)';
const CIRCA = '(?:(?:circa|ca\\.?|c\\.a\\.?|\\+/-)\\s*)?';
/** Ook "70-80", "110/150" en "2 x 5". */
const GETAL = '\\d+(?:[.,]\\d+)?(?:\\s*[-/x]\\s*\\d+(?:[.,]\\d+)?)*';
const MAAT = `${CIRCA}${GETAL}\\s*(?:stuks?|kg|kilo|gram|gr|g|ml|cl|dl|liter|ltr|l)(?![\\p{L}\\p{N}])\\.?(?:\\s*per\\s+\\p{L}+)?`;

/** ", emmer 2,7 ltr" en alles erna. Een komma zonder verpakking erachter ("nagelhout, gesneden") blijft staan. */
const NA_KOMMA = new RegExp(`,\\s*${CIRCA}(?:${VERPAKKING}(?![\\p{L}])|\\d+(?:[.,]\\d+)?\\s*(?:x|stuks?|kg|kilo|gram|gr|g|ml|cl|dl|liter|ltr|l)(?![\\p{L}])).*$`, 'iu');
/** "ketjapsaus emmer 2,7 ltr": verpakking met een getal erachter, zonder komma. */
const ZONDER_KOMMA = new RegExp(`\\s+${VERPAKKING}\\s+${CIRCA}\\d.*$`, 'iu');
const TUSSEN_HAAKJES = new RegExp(`\\s*\\(\\s*${MAAT}\\s*\\)`, 'giu');
const LOSSE_MAAT = new RegExp(`(?<![\\p{L}\\p{N}(.,/x-])${MAAT}`, 'giu');

/** "Honing-mosterdsaus, emmer 2,7 ltr" → "honing-mosterdsaus". Alleen inhoud en verpakking gaan eraf; je kunt het altijd zelf veranderen. */
export function kortEtiketnaam(naam: string): string {
    const heel = naam.trim().toLowerCase();
    const kort = heel.replace(NA_KOMMA, '').replace(ZONDER_KOMMA, '').replace(TUSSEN_HAAKJES, '').replace(LOSSE_MAAT, '')
        .replace(/\s+/g, ' ').replace(/(?:\s+(?:per|à|ca\.?|circa)|[\s,;/-])+$/, '').replace(/\s+,/g, ',').trim();
    return kort || heel;
}

export interface InkoopTreffer { id: number; naam: string; leverancier: string | null; artikelnummer: string | null; url: string | null }

/** Zelfde leverancier en zelfde artikelnummer = hetzelfde artikel. Zonder nummer weten we dat niet. */
export const artikelSleutel = (a: { leverancier?: string | null; artikelnummer?: string | null }) =>
    a.leverancier && a.artikelnummer ? `${a.leverancier.trim().toLowerCase()}|${a.artikelnummer.trim().toLowerCase()}` : null;

export function zonderDubbele<T extends Pick<InkoopTreffer, 'leverancier' | 'artikelnummer'>>(lijst: readonly T[]): T[] {
    const gezien = new Set<string>();
    return lijst.filter((a) => {
        const s = artikelSleutel(a);
        if (!s) return true;
        return gezien.has(s) ? false : (gezien.add(s), true);
    });
}

/** Lijkt dit woord op een artikelnummer ("286900", "157389FL")? Alleen letters, cijfers en streepjes: veilig in de zoekvraag. */
export const isArtikelnummer = (w: string) => /^[a-z0-9-]{4,20}$/i.test(w) && /\d{3}/.test(w);
