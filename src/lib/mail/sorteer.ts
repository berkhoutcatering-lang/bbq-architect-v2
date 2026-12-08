// Sorteren in mapjes: eerst vaste regels, alleen wat overblijft gaat naar de AI (sorteerAi.ts).
// Elke regel geeft een reden die Mathijs ziet als hij op het mapje tikt.
import { vanMij, type MailFeiten } from './bericht';

export type Map = 'aanvragen' | 'offertes' | 'facturen' | 'vragen' | 'overig' | 'verstuurd';
export const MAPPEN: Map[] = ['aanvragen', 'offertes', 'facturen', 'vragen', 'overig', 'verstuurd'];

export interface SorteerContext {
    /** Mapje dat Mathijs eerder zelf koos voor deze afzender. */
    eigenRegel: Exclude<Map, 'verstuurd'> | null;
    isAanvraagformulier: boolean;
    openLeadZonderOfferte: boolean;
    openOfferte: boolean;
    gesprekOverOfferte: boolean;
    isLeverancier: boolean;
}

export interface Keuze { map: Map; reden: string }

const FACTUUR = /\b(factuur|facturen|invoice|nota|rekening)\b/i;
const DIENST_NAAM = /^(no-?reply|do-?not-?reply|notifications?|notificaties?|mailer(-daemon)?|bounce[s]?|alerts?)([+.@-]|$)/i;
const DIENST_DOMEIN = /(^|\.)(github\.com|google\.com|googlemail\.com|strato\.(nl|de|com)|vercel\.com|supabase\.(io|com)|stripe\.com|mollie\.com|facebookmail\.com|linkedin\.com|apple\.com|anthropic\.com)$/i;

const isDienstDomein = (email: string) => { const domein = email.toLowerCase().split('@')[1] ?? ''; return DIENST_DOMEIN.test(domein) || domein.startsWith('accounts.'); };

/** Een melding van een dienst, geen mens. */
export function isDienstAfzender(email: string): boolean {
    return DIENST_NAAM.test(email.toLowerCase().split('@')[0] ?? '') || isDienstDomein(email);
}

/** De melding van ons eigen aanvraagformulier: vast onderwerp, verstuurd vanaf onze eigen afzender. Het antwoordadres is dat van de klant. */
export function isAanvraagformulier(f: Pick<MailFeiten, 'onderwerp' | 'afzenderEmail'>, eigenAfzender: string): boolean {
    return f.onderwerp.startsWith('Nieuwe aanvraag van ') && (!eigenAfzender || f.afzenderEmail === eigenAfzender.toLowerCase());
}

/** Volgorde in Belangrijk vandaag: aanvragen → facturen → vragen → offertes. */
export function prioriteit(map: Map): number {
    return ({ aanvragen: 1, facturen: 2, vragen: 3, offertes: 4 } as Partial<Record<Map, number>>)[map] ?? 9;
}

const BEZORGER = /^(mailer-daemon|postmaster)$/i;
const NIET_AANGEKOMEN = /undeliver|delivery status notification|delivery (has )?failed|mail delivery (failed|subsystem)|returned mail|failure notice|niet (af|be)?(ge)?(leverd|zorgd)|onbestelbaar|address not found|adres niet gevonden/i;

/** Een melding dat een mail van hem niet is aangekomen (verkeerd adres, volle mailbox). */
function isNietAangekomen(f: Pick<MailFeiten, 'afzenderEmail' | 'onderwerp'>): boolean {
    const naam = f.afzenderEmail.toLowerCase().split('@')[0] ?? '';
    return BEZORGER.test(naam) || (DIENST_NAAM.test(naam) && NIET_AANGEKOMEN.test(f.onderwerp));
}

/** Het mapje volgens de vaste regels, of null: dan kiest de AI. */
export function sorteerMetRegels(f: MailFeiten, c: SorteerContext): Keuze | null {
    if (vanMij(f)) return { map: 'verstuurd', reden: 'Door jou verstuurd' };
    if (c.eigenRegel) return { map: c.eigenRegel, reden: 'Zo zette je mail van deze afzender eerder' };
    /* Vóór de dienst-regel: een mail die terugkomt is geen ruis, die moet hij zien. */
    if (isNietAangekomen(f)) return { map: 'vragen', reden: 'In Vragen omdat: een mail van jou is niet aangekomen' };
    if (c.isAanvraagformulier) return { map: 'aanvragen', reden: 'In Aanvragen omdat: via je aanvraagformulier' };
    if (c.openLeadZonderOfferte) return { map: 'aanvragen', reden: 'In Aanvragen omdat: deze afzender heeft een open aanvraag zonder offerte' };
    if (c.gesprekOverOfferte) return { map: 'offertes', reden: 'In Offertes omdat: antwoord op een offerte die je stuurde' };
    if (c.openOfferte) return { map: 'offertes', reden: 'In Offertes omdat: deze afzender heeft een open offerte' };
    if (f.heeftPdf) {
        if (c.isLeverancier) return { map: 'facturen', reden: 'In Facturen omdat: pdf van een bekende leverancier' };
        if (FACTUUR.test(f.onderwerp) || f.bijlagen.some((b) => FACTUUR.test(b.naam.replace(/[_-]/g, ' ')))) {
            return { map: 'facturen', reden: 'In Facturen omdat: pdf en er staat factuur in onderwerp of bestandsnaam' };
        }
    }
    /* Het antwoordadres telt (een contactformulier komt van een no-reply maar is van een mens); een bekende dienst blijft een dienst. */
    if (isDienstAfzender(f.vanEmail) || isDienstDomein(f.afzenderEmail)) return { map: 'overig', reden: 'In Overig omdat: automatische melding van een dienst' };
    if (f.lijstUitschrijven) return { map: 'overig', reden: 'In Overig omdat: nieuwsbrief (met afmeldlink)' };
    if (f.labels.some((l) => l === 'CATEGORY_PROMOTIONS' || l === 'CATEGORY_SOCIAL')) return { map: 'overig', reden: 'In Overig omdat: Gmail ziet het als reclame of sociaal' };
    return null;
}
