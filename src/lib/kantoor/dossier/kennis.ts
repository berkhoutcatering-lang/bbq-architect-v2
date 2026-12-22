/**
 * Het handboek (T01): KENNIS-51, 52 en 53. Zuiver.
 *
 * Een correctie wordt nooit vanzelf een regel. Bij gelijke correcties komt er
 * één voorstel; alleen Mathijs maakt er een regel van, met versie en
 * geldigheid. Terugnemen zet de vorige versie weer aan; de historie blijft.
 */

/** Zoveel gelijke correcties voor een voorstel (kaart KENNIS-51). H6 noemt twee: besluit voor Mathijs. */
export const GELIJKE_CORRECTIES = 3;

export interface Correctie { id: string; onderwerp: string; /** Wat er steeds hetzelfde is, bijvoorbeeld "eindigt op ,99". */ patroon: string; van: string; naar: string; reden: string | null; op: string }
export interface Regelvoorstel { sleutel: string; onderwerp: string; patroon: string; tekst: string; aanleiding: Correctie[]; voorbeeld: string; status: 'open' | 'goedgekeurd' | 'afgewezen' }
export interface Regelversie { onderwerp: string; versie: number; tekst: string; vanaf: string; /** null = tot nader order. */ tot: string | null; aanleiding: string[]; actief: boolean; teruggenomenOp: string | null }

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const sleutelVan = (c: Pick<Correctie, 'onderwerp' | 'patroon'>) => `${norm(c.onderwerp)}|${norm(c.patroon)}`;

export class Handboek {
    readonly voorstellen = new Map<string, Regelvoorstel>();
    readonly versies: Regelversie[] = [];
    readonly log: string[] = [];

    /** KENNIS-51: genoeg gelijke correcties = één voorstel met die correcties als aanleiding. Een afgewezen voorstel komt niet terug. */
    verwerk(correcties: Correctie[], drempel = GELIJKE_CORRECTIES): Regelvoorstel[] {
        const groepen = new Map<string, Correctie[]>();
        for (const c of correcties) { const s = sleutelVan(c), er = groepen.get(s) ?? []; if (!er.some((x) => x.id === c.id)) groepen.set(s, [...er, c]); }
        const nieuw: Regelvoorstel[] = [];
        for (const [sleutel, cs] of groepen) {
            if (cs.length < drempel || this.voorstellen.has(sleutel)) continue;
            const v: Regelvoorstel = { sleutel, onderwerp: cs[0].onderwerp, patroon: cs[0].patroon, tekst: `${cs[0].onderwerp}: niet meer "${cs[0].patroon}"`, aanleiding: cs, voorbeeld: `${cs[0].van} werd ${cs[0].naar}`, status: 'open' };
            this.voorstellen.set(sleutel, v);
            nieuw.push(v);
        }
        return nieuw;
    }

    /** KENNIS-52: goedkeuren, aanpassen of afwijzen. Alleen Mathijs. */
    besluit(sleutel: string, b: { door: string; keuze: 'goedkeuren' | 'aanpassen' | 'afwijzen'; tekst?: string; vanaf: string; tot?: string | null }): Regelversie | null {
        if (b.door !== 'mathijs') throw new Error('alleen Mathijs keurt een regel goed');
        const v = this.voorstellen.get(sleutel);
        if (!v || v.status !== 'open') return null;
        if (b.keuze === 'afwijzen') { this.voorstellen.set(sleutel, { ...v, status: 'afgewezen' }); this.log.push(`${v.onderwerp}: voorstel afgewezen`); return null; }
        if (b.keuze === 'aanpassen' && !b.tekst?.trim()) throw new Error('geef de aangepaste tekst');
        this.voorstellen.set(sleutel, { ...v, status: 'goedgekeurd' });
        for (const r of this.vanOnderwerp(v.onderwerp)) r.actief = false;
        const r: Regelversie = { onderwerp: v.onderwerp, versie: this.vanOnderwerp(v.onderwerp).length + 1, tekst: b.keuze === 'aanpassen' ? b.tekst!.trim() : v.tekst, vanaf: b.vanaf, tot: b.tot ?? null, aanleiding: v.aanleiding.map((c) => c.id), actief: true, teruggenomenOp: null };
        this.versies.push(r);
        this.log.push(`${r.onderwerp}: versie ${r.versie} geldt vanaf ${r.vanaf}`);
        return r;
    }

    /** KENNIS-53: de vorige versie die nooit is teruggenomen wordt weer actief. Is er geen, dan gaat de regel uit. */
    neemTerug(onderwerp: string, b: { door: string; op: string }): { actief: Regelversie | null } {
        if (b.door !== 'mathijs') throw new Error('alleen Mathijs neemt een regel terug');
        const nu = this.vanOnderwerp(onderwerp).find((r) => r.actief);
        if (!nu) return { actief: null };
        nu.actief = false; nu.teruggenomenOp = b.op;
        const vorige = this.vanOnderwerp(onderwerp).filter((r) => r.versie < nu.versie && !r.teruggenomenOp).at(-1) ?? null;
        if (vorige) vorige.actief = true;
        this.log.push(`${onderwerp}: versie ${nu.versie} teruggenomen, ${vorige ? `versie ${vorige.versie} geldt weer` : 'de regel staat uit'}`);
        return { actief: vorige };
    }

    /** De regel die op deze dag geldt, voor nieuwe taken. */
    geldig(onderwerp: string, dag: string): Regelversie | null {
        return this.vanOnderwerp(onderwerp).find((r) => r.actief && r.vanaf <= dag && (r.tot === null || r.tot >= dag)) ?? null;
    }

    private vanOnderwerp(o: string) { return this.versies.filter((r) => norm(r.onderwerp) === norm(o)); }
}
