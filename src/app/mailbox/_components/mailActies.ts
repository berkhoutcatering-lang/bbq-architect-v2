// Alles wat het mailscherm aan de server vraagt, op één plek. Het scherm krijgt dit als pakketje mee,
// zodat het proefscherm (/e2e-test/mail) dezelfde knoppen kan nalopen zonder echte Gmail.
import { afhandelen, andersSchrijven, eenMail, laadLijst, leesMail, naarKistje, nieuweMail, ongedaan, terugOpen, vanAdressen, verplaatsMail, verstuur, zoekMail, zoekOntvangers } from '../acties';
import type { KoppelWaarom } from './KoppelKaart';

/** `nogTeDoen`: mails die nog niet binnen zijn; het scherm vraagt door tot dit nul is. `bezig`: er loopt al een ronde, deze deed niets. */
export type VernieuwUitslag = { ok: true; nieuw: number; nogTeDoen: number; bezig?: boolean } | { ok: false; koppelen?: KoppelWaarom; fout?: string };

export interface MailActies {
    laadLijst: typeof laadLijst;
    leesMail: typeof leesMail;
    eenMail: typeof eenMail;
    verstuur: typeof verstuur;
    nieuweMail: typeof nieuweMail;
    afhandelen: typeof afhandelen;
    ongedaan: typeof ongedaan;
    terugOpen: typeof terugOpen;
    verplaatsMail: typeof verplaatsMail;
    naarKistje: typeof naarKistje;
    andersSchrijven: typeof andersSchrijven;
    vanAdressen: typeof vanAdressen;
    zoekMail: typeof zoekMail;
    zoekOntvangers: typeof zoekOntvangers;
    /** Nieuwe mail ophalen uit Gmail en concepten klaarzetten. Eén portie; `nogTeDoen` zegt of er nog meer ligt. */
    vernieuw(): Promise<VernieuwUitslag>;
    /** Open facturen uitlezen (bedrag en datum); geeft terug hoeveel er gelezen zijn. */
    leesFacturen(): Promise<number>;
    /** Een pdf of plaatje uit een mail, of null als hij niet te openen is. */
    haalBijlage(mailId: string, deel: string): Promise<Blob | null>;
    /** Het adres van een bijlage, om hem in een nieuw tabblad te openen. */
    bijlageLink(mailId: string, deel: string): string;
}

const bijlageLink = (mailId: string, deel: string) => `/api/mail/bijlage/${mailId}/${deel}`;

async function haalBijlage(mailId: string, deel: string): Promise<Blob | null> {
    const res = await fetch(bijlageLink(mailId, deel));
    return res.ok ? res.blob() : null;
}

async function vernieuw(): Promise<VernieuwUitslag> {
    try {
        const res = await fetch('/api/mail/vernieuw', { method: 'POST' });
        const j = await res.json().catch(() => null) as { koppelen?: KoppelWaarom; error?: string; nieuw?: number; nogTeDoen?: number; ok?: boolean; bezig?: boolean } | null;
        if (j?.koppelen) return { ok: false, koppelen: j.koppelen };
        if (!res.ok || !j?.ok) return { ok: false, fout: j?.error ?? 'Mail ophalen is niet gelukt.' };
        return { ok: true, nieuw: j.nieuw ?? 0, nogTeDoen: j.nogTeDoen ?? 0, bezig: !!j.bezig };
    } catch {
        return { ok: false, fout: 'Geen verbinding. Probeer het zo opnieuw.' };
    }
}

async function leesFacturen(): Promise<number> {
    try {
        const j = await fetch('/api/mail/facturen', { method: 'POST' }).then((x) => x.json()) as { gelezen?: number } | null;
        return j?.gelezen ?? 0;
    } catch {
        return 0;
    }
}

export const ECHTE_ACTIES: MailActies = {
    laadLijst, leesMail, eenMail, verstuur, nieuweMail, afhandelen, ongedaan, terugOpen, verplaatsMail, naarKistje, andersSchrijven, vanAdressen, zoekMail, zoekOntvangers, vernieuw, leesFacturen, haalBijlage, bijlageLink,
};
