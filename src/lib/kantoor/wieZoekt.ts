/**
 * Welke kamer een vraag uitzoekt, en wat er dan op het scherm staat. De sleutel
 * is de naam van het gereedschap van het gesprek (souschef/gereedschap.ts);
 * wieZoekt.test.ts bewaakt dat er geen ontbreekt.
 */
import { ruimte, type Ruimte, type RuimteId } from './ruimtes';

const WIE: Record<string, [RuimteId, string]> = {
    omzet: ['cijfers', 'Telt de omzet'],
    bestellingen: ['planning', 'Kijkt in de bestellingen'],
    werklijst: ['planning', 'Kijkt wat er te doen is'],
    zoek_recept: ['keuken', 'Zoekt het recept'],
    recept: ['keuken', 'Pakt het recept erbij'],
    kostprijs: ['keuken', 'Zoekt de kostprijs op'],
    voorraad: ['ontvangst', 'Kijkt in de voorraad'],
    agenda: ['planning', 'Kijkt in de agenda'],
    notities: ['planning', 'Leest de notities'],
    artikelen: ['etalage', 'Zoekt in de webshop'],
    klanten: ['klant', 'Zoekt de klant op'],
    scherm_stand: ['keuken', 'Kijkt op het keukenscherm'],
    stel_bestelling_voor: ['planning', 'Zet de bestelling klaar'],
    stel_klus_voor: ['planning', 'Zet de klus klaar'],
    stel_notitie_voor: ['planning', 'Schrijft de notitie'],
    stel_scherm_koppelen_voor: ['keuken', 'Zet het koppelen klaar'],
    zet_op_scherm: ['keuken', 'Zet het op het keukenscherm'],
    zoek_mail: ['klant', 'Zoekt in je mail'],
    stel_bon_uit_mail_voor: ['factuur', 'Zet de factuur klaar'],
    bon_naar_kistje: ['factuur', 'Leest de bon'],
    zoek_product: ['etalage', 'Zoekt het product'],
    stel_productfoto_voor: ['etalage', 'Zet de foto klaar'],
    facturen: ['cijfers', 'Kijkt in de facturen'],
    prijzen: ['factuur', 'Vergelijkt de prijslijsten'],
    btw: ['cijfers', 'Rekent de btw uit'],
    jaaromzet: ['cijfers', 'Telt de omzet van het jaar op'],
    kantoor: ['penthouse', 'Loopt langs de kamers'],
};

export interface WieZoekt { kamer: Ruimte; zoekt: string }

export function wieZoekt(naam: string | undefined): WieZoekt | null {
    const w = naam ? WIE[naam] : undefined;
    const kamer = w && ruimte(w[0]);
    return w && kamer ? { kamer, zoekt: w[1] } : null;
}

/** Op de voordeur: drie vragen, zoals in de schets. */
export const HALVRAGEN = ['Wat hebben we zaterdag omgezet?', 'Wie moet mij nog betalen?', 'Wat is er duurder geworden?'];
/** In het gesprek zelf: wat je bijvoorbeeld kunt vragen. */
export const VOORBEELDVRAGEN = ['Vertel me de dag', 'Wat ligt er voor mij klaar?', 'Wat hebben we zaterdag omgezet?', 'Wie moet mij nog betalen?', 'Wat is er duurder geworden?', 'Hoe staat de btw ervoor?'];

/** Schermen die zelf het hele venster vullen of al een gesprek zijn: daar geen vraagbalk onderaan. */
const ZONDER_VRAAGBALK = [/^\/$/, /^\/kantoor\/gesprek$/, /^\/template-editor/, /\/menukaart-editor/, /^\/ai-chat/];
export const heeftVraagbalk = (pad: string): boolean => !ZONDER_VRAAGBALK.some((r) => r.test(pad));
