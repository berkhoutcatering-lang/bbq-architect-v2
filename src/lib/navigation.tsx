import { type ReactNode } from "react";
import {
    Camera, ChefHat, Calendar, PartyPopper, BarChart3,
    ShoppingCart, Package, Clock,
    Settings, Building2, Users, Inbox, Globe,
    HelpCircle, ScanLine, Car, Store, Layers,
    Receipt, TrendingUp, Boxes, BookOpen, Flame,
    Hammer, Truck, Archive, MonitorPlay, LayoutDashboard,
    FileText, ShoppingBag, Gift, Tag, PackagePlus, Plug, Calculator, LayoutGrid, CalendarClock, MapPinned, Mail, MessageCircle, Zap, BookOpenCheck, Tags,
} from "lucide-react";

/* ═══════════════════════════════════════════════════════════════════════
   Werkruimtes — de ENIGE bron voor de navigatie (2026-10-20).

   Elk onderdeel is een werkruimte zoals een Odoo-app: op het tegelscherm
   een tegel, en eenmaal binnen een werkruimtebalk met alléén de tabbladen
   van dat onderdeel. Werkruimtebalk, tegelscherm, onderbalk, kruimelpad,
   zoekvenster (⌘K) en de sitemap lezen allemaal deze lijst. Voorheen
   stonden de tabbladen op elf plekken die elkaar tegenspraken (negen
   *Tabs.tsx-bestanden, het zoekvenster, het kruimelpad …).

   Routes wijzigen hier niet; alleen de indeling. Volgorde van tabbladen =
   de volgorde die al op de pagina's stond.

   `ook`: routes die bij een werkruimte horen zonder eigen tabblad (een
   klantgesprek hoort bij Plannen, marges bij Keuken). Zo weet de balk ook
   daar in welke werkruimte je bent.
   ═══════════════════════════════════════════════════════════════════════ */

export interface NavChild {
    label: string;
    icon: ReactNode;
    href: string;
    description?: string;
    /** Alleen voor platformbeheerders (e-mail-allowlist), niet voor tenants. */
    adminOnly?: boolean;
}

export interface NavSection {
    title: string;
    icon: ReactNode;
    type: string;
    slug: string;
    description: string;
    children: NavChild[];
    secondary?: boolean;
    /** Startpagina van de werkruimte (tegel en titel in de balk gaan hierheen). */
    hubHref?: string;
    /** Routes die bij deze werkruimte horen zonder eigen tabblad. */
    ook?: string[];
    /** Kleur van de tegel en het icoon in de balk. */
    kleur: string;
    /** Kan niet uitgezet worden (Instellingen moet altijd bereikbaar zijn). */
    vast?: boolean;
}

/** Vandaag staat niet in navSections: het is de startpagina zonder tabbladen. */
export const VANDAAG = {
    title: "Vandaag",
    href: "/",
    icon: <LayoutDashboard size={18} />,
    description: "Wat speelt er nu: events, taken en wat aandacht vraagt.",
    kleur: "#C4A35A",
};

/* Het kantoor is op de pc het beginscherm en krijgt daar zijn eigen tabbladen
   in de balk (WerkruimteBalk). Op de telefoon blijft het een tabblad van
   Systeem. Uitzetten gaat met het adres als sleutel: /kantoor. */
export const KANTOOR = {
    title: "Kantoor",
    href: "/",
    icon: <Building2 size={18} />,
    kleur: VANDAAG.kleur,
    tabs: [
        { label: "Kantoor", icon: <Building2 size={16} />, href: "/", description: "Alle kamers, je lijstje en de planning" },
        { label: "Planning", icon: <CalendarClock size={16} />, href: "/kantoor/planning", description: "Vandaag, twee dagen, een week of een periode" },
        { label: "Besluiten", icon: <FileText size={16} />, href: "/kantoor/besluiten", description: "Facturen en vragen die op jou wachten" },
        { label: "Penthouse", icon: <LayoutDashboard size={16} />, href: "/vandaag", description: "Omzet, prio en de souschef" },
    ] satisfies NavChild[],
};

/** Het tabblad van het kantoor bij dit pad; undefined = je bent niet in het kantoor, null = wel, maar zonder eigen tabblad. */
export function kantoorTab(pathname: string | null | undefined): NavChild | null | undefined {
    if (!pathname) return undefined;
    if (pathname === "/kantoor") return KANTOOR.tabs[0];
    const tab = KANTOOR.tabs.find((t) => pathname === t.href);
    return tab ?? (pathname.startsWith("/kantoor/") ? null : undefined);
}

/* Mail is, net als Vandaag, een eigen tegel zonder tabbladen: je opent hem
   elke ochtend, dus hij hoort niet drie klikken diep onder Systeem. De
   sleutel om hem uit te zetten blijft het adres (/mailbox), zodat een
   bedrijf dat de mailbox al uit had staan hem uit houdt. */
export const MAIL = {
    slug: "mail",
    title: "Mail",
    href: "/mailbox",
    icon: <Mail size={18} />,
    description: "Je mail in mapjes: lezen, antwoorden en versturen.",
    kleur: "#4C8CA8",
};

export function isMailZichtbaar(opties: ZichtbaarheidOpties): boolean {
    return !opties.verborgen.includes(MAIL.href);
}

/** Ben je op het mailscherm (of een pagina eronder)? */
export function isMailPad(pathname: string | null | undefined): boolean {
    return !!pathname && (pathname === MAIL.href || pathname.startsWith(MAIL.href + "/"));
}

/* De Souschef is ook een eigen tegel zonder tabbladen: één scherm waar je
   vraagt, een foto stuurt of een bon afgeeft. Het is dezelfde pagina die als
   eigen app op het beginscherm van de telefoon kan (/souschef), zonder de
   balken van BBQ Architect eromheen. Uitzetten gaat met het adres als sleutel. */
export const SOUSCHEF = {
    slug: "souschef",
    title: "Souschef",
    href: "/souschef",
    /* Een tekstballon, geen koksmuts: die is al van Keuken. */
    icon: <MessageCircle size={18} />,
    description: "Vraag het, stuur een foto of een bon: de souschef zoekt het op of zet het klaar.",
    /* Goud, de hoofdkleur van het kantoor. */
    kleur: "#eab750",
};

export function isSouschefZichtbaar(opties: ZichtbaarheidOpties): boolean {
    return !opties.verborgen.includes(SOUSCHEF.href);
}

/* De nieuwe binnenkomst (het kantoor als voordeur, met de vaste deuren en de
   knop terug). Geen eigen adres: het is het beginscherm zelf. Uitzetten geeft
   de vorige binnenkomst terug. Alleen de eigenaar ziet hem (useVoordeur). */
export const VOORDEUR = {
    sleutel: "voordeur",
    title: "Nieuwe binnenkomst",
    icon: <Building2 size={18} />,
    description: "Het kantoor als beginscherm: bestellingen, wat vandaag moet en alle kamers. Uit: de vorige binnenkomst.",
    kleur: "var(--brand)",
};

/** Ben je in de souschef? */
export function isSouschefPad(pathname: string | null | undefined): boolean {
    return !!pathname && (pathname === SOUSCHEF.href || pathname.startsWith(SOUSCHEF.href + "/"));
}

/* ── De Toonbank: de kassa-app voor de winkel ──────────────────────────
   Een aparte web-app (eigen repo hopbites-toonbank), dus geen werkruimte
   met tabbladen: alleen een tegel die de Toonbank opent. Het zichtbare label
   is "Winkel-kassa"; in code heet alles `toonbank`, omdat "kassa" in BBQ
   Architect de online checkout van de webshop is (src/lib/winkel/kassa.ts).

   Het adres komt uit NEXT_PUBLIC_TOONBANK_URL. Normaal is dat /toonbank:
   BBQ Architect geeft dat pad door aan het Vercel-project van de Toonbank
   (TOONBANK_UPSTREAM_URL in next.config.mjs, die dan ook deze variabele
   zet). Dan opent de tegel in hetzelfde scherm. Een volledig https-adres
   kan ook; dat opent in een nieuw tabblad. Geen adres: geen tegel, zodat
   hij nooit naar een lege pagina leidt. Aan/uit zoals een werkruimte, met
   de sleutel `toonbank` in Instellingen → Onderdelen. */
export const TOONBANK = {
    slug: "toonbank",
    title: "Winkel-kassa",
    icon: <Calculator size={18} />,
    description: "De Toonbank voor de winkel: verkopen, afhalen en de dagstaat.",
    /* Olijf uit de huisstijl van de Toonbank zelf. */
    kleur: "#52632C",
};

export interface ToonbankTegel {
    slug: string;
    title: string;
    icon: ReactNode;
    description: string;
    kleur: string;
    /** /toonbank (onder BBQ Architect) of een volledig adres elders. */
    href: string;
    /** Alleen een adres buiten BBQ Architect opent in een nieuw tabblad. */
    nieuwTabblad: boolean;
}

/** Een pad onder BBQ Architect (/toonbank), of een echt webadres: https, of
 *  http op deze computer (lokaal testen). Al het andere telt niet. */
function toonbankAdres(ruw: string | undefined): { href: string; nieuwTabblad: boolean } | null {
    const tekst = (ruw ?? "").trim();
    if (!tekst) return null;
    if (/^\/[a-z0-9][a-z0-9\-/]*$/i.test(tekst)) return { href: tekst, nieuwTabblad: false };
    let adres: URL;
    try {
        adres = new URL(tekst);
    } catch {
        return null;
    }
    const lokaal = adres.hostname === "localhost" || adres.hostname === "127.0.0.1";
    if (adres.protocol === "https:" || (adres.protocol === "http:" && lokaal)) return { href: adres.href, nieuwTabblad: true };
    return null;
}

/**
 * De tegel "Winkel-kassa", of null als hij er niet hoort: geen (geldig)
 * adres, of het bedrijf zette hem uit.
 */
export function toonbankTegel(
    opties: ZichtbaarheidOpties,
    url: string | undefined = process.env.NEXT_PUBLIC_TOONBANK_URL,
): ToonbankTegel | null {
    if (opties.verborgen.includes(TOONBANK.slug)) return null;
    const adres = toonbankAdres(url);
    if (!adres) return null;
    return { ...TOONBANK, ...adres };
}

export const navSections: NavSection[] = [
    {
        title: "Plannen",
        icon: <Calendar size={18} />,
        type: "folder",
        slug: "plannen",
        description: "Agenda en events — van aanvraag tot uitvoering.",
        hubHref: "/agenda",
        kleur: "#3E7BE6",
        ook: ["/klantgesprek", "/prep-counter", "/haccp", "/plannen", "/event-planner"],
        children: [
            { label: "Agenda", icon: <Calendar size={16} />, href: "/agenda", description: "Week- en maandweergave van al je events" },
            { label: "Events", icon: <PartyPopper size={16} />, href: "/events", description: "Events aanmaken, plannen en runnen" },
        ],
    },
    {
        title: "Verkoop",
        icon: <Receipt size={18} />,
        type: "folder",
        slug: "verkoop",
        description: "Aanvragen, offertes, klanten en je webshop.",
        hubHref: "/offertes",
        kleur: "#2E9E6B",
        ook: ["/verkoop"],
        children: [
            { label: "Aanvragen", icon: <Inbox size={16} />, href: "/verkoop/leads", description: "Inkomende aanvragen + pijplijn" },
            { label: "Gourmetboxen", icon: <Package size={16} />, href: "/verkoop/bestellingen", description: "Gourmetboxen van het bestelformulier. Webshoporders staan onder Webshop en Kerst." },
            { label: "Webshop", icon: <ShoppingBag size={16} />, href: "/verkoop/webshop", description: "Artikelen, vakjes en ophaalmomenten van je webshop" },
            { label: "Fotostraat", icon: <Camera size={16} />, href: "/verkoop/fotostraat", description: "Foto's van producten uploaden, voor en na vergelijken en kiezen" },
            { label: "Toonbank", icon: <Receipt size={16} />, href: "/verkoop/toonbank", description: "Bonnen, te controleren en dagstaten van de Toonbank" },
            { label: "Kerst", icon: <Gift size={16} />, href: "/verkoop/kerst", description: "Kerstpakketten: inhoud, bestellingen en overzicht" },
            { label: "Arrangementen", icon: <Layers size={16} />, href: "/verkoop/arrangementen", description: "Wat klanten zelf kunnen samenstellen — categorieën, niveaus, indicatieprijs" },
            { label: "Site bijsturen", icon: <Globe size={16} />, href: "/verkoop/website", description: "Je website bijsturen: dicht, afwijkende tijden, weekaanbod, uitverkocht. (Website opbouwen = Systeem → Website.)" },
            { label: "Offertes", icon: <FileText size={16} />, href: "/offertes", description: "Offertes opstellen en versturen" },
            { label: "Klanten", icon: <Users size={16} />, href: "/klanten", description: "Klantenbestand en historie" },
        ],
    },
    {
        /* De winkel aan de Tramstraat (open 21 november 2026). Assortiment
           houdt zijn route onder /voorraad/winkel; het langste voorvoegsel
           wint, dus die hoort hier en niet bij Inkoop & Voorraad. */
        title: "Winkel",
        icon: <Store size={18} />,
        type: "folder",
        slug: "winkel",
        description: "Overzicht, assortiment, bestellijst en leveringen.",
        hubHref: "/winkel",
        kleur: "#B5483B",
        children: [
            { label: "Overzicht", icon: <LayoutGrid size={16} />, href: "/winkel", description: "Wat er vandaag moet gebeuren en hoe de afdelingen lopen" },
            { label: "Assortiment", icon: <ShoppingBag size={16} />, href: "/voorraad/winkel", description: "Alle producten: zoeken, tellen, bijbestellen en indelen" },
            { label: "Etiketten", icon: <Tags size={16} />, href: "/winkel/etiketten", description: "Ingrediënten en allergenen per product, opgeteld uit wat erin zit" },
            { label: "Bestellijst", icon: <ShoppingCart size={16} />, href: "/winkel/bestellijst", description: "Wat de winkel moet bestellen, per leverancier" },
            { label: "Leveringen", icon: <PackagePlus size={16} />, href: "/winkel/leveringen", description: "Levering binnenmelden en wat bijna over de datum gaat" },
            { label: "Speedy System", icon: <Zap size={16} />, href: "/winkel/speedy", description: "Vlees uit de vriezer per stuk: kostprijs, marge, dagplan en de souschef" },
            { label: "Paspoorten", icon: <BookOpenCheck size={16} />, href: "/winkel/paspoort", description: "Per bier: feiten met bron, smaak, combinatie en jouw cijfer" },
        ],
    },
    {
        title: "Keuken",
        icon: <ChefHat size={18} />,
        type: "folder",
        slug: "gerechten",
        description: "Gerechten, componenten, menukaarten en het kookbord.",
        hubHref: "/gerechten",
        kleur: "#E0703A",
        ook: ["/keuken", "/marges", "/ai-chat", "/bedenker", "/recepten", "/menu-engineering", "/inspiratie", "/menu-templates"],
        children: [
            { label: "Gerechten", icon: <ChefHat size={16} />, href: "/gerechten", description: "Wat je verkoopt: samengesteld uit componenten, met marge en allergenen-cascade" },
            { label: "Componenten", icon: <Boxes size={16} />, href: "/gerechten/componenten", description: "Atomaire bouwstenen — zelf-bereid of inkoop. Wijzig één keer, alle gerechten passen mee" },
            { label: "Menukaarten", icon: <BookOpen size={16} />, href: "/gerechten/menukaarten", description: "Per gang kiezen wat erop staat; als sjabloon in één klik in een offerte" },
            { label: "Kookbord", icon: <Flame size={16} />, href: "/keuken/kookbord", description: "Prep-taken per station, dagen vooraf. Swipe-to-done op tablet." },
            { label: "Keukenscherm", icon: <MonitorPlay size={16} />, href: "/keuken/scherm", description: "Het wandscherm: wat je nu doet, wat er straks komt. Alleen kijken — bedienen doe je op de tablet." },
            { label: "Analyse", icon: <TrendingUp size={16} />, href: "/gerechten/analyse", description: "Welke gerechten verdienen hun plek — populariteit × marge" },
        ],
    },
    {
        title: "Inkoop & Voorraad",
        icon: <Package size={18} />,
        type: "folder",
        slug: "voorraad",
        description: "Voorraad, partijen, inkoop, leveranciers en bonnen.",
        hubHref: "/voorraad",
        kleur: "#B8862B",
        ook: ["/scan", "/labels", "/factuur-lezer"],
        children: [
            { label: "Voorraad", icon: <Package size={16} />, href: "/voorraad", description: "Voorraadstand en par-levels" },
            { label: "Partijen", icon: <Tag size={16} />, href: "/voorraad/partijen", description: "Wat je zelf maakt en invriest, met sticker en houdbaarheid" },
            { label: "Ontvangst", icon: <PackagePlus size={16} />, href: "/voorraad/ontvangst", description: "Leveringen binnenboeken" },
            { label: "Inkoop", icon: <ShoppingCart size={16} />, href: "/inkoop", description: "Bestellijsten en bestelvoorstellen" },
            { label: "Inkoopcijfers", icon: <BarChart3 size={16} />, href: "/inkoop/cijfers", description: "Inkoopprijzen uit je bonnen, uitgaven per leverancier en marge per product" },
            { label: "Leveranciers", icon: <Store size={16} />, href: "/leveranciers", description: "Beheer waar je producten vandaan komen" },
            { label: "Bonnen", icon: <ScanLine size={16} />, href: "/bonnen", description: "Sleep foto's, PDFs, screenshots of UBL-XML naar binnen — wij lezen ze uit" },
            { label: "Bonnenkistje", icon: <Archive size={16} />, href: "/archief", description: "Doorzoekbaar boekhoud-archief — vind elke bon over 7 jaar heen tot op het woord" },
            { label: "Inkoopprijzen", icon: <TrendingUp size={16} />, href: "/price-intelligence", description: "Mail je leveranciers-PDF — wij lezen ′m uit." },
        ],
    },
    {
        title: "Geld",
        icon: <BarChart3 size={18} />,
        type: "folder",
        slug: "geld",
        description: "Financiën, facturen en je boekhouder.",
        hubHref: "/financien",
        kleur: "#1F9A8A",
        ook: ["/geld", "/boekhouding"],
        children: [
            { label: "Financiën", icon: <BarChart3 size={16} />, href: "/financien", description: "Dashboard, W&V, uitgaven, BTW en top-klanten" },
            { label: "Facturen", icon: <Receipt size={16} />, href: "/facturen", description: "Facturen opstellen, versturen en innen" },
            { label: "Boekhouder", icon: <BookOpen size={16} />, href: "/geld/boekhouder", description: "RGS-categorisering en maandpakket voor je boekhouder" },
        ],
    },
    {
        title: "Team & Operatie",
        icon: <Clock size={18} />,
        type: "folder",
        slug: "team",
        description: "Uren, materieel, ritten en logistiek — alles rond je mensen en spullen.",
        hubHref: "/uren",
        kleur: "#8462D6",
        ook: ["/administratie"],
        children: [
            { label: "Uren", icon: <Clock size={16} />, href: "/uren", description: "In- en uitklokken, crew-uren en maandoverzicht" },
            { label: "Materieel", icon: <Hammer size={16} />, href: "/materieel", description: "Smoker, pannen, equipment — wat je meeneemt naar het event" },
            { label: "Ritten", icon: <Car size={16} />, href: "/administratie/rittenregistratie", description: "Sluitende kilometeradministratie — €0,23/km Belastingdienst" },
            { label: "Logistiek", icon: <Truck size={16} />, href: "/logistiek", description: "Routes, transport en planning" },
        ],
    },
    {
        title: "Systeem",
        icon: <Settings size={18} />,
        type: "folder",
        slug: "systeem",
        description: "Instellingen, gebruikers, koppelingen, website en hulp.",
        hubHref: "/systeem",
        kleur: "#6B7685",
        vast: true,
        ook: ["/systeem", "/sectie", "/berichten", "/faq", "/template-editor", "/kantoor"],
        children: [
            { label: "Kantoor", icon: <Building2 size={16} />, href: "/kantoor", description: "Het hele gebouw: wie wat doet, wat er loopt en wat er van jou nodig is" },
            { label: "Instellingen", icon: <Settings size={16} />, href: "/instellingen", description: "Bedrijfsprofiel en voorkeuren" },
            { label: "Gebruikers", icon: <Users size={16} />, href: "/gebruikers", description: "Team-beheer en rollen" },
            { label: "Koppelingen", icon: <Plug size={16} />, href: "/instellingen/integraties", description: "Moneybird, Mollie, Google Calendar" },
            { label: "Website", icon: <Globe size={16} />, href: "/website", description: "Publieke site beheren" },
            { label: "Hulp", icon: <HelpCircle size={16} />, href: "/hulp", description: "Artikelen, FAQ, support" },
            { label: "Platform Beheer", icon: <Building2 size={16} />, href: "/admin", description: "Organisaties en klanten (admins)", adminOnly: true },
        ],
    },
];

/** Tabbladen die nooit uit kunnen: zonder deze kom je niet meer terug. */
export const VASTE_TABS = new Set<string>(["/instellingen"]);

export function getSectionBySlug(slug: string): NavSection | undefined {
    return navSections.find((s) => s.slug === slug);
}

export function getSectionSlugByTitle(title: string): string | undefined {
    return navSections.find((s) => s.title === title)?.slug;
}

export function getAllSectionSlugs(): string[] {
    return navSections.map((s) => s.slug);
}

/* ── Waar ben ik? ────────────────────────────────────────────────────── */

export interface WerkruimteMatch {
    section: NavSection;
    /** Het actieve tabblad, of null op een `ook`-route zonder eigen tab. */
    tab: NavChild | null;
    /** Het pad-voorvoegsel dat matchte (tab-href of ook-route). */
    prefix: string;
}

function padHoortBij(pathname: string, prefix: string): boolean {
    return pathname === prefix || pathname.startsWith(prefix + "/");
}

/* Alle voorvoegsels, langste eerst: /voorraad/winkel wint van /voorraad, en
   /instellingen/integraties van /instellingen. */
const VOORVOEGSELS: Array<{ prefix: string; section: NavSection; tab: NavChild | null }> = (function () {
    const lijst: Array<{ prefix: string; section: NavSection; tab: NavChild | null }> = [];
    for (const section of navSections) {
        for (const child of section.children) lijst.push({ prefix: child.href, section, tab: child });
        for (const p of section.ook ?? []) lijst.push({ prefix: p, section, tab: null });
    }
    return lijst.sort((a, b) => b.prefix.length - a.prefix.length);
})();

/**
 * Bij welke werkruimte (en welk tabblad) hoort dit pad? null op Vandaag en
 * op pagina's buiten elke werkruimte.
 */
export function vindWerkruimte(pathname: string | null | undefined): WerkruimteMatch | null {
    if (!pathname || pathname === "/") return null;
    for (const v of VOORVOEGSELS) {
        if (padHoortBij(pathname, v.prefix)) return { section: v.section, tab: v.tab, prefix: v.prefix };
    }
    return null;
}

/* ── Wat mag deze gebruiker zien? ────────────────────────────────────── */

export interface ZichtbaarheidOpties {
    /** Sleutels die het bedrijf uitzette: een werkruimte-slug of een tab-href. */
    verborgen: readonly string[];
    /** Platformbeheerder (ziet ook adminOnly-tabbladen). */
    isPlatformAdmin: boolean;
}

export function isTabZichtbaar(child: NavChild, opties: ZichtbaarheidOpties): boolean {
    if (child.adminOnly && !opties.isPlatformAdmin) return false;
    if (VASTE_TABS.has(child.href)) return true;
    return !opties.verborgen.includes(child.href);
}

/** Is dit tabblad te openen voor deze gebruiker? Kijkt ook of zijn hele onderdeel uit staat. */
export function schermZichtbaar(href: string, opties: ZichtbaarheidOpties): boolean {
    const section = navSections.find((s) => s.children.some((c) => c.href === href));
    const tab = section?.children.find((c) => c.href === href);
    return !!section && !!tab && isTabZichtbaar(tab, opties) && (section.vast || !opties.verborgen.includes(section.slug));
}

/**
 * De werkruimtes zoals deze gebruiker ze ziet: uitgezette onderdelen en
 * tabbladen eruit, en een werkruimte zonder zichtbare tabbladen ook.
 * Niets wordt verwijderd — een directe link blijft werken.
 */
export function zichtbareWerkruimtes(opties: ZichtbaarheidOpties): NavSection[] {
    const uit: NavSection[] = [];
    for (const section of navSections) {
        if (!section.vast && opties.verborgen.includes(section.slug)) continue;
        const children = section.children.filter((c) => isTabZichtbaar(c, opties));
        if (children.length === 0) continue;
        uit.push({ ...section, children });
    }
    return uit;
}

/** Waar de tegel en de titel naartoe gaan: de startpagina van de werkruimte,
 *  of het eerste zichtbare tabblad als die startpagina uitgezet is. */
export function werkruimteStart(section: NavSection): string {
    const hub = section.hubHref;
    if (hub && (section.children.some((c) => c.href === hub) || (section.ook ?? []).includes(hub))) return hub;
    return section.children[0]?.href ?? hub ?? "/";
}

/** Alle sleutels die een bedrijf mag uitzetten: werkruimte-slugs (behalve
 *  vaste), tab-hrefs (behalve vaste en platform-only), de tegels van de
 *  Toonbank, Mail en de Souschef, en de nieuwe binnenkomst. De server-actie
 *  laat alleen deze door. */
export function uitzetbareSleutels(): Set<string> {
    const sleutels = new Set<string>([TOONBANK.slug, MAIL.href, SOUSCHEF.href, VOORDEUR.sleutel]);
    for (const s of navSections) {
        if (!s.vast) sleutels.add(s.slug);
        for (const c of s.children) {
            if (c.adminOnly || VASTE_TABS.has(c.href)) continue;
            sleutels.add(c.href);
        }
    }
    return sleutels;
}
