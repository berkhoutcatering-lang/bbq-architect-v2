/**
 * Poortwachter — de receptie van het kantoor (zuiver, geen AI).
 *
 * Kijkt naar één gebeurtenis (nu: een mail) en zegt met vaste regels welke
 * ketting hij start. Volgorde:
 *   1. Eigen of verstuurde mail: negeren.
 *   2. Factuur van een bekende drankleverancier = drankketen. Daar gaat nooit een
 *      vraag over, dus een ja of nee over zijn reclame mag dit niet uitzetten.
 *   3. Een afzender waarover jij al koos (kantoor_afzenders): die keuze.
 *   4. Factuur, aanvraag, offerte of mail met bijlage van een onbekende: twijfel.
 *      Dan kijkt de Twijfelrechter (AI) en stelt een ketting voor; jij kiest.
 *   5. De rest (nieuwsbrieven, gewone mail): negeren.
 *
 * "Al verwerkt = geen tweede ketting" regelt de database: kantoor_ketens is
 * uniek op (soort, bron_type, bron_id). Zie startKetting in poortwachterServer.
 */
import { drankLeverancier } from './drankketen';

export interface Kettinginfo {
    soort: string;
    naam: string;
    /** Wat de Twijfelrechter erover moet weten. */
    wanneer: string;
    /** Bestaat de ketting al in code? Zo niet: de keuze wordt onthouden, er draait nog niks. */
    gebouwd: boolean;
}

/** De kettingen waaruit de Twijfelrechter kiest (plandoc, "Alle kettingen"). */
export const KETTINGEN: Kettinginfo[] = [
    { soort: 'drank', naam: 'Nieuwe drankleverantie', wanneer: 'factuur of leverbon van een leverancier van bier, wijn of andere drank', gebouwd: true },
    { soort: 'deli', naam: 'Nieuwe deli-levering', wanneer: 'factuur of leverbon van kaas, olijven, noten, vleeswaren of andere delicatessen voor de winkel', gebouwd: false },
    { soort: 'inkoopbon', naam: 'Inkoopbon', wanneer: 'factuur of bon voor de keuken of het bedrijf (groothandel, vlees, verpakking, gas, schoonmaak)', gebouwd: false },
    { soort: 'catering_aanvraag', naam: 'Catering-aanvraag', wanneer: 'een klant vraagt om een catering, bbq of feest', gebouwd: false },
    { soort: 'assortiment', naam: 'Nieuws van een leverancier', wanneer: 'een leverancier meldt nieuwe producten, releases of aanbiedingen', gebouwd: false },
];

export const ZELF = 'zelf';
export const KETTINGNAAM: Record<string, string> = Object.fromEntries([
    ...KETTINGEN.map((k) => [k.soort, k.naam]),
    ['twijfel', 'Onbekende mail'],
    ['negeren', 'Negeren'],
    /* De afzender telt, maar er hoort geen ketting bij: Mathijs leest hem zelf. Er start niets. */
    [ZELF, 'Zelf bekijken'],
]);

export interface Mailgebeurtenis {
    id: string;
    organization_id: string | null;
    van_naam: string | null;
    van_email: string | null;
    onderwerp: string | null;
    map: string | null;
    heeft_bijlage: boolean | null;
    van_mij: boolean | null;
}

export interface Afzenderregel { afzender: string; ketting: string }

export type Herkenning =
    | { uitkomst: 'ketting'; ketting: string; regel: string }
    | { uitkomst: 'twijfel'; reden: string }
    | { uitkomst: 'negeren'; reden: string };

/** De sleutels van een afzender: het volle adres en het domein ("@elings.nl"). */
export function afzenderSleutels(email: string | null): string[] {
    const e = (email ?? '').trim().toLowerCase();
    const m = /^[^@\s]+@([^@\s]+\.[^@\s]+)$/.exec(e);
    if (!m) return [];
    return [e, `@${m[1]}`];
}

/** Gratis maildomeinen: nooit als domeinregel onthouden, alleen het volle adres. */
const GRATIS_DOMEINEN = new Set(['gmail.com', 'hotmail.com', 'outlook.com', 'live.nl', 'live.com', 'icloud.com', 'yahoo.com', 'ziggo.nl', 'kpnmail.nl', 'hotmail.nl', 'home.nl', 'planet.nl', 'me.com',
    'upcmail.nl', 'chello.nl', 'casema.nl', 'quicknet.nl', 'hetnet.nl', 'kpnplanet.nl', 'xs4all.nl', 'tele2.nl', 'telfort.nl', 'telfortglasvezel.nl', 'online.nl', 'zeelandnet.nl', 'solcon.nl', 'caiway.nl', 'caiway.net', 'delta.nl',
    'freedom.nl', 'zonnet.nl', 'wanadoo.nl', 'tiscali.nl', 'versatel.nl', 'orange.nl', 'multiweb.nl', 'kabelfoon.nl', 'kabelfoon.net', 'ziggomail.com', 'live.be', 'telenet.be', 'skynet.be', 'proximus.be', 'hotmail.be', 'outlook.be',
    'googlemail.com', 'mac.com', 'msn.com', 'yahoo.nl', 'ymail.com', 'aol.com', 'gmx.com', 'gmx.net', 'gmx.de', 'web.de', 't-online.de', 'proton.me', 'protonmail.com', 'pm.me', 'mail.com', 'zoho.com']);

/** Welke afzender-sleutel we onthouden na jouw keuze: het domein, behalve bij een maildomein van iedereen. */
export function afzenderOmTeOnthouden(email: string | null): string | null {
    const [adres, domein] = afzenderSleutels(email);
    if (!adres) return null;
    return GRATIS_DOMEINEN.has(domein.slice(1)) ? adres : domein;
}

const TWIJFEL_MAPPEN = new Set(['facturen', 'aanvragen', 'offertes']);

export function herken(m: Mailgebeurtenis, afzenders: Afzenderregel[] = []): Herkenning {
    if (m.van_mij || m.map === 'verstuurd') return { uitkomst: 'negeren', reden: 'eigen mail' };

    const drank = drankLeverancier(m.van_naam, m.van_email);
    if (m.map === 'facturen' && drank) return { uitkomst: 'ketting', ketting: 'drank', regel: `factuur van ${drank}` };

    const sleutels = afzenderSleutels(m.van_email);
    for (const s of sleutels) {
        const regel = afzenders.find((a) => a.afzender === s);
        /* Nee tegen de reclame van een bedrijf gaat niet over iemand anders daar die iets bij je wil bestellen. */
        if (regel?.ketting === 'negeren' && s.startsWith('@') && m.map === 'aanvragen') continue;
        if (regel) {
            return regel.ketting === 'negeren'
                ? { uitkomst: 'negeren', reden: `jij koos: ${s} negeren` }
                : { uitkomst: 'ketting', ketting: regel.ketting, regel: `jij koos: ${s} = ${KETTINGNAAM[regel.ketting] ?? regel.ketting}` };
        }
    }

    if (TWIJFEL_MAPPEN.has(m.map ?? '') || (m.heeft_bijlage && m.map !== 'overig')) {
        return { uitkomst: 'twijfel', reden: `${m.map ?? 'mail'} van een onbekende afzender` };
    }
    return { uitkomst: 'negeren', reden: 'gewone mail' };
}

/** Is dit een drankfactuur volgens de Poortwachter? (gebruikt door de drankketen) */
export function isDrankfactuur(m: Mailgebeurtenis, afzenders: Afzenderregel[] = []): boolean {
    const h = herken(m, afzenders);
    return m.map === 'facturen' && h.uitkomst === 'ketting' && h.ketting === 'drank';
}
