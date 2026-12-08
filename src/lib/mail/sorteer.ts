// Sorteren in mapjes: eerst vaste regels, alleen wat overblijft gaat naar de AI (sorteerAi.ts).
// Elke regel geeft een reden die Mathijs ziet als hij op het mapje tikt.
import { vanMij, type MailFeiten } from './bericht';

export type Map = 'aanvragen' | 'offertes' | 'facturen' | 'vragen' | 'overig' | 'verstuurd';
export const MAPPEN: Map[] = ['aanvragen', 'offertes', 'facturen', 'vragen', 'overig', 'verstuurd'];

/**
 * Verhoog dit getal als de vaste regels hieronder veranderen. Wachtende mail die de regels of de AI een mapje gaven,
 * wordt dan bij de eerstvolgende ronde opnieuw gesorteerd (hersorteer in ophalen.ts).
 */
export const SORTEER_VERSIE = 1;

export interface SorteerContext {
    /** Mapje dat Mathijs eerder zelf koos voor deze afzender. */
    eigenRegel: Exclude<Map, 'verstuurd'> | null;
    isAanvraagformulier: boolean;
    /** Het antwoordadres is een van zijn eigen adressen: antwoorden zou naar hemzelf gaan. */
    vanJezelf: boolean;
    /** Verstuurd door zijn eigen site of door BBQ Architect (de afzender is het adres waarmee die mailen). */
    vanEigenSite: boolean;
    openLeadZonderOfferte: boolean;
    openOfferte: boolean;
    gesprekOverOfferte: boolean;
    isLeverancier: boolean;
}

export interface Keuze { map: Map; reden: string }

const FACTUUR = /\b(factuur\w*|facturen|invoice\w*|creditnota|nota|rekening|betalingsherinnering|aanmaning|receipt)\b/i;
/**
 * Een pdf van een leverancier die duidelijk iets anders is dan een factuur. Bewust zonder "bestelling" en "order":
 * een webwinkel stuurt de factuur vaak mee met de verzendmelding, en een factuur die in Overig verdwijnt is erger
 * dan een pakbon in Facturen.
 */
const ANDER_DOCUMENT = /\b(leveringsorder|leverbon|afleverbon|pakbon|vrachtbrief|orderbevestiging|bestelbevestiging|opdrachtbevestiging|offerte|prijslijst|aanbieding(en)?|assortiment|catalogus)\b/i;
/** "Je factuur staat klaar": de factuur zelf zit er niet bij. Strenger dan FACTUUR, want het woord alleen zegt zonder pdf weinig. */
const FACTUUR_MELDING = /^(factuur|facturen|invoice|receipt)\b|\b(je|jouw|uw|your|onze)\b[^.!?:]{0,40}\b(factuur|facturen|invoice|receipt)\b|\b(nieuwe|new)\s+(factuur|invoice)\b|\b(factuur|facturen|invoice)\b[^.!?:]{0,40}\b(sta(at|an) klaar|beschikbaar|is ready|available)\b/i;
/** Een melding dat een factuur betááld is gaat over geld dat binnenkwam, niet over iets dat hij moet betalen. */
const AL_BETAALD = /\b(betaling ontvangen|(is|zijn) betaald|payment received|(has|have) been paid|was paid)\b/i;
/** De bevestiging die een klant na een aanvraag krijgt. Die heeft geen apart antwoordadres en lijkt daardoor op een melding aan hemzelf. */
const KLANTBEVESTIGING = /^aanvraag ontvangen\b/i;
const DIENST_NAAM = /^(no-?reply|do-?not-?reply|notifications?|notificaties?|mailer(-daemon)?|bounce[s]?|alerts?)([+.@-]|$)/i;
const DIENST_DOMEIN = /(^|\.)(github\.com|google\.com|googlemail\.com|strato\.(nl|de|com)|vercel\.com|supabase\.(io|com)|stripe\.com|mollie\.com|facebookmail\.com|linkedin\.com|apple\.com|anthropic\.com)$/i;

const isDienstDomein = (email: string) => { const domein = email.toLowerCase().split('@')[1] ?? ''; return DIENST_DOMEIN.test(domein) || domein.startsWith('accounts.'); };

/** Een melding van een dienst, geen mens. */
export function isDienstAfzender(email: string): boolean {
    return DIENST_NAAM.test(email.toLowerCase().split('@')[0] ?? '') || isDienstDomein(email);
}

/** Eén schrijfwijze per adres: Gmail kent geen punten en geen "+iets" vóór de @. */
function kaalAdres(email: string): string {
    const [naam = '', domein = ''] = email.trim().toLowerCase().split('@');
    return /^(gmail|googlemail)\.com$/.test(domein) ? `${naam.split('+')[0].replace(/\./g, '')}@gmail.com` : `${naam}@${domein}`;
}

/** Is dit een van zijn eigen adressen (het gekoppelde postvak, het zakelijke adres, de afzender van zijn site)? */
export function isEigenAdres(email: string, eigen: string[]): boolean {
    if (!email.includes('@')) return false;
    const a = kaalAdres(email);
    return eigen.some((e) => e.includes('@') && kaalAdres(e) === a);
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

/** Voor een mail waar we niets over de afzender weten. */
export const LEGE_CONTEXT: SorteerContext = { eigenRegel: null, isAanvraagformulier: false, vanJezelf: false, vanEigenSite: false, openLeadZonderOfferte: false, openOfferte: false, gesprekOverOfferte: false, isLeverancier: false };

/** Het mapje volgens de vaste regels, of null: dan kiest de AI. */
export function sorteerMetRegels(f: MailFeiten, c: SorteerContext): Keuze | null {
    if (vanMij(f)) return { map: 'verstuurd', reden: 'Door jou verstuurd' };
    if (c.eigenRegel) return { map: c.eigenRegel, reden: 'Zo zette je mail van deze afzender eerder' };
    /* Vóór de dienst-regel: een mail die terugkomt is geen ruis, die moet hij zien. */
    if (isNietAangekomen(f)) return { map: 'vragen', reden: 'In Vragen omdat: een mail van jou is niet aangekomen' };
    if (c.isAanvraagformulier) return { map: 'aanvragen', reden: 'In Aanvragen omdat: via je aanvraagformulier' };
    if (c.vanJezelf && c.vanEigenSite) {
        /* Een bevestiging aan een klant komt alleen bij hemzelf uit als hij met zijn eigen adres test. De site zet daar zijn adres als antwoordadres op. */
        if (f.vanEmail !== f.afzenderEmail || KLANTBEVESTIGING.test(f.onderwerp)) {
            return { map: 'overig', reden: 'In Overig omdat: kopie van een bevestiging van je eigen site (een antwoord zou naar jezelf gaan)' };
        }
        /* Wat overblijft schreef BBQ Architect aan hem: een bestelling die niet in de productie staat, de voorraad van vandaag. */
        return { map: 'vragen', reden: 'In Vragen omdat: melding van BBQ Architect voor jou' };
    }
    /* Niet voor zijn eigen adres: daar staan testaanvragen en -offertes op, en die maakten van elke mail een "aanvraag". */
    if (!c.vanJezelf) {
        if (c.openLeadZonderOfferte) return { map: 'aanvragen', reden: 'In Aanvragen omdat: deze afzender heeft een open aanvraag zonder offerte' };
        if (c.gesprekOverOfferte) return { map: 'offertes', reden: 'In Offertes omdat: antwoord op een offerte die je stuurde' };
        if (c.openOfferte) return { map: 'offertes', reden: 'In Offertes omdat: deze afzender heeft een open offerte' };
    }
    if (f.heeftPdf) {
        const noemtFactuur = FACTUUR.test(f.onderwerp) || f.bijlagen.some((b) => FACTUUR.test(b.naam.replace(/[_-]/g, ' ')));
        /* Een leverancier stuurt ook pakbonnen en orderbevestigingen als pdf: zegt het onderwerp dat, dan is het geen factuur. */
        if (c.isLeverancier && !ANDER_DOCUMENT.test(f.onderwerp)) return { map: 'facturen', reden: 'In Facturen omdat: pdf van een bekende leverancier' };
        if (noemtFactuur) return { map: 'facturen', reden: 'In Facturen omdat: pdf en er staat factuur in onderwerp of bestandsnaam' };
    }
    /* Het antwoordadres telt (een contactformulier komt van een no-reply maar is van een mens); een bekende dienst blijft een dienst. */
    const dienst = isDienstAfzender(f.vanEmail) || isDienstDomein(f.afzenderEmail);
    const reclame = f.labels.some((l) => l === 'CATEGORY_PROMOTIONS' || l === 'CATEGORY_SOCIAL');
    /* Alleen van een dienst: een mens die over een factuur mailt kan een vraag hebben, dat beoordeelt de AI. */
    if (dienst && !f.lijstUitschrijven && !reclame && FACTUUR_MELDING.test(f.onderwerp) && !AL_BETAALD.test(f.onderwerp)) {
        return { map: 'facturen', reden: 'In Facturen omdat: factuurmelding zonder pdf (de factuur staat bij de afzender zelf)' };
    }
    if (dienst) return { map: 'overig', reden: 'In Overig omdat: automatische melding van een dienst' };
    if (f.lijstUitschrijven) return { map: 'overig', reden: 'In Overig omdat: nieuwsbrief (met afmeldlink)' };
    if (reclame) return { map: 'overig', reden: 'In Overig omdat: Gmail ziet het als reclame of sociaal' };
    return null;
}
