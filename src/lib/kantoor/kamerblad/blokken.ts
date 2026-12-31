/**
 * Wat een kamer laat zien: een paar blokken met regels. Puur; de rijen komen
 * van buiten. Weten we iets niet, dan staat dat er; er wordt niets verzonnen.
 */
import { bonOpen, type BonStand } from '@/lib/today/bonnenOpen';
import { formatEur } from '@/lib/format';
import { ALLEEN_JIJ, PRODUCT_VAKJES, VAKJES, type Vakjes } from '@/lib/kantoor/paspoort/vakjes';
import { gewoon } from '@/lib/kantoor/hotel/taal';
import type { RuimteId } from '@/lib/kantoor/ruimtes';
import { dagenTussen, langeDag } from '@/lib/kantoor/week/week';
import { dagNaam, type PlanningDag } from '@/lib/planning/planning';
import type { Bolletje } from '@/lib/onderhoud/bolletjes';
import type { Koppeling } from '@/lib/onderhoud/koppelingen';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';

export interface BladRij { id: string; titel: string; sub?: string; rechts?: string; toon?: 'goed' | 'let' | 'fout'; href?: string }
export interface Blok { kop: string; rechts?: string; rijen: BladRij[]; /** Zin als er geen regels zijn. */ leeg?: string; /** Zoveel meer dan er staan. */ meer?: { tekst: string; href: string } }

/** Kamers die hun inhoud van de server halen. Bestellen, Cijfers en Klant hebben een eigen scherm; Planning leest zelf. */
export const BLADKAMERS = ['factuur', 'ontvangst', 'keuken', 'etalage', 'bierkenner', 'onderhoud'] as const satisfies readonly RuimteId[];
export type Bladkamer = (typeof BLADKAMERS)[number];
export const isBladkamer = (id: string): id is Bladkamer => (BLADKAMERS as readonly string[]).includes(id);

const HOOGSTENS = 6;
const klein = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
const kort = <T,>(rijen: readonly T[], maak: (r: T) => BladRij) => rijen.slice(0, HOOGSTENS).map(maak);
const meer = (n: number, href: string) => (n > HOOGSTENS ? { tekst: `Nog ${n - HOOGSTENS} bekijken`, href } : undefined);

/* ── Factuur & prijs ───────────────────────────────────────────────────── */

export interface BonRij extends BonStand { winkel: string | null; totaal_bedrag: number | string | null; created_at: string }
export function factuurBlokken(bonnen: readonly BonRij[], open: number): Blok[] {
    return [{
        kop: 'Laatst binnengekomen', rechts: open ? `${open} nog nakijken` : undefined, leeg: 'Er is nog geen bon of factuur binnen.', meer: { tekst: 'Alle bonnen en facturen', href: '/bonnen' },
        rijen: kort(bonnen, (b) => ({
            id: `bon-${b.id}`, titel: b.winkel?.trim() || 'Afzender onbekend', href: '/bonnen',
            sub: [b.datum ? langeDag(b.datum) : 'Geen datum gelezen', b.totaal_bedrag === null ? 'geen bedrag gelezen' : formatEur(Number(b.totaal_bedrag))].join(', '),
            rechts: bonOpen(b) ? 'Nog nakijken' : 'Nagekeken', toon: bonOpen(b) ? 'let' : 'goed',
        })),
    }];
}

/* ── Ontvangst ─────────────────────────────────────────────────────────── */

export interface OnderwegRij { id: string; naam: string; sent_at: string; regels: number }
export interface InvoerRij { id: string; status: string; leverancier_naam: string | null; datum: string | null; geboekt_at: string | null; created_at: string }
export function ontvangstBlokken(onderweg: readonly OnderwegRij[], invoer: readonly InvoerRij[]): Blok[] {
    const open = invoer.filter((i) => i.status === 'concept'), binnen = invoer.filter((i) => i.status === 'geboekt');
    const naam = (i: InvoerRij) => i.leverancier_naam?.trim() || 'Leverancier onbekend';
    return [
        ...(open.length ? [{ kop: 'Nog uitpakken', rijen: kort(open, (i) => ({ id: i.id, titel: naam(i), sub: `Klaargezet op ${klein(langeDag(amsterdamDag(new Date(i.created_at))))}`, rechts: 'Nog tellen', toon: 'let' as const, href: `/voorraad/ontvangst/${i.id}` })), meer: meer(open.length, '/voorraad/ontvangst') }] : []),
        {
            kop: 'Besteld en onderweg', leeg: 'Er is de laatste twee weken niets als besteld gemeld.', meer: meer(onderweg.length, '/inkoop'),
            rijen: kort(onderweg, (o) => ({ id: o.id, titel: o.naam, sub: `Besteld op ${klein(langeDag(amsterdamDag(new Date(o.sent_at))))}, ${o.regels} ${o.regels === 1 ? 'product' : 'producten'}. Hoe laat hij komt is niet bekend.`, href: '/inkoop' })),
        },
        {
            kop: 'Eerder binnen', leeg: 'Er is nog geen levering geteld.', meer: meer(binnen.length, '/voorraad/ontvangst'),
            rijen: kort(binnen, (i) => ({ id: i.id, titel: naam(i), sub: i.geboekt_at ? langeDag(amsterdamDag(new Date(i.geboekt_at))) : undefined, rechts: 'Geteld', toon: 'goed', href: `/voorraad/ontvangst/${i.id}` })),
        },
    ];
}

/* ── Planning ──────────────────────────────────────────────────────────── */

export function planningBlokken(dagen: readonly PlanningDag[], vandaag: string): Blok[] {
    return dagen.map((d, i) => ({
        kop: `${dagNaam(d.dag, vandaag)}`, rechts: d.regels.length ? String(d.regels.length) : undefined, leeg: 'Niets gepland.',
        meer: d.regels.length > HOOGSTENS || i === dagen.length - 1 ? { tekst: 'De hele planning', href: '/kantoor/planning' } : undefined,
        rijen: kort(d.regels, (r) => ({ id: `${d.dag}-${r.id}`, titel: r.titel, sub: [r.tijd, r.detail].filter(Boolean).join(', ') || undefined, rechts: r.klaar ? 'Klaar' : undefined, toon: r.klaar ? 'goed' : undefined, href: r.href ?? undefined })),
    }));
}

/* ── Keuken ────────────────────────────────────────────────────────────── */

export interface KeukenKlus { id: number; dag: string; tekst: string; klaar: boolean }
export function keukenBlokken(klussen: readonly KeukenKlus[], zonderKlus: number, vandaag: string): Blok[] {
    const deze = klussen.filter((k) => dagenTussen(vandaag, k.dag) <= 6 && (k.dag >= vandaag || !k.klaar));
    return [{
        kop: 'Deze week in de keuken', rechts: deze.length ? `${deze.filter((k) => k.klaar).length} van ${deze.length} klaar` : undefined,
        leeg: zonderKlus ? 'Er zijn nog geen klussen verdeeld.' : 'Er staat niets te maken voor een bestelling.', meer: zonderKlus ? { tekst: `${zonderKlus} ${zonderKlus === 1 ? 'klus' : 'klussen'} nog op een dag zetten`, href: '/kantoor/week' } : { tekst: 'Naar de planning', href: '/kantoor/planning' },
        rijen: deze.map((k) => ({ id: `klus-${k.id}`, titel: k.tekst, sub: k.dag < vandaag ? `Had ${klein(langeDag(k.dag))} klaar moeten zijn` : langeDag(k.dag), rechts: k.klaar ? 'Klaar' : 'Te doen', toon: k.klaar ? 'goed' : k.dag < vandaag ? 'fout' : undefined, href: '/kantoor/planning' })),
    }];
}

/* ── Etalage ───────────────────────────────────────────────────────────── */

export interface EtalageBron {
    /** Producten met een pagina die klanten zien. */
    live: number;
    /** Er is een foto, maar nog geen pagina. */
    klaar: { id: string; naam: string }[]; klaarTotaal: number;
    dicht: { reden: string | null; tot: string | null } | null;
    uitverkocht: string[];
}
const DAGTIJD = new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
export function etalageBlokken(b: EtalageBron): Blok[] {
    return [
        {
            kop: 'Wat de klant nu ziet',
            rijen: [
                { id: 'live', titel: b.live === 1 ? '1 product met een eigen pagina' : `${b.live} producten met een eigen pagina`, sub: b.live ? 'Foto, tekst en prijs zijn door jou goedgekeurd' : 'Je klanten zien nog geen pagina met foto en tekst', href: '/verkoop/webshop' },
                b.dicht ? { id: 'dicht', titel: 'De site zegt dat je dicht bent', sub: [b.dicht.reden, b.dicht.tot ? `tot ${DAGTIJD.format(new Date(b.dicht.tot))}` : ''].filter(Boolean).join(', '), rechts: 'Dicht', toon: 'let', href: '/verkoop/website' }
                    : { id: 'dicht', titel: 'Geen bericht dat je dicht bent', sub: 'De gewone openingstijden staan erop', href: '/verkoop/website' },
                ...(b.uitverkocht.length ? [{ id: 'uitverkocht', titel: b.uitverkocht.length === 1 ? '1 product staat op uitverkocht' : `${b.uitverkocht.length} producten staan op uitverkocht`, sub: b.uitverkocht.slice(0, 4).map((x) => x.replace(/-/g, ' ')).join(', '), rechts: 'Klopt dat nog?', toon: 'let' as const, href: '/verkoop/website' }] : []),
            ],
        },
        {
            kop: 'Foto klaar, nog geen pagina', rechts: b.klaarTotaal ? String(b.klaarTotaal) : undefined, leeg: 'Elk product met een foto heeft een pagina.', meer: meer(b.klaarTotaal, '/verkoop/webshop'),
            rijen: kort(b.klaar, (p) => ({ id: p.id, titel: p.naam, rechts: 'Niet zichtbaar', href: '/verkoop/webshop' })),
        },
    ];
}

/* ── Bierkenner ────────────────────────────────────────────────────────── */

export interface PaspoortRij { product_id: string; naam: string; vakjes: Vakjes; updated_at: string }
const LABEL = new Map(VAKJES.map((v) => [v.key, v.label.toLowerCase().replace('jouw ', '').replace('hop & bites-cijfer', 'cijfer')]));
export function bierBlokken(paspoorten: readonly PaspoortRij[]): Blok[] {
    const rijen = paspoorten.map((p) => {
        const vol = PRODUCT_VAKJES.filter((k) => p.vakjes[k]?.status === 'klaar').length;
        const jij = PRODUCT_VAKJES.filter((k) => ALLEEN_JIJ.includes(k) && p.vakjes[k]?.status !== 'klaar'), nakijken = PRODUCT_VAKJES.filter((k) => p.vakjes[k]?.status === 'concept' && !ALLEEN_JIJ.includes(k)).length;
        return { p, vol, jij, nakijken, klaar: vol === PRODUCT_VAKJES.length };
    }).sort((a, b) => Number(a.klaar) - Number(b.klaar) || b.vol + b.nakijken - a.vol - a.nakijken || a.p.naam.localeCompare(b.p.naam, 'nl'));
    return [{
        kop: 'Paspoorten in de maak', rechts: rijen.length ? `${rijen.filter((r) => r.klaar).length} van ${rijen.length} klaar` : undefined, leeg: 'Er is nog geen paspoort gemaakt.', meer: meer(rijen.length, '/winkel/paspoort'),
        rijen: kort(rijen, ({ p, vol, jij, nakijken, klaar }) => ({
            id: p.product_id, titel: p.naam, href: `/winkel/paspoort/${p.product_id}`,
            sub: klaar ? 'Alles is ingevuld en door jou goedgekeurd' : [`${vol} van ${PRODUCT_VAKJES.length} ingevuld`, nakijken ? `${nakijken} nog nakijken` : '', jij.length ? `van jou: ${jij.map((k) => LABEL.get(k)).join(', ')}` : ''].filter(Boolean).join(', '),
            rechts: klaar ? 'Klaar' : 'Niet af', toon: klaar ? 'goed' : undefined,
        })),
    }];
}

/* ── Onderhoud ─────────────────────────────────────────────────────────── */

const KLEUR = { groen: ['Werkt', 'goed'], oranje: ['Let op', 'let'], rood: ['Werkt niet', 'fout'], grijs: ['Niet gekoppeld', undefined] } as const;
export function onderhoudBlokken(b: { koppelingen: readonly Koppeling[]; op: string | null; bolletjes: readonly Bolletje[]; maandEur: number; maand: string }): Blok[] {
    const nieuw = b.bolletjes.filter((x) => x.kleur === 'grijs').length;
    const loopt = b.bolletjes.filter((x) => x.kleur !== 'grijs'), slecht = loopt.filter((x) => x.kleur !== 'groen');
    return [
        {
            kop: 'Koppelingen', leeg: 'De koppelingen zijn nog niet nagekeken.', rechts: b.op ? `Nagekeken op ${klein(langeDag(amsterdamDag(new Date(b.op))))}` : undefined,
            rijen: b.koppelingen.map((k, i) => ({ id: `kop-${i}`, titel: k.naam, sub: k.zin, rechts: KLEUR[k.kleur][0], toon: KLEUR[k.kleur][1], href: '/instellingen/integraties' })),
        },
        {
            kop: 'Achter de schermen',
            rijen: [
                { id: 'taken', titel: 'Vaste taken', sub: `${slecht.length ? `${loopt.length - slecht.length} van ${loopt.length} lopen goed` : `Alle ${loopt.length} lopen op tijd`}${nieuw ? `, ${nieuw} nog niet gelopen` : ''}`, rechts: slecht.length ? `${slecht.length} nakijken` : 'Werkt', toon: slecht.some((x) => x.kleur === 'rood') ? 'fout' : slecht.length ? 'let' : 'goed', href: '/systeem/onderhoud' },
                ...slecht.slice(0, 4).map((x) => ({ id: `taak-${x.taak}`, titel: x.wat, sub: gewoon(x.reden), href: '/systeem/onderhoud' })),
                { id: 'kosten', titel: 'Kosten van de AI', sub: `In ${b.maand} tot nu toe`, rechts: formatEur(b.maandEur), href: '/instellingen/ai-usage' },
                { id: 'voorbeeld', titel: 'Rondkijken met verzonnen gegevens', sub: 'Zo ziet het kantoor eruit als er veel gebeurt', href: '/kantoor?voorbeeld=1' },
            ],
        },
    ];
}
