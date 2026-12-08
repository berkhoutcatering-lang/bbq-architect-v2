// Een mail opbouwen voor Gmail messages.send: platte tekst in UTF-8, als antwoord in hetzelfde gesprek.
import { splitsAdres } from './bericht';

export interface MimeInvoer {
    van: string;
    aan: string;
    onderwerp: string;
    tekst: string;
    inReplyTo?: string | null;
    references?: string | null;
}

const ascii = (s: string) => /^[\x20-\x7e]*$/.test(s);

/**
 * Naam en adres als één kopregel-adres. De naam staat altijd tussen aanhalingstekens:
 * zonder wordt "Vries, Jan de <jan@x.nl>" gelezen als twee ontvangers.
 */
export function adresKop(naam: string | null | undefined, email: string): string {
    const schoon = (naam ?? '').replace(/[<>"\\\r\n]/g, '').replace(/\s+/g, ' ').trim();
    return schoon ? `"${schoon}" <${email}>` : email;
}

/** Geen regeleinden in kopregels: anders kan iemand er een Bcc in smokkelen. */
function veilig(naam: string, waarde: string): string {
    if (/[\r\n]/.test(waarde)) throw new Error(`Ongeldige ${naam}`);
    return waarde.trim();
}

/** RFC 2047: =?UTF-8?B?…?=, in stukjes van hooguit 45 bytes zonder een teken te breken. */
function codeerWoorden(s: string): string {
    const stukken: string[] = [];
    let huidig = '';
    for (const teken of Array.from(s)) {
        if (Buffer.byteLength(huidig + teken) > 45) { stukken.push(huidig); huidig = ''; }
        huidig += teken;
    }
    if (huidig) stukken.push(huidig);
    return stukken.map((x) => `=?UTF-8?B?${Buffer.from(x, 'utf8').toString('base64')}?=`).join('\r\n ');
}

const kopTekst = (s: string) => (ascii(s) ? s : codeerWoorden(s));

function kopAdres(s: string): string {
    if (ascii(s)) return s;
    const { naam, email } = splitsAdres(s);
    return naam ? `${codeerWoorden(naam)} <${email}>` : email;
}

/** De ruwe mail als base64url, klaar voor messages.send. */
export function maakMime(o: MimeInvoer): string {
    const van = veilig('afzender', o.van);
    const aan = veilig('ontvanger', o.aan);
    const onderwerp = veilig('onderwerp', o.onderwerp);
    const inReplyTo = o.inReplyTo ? veilig('In-Reply-To', o.inReplyTo) : null;
    const references = o.references ? veilig('References', o.references) : null;

    const koppen = [
        `From: ${kopAdres(van)}`,
        `To: ${kopAdres(aan)}`,
        `Subject: ${kopTekst(onderwerp)}`,
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
    ];
    if (inReplyTo) {
        koppen.push(`In-Reply-To: ${inReplyTo}`);
        koppen.push(`References: ${[references, inReplyTo].filter(Boolean).join(' ')}`);
    }
    const body = (Buffer.from(o.tekst.replace(/\r?\n/g, '\r\n'), 'utf8').toString('base64').match(/.{1,76}/g) ?? ['']).join('\r\n');
    return Buffer.from(`${koppen.join('\r\n')}\r\n\r\n${body}`, 'utf8').toString('base64url');
}
