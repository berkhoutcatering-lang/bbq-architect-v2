// Een klant bestelt per mail → een voorstel in de planning, "nog niet bevestigd".
// De mail wordt al gelezen voor het conceptantwoord; de bestelling komt uit datzelfde antwoord, zonder extra AI-vraag.
// Er gaat niets naar de klant en er komt geen order in het systeem: dat gebeurt pas als Mathijs op Ja tikt.
import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { z } from 'zod';
import { BestelVoorstelSchema, type BestelRegelSchema, type BestelVoorstel } from '@/lib/souschef/bestelling';
import { ALLERGEEN_KEUZES } from '@/lib/winkel/handmatig';

/** Extra instructie bij het concept, alleen voor de mailbox. */
export const BESTELLING_INSTRUCTIE = [
    'Vul ook bestelling in. Dat is alleen iets als een klant in <mail> echt iets bestelt om op te halen (vlees, een borrelplank, bier, een cadeau). Anders null.',
    '- null bij: een vraag naar prijs of mogelijkheden, catering of koken op locatie, een offerte, een leverancier, een automatische bevestiging van een webshop, het afzeggen van een bestelling, of twijfel.',
    '- Hoort <gesprek> erbij, geef dan de hele bestelling zoals die na de laatste mail is. Het laatste woord van de klant telt.',
    '- ophaaldag: reken "zaterdag" of "morgen" uit vanaf <ontvangen>; een weekdag is de eerstvolgende. Staat er geen dag, dan null. Kies nooit zelf een dag.',
    '- Bij iets per persoon is aantal het aantal personen. gram alleen als de klant een gewicht noemt (1,5 kilo = 1500). Weet je het aantal niet, dan null.',
    '- toelichting: wat de keuken bij die regel moet weten. Prijzen neem je niet over. onzeker: wat onduidelijk is, in korte zinnen.',
    '- allergenen alleen als de klant zelf een allergie of intolerantie noemt.',
].join('\n');

const heel = { type: ['integer', 'null'] } as const;
export const BESTELLING_SCHEMA = {
    anyOf: [
        { type: 'null' },
        {
            type: 'object',
            additionalProperties: false,
            required: ['naam', 'telefoon', 'ophaaldag', 'tijd', 'regels', 'opmerking', 'vegetarisch', 'glutenvrij', 'allergenen', 'onzeker'],
            properties: {
                naam: { type: 'string' },
                telefoon: { type: 'string' },
                ophaaldag: { type: ['string', 'null'], description: 'JJJJ-MM-DD' },
                tijd: { type: ['string', 'null'], description: 'uu:mm' },
                regels: {
                    type: 'array',
                    items: {
                        type: 'object',
                        additionalProperties: false,
                        required: ['naam', 'aantal', 'gram', 'toelichting'],
                        properties: { naam: { type: 'string', description: 'Kort, in goed gespeld Nederlands, bv. "charcuterie".' }, aantal: heel, gram: heel, toelichting: { type: 'string' } },
                    },
                },
                opmerking: { type: 'string' },
                vegetarisch: { type: 'integer' },
                glutenvrij: { type: 'integer' },
                allergenen: { type: 'array', items: { type: 'string', enum: [...ALLERGEEN_KEUZES] } },
                onzeker: { type: 'array', items: { type: 'string' } },
            },
        },
    ],
} as const;

/** Uit welke mail het voorstel komt; staat naast de velden van de bestelling. */
export interface MailHerkomst { id: string; van: string; onderwerp: string; /** Tijdstip van de mail in milliseconden: een oudere mail overschrijft nooit een nieuwere. */ ontvangen: number }

const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const tekst = (x: unknown, max: number) => (typeof x === 'string' ? x.trim().slice(0, max) : '');
const getal = (x: unknown) => (typeof x === 'number' && Number.isInteger(x) && x > 0 ? x : null);
const lijst = (x: unknown) => (Array.isArray(x) ? x : []);

/** Zoveel regels passen er in één bestelling. */
const MAX_REGELS = 40;

/** Wat de AI las → een bestelvoorstel. Onleesbaar of leeg wordt null; een vreemde dag of tijd wordt "ontbreekt", nooit een gok. */
export function naarBestelVoorstel(ruw: unknown, mail: { vanNaam: string | null; vanEmail: string }): BestelVoorstel | null {
    const b = obj(ruw);
    if (!b) return null;
    let aantalOnzeker = false;
    const gelezen = lijst(b.regels).flatMap((x): z.input<typeof BestelRegelSchema>[] => {
        const r = obj(x), naam = tekst(r?.naam, 120);
        if (!r || !naam) return [];
        const toelichting = tekst(r.toelichting, 2000), gram = getal(r.gram), aantal = getal(r.aantal);
        if (gram) {
            /* "2 rollades van samen 3 kilo": het gewicht telt, het aantal gaat mee als uitleg. */
            const noot = [aantal && aantal > 1 ? `${aantal} stuks` : '', toelichting].filter(Boolean).join(', ');
            return [{ soort: 'gewicht', slug: null, omschrijving: naam, gram, toelichting: noot }];
        }
        if (!aantal) aantalOnzeker = true;
        return [{ soort: 'op-maat', naam, aantal: aantal ?? 1, toelichting, stukCenten: null }];
    });
    if (!gelezen.length) return null;
    const regels = gelezen.slice(0, MAX_REGELS);
    const vol = {
        naam: tekst(b.naam, 120) || mail.vanNaam?.trim().slice(0, 120) || mail.vanEmail,
        telefoon: tekst(b.telefoon, 40), email: mail.vanEmail, ophaaldag: b.ophaaldag, tijd: b.tijd, bron: 'mail',
        wens: tekst(b.opmerking, 2000), aantalOnzeker, regels,
        wensen: { vegetarisch: getal(b.vegetarisch) ?? 0, glutenvrij: getal(b.glutenvrij) ?? 0, allergenen: lijst(b.allergenen) },
        onzeker: [gelezen.length > MAX_REGELS ? `Er staan meer dan ${MAX_REGELS} regels in de mail; de rest staat hier niet.` : '', ...lijst(b.onzeker).map((o) => tekst(o, 200))].filter(Boolean).slice(0, 10),
    };
    const datumOk = BestelVoorstelSchema.shape.ophaaldag.safeParse(b.ophaaldag).success, tijdOk = BestelVoorstelSchema.shape.tijd.safeParse(b.tijd).success, mailOk = BestelVoorstelSchema.shape.email.safeParse(mail.vanEmail).success;
    const p = BestelVoorstelSchema.safeParse({ ...vol, ophaaldag: datumOk ? b.ophaaldag : null, tijd: tijdOk ? b.tijd : null, email: mailOk ? mail.vanEmail : '' });
    return p.success ? p.data : null;
}

/** Eén voorstel per mailgesprek: dezelfde id bij elke mail in dat gesprek, zodat een bestelling er nooit twee keer in komt. */
export function voorstelIdVan(orgId: string, threadId: string): string {
    const h = createHash('sha256').update(`mailbestelling|${orgId}|${threadId}`).digest('hex');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** De melding van het eigen formulier op de site: die staat al als aanvraag of bestelling in BBQ Architect. */
export const vanEigenFormulier = (onderwerp: string) => /^(re:\s*)?nieuwe aanvraag van /i.test(onderwerp.trim());

export type BewaarUitslag = 'nieuw' | 'bijgewerkt' | 'al_verwerkt' | 'weggezet' | 'ouder';

/** Klaarzetten, of het open voorstel van dit gesprek bijwerken. Wat al verwerkt of weggezet is blijft zoals het is. */
export async function bewaarMailBestelling(svc: SupabaseClient, o: { orgId: string; userId: string; threadId: string; voorstel: BestelVoorstel; mail: MailHerkomst }): Promise<BewaarUitslag> {
    const id = voorstelIdVan(o.orgId, o.threadId);
    const velden = { ...o.voorstel, mail: o.mail };
    const { data: al, error } = await svc.from('souschef_voorstellen').select('status, velden, resultaat').eq('id', id).eq('organization_id', o.orgId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!al) {
        const { error: f } = await svc.from('souschef_voorstellen').insert({ id, organization_id: o.orgId, user_id: o.userId, gesprek_id: null, soort: 'bestelling', velden });
        if (f) throw new Error(f.message);
        return 'nieuw';
    }
    if ((al.resultaat as { weggezet?: boolean } | null)?.weggezet) return 'weggezet';
    if (al.status === 'uitgevoerd' || al.status === 'bezig') return 'al_verwerkt';
    if (((al.velden as { mail?: MailHerkomst } | null)?.mail?.ontvangen ?? 0) > o.mail.ontvangen) return 'ouder';
    const { data: raak, error: f } = await svc.from('souschef_voorstellen').update({ velden }).eq('id', id).eq('organization_id', o.orgId).in('status', ['open', 'mislukt']).select('id');
    if (f) throw new Error(f.message);
    return raak?.length ? 'bijgewerkt' : 'al_verwerkt';
}
