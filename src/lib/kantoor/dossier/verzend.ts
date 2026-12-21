/**
 * Eén manier van versturen voor OFFERTE-06, UITFACT-04 en KLANT-05. Zuiver.
 *
 * Mathijs klikt zelf. Zijn klik is het akkoord voor precies deze versie en
 * deze ontvanger; uitvoeren loopt via V-G (uitvoer.ts), met de schaduwstand
 * van daar. Een tweede klik verstuurt niets zonder bevestiging.
 */
import type { Persoon } from './basis';
import { voerUit, type Bestemming, type Bewijs, type Uitvoeropdracht } from './uitvoer';
import type { Modus } from '../poortwachterServer';

export interface Zending { soort: 'offerte' | 'factuur' | 'bericht'; id: string; versie: number; aan: string; tekst: string }
export interface Verstuurd extends Zending { op: string }
export type Post = Bestemming<Verstuurd, Verstuurd[]>;
/** Een postvak in het geheugen, voor de tests. Er gaat niets de deur uit. */
export class Proefpost implements Post {
    readonly uit: Verstuurd[] = [];
    private bewijzen = new Map<string, Bewijs<Verstuurd[]>>();
    antwoordt = true;
    zoek(sleutel: string) { return this.bewijzen.get(sleutel) ?? null; }
    lees() { return [...this.uit]; }
    schrijf(o: Uitvoeropdracht<Verstuurd>, besluitId: string) {
        const voor = this.lees();
        this.uit.push(o.wijziging);
        const b = { sleutel: o.sleutel, besluitId, versie: o.versie, voor, na: this.lees() };
        this.bewijzen.set(o.sleutel, b);
        return this.antwoordt ? b : null;
    }
}
export interface Klik { door: Persoon; versie: number; op: string; /** Alleen na de vraag "nog een keer versturen?". */ nogEens?: boolean }
export type Verzenduitslag = { status: 'verstuurd'; op: string; versie: number } | { status: 'vraagt bevestiging'; eerder: string } | { status: 'niet verstuurd' | 'schaduw' | 'onzeker'; reden: string };

export function verstuur(z: Zending, klik: Klik | null, post: Post, modi: Map<string, Modus>): Verzenduitslag {
    if (!klik) return { status: 'niet verstuurd', reden: 'Mathijs heeft niet geklikt' };
    if (klik.door.rol !== 'mathijs') return { status: 'niet verstuurd', reden: 'versturen doet alleen Mathijs' };
    if (!z.aan.trim() || !z.tekst.trim()) return { status: 'niet verstuurd', reden: !z.aan.trim() ? 'er is geen ontvanger' : 'er is geen tekst' };
    const eerder = post.lees().filter((x) => x.soort === z.soort && x.id === z.id && x.versie === z.versie);
    if (eerder.length && !klik.nogEens) return { status: 'vraagt bevestiging', eerder: eerder[eerder.length - 1].op };
    const bestemming = `mail:${z.aan.trim().toLowerCase()}`;
    const u = voerUit({ sleutel: `${z.soort}:${z.id}:v${z.versie}:${eerder.length + 1}`, actie: `verstuur ${z.soort}`, bestemming, versie: z.versie, wijziging: { ...z, op: klik.op } },
        { besluitId: `klik:${klik.op}`, actie: `verstuur ${z.soort}`, bestemming, versie: klik.versie, door: 'mathijs' }, post, { modi, soort: 'klantpost' });
    if (u.status === 'uitgevoerd') return { status: 'verstuurd', op: klik.op, versie: z.versie };
    if (u.status === 'schaduw') return { status: 'schaduw', reden: u.zou };
    return { status: u.status === 'uitvoering_onzeker' ? 'onzeker' : 'niet verstuurd', reden: u.reden };
}
