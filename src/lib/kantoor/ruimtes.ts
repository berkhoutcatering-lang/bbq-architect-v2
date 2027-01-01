/**
 * De kamers van het kantoor, en welke schermen er in elke kamer thuishoren.
 * De volgorde in het gebouw en het lampje per kamer staan in gebouw.ts. navigation.tsx blijft de enige bron voor de
 * schermen zelf (naam, icoon, adres, aan of uit); hier staat alleen in welke
 * kamer ze staan. Elk tabblad hoort in precies één kamer (ruimtes.test.ts).
 */
import { navSections, schermZichtbaar, vindWerkruimte, type NavChild, type ZichtbaarheidOpties } from '@/lib/navigation';

export type RuimteId = 'factuur' | 'ontvangst' | 'bestellen' | 'cijfers' | 'planning' | 'keuken' | 'klant' | 'etalage' | 'bierkenner' | 'bibliotheek' | 'onderhoud' | 'penthouse';

export interface Ruimte {
    id: RuimteId;
    naam: string;
    /** Wat het kantoor hier doet, en wat van Mathijs blijft. */
    doet: string;
    jij: string;
    /** Welk poppetje er werkt (rij in public/beeld/voordeur/poppetjes.webp); null = hier werkt nog niemand. */
    pop: number | null;
    /** De kamers uit het register (hotel/register.ts) die hier werken. */
    agents: string[];
    /** Adressen van de schermen, in deze volgorde. */
    schermen: string[];
}

export const RUIMTES: readonly Ruimte[] = [
    { id: 'factuur', naam: 'Factuur & prijs', doet: 'Leest facturen, rekent ze na en houdt inkoopprijzen bij.', jij: 'Een twijfel beslissen, een leverancier bevestigen.', pop: 1, agents: ['factuur-prijs'], schermen: ['/bonnen', '/archief', '/leveranciers', '/price-intelligence'] },
    { id: 'ontvangst', naam: 'Ontvangst', doet: 'Zet elke levering klaar om uit te pakken.', jij: 'Tellen, scannen en aftikken.', pop: 2, agents: ['ontvangst'], schermen: ['/voorraad/ontvangst', '/winkel/leveringen', '/winkel', '/voorraad', '/voorraad/partijen'] },
    { id: 'bestellen', naam: 'Bestellen', doet: 'Maakt per leverancier een voorstel.', jij: 'Een voorstel goedkeuren en zelf versturen.', pop: 0, agents: ['bestellen'], schermen: ['/winkel/bestellijst', '/inkoop', '/inkoop/cijfers', '/voorraad/winkel'] },
    { id: 'cijfers', naam: 'Cijfers', doet: 'Telt de omzet, maakt het weekrapport en zet de btw klaar.', jij: 'Bonnen nakijken, facturen versturen, btw indienen.', pop: 6, agents: ['cijfers'], schermen: ['/verkoop/toonbank', '/financien', '/facturen', '/geld/boekhouder', '/administratie/rittenregistratie'] },
    { id: 'planning', naam: 'Planning', doet: 'Laat zien wat er deze dag en week moet gebeuren.', jij: 'Dag en week bekijken, een klus openen.', pop: null, agents: [], schermen: ['/agenda', '/events', '/verkoop/kerst', '/verkoop/bestellingen', '/uren', '/logistiek', '/materieel'] },
    { id: 'keuken', naam: 'Keuken', doet: 'Maakt snijlijst, labels en dagplan uit de bestellingen.', jij: 'Recepten en allergenen invullen, koken.', pop: null, agents: ['keuken'], schermen: ['/gerechten', '/gerechten/componenten', '/gerechten/menukaarten', '/keuken/kookbord', '/keuken/scherm', '/gerechten/analyse', '/winkel/speedy', '/winkel/etiketten'] },
    { id: 'klant', naam: 'Klant', doet: 'Zet een offerte of antwoord klaar bij een aanvraag.', jij: 'Offerte en mail nalezen en versturen.', pop: null, agents: ['klant'], schermen: ['/verkoop/leads', '/offertes', '/klanten', '/verkoop/arrangementen'] },
    { id: 'etalage', naam: 'Etalage', doet: 'Houdt de webshop, de site en de foto’s bij.', jij: 'Goedkeuren wat de klant ziet.', pop: 5, agents: ['etalage', 'studio', 'beeld'], schermen: ['/verkoop/webshop', '/verkoop/fotostraat', '/verkoop/website', '/website'] },
    { id: 'bierkenner', naam: 'Bierkenner', doet: 'Zoekt feiten en smaak van elk bier op.', jij: 'Proeven en het cijfer vastzetten.', pop: 3, agents: ['bierkenner'], schermen: ['/winkel/paspoort'] },
    /* Geen schermen en geen team: hier staan de regels waar elke kamer naar werkt. */
    { id: 'bibliotheek', naam: 'Bibliotheek', doet: 'Bewaart jouw regels, op één plek. Elke kamer werkt hiernaar.', jij: 'Een regel veranderen.', pop: null, agents: [], schermen: [] },
    { id: 'onderhoud', naam: 'Onderhoud', doet: 'Bewaakt koppelingen, back-ups en kosten.', jij: 'Zelden iets.', pop: 7, agents: ['onderhoud'], schermen: ['/instellingen', '/gebruikers', '/instellingen/integraties', '/hulp', '/admin'] },
    { id: 'penthouse', naam: 'Penthouse', doet: 'Verdeelt het werk en legt je lijst klaar.', jij: 'Kiezen.', pop: null, agents: ['secretariaat', 'ideeen'], schermen: ['/kantoor'] },
];

export const ruimte = (id: string): Ruimte | undefined => RUIMTES.find((r) => r.id === id);
export const ruimteHref = (id: RuimteId) => `/kantoor/ruimte/${id}`;

const TABS = new Map<string, NavChild>(navSections.flatMap((s) => s.children.map((c) => [c.href, c] as const)));

/** Binnen de werkruimte Winkel heet het scherm "Overzicht"; tussen de andere schermen van een kamer zegt dat niets. */
const WINKEL: NavChild | undefined = TABS.get('/winkel') && { ...TABS.get('/winkel')!, label: 'Winkel' };
const naamInKamer = (tab: NavChild): NavChild => (tab.href === '/winkel' ? WINKEL! : tab);

/** De schermen van een kamer die deze gebruiker mag zien. */
export function schermenVan(r: Ruimte, opties: ZichtbaarheidOpties): NavChild[] {
    return r.schermen.flatMap((href) => {
        const tab = TABS.get(href);
        return tab && schermZichtbaar(href, opties) ? [naamInKamer(tab)] : [];
    });
}

/** Pagina's zonder eigen tabblad (een klantgesprek, marges) horen bij de kamer die het dichtst bij hun werkruimte ligt. */
const RESTKAMER: Record<string, RuimteId> = {
    plannen: 'planning', verkoop: 'klant', winkel: 'bestellen', gerechten: 'keuken', voorraad: 'ontvangst', geld: 'cijfers', team: 'planning', systeem: 'onderhoud',
};
/* Alles onder /kantoor is het kantoor zelf; een kamer wijst zichzelf aan. */
const KAMERPAD = /^\/kantoor\/ruimte\/([a-z]+)/;

/** In welke kamer ben je, en op welk scherm? null = in de hal, of op een pagina buiten elke kamer. */
export function waarBenIk(pathname: string | null | undefined): { ruimte: Ruimte; scherm: NavChild | null } | null {
    if (!pathname) return null;
    const zelf = KAMERPAD.exec(pathname)?.[1];
    if (zelf) { const r = ruimte(zelf); return r ? { ruimte: r, scherm: null } : null; }
    if (pathname === '/kantoor/planning') return { ruimte: ruimte('planning')!, scherm: null };
    if (pathname === '/kantoor' || pathname.startsWith('/kantoor/')) return null;
    const m = vindWerkruimte(pathname);
    if (!m) return null;
    const r = m.tab ? RUIMTES.find((x) => x.schermen.includes(m.tab!.href)) : ruimte(RESTKAMER[m.section.slug] ?? '');
    return r ? { ruimte: r, scherm: m.tab ? naamInKamer(m.tab) : null } : null;
}
