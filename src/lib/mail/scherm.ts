// Kleine rekenhulpjes voor het mailscherm: voortgang, begroeting, en welke mails in welke weergave staan.
import type { KistjeStand } from './kistje';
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

export interface PortieUitslag {
    ok: true; nieuw: number; nogTeDoen: number;
    /** Er loopt al een ophaalronde voor deze gebruiker (ander tabblad, of de ochtendronde). Deze aanroep deed niets. */
    bezig?: boolean;
}

export interface OphaalLus {
    maxRondes?: number;
    /** Is het scherm weg? Dan vraagt het niet verder; een nieuw scherm neemt het over. */
    gestopt?: () => boolean;
    /** Wachten tot de andere ronde klaar is. Standaard acht seconden. */
    pauze?: () => Promise<unknown>;
    /** Zo vaak wachten we op een andere ronde; daarna houden we op. */
    maxWachten?: number;
}

/**
 * Mail ophalen tot alles binnen is. Een grote achterstand (de eerste keer, of na een week zonder koppeling) komt in
 * porties: elke aanroep haalt een halve minuut op en zegt hoeveel er nog ligt. Na elke portie krijgt het scherm de
 * tussenstand, zodat de mail die er al is meteen in de lijst staat. Loopt er al een ronde, dan wacht het even en
 * probeert het opnieuw; ook dan ververst de lijst, want de andere ronde haalt intussen mail binnen.
 */
export async function haalAllesOp<F extends { ok: false }>(
    vernieuw: () => Promise<PortieUitslag | F>,
    naPortie: (tussenstand: { nieuw: number; nogTeDoen: number }) => Promise<void> | void,
    o: OphaalLus = {},
): Promise<PortieUitslag | (F & { nieuw: number; nogTeDoen: number })> {
    const { maxRondes = 40, maxWachten = 40, pauze = () => new Promise((klaar) => setTimeout(klaar, 8000)) } = o;
    let nieuw = 0;
    let nogTeDoen = 0;
    let gewacht = 0;
    for (let ronde = 0; ronde < maxRondes;) {
        const j = await vernieuw();
        if (j.ok === false) return { ...j, nieuw, nogTeDoen };
        if (j.bezig) {
            await naPortie({ nieuw, nogTeDoen });
            if (o.gestopt?.()) break;
            if (gewacht++ >= maxWachten) return { ok: true, nieuw, nogTeDoen, bezig: true };
            await pauze();
            continue;
        }
        /* Komt er niets bij en wordt de stapel niet kleiner, dan zit er iets vast: stoppen, niet eindeloos doorvragen. */
        const vooruit = ronde === 0 || j.nieuw > 0 || j.nogTeDoen < nogTeDoen;
        nieuw += j.nieuw;
        nogTeDoen = j.nogTeDoen;
        await naPortie({ nieuw, nogTeDoen });
        ronde++;
        if (!nogTeDoen || !vooruit || o.gestopt?.()) break;
    }
    return { ok: true, nieuw, nogTeDoen };
}

/**
 * Wat er in het factuurblokje van een geopende mail staat. Een factuurmelding zonder bijlage ("je factuur staat klaar")
 * heeft niets om uit te lezen en niets om naar het bonnenkistje te sturen.
 */
export function factuurBlok(m: { factuur_bedrag_cents: number | null; factuur_gelezen_at: string | null; kistje?: KistjeStand | null }, aantalBijlagen: number): { kop: string; melding: string | null; uitleg: string | null; naarKistje: boolean } {
    if (aantalBijlagen === 0) {
        return { kop: 'Factuur zonder bijlage', melding: 'Geen pdf bij deze mail', uitleg: 'De factuur staat bij de afzender zelf. Haal hem daar op en zet hem in het bonnenkistje.', naarKistje: false };
    }
    const melding = m.factuur_bedrag_cents != null ? null : m.factuur_gelezen_at ? 'Bedrag niet gevonden in de pdf' : 'Bedrag nog niet gelezen';
    /* Wat de ochtendronde ermee deed. Staat hij erin, dan is de knop niet meer nodig. */
    const k = m.kistje;
    /* `keuze`: een van de bestanden wacht nog op hem (misschien dubbel), dus dan blijft de knop. */
    if (k?.uitslag === 'in_kistje') return { kop: 'Uit de pdf gelezen', melding, uitleg: ['Staat in het bonnenkistje. Kijk hem daar na, dan telt hij mee voor de btw.', k.reden].filter(Boolean).join(' '), naarKistje: !!k.keuze };
    const uitleg = k ? `Niet vanzelf in het bonnenkistje gezet. ${k.reden ?? ''}`.trim() : null;
    /* Het bonnenkistje kent geen geld terug: een creditfactuur werd daar een gewone uitgave. */
    if (k?.credit && !k.keuze) return { kop: 'Uit de pdf gelezen', melding: 'Creditfactuur', uitleg, naarKistje: false };
    return { kop: 'Uit de pdf gelezen', melding, uitleg, naarKistje: true };
}
