/**
 * De Souschef geeft een vraag over smaak, bereiding of een proef door met een link. Software herkent dat,
 * dus het kost niets. Gaat het over de zaak (geld, klanten, bestellingen), dan komt er geen link.
 */
const ZAAK = /omzet|factu|bestel|klant|\bbtw\b|voorraad|agenda|ophal|\bmail|\bprij|scherm|bezorg|lever|personen|\bpers\b|offerte|notitie|gourmet|\+?\d{9,}|\b06[- ]?\d/;
const VAK = /\b(smaakt?|smaken|proeft?|proeven|proef|nulmeting|malse?|malser|drog?e|droog|droger|taaie?|taaier|korst|bark|rub|rubs|saus|pekel|pekelen|roken|rookt|rooksmaak|rookring|garen|gaar|gaartijd|kern|kerntemperatuur|stall|opwarmen|regenereren|zout|zouten|zoute|zure?|zuur|jus|marineren|marinade|rusten|kartonsmaak|bindweefsel|injecteren)\b/;
const VRAAG = /\?|\b(waarom|waardoor|hoe|wat|welke|wanneer|waarmee|kan|moet|helpt|mag|is het beter)\b/;

export function chefLink(vraag: string): string | null {
    const t = vraag.toLowerCase().trim();
    if (t.length < 8 || t.length > 400 || ZAAK.test(t) || !VAK.test(t) || !VRAAG.test(t)) return null;
    return `/keuken/chef/vraag?v=${encodeURIComponent(vraag.trim())}`;
}
