// Versturen en afhandelen. Versturen gebeurt alleen hier, na een klik van de eigenaar.
// Eerst claimen (open → bezig), dan pas Gmail: twee keer klikken geeft nooit twee mails.
// De database (MailDeur) en Gmail (VerstuurBron) komen van buiten, zodat dit zonder netwerk te testen is.
import { GmailToegangFout } from '@/lib/souschef/gmail';
import { MailOnzekerFout, type Gmail } from './gmailApi';
import { adresKop, maakMime } from './mime';
import { LABELNAAM } from './ophalen';
import type { Map } from './sorteer';
import { heeftOpenPlek, WEET_NIET } from './tekst';

export type Hoe = 'verstuurd' | 'klaar' | 'kistje' | 'betaald' | 'gelezen';
export type Uitslag = { ok: true } | { ok: false; fout: string; koppelen?: boolean; /** Niet zeker of de mail weg is: niet zomaar nog eens versturen. */ misschienWeg?: true };

export interface MailKop {
    status: string; hoe: string | null; map: string; gmailId: string; threadId: string;
    messageId: string | null; references: string | null; vanEmail: string; vanNaam: string | null; klantId: number | null;
}

export interface MailDeur {
    /** open → bezig, in één stap. Null als de mail niet (meer) open is. */
    claim(mailId: string): Promise<MailKop | null>;
    laatLos(mailId: string): Promise<void>;
    rondAf(mailId: string, hoe: Hoe): Promise<void>;
    conceptVerstuurd(mailId: string, c: { onderwerp: string; tekst: string }): Promise<void>;
    logVerzonden(m: { aan: string; aanNaam: string | null; onderwerp: string; tekst: string; klantId: number | null }): Promise<void>;
    /** afgehandeld → open, in één stap. Null als de mail niet afgehandeld is. */
    zetOpen(mailId: string): Promise<MailKop | null>;
    lees(mailId: string): Promise<MailKop | null>;
    zetMap(mailId: string, map: Map): Promise<void>;
    bewaarRegel(vanEmail: string, map: Map): Promise<void>;
    labelId(naam: string): Promise<string | null>;
}

export type VerstuurBron = Pick<Gmail, 'verstuur' | 'wijzigLabels'>;

const VERLOPEN: Uitslag = { ok: false, fout: 'Je Gmail-koppeling is verlopen. Koppel opnieuw en probeer het nog eens.', koppelen: true };
const OPEN_PLEK: Uitslag = { ok: false, fout: 'Vul eerst in wat nog tussen [haken] staat. Daarna kun je versturen.' };
const isAdres = (s: string) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s);

/** Opruimen in Gmail is extra: lukt het niet, dan blijft wat in BBQ Architect gebeurde gewoon staan. */
async function stil(f: () => Promise<unknown>): Promise<void> {
    try { await f(); } catch (e) { console.error('[mail/gmail-opruimen]', e instanceof Error ? e.message : e); }
}

/** Een paar keer proberen met een korte pauze. Geeft false als het blijft mislukken; gooit niet. */
async function volhouden(wat: string, f: () => Promise<unknown>): Promise<boolean> {
    for (const pauze of [0, 150, 400]) {
        if (pauze) await new Promise((r) => setTimeout(r, pauze));
        try { await f(); return true; } catch (e) { console.error(`[mail/${wat}]`, e instanceof Error ? e.message : e); }
    }
    return false;
}

export async function verstuurAntwoord(deur: MailDeur, bron: VerstuurBron, o: { mailId: string; onderwerp: string; tekst: string; van: string }): Promise<Uitslag> {
    if (!o.tekst.trim() || !o.onderwerp.trim()) return { ok: false, fout: 'Onderwerp of tekst ontbreekt.' };
    if (/[\r\n]/.test(o.van) || /[\r\n]/.test(o.onderwerp)) return { ok: false, fout: 'Afzender of onderwerp klopt niet.' };
    /* Ook hier, niet alleen in het scherm: een open plek van de AI gaat nooit naar een klant. */
    if (heeftOpenPlek(o.tekst) || heeftOpenPlek(o.onderwerp)) return OPEN_PLEK;

    const mail = await deur.claim(o.mailId);
    if (!mail) return { ok: false, fout: 'Deze mail is al afgehandeld of wordt net verstuurd.' };
    try {
        const raw = maakMime({ van: o.van, aan: adresKop(mail.vanNaam, mail.vanEmail), onderwerp: o.onderwerp, tekst: o.tekst, inReplyTo: mail.messageId, references: mail.references });
        await bron.verstuur(raw, mail.threadId);
    } catch (e) {
        await deur.laatLos(o.mailId);
        if (e instanceof GmailToegangFout) return VERLOPEN;
        console.error('[mail/versturen]', e instanceof Error ? e.message : e);
        return { ok: false, fout: 'Versturen is niet gelukt. Je concept staat er nog; probeer het zo opnieuw.' };
    }
    /* De mail is weg. Vanaf hier mag niets meer als "mislukt" terugkomen, anders stuurt hij hem nog eens.
       Lukt het afvinken echt niet, dan blijft de mail "bezig" (niet opnieuw te versturen) en sluit de
       volgende ophaalronde hem: die ziet zijn antwoord in het gesprek staan. */
    await volhouden('afvinken-na-versturen', () => deur.rondAf(o.mailId, 'verstuurd'));
    await stil(() => deur.conceptVerstuurd(o.mailId, { onderwerp: o.onderwerp, tekst: o.tekst }));
    await stil(() => deur.logVerzonden({ aan: mail.vanEmail, aanNaam: mail.vanNaam, onderwerp: o.onderwerp, tekst: o.tekst, klantId: mail.klantId }));
    await stil(() => bron.wijzigLabels(mail.gmailId, { eraf: ['INBOX', 'UNREAD'] }));
    return { ok: true };
}

export async function verstuurNieuw(deur: Pick<MailDeur, 'logVerzonden'>, bron: VerstuurBron, o: { aan: string; aanNaam: string | null; onderwerp: string; tekst: string; van: string; klantId?: number | null }): Promise<Uitslag> {
    const aan = o.aan.trim().toLowerCase();
    if (!isAdres(aan)) return { ok: false, fout: 'Dat is geen geldig e-mailadres.' };
    if (!o.tekst.trim() || !o.onderwerp.trim()) return { ok: false, fout: 'Onderwerp of tekst ontbreekt.' };
    if (heeftOpenPlek(o.tekst) || heeftOpenPlek(o.onderwerp)) return OPEN_PLEK;
    try {
        await bron.verstuur(maakMime({ van: o.van, aan: adresKop(o.aanNaam, aan), onderwerp: o.onderwerp, tekst: o.tekst }));
    } catch (e) {
        if (e instanceof GmailToegangFout) return VERLOPEN;
        console.error('[mail/versturen-nieuw]', e instanceof Error ? e.message : e);
        if (e instanceof MailOnzekerFout) return { ok: false, fout: WEET_NIET, misschienWeg: true };
        return { ok: false, fout: 'Versturen is niet gelukt. Probeer het zo opnieuw.' };
    }
    await stil(() => deur.logVerzonden({ aan, aanNaam: o.aanNaam, onderwerp: o.onderwerp, tekst: o.tekst, klantId: o.klantId ?? null }));
    return { ok: true };
}

/** Klaar zonder antwoord, Gelezen, Is al betaald, Naar bonnenkistje. */
export async function handelAf(deur: MailDeur, bron: VerstuurBron, mailId: string, hoe: Exclude<Hoe, 'verstuurd'>): Promise<Uitslag> {
    const mail = await deur.claim(mailId);
    if (!mail) return { ok: false, fout: 'Deze mail is al afgehandeld.' };
    if (!(await volhouden('afvinken', () => deur.rondAf(mailId, hoe)))) {
        await stil(() => deur.laatLos(mailId));
        return { ok: false, fout: 'Afvinken is niet gelukt. Probeer het zo opnieuw.' };
    }
    await stil(() => bron.wijzigLabels(mail.gmailId, { eraf: ['INBOX', 'UNREAD'] }));
    return { ok: true };
}

export async function maakOngedaan(deur: MailDeur, bron: VerstuurBron, mailId: string): Promise<Uitslag> {
    const nu = await deur.lees(mailId);
    /* Een verstuurd antwoord haal je niet terug; "gmail" en "voor_start" deed hij niet hier. */
    if (!nu || nu.status !== 'afgehandeld' || !['klaar', 'kistje', 'betaald', 'gelezen'].includes(nu.hoe ?? '')) return { ok: false, fout: 'Dit kan niet meer ongedaan gemaakt worden.' };
    const mail = await deur.zetOpen(mailId);
    if (!mail) return { ok: false, fout: 'Dit kan niet meer ongedaan gemaakt worden.' };
    await stil(() => bron.wijzigLabels(mail.gmailId, { erbij: ['INBOX'] }));
    return { ok: true };
}

/**
 * Een afgehandelde mail terug bij wachtend: hij sloot te vroeg (in Gmail gearchiveerd, van vóór de start),
 * of de klant heeft toch nog een antwoord nodig. Niet voor zijn eigen verstuurde mail.
 */
export async function zetTerugOpen(deur: MailDeur, bron: VerstuurBron, mailId: string): Promise<Uitslag> {
    const nee: Uitslag = { ok: false, fout: 'Deze mail kan niet terug naar wachtend.' };
    const nu = await deur.lees(mailId);
    if (!nu || nu.status !== 'afgehandeld' || nu.map === 'verstuurd') return nee;
    const mail = await deur.zetOpen(mailId);
    if (!mail) return nee;
    await stil(() => bron.wijzigLabels(mail.gmailId, { erbij: ['INBOX'] }));
    return { ok: true };
}

/** Naar een ander mapje; dat geldt daarna voor deze afzender. */
export async function verplaats(deur: MailDeur, bron: VerstuurBron, mailId: string, map: Exclude<Map, 'verstuurd'>): Promise<Uitslag> {
    const mail = await deur.lees(mailId);
    if (!mail || mail.map === 'verstuurd') return { ok: false, fout: 'Deze mail kan niet verplaatst worden.' };
    if (mail.map === map) return { ok: true };
    await deur.zetMap(mailId, map);
    await deur.bewaarRegel(mail.vanEmail, map);
    await stil(async () => {
        const [erbij, eraf] = await Promise.all([deur.labelId(LABELNAAM[map]), deur.labelId(LABELNAAM[mail.map as Exclude<Map, 'verstuurd'>])]);
        await bron.wijzigLabels(mail.gmailId, { erbij: erbij ? [erbij] : [], eraf: eraf ? [eraf] : [] });
    });
    return { ok: true };
}
