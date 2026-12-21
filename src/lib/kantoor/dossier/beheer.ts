/**
 * Onderhoud (T02): SYNC-51 t/m 54. Zuiver; er wordt niets getest, gebouwd of
 * live gezet. De bestaande ochtendcontrole staat in lib/onderhoud.
 */
import { aantalZinnen, leesJson, maakOpdracht, type AiOpdracht } from './aitaak';
import { geefToegang, type Rolsoort, type Toegang } from './onderhoud';

/* ---------- SYNC-51 Koppelingwachter ---------- */

export interface Koppelingtest { naam: string; antwoord: 'werkt' | 'geweigerd' | 'geen_antwoord'; /** ISO-dag, of null als hij niet bekend is. */ verlooptOp: string | null }
export type Koppelingmelding = { naam: string; soort: 'storing'; tekst: string } | { naam: string; soort: 'verloopt'; tekst: string; datum: string } | { naam: string; soort: 'in_orde' } | { naam: string; soort: 'onbekend'; tekst: string };

/** De waarschuwtermijn stelt Mathijs in. Zonder termijn of zonder datum zegt de wachter niet dat alles goed is. */
export function bewaakKoppelingen(tests: Koppelingtest[], vandaag: string, termijnDagen: number | null): Koppelingmelding[] {
    return tests.map((t) => {
        if (t.antwoord !== 'werkt') return { naam: t.naam, soort: 'storing', tekst: t.antwoord === 'geweigerd' ? 'de toegang is geweigerd' : 'geen antwoord' };
        if (!t.verlooptOp) return { naam: t.naam, soort: 'onbekend', tekst: 'werkt, maar de verloopdatum is niet bekend' };
        const dagen = Math.round((Date.parse(t.verlooptOp) - Date.parse(vandaag)) / 86_400_000);
        if (dagen < 0) return { naam: t.naam, soort: 'verloopt', datum: t.verlooptOp, tekst: `verlopen op ${t.verlooptOp}` };
        if (termijnDagen === null) return { naam: t.naam, soort: 'onbekend', tekst: `verloopt op ${t.verlooptOp}; er is geen waarschuwtermijn ingesteld` };
        return dagen <= termijnDagen ? { naam: t.naam, soort: 'verloopt', datum: t.verlooptOp, tekst: `verloopt over ${dagen} dagen, op ${t.verlooptOp}` } : { naam: t.naam, soort: 'in_orde' };
    });
}

/* ---------- SYNC-52 Foutuitlegger ---------- */

const GEHEIMEN = [
    /\b(?:sk|pk|rk|whsec|sb_secret|sbp|ghp|gho|github_pat|xox[abp]|AIza)[-_A-Za-z0-9]{8,}/g, /\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, /\b(bearer|basic)\s+[\w.~+/=-]{8,}/gi,
    /\b(password|wachtwoord|passwd|secret|token|api[_-]?key|sleutel)\b(\s*[=:]\s*|"\s*:\s*")[^\s"',;]+/gi, /(\w+:\/\/[^:\s/]+:)[^@\s]+@/g,
];
/** Haalt sleutels en wachtwoorden eruit vóórdat er iets naar AI of naar een scherm gaat. */
export const zonderGeheimen = (t: string) => GEHEIMEN.reduce((s, r) => s.replace(r, '[weggelaten]'), t);

/** Fouten die software zelf kan uitleggen, gratis. */
const BEKEND: { herken: RegExp; tekst: string; actie: string }[] = [
    { herken: /invalid_grant|token.*(expired|revoked)|toegang.*(verlopen|ingetrokken)/i, tekst: 'De mail kon niet worden opgehaald, omdat de toegang is verlopen.', actie: 'Log opnieuw in bij Gmail.' },
    { herken: /\b429\b|rate.?limit/i, tekst: 'De andere kant vraagt om rust, omdat er te veel verzoeken waren.', actie: 'Wacht en kijk later of het vanzelf goed gaat.' },
    { herken: /ETIMEDOUT|ECONNREFUSED|ENOTFOUND|fetch failed|network/i, tekst: 'De verbinding met de andere kant lukte niet.', actie: 'Kijk of het bij de volgende poging goed gaat.' },
];
export interface Foutuitleg { tekst: string; actie: string; oorzaakBekend: boolean; bron: 'regel' | 'ai' | 'geen' }
const ONBEKEND: Foutuitleg = { tekst: 'De oorzaak is onbekend.', actie: 'Laat Onderhoud ernaar kijken.', oorzaakBekend: false, bron: 'geen' };

export const legUitMetRegel = (fout: string): Foutuitleg | null => { const h = BEKEND.find((b) => b.herken.test(fout)); return h ? { tekst: h.tekst, actie: h.actie, oorzaakBekend: true, bron: 'regel' } : null; };
export const opdrachtUitleg = (fout: string, log: string[]): AiOpdracht => maakOpdracht({
    doel: 'leg deze foutmelding uit in gewone taal', bronnen: [{ id: 'incident', soort: 'foutmelding en logregels', tekst: [fout, ...log].map(zonderGeheimen).join('\n') }], velden: ['uitleg', 'actie', 'oorzaak_bekend'],
    vorm: '{"uitleg": string, "actie": string, "oorzaak_bekend": boolean}', extra: ['uitleg en actie samen hooguit 3 zinnen; precies één actie.', 'Zeg wat vaststaat en wat niet. Weet je de oorzaak niet, zet oorzaak_bekend op false.', 'Geen wachtwoorden of sleutels.'],
});
export function keurUitleg(antwoord: string): Foutuitleg {
    const j = leesJson(antwoord);
    if (!j || j.oorzaak_bekend !== true || typeof j.uitleg !== 'string' || typeof j.actie !== 'string') return ONBEKEND;
    const tekst = j.uitleg.trim(), actie = j.actie.trim();
    if (!tekst || !actie || aantalZinnen(actie) !== 1 || aantalZinnen(`${tekst} ${actie}`) > 3) return ONBEKEND;
    if (zonderGeheimen(`${tekst} ${actie}`) !== `${tekst} ${actie}`) return ONBEKEND;
    return { tekst, actie, oorzaakBekend: true, bron: 'ai' };
}

/* ---------- SYNC-53 Reparatiebouwer ---------- */

export interface Reparatie { incident: { oorzaak: string | null }; tak: string; bestanden: { pad: string; nieuw: string }[]; tests: { groen: number; rood: number } | null; link: string | null }
export type Reparatieuitslag = { soort: 'testversie'; tak: string; link: string | null; tests: { groen: number; rood: number }; live: false } | { soort: 'stop'; reden: string; vraagAkkoord: boolean };

const DATABASE = /(^|\/)supabase\/|\.sql$|schema/i;
const SQL = /\b(alter|create|drop|truncate)\s+(table|index|function|policy|trigger|type|view)\b|\.rpc\(\s*['"]exec/i;
/** Besluit B15: tot na de kerst verandert er niets aan bestellingen, reserveringen, betaalberichten en de startpagina. */
const BESTELLINGEN = /webshop|bestel|\border|afhal|ophalen|kerst|reserver|betaal|mypos|mollie|payments|src\/app\/page\.tsx/i;

/** Keurt een voorgestelde reparatie. De uitkomst is hooguit een testversie; live zetten doet Mathijs. */
export function keurReparatie(r: Reparatie): Reparatieuitslag {
    const stop = (reden: string, vraagAkkoord = false): Reparatieuitslag => ({ soort: 'stop', reden, vraagAkkoord });
    if (!r.incident.oorzaak) return stop('de oorzaak is niet duidelijk');
    if (!r.bestanden.length) return stop('er is niets veranderd');
    if (/^(main|master|production|live)$/i.test(r.tak) || !r.tak.trim()) return stop('een reparatie hoort op een eigen tak');
    const db = r.bestanden.find((b) => DATABASE.test(b.pad) || SQL.test(b.nieuw));
    if (db) return stop(`dit wijzigt de database (${db.pad}): akkoord per wijziging nodig`, true);
    const best = r.bestanden.find((b) => BESTELLINGEN.test(b.pad));
    if (best) return stop(`dit raakt de bestellingen (${best.pad}): tot na de kerst niet aankomen`, true);
    if (!r.tests) return stop('de tests zijn niet gedraaid');
    if (r.tests.rood > 0 || r.tests.groen === 0) return stop(`tests: ${r.tests.groen} groen, ${r.tests.rood} rood`);
    return { soort: 'testversie', tak: r.tak, link: r.link, tests: r.tests, live: false };
}

/* ---------- SYNC-54 Rechten per medewerker ---------- */

/** Vrijgeven staat hier bewust niet bij: dat kan alleen Mathijs, en is niet uit te delen. */
export const RECHTEN = ['tellen', 'afronden', 'blokkeren', 'prijzen_zien'] as const;
export type Recht = (typeof RECHTEN)[number];
export interface Rechtenversie { medewerker: string; versie: number; rechten: Recht[]; vanaf: string }

export class Rechtenboek {
    readonly versies: Rechtenversie[] = [];
    constructor(private eigenaar = 'mathijs') {}

    zet(door: string, medewerker: string, rechten: string[], vanaf: string): Rechtenversie {
        if (door !== this.eigenaar) throw new Error('alleen Mathijs deelt rechten uit');
        const fout = rechten.find((r) => !(RECHTEN as readonly string[]).includes(r));
        if (fout) throw new Error(`"${fout}" is niet uit te delen`);
        const v = { medewerker, versie: this.versies.filter((x) => x.medewerker === medewerker).length + 1, rechten: [...new Set(rechten)] as Recht[], vanaf };
        this.versies.push(v);
        return v;
    }
    van(medewerker: string): Rechtenversie | null { return this.versies.filter((v) => v.medewerker === medewerker).at(-1) ?? null; }
    /** Elke taak vraagt dit vóórdat hij een scherm toont. Geen rij = geen recht. */
    mag(wie: string, wat: Recht | 'vrijgeven'): boolean {
        if (wie === this.eigenaar) return true;
        return wat !== 'vrijgeven' && (this.van(wie)?.rechten.includes(wat) ?? false);
    }
    /** Wat iemand te zien krijgt loopt via dezelfde poort als SYNC-01. Prijzen zien geeft alleen de prijs, geen marge, factuur of klant. */
    zicht<T extends Record<string, unknown>>(wie: string, orgId: string, data: T & { orgId: string }): Toegang<T> {
        const rol: Rolsoort = wie === this.eigenaar ? 'eigenaar' : 'medewerker';
        const uit = geefToegang({ orgId, rol }, data);
        if (!uit.ok || rol === 'eigenaar' || !this.mag(wie, 'prijzen_zien') || !('inkoopprijs_cents' in data)) return uit;
        return { ...uit, data: { ...uit.data, inkoopprijs_cents: data.inkoopprijs_cents }, geweigerd: uit.geweigerd.filter((k) => k !== 'inkoopprijs_cents') };
    }
}
