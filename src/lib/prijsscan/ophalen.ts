/** Een pagina van een andere winkel ophalen: rustig, alleen openbare adressen, en alleen wat robots.txt toelaat. */
import { lookup } from 'node:dns';
import { request } from 'node:https';
import type { LookupFunction } from 'node:net';
import { geldigeLink, isOpenbaarAdres, leesPrijs, magLezen, type Gelezen } from './lezen';

const MAX_BYTES = 3_000_000, WACHT_MS = 10_000, MAX_OMLEIDING = 4;
/* Zonder naam of adres van het bedrijf: dat gaat een andere winkel niet aan. */
const AGENT = 'Mozilla/5.0 (compatible; prijslezer/1.0)';

/* Het adres wordt gekeurd op het moment van verbinden, dus een naam kan niet achteraf naar binnen wijzen. */
const alleenOpenbaar: LookupFunction = (host, opties, klaar) => {
    lookup(host, { ...opties, all: true }, (fout, adressen) => {
        if (fout) { klaar(fout, '', 0); return; }
        const lijst = adressen as { address: string; family: number }[];
        if (!lijst.length || lijst.some((a) => !isOpenbaarAdres(a.address))) { klaar(Object.assign(new Error('adres niet toegestaan'), { code: 'NIET_OPENBAAR' }), '', 0); return; }
        if ((opties as { all?: boolean }).all) (klaar as unknown as (f: null, a: typeof lijst) => void)(null, lijst);
        else klaar(null, lijst[0].address, lijst[0].family);
    });
};

export interface Pagina { status: number; tekst: string; naar: string | null }
export type Haal = (u: URL) => Promise<Pagina>;

export const haalEen: Haal = (u) => new Promise((goed, fout) => {
    const r = request(u, { lookup: alleenOpenbaar, headers: { 'user-agent': AGENT, accept: 'text/html,text/plain;q=0.9,*/*;q=0.5', 'accept-language': 'nl', 'accept-encoding': 'identity' }, signal: AbortSignal.timeout(WACHT_MS) }, (a) => {
        const delen: Buffer[] = [];
        let n = 0;
        a.on('data', (d: Buffer) => { n += d.length; if (n > MAX_BYTES) { r.destroy(new Error('pagina te groot')); return; } delen.push(d); });
        a.on('end', () => goed({ status: a.statusCode ?? 0, tekst: Buffer.concat(delen).toString('utf8'), naar: a.headers.location ?? null }));
        a.on('error', fout);
    });
    r.on('error', fout);
    r.end();
});

async function robotsVan(u: URL, haal: Haal, onthouden: Map<string, string>): Promise<string> {
    const bekend = onthouden.get(u.origin);
    if (bekend !== undefined) return bekend;
    const p = await haal(new URL('/robots.txt', u.origin));
    /* Geen robots.txt = geen bezwaar. Een storing is wél een reden om nu niet te lezen. */
    if (p.status >= 500) throw new Error('robots.txt niet te lezen');
    const t = p.status === 200 ? p.tekst : '';
    onthouden.set(u.origin, t);
    return t;
}

const weigering = (reden: string): Gelezen => ({ ok: false, reden, keuzes: [] });

/** Eén link lezen. Gooit nooit: gaat er iets mis, dan staat het in `reden`. */
export async function leesLink(link: string, vorige: number | null = null, haal: Haal = haalEen, robots: Map<string, string> = new Map()): Promise<Gelezen> {
    let u = geldigeLink(link);
    if (!u) return weigering('dit is geen gewone https-link');
    try {
        for (let i = 0; i <= MAX_OMLEIDING; i++) {
            if (!magLezen(await robotsVan(u, haal, robots), u.pathname + u.search)) return weigering('de winkel wil niet dat deze pagina automatisch gelezen wordt');
            const p = await haal(u);
            if (p.status >= 300 && p.status < 400 && p.naar) {
                const volgende: URL | null = geldigeLink(new URL(p.naar, u).href);
                if (!volgende) return weigering('de link stuurt door naar een adres dat we niet openen');
                u = volgende;
                continue;
            }
            if (p.status === 404 || p.status === 410) return weigering('de pagina bestaat niet meer');
            if (p.status !== 200) return weigering(`de winkel gaf geen pagina (${p.status})`);
            return leesPrijs(p.tekst, vorige);
        }
        return weigering('de link blijft doorsturen');
    } catch (e) {
        return weigering((e as { code?: string }).code === 'NIET_OPENBAAR' ? 'dit adres openen we niet' : 'de winkel was niet te bereiken');
    }
}
