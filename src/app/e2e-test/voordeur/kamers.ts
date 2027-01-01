/** Verzonnen gegevens voor de kamers op het proefscherm. Geen echte klanten of bedragen. */
import { bierBlokken, etalageBlokken, factuurBlokken, keukenBlokken, onderhoudBlokken, ontvangstBlokken, planningBlokken, type Blok } from '@/lib/kantoor/kamerblad/blokken';
import type { KlantStand } from '@/lib/kantoor/kamerblad/laden';
import { aanvragen, offerteRegels, type AanvraagMail, type LeadRij } from '@/lib/kantoor/klant/aanvragen';
import { leegPaspoort, type Vakjes } from '@/lib/kantoor/paspoort/vakjes';
import type { PlanningDag } from '@/lib/planning/planning';
import { plusDagen } from '@/lib/today/vandaagBlokken';

export function proefKlant(vandaag: string, leeg: boolean): KlantStand {
    const lead = (id: number, naam: string, over: Partial<LeadRij>): LeadRij => ({
        id, naam, email: `proef${id}@voorbeeld.test`, telefoon: null, event_datum: null, gasten: null, locatie: null, event_type: null, budget_indicatie: null, bericht: null,
        status: 'nieuw', offerte_id: null, client_naam: null, menu_prijs_indicatie: null, created_at: `${plusDagen(vandaag, -2)}T09:00:00Z`, updated_at: `${plusDagen(vandaag, -2)}T09:00:00Z`, ...over,
    });
    const leads = leeg ? [] : [
        lead(1, 'Buurtvereniging De Linde', { event_datum: plusDagen(vandaag, 40), gasten: 40, locatie: 'Dorpshuis', event_type: 'Barbecue', bericht: 'Hallo, wij willen op zaterdag een barbecue houden met ongeveer 40 mensen. Kun je een voorstel sturen? Er zijn vier vegetariërs bij.' }),
        lead(2, 'Familie Voorbeeld', { event_datum: plusDagen(vandaag, 12), gasten: 25, event_type: 'Verjaardag', menu_prijs_indicatie: 612.5, created_at: `${plusDagen(vandaag, -8)}T09:00:00Z` }),
        lead(3, 'Kantoor Proef', { email: null, telefoon: '06 1234 5678', event_type: 'Bedrijfsfeest', gasten: 60 }),
        lead(4, 'Sportclub Test', { status: 'in_gesprek', event_datum: plusDagen(vandaag, 60), gasten: 80, locatie: 'Kantine' }),
        lead(5, 'Oude aanvraag', { event_datum: plusDagen(vandaag, -9) }),
    ];
    const mails: AanvraagMail[] = leeg ? [] : [{ id: 'm1', lead_id: 1, van_naam: null, van_email: 'proef1@voorbeeld.test', onderwerp: 'Barbecue', stukje: null, ontvangen_at: `${vandaag}T08:00:00Z`, status: 'open', afgehandeld_hoe: null, concept: true }];
    const druk = new Map([[plusDagen(vandaag, 12), { events: ['Bruiloft Test (80 personen)'], bestellingen: 3 }]]);
    const uit = aanvragen(leads, mails, druk, vandaag);
    return { vandaag, aanvragen: uit.rijen, voorbij: uit.voorbij, aanmeldingen: leeg ? 0 : 2, leads, mist: [], offertes: leeg ? [] : offerteRegels([{ id: 1, nummer: 'O-1', client_naam: 'Camping Voorbeeld', status: 'verzonden', datum: plusDagen(vandaag, -20), geldig_tot: plusDagen(vandaag, -6) }, { id: 2, nummer: 'O-2', client_naam: 'Stichting Test', status: 'concept', datum: vandaag, geldig_tot: null }], vandaag) };
}

const bier = (id: string, naam: string, klaar: string[], concept: string[]) => {
    const vakjes: Vakjes = { ...leegPaspoort(), ...Object.fromEntries(concept.map((k) => [k, { status: 'concept' as const }])), ...Object.fromEntries(klaar.map((k) => [k, { status: 'klaar' as const }])) };
    return { product_id: id, naam, vakjes, updated_at: '' };
};
const NOG_OPEN = { rgs_code: null, ai_classify_status: null, voorbelasting_bevestigd: null };
const FEITEN = ['alcohol', 'stijl', 'inhoud_cl', 'smaakprofiel', 'smaaktekst', 'combinatie', 'cijfervoorstel'];

export function proefBlokken(kamer: string, vandaag: string, leeg: boolean): Blok[] | null {
    const d = (n: number) => plusDagen(vandaag, n), tijd = (n: number) => `${d(n)}T09:00:00Z`;
    if (kamer === 'factuur') return factuurBlokken(leeg ? [] : [
        { id: 1, winkel: 'Vleesgroothandel Proef', datum: d(-1), totaal_bedrag: 412.35, ...NOG_OPEN, created_at: tijd(-1) }, { id: 2, winkel: 'Groothandel Voorbeeld', datum: d(-3), totaal_bedrag: 88.1, rgs_code: 'WKprInh', ai_classify_status: 'manual', voorbelasting_bevestigd: true, created_at: tijd(-3) },
        { id: 3, winkel: null, datum: null, totaal_bedrag: null, ...NOG_OPEN, created_at: tijd(-4) }], leeg ? 0 : 2);
    if (kamer === 'ontvangst') return ontvangstBlokken(leeg ? [] : [{ id: 'o1', naam: 'Vleesgroothandel Proef', sent_at: tijd(-1), regels: 4 }], leeg ? [] : [
        { id: 'i1', status: 'concept', leverancier_naam: 'Kaasmakerij Test', datum: null, geboekt_at: null, created_at: tijd(0) }, { id: 'i2', status: 'geboekt', leverancier_naam: 'Groothandel Voorbeeld', datum: null, geboekt_at: tijd(-3), created_at: tijd(-3) }]);
    if (kamer === 'keuken') return keukenBlokken(leeg ? [] : [{ id: 1, dag: d(-1), tekst: '4 borrelplanken voor Familie Voorbeeld', klaar: false }, { id: 2, dag: d(1), tekst: '18 kilo procureur roken voor De Linde', klaar: false }, { id: 3, dag: d(1), tekst: 'Marinade maken', klaar: true }], leeg ? 0 : 2, vandaag);
    if (kamer === 'etalage') return etalageBlokken({ live: leeg ? 0 : 58, klaar: leeg ? [] : ['Blond 33 cl', 'Rookworst', 'Droge worst met venkel', 'Oude boerenkaas', 'Tripel 33 cl', 'Mosterd'].map((naam, i) => ({ id: `p${i}`, naam })), klaarTotaal: leeg ? 0 : 51, dicht: null, uitverkocht: leeg ? [] : ['streetfood-buffet'] });
    if (kamer === 'bierkenner') return bierBlokken(leeg ? [] : [bier('b1', 'Brouwerij Proef · Blond', FEITEN, []), bier('b2', 'Brouwerij Proef · Tripel', [...FEITEN, 'proefnotitie', 'hb_cijfer', 'allergenen'], []), bier('b3', 'Brouwerij Test · Quadrupel', ['stijl'], ['alcohol', 'smaaktekst'])]);
    if (kamer === 'onderhoud') return onderhoudBlokken({
        koppelingen: [{ naam: 'Gmail', kleur: leeg ? 'rood' : 'groen', zin: leeg ? 'Google heeft de toegang ingetrokken. Koppel Gmail opnieuw (Instellingen → Koppelingen).' : 'Toegang werkt.' }, { naam: 'Metricool', kleur: 'grijs', zin: 'Nog niet gekoppeld.' }], op: tijd(0), maandEur: 1.85, maand: 'december',
        bolletjes: [{ taak: 'mail', wat: 'Mail ophalen en sorteren', kleur: 'groen', reden: '', laatsteRun: null, laatsteGelukt: null, fout: null }, { taak: 'back', wat: 'Reservekopie maken', kleur: leeg ? 'rood' : 'groen', reden: 'De laatste run mislukte.', laatsteRun: null, laatsteGelukt: null, fout: null }],
    });
    if (kamer === 'planning') return planningBlokken([0, 1, 2].map((n): PlanningDag => ({ dag: d(n), afhalen: 0, regels: leeg || n === 2 ? [] : [{ id: `r${n}`, soort: 'afhalen', tijd: '17:00', titel: 'Familie Voorbeeld', detail: '4 borrelplanken', klaar: n === 0, href: '/verkoop/webshop' } as PlanningDag['regels'][number]] })), vandaag);
    return null;
}
