// Een Gmail-bericht omzetten naar wat het mailscherm nodig heeft: kopregels en leesbare tekst.
// Puur: geen netwerk, geen database.
import { delen, type Deel, type RuwBericht } from '@/lib/souschef/gmail';

export interface Bijlage { deel: string; naam: string; soort: string }

/** Wat het scherm zelf kan laten zien; de rest wordt een download. */
const IN_BEELD = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

/** Het soort bestand zoals wij het gebruiken: image/jpg heet image/jpeg, en een .pdf die als "onbekend bestand" is meegestuurd is een pdf. */
function soortVan(d: Deel): string {
    const s = (d.mimeType ?? '').toLowerCase();
    if (s === 'image/jpg') return 'image/jpeg';
    if ((s === '' || s === 'application/octet-stream' || s === 'application/x-pdf') && /\.pdf$/i.test(d.filename ?? '')) return 'application/pdf';
    return s;
}

/** Een bijlage van een bericht. Gmail geeft bij elk ophalen een nieuwe sleutel; het onderdeel-nummer blijft gelijk. */
export function vindMailBijlage(b: RuwBericht, deelId: string): { naam: string; soort: string; sleutel: string; inBeeld: boolean } | null {
    const d = [...delen(b.payload)].find((x) => x.partId === deelId);
    if (!d?.filename || !d.body?.attachmentId) return null;
    const soort = soortVan(d);
    return { naam: d.filename, soort, sleutel: d.body.attachmentId, inBeeld: IN_BEELD.has(soort) };
}

export interface MailFeiten {
    gmailId: string;
    threadId: string;
    messageId: string | null;
    references: string | null;
    vanNaam: string | null;
    /** Het adres om te beantwoorden: Reply-To als die er is (aanvraagformulier, contactformulieren), anders de afzender. */
    vanEmail: string;
    /** De echte afzender (From). */
    afzenderEmail: string;
    aan: string;
    onderwerp: string;
    ontvangen: Date;
    stukje: string;
    labels: string[];
    lijstUitschrijven: boolean;
    bijlagen: Bijlage[];
    heeftPdf: boolean;
}

/** "Jan de Vries" <jan@x.nl> → naam + adres (adres in kleine letters). */
export function splitsAdres(kop: string): { naam: string | null; email: string } {
    const m = kop.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
    if (!m) return { naam: null, email: kop.trim().toLowerCase() };
    const naam = m[1].replace(/^"(.*)"$/, '$1').trim();
    return { naam: naam || null, email: m[2].trim().toLowerCase() };
}

const ADRES = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;

/** Het eerste echte adres uit een kopregel met mogelijk meer adressen. Komma's binnen aanhalingstekens horen bij een naam. */
function eersteAdres(kop: string): { naam: string | null; email: string } | null {
    const a = splitsAdres(kop.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)[0] ?? '');
    return ADRES.test(a.email) ? a : null;
}

export function leesFeiten(b: RuwBericht): MailFeiten {
    const kop = (naam: string) => b.payload?.headers?.find((h) => h.name.toLowerCase() === naam)?.value ?? '';
    const van = splitsAdres(kop('from'));
    const antwoord = eersteAdres(kop('reply-to'));
    const naarAnder = !!antwoord && antwoord.email !== van.email;
    const ms = Number(b.internalDate);
    const bijlagen: Bijlage[] = [...delen(b.payload)]
        .filter((d) => !!d.filename && !!d.body?.attachmentId)
        .map((d) => ({ deel: d.partId ?? '', naam: d.filename!, soort: soortVan(d) }));
    return {
        gmailId: b.id,
        threadId: b.threadId ?? b.id,
        messageId: kop('message-id') || null,
        references: kop('references') || null,
        vanNaam: naarAnder ? antwoord.naam : van.naam,
        vanEmail: naarAnder ? antwoord.email : van.email,
        afzenderEmail: van.email,
        aan: kop('to'),
        onderwerp: kop('subject'),
        ontvangen: new Date(Number.isFinite(ms) && ms > 0 ? ms : Date.now()),
        stukje: decodeEntiteiten(b.snippet ?? '').slice(0, 300),
        labels: b.labelIds ?? [],
        lijstUitschrijven: kop('list-unsubscribe') !== '',
        bijlagen,
        heeftPdf: bijlagen.some((x) => x.soort === 'application/pdf' || /\.pdf$/i.test(x.naam)),
    };
}

export const vanMij = (f: Pick<MailFeiten, 'labels'>) => f.labels.includes('SENT');

const ENTITEITEN: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", euro: '€' };

function decodeEntiteiten(s: string): string {
    return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (heel, e: string) => {
        if (e[0] === '#') {
            const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
            return Number.isFinite(n) ? String.fromCodePoint(n) : heel;
        }
        return ENTITEITEN[e.toLowerCase()] ?? heel;
    });
}

/** HTML → platte tekst: alinea's en regeleinden blijven, de rest gaat weg. */
export function htmlNaarTekst(html: string): string {
    const t = html
        .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|div|h[1-6]|li|tr|blockquote)>/gi, '\n\n')
        .replace(/<[^>]+>/g, '');
    return decodeEntiteiten(t)
        .replace(/[ \t ]+/g, ' ')
        .replace(/ *\n */g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

const inhoud = (d: Deel) => (d.body?.data ? Buffer.from(d.body.data, 'base64url').toString('utf8') : '');
const isBijlage = (d: Deel) => !!d.filename;

/** De leesbare tekst: eerst text/plain, anders html omgezet, anders het stukje. */
export function leesTekst(b: RuwBericht): string {
    const alle = [...delen(b.payload)].filter((d) => !isBijlage(d));
    const plat = alle.find((d) => (d.mimeType ?? '').toLowerCase() === 'text/plain' && inhoud(d).trim());
    if (plat) return inhoud(plat).replace(/\r\n/g, '\n').trim();
    const html = alle.find((d) => (d.mimeType ?? '').toLowerCase() === 'text/html' && inhoud(d).trim());
    if (html) return htmlNaarTekst(inhoud(html));
    return decodeEntiteiten(b.snippet ?? '');
}
