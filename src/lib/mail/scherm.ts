// Kleine rekenhulpjes voor het mailscherm: voortgang, begroeting, en welke mails in welke weergave staan.
import type { Map } from './sorteer';

export type Weergave = 'belangrijk' | Map;

export interface LijstMail { id: string; map: Map; status: 'open' | 'bezig' | 'afgehandeld'; ontvangen_at: string; prio: number }

/** `nogGeenMail`: Gmail is nog niet gekoppeld en er is nooit iets opgehaald. Dan weten we niet of de inbox leeg is. */
export function voortgang(afgehandeldVandaag: number, openBelangrijk: number, nogGeenMail = false): { procent: number; tekst: string; leeg: boolean } {
    if (nogGeenMail) return { procent: 0, tekst: 'Nog geen mail opgehaald', leeg: false };
    if (openBelangrijk <= 0) return { procent: 100, tekst: 'Inbox leeg. Tijd voor de smoker.', leeg: true };
    const totaal = afgehandeldVandaag + openBelangrijk;
    return { procent: Math.round((afgehandeldVandaag / totaal) * 100), tekst: `${afgehandeldVandaag} van ${totaal} afgehandeld`, leeg: false };
}

const WOORD: [Map, string, string][] = [['aanvragen', 'aanvraag', 'aanvragen'], ['facturen', 'factuur', 'facturen'], ['vragen', 'vraag', 'vragen'], ['offertes', 'offerte', 'offertes']];

export function begroeting(nu: Date, naam: string | null, open: Record<Map, number>): { kop: string; zin: string } {
    const uur = Number(new Intl.DateTimeFormat('nl-NL', { hour: 'numeric', hour12: false, timeZone: 'Europe/Amsterdam' }).format(nu));
    const groet = uur < 6 ? 'Goedenacht' : uur < 12 ? 'Goedemorgen' : uur < 18 ? 'Goedemiddag' : 'Goedenavond';
    const delen = WOORD.filter(([map]) => open[map] > 0).map(([map, een, meer]) => `${open[map]} ${open[map] === 1 ? een : meer}`);
    const totaal = WOORD.reduce((som, [map]) => som + open[map], 0);
    const opsomming = delen.length > 1 ? `${delen.slice(0, -1).join(', ')} en ${delen[delen.length - 1]}` : delen[0];
    return {
        kop: naam ? `${groet}, ${naam}` : groet,
        zin: totaal === 0 ? 'Er wacht niets op je.' : `Er ${totaal === 1 ? 'wacht' : 'wachten'} ${opsomming}.`,
    };
}

const nieuwsteEerst = <T extends LijstMail>(a: T, b: T) => b.ontvangen_at.localeCompare(a.ontvangen_at);

/** Welke mails een weergave toont, in volgorde. */
export function lijstVoor<T extends LijstMail>(mails: T[], weergave: Weergave): T[] {
    if (weergave === 'verstuurd') return mails.filter((m) => m.map === 'verstuurd').sort(nieuwsteEerst);
    const open = mails.filter((m) => m.status !== 'afgehandeld' && m.map !== 'verstuurd');
    if (weergave === 'belangrijk') return open.filter((m) => m.map !== 'overig').sort((a, b) => a.prio - b.prio || nieuwsteEerst(a, b));
    return open.filter((m) => m.map === weergave).sort(nieuwsteEerst);
}

/** Het begin van vandaag in Amsterdam (zomer- of wintertijd), als tijdstip. */
export function beginVanDag(nu: Date): Date {
    const dag = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Amsterdam' }).format(nu); // 2026-12-08
    const uurIn = (d: Date) => Number(new Intl.DateTimeFormat('nl-NL', { hour: 'numeric', hour12: false, timeZone: 'Europe/Amsterdam' }).format(d)) % 24;
    const winter = new Date(`${dag}T00:00:00+01:00`);
    return uurIn(winter) === 0 ? winter : new Date(`${dag}T00:00:00+02:00`);
}

const AMS = 'Europe/Amsterdam';
const dagIn = (d: Date) => new Intl.DateTimeFormat('sv-SE', { timeZone: AMS }).format(d);

/** Tijd voor in de lijst: van vandaag de tijd, anders de datum. Altijd Amsterdamse tijd, zodat server en browser hetzelfde tonen. */
export function wanneerKort(iso: string, nu: Date): string {
    const d = new Date(iso);
    if (dagIn(d) === dagIn(nu)) return new Intl.DateTimeFormat('nl-NL', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: AMS }).format(d);
    return new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'short', timeZone: AMS }).format(d).replace('.', '');
}

/** Volledige datum en tijd boven een geopende mail. */
export function wanneerLang(iso: string): string {
    return new Intl.DateTimeFormat('nl-NL', { weekday: 'short', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: AMS }).format(new Date(iso));
}

/** Per gesprek het nieuwste bericht, nieuwste gesprek eerst (voor "Mail" bij een klant). */
export function laatsteGesprekken<T extends { thread_id: string; ontvangen_at: string }>(rijen: T[], max: number): T[] {
    const gezien = new Set<string>();
    const uit: T[] = [];
    for (const r of [...rijen].sort((a, b) => b.ontvangen_at.localeCompare(a.ontvangen_at))) {
        if (gezien.has(r.thread_id)) continue;
        gezien.add(r.thread_id);
        uit.push(r);
        if (uit.length >= max) break;
    }
    return uit;
}
