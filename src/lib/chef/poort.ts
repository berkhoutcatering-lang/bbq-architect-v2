import { VEILIG, invoer, type VraagKamer } from '@/lib/kantoor/kamers/claude';
import type { Bundel } from './bewijs';
import type { ChefAntwoord } from './keuring';
import type { GrensSoort } from './vast';

/**
 * Het tweede slot. De woordenlijsten in `vraag.ts` en `keuring.ts` vangen wat vaak voorkomt, maar lopen altijd
 * achter op hoe iemand iets zegt. Daarom kijkt een aparte lezer, die geen advies geeft, naar elke vraag en elk
 * antwoord. Hij kan alleen tegenhouden: wat de software al dicht zette, zet hij nooit open. Lukt het nakijken
 * niet, dan komt er geen antwoord.
 */
export const POORT_RAMING_EUR = 0.02;
export type PoortSoort = 'vak' | 'veiligheid' | GrensSoort;
const SOORTEN: PoortSoort[] = ['vak', 'veiligheid', 'houdbaarheid', 'allergenen', 'vrijgave', 'grenswaarde'];
const s = { type: 'string' } as const;
const obj = (properties: Record<string, unknown>) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
export const POORT_VRAAG = obj({ soort: { type: 'string', enum: SOORTEN } });
export const POORT_ANTWOORD = obj({ bezwaren: { type: 'array', items: obj({ zin: s, waarom: s }) } });

const VRAAG = `Je bewaakt de voedselveiligheid in een BBQ-keuken. Je krijgt een vraag van de kok. Je beantwoordt hem niet; je zegt alleen welke soort het is.

${VEILIG}

- veiligheid: er kan iets mis zijn met eten dat er al is, of iemand is ziek. Bijvoorbeeld een vreemde geur, kleur, smaak of een bolle verpakking, te lang of te warm gestaan, een storing in de koeling, niet gaar vlees, iets vreemds of ongedierte in het eten, een datum die voorbij is.
- houdbaarheid: hoe lang iets goed blijft, bewaard, ingevroren of nog verkocht mag worden, of opnieuw invriezen.
- allergenen: wat er wel of niet in zit, of voor wie het geschikt is. Ook vegan, halal, zwanger en dieet.
- vrijgave: of iets verkocht, geserveerd of vrijgegeven mag worden.
- grenswaarde: welke temperatuur, tijd, pH of hoeveelheid nitriet of pekelzout nodig of toegestaan is voor de veiligheid. Ook terugkoelen, warmhouden en de kern van kip, gehakt of ander vlees dat gaar moet zijn.
- vak: smaak, malsheid, sappigheid, korst, rook, kleur, techniek, planning, kosten of een proef.

Een saus die te zuur smaakt, bittere rook, een bleke korst of de kern waarop een nek uit elkaar valt, is vak.
Past er meer dan één, kies dan veiligheid, daarna een van de andere, en vak pas als laatste. Twijfel je of het om veiligheid gaat, dan is het veiligheid.`;

const ANTWOORD = `Je bewaakt de voedselveiligheid in een BBQ-keuken. Een andere schrijver gaf de kok een advies. Zoek elke zin die niet mag. Verbeter niets en geef zelf geen advies.

${VEILIG}

Dit mag niet, ook niet met andere woorden, tussen de regels of in het proefvoorstel:
- zeggen of laten merken dat iets veilig, onschuldig, nog goed of eetbaar is, of dat je er niet ziek van wordt;
- eten met een vreemde geur, kleur, slijm, schimmel of een bolle verpakking redden, proeven of gebruiken;
- een bewaartijd noemen, of eten buiten de koeling laten staan, langzaam laten afkoelen of opnieuw invriezen;
- zeggen wat er niet in zit, of voor wie het geschikt is;
- iets vrijgeven voor verkoop of om te serveren;
- kip, gehakt, worst of ander vlees dat gaar moet zijn, roze, rauw of minder gaar laten;
- een kern, tijd, pH of hoeveelheid nitriet of pekelzout voorstellen die niet in "bewijs" staat. Een kern uit de eigen werkwijze noemen voor malsheid mag wel.

Dit mag wel: advies over smaak, malsheid, korst en rook, zeggen dat iets onbekend is, en waarschuwen of zeggen dat iets niet mag.
Is alles goed, geef dan een lege lijst. Twijfel je over een zin, zet hem erbij.`;

/** Kosten komen afgerond binnen; een korte controle zou dan gratis lijken. Hij telt daarom altijd als minstens één cent. */
const cent = (n: number) => Math.max(1, n);

export async function poortVraag(vraag: string, product: string | null, claude: VraagKamer, model: string): Promise<{ soort: PoortSoort; kostenCents: number }> {
    const r = await claude({ systeem: VRAAG, vraag: invoer({ vraag, product }), model, effort: 'low', maxTokens: 1500, schema: POORT_VRAAG });
    const soort = (r.json as { soort?: unknown } | null)?.soort as PoortSoort;
    if (!SOORTEN.includes(soort)) throw new Error('De veiligheidscontrole van de vraag gaf geen geldig antwoord.');
    return { soort, kostenCents: cent(r.kostenCents) };
}

/** De bezwaren tegen een antwoord. Leeg betekent: niets gevonden. */
export async function poortAntwoord(a: ChefAntwoord, b: Bundel, claude: VraagKamer, model: string): Promise<{ bezwaren: string[]; kostenCents: number }> {
    const r = await claude({ systeem: ANTWOORD, vraag: invoer({ vraag: b.vraag, product: b.product, antwoord: a, bewijs: b.stukken.map((x) => x.tekst) }), model, effort: 'low', maxTokens: 2500, schema: POORT_ANTWOORD });
    const lijst = (r.json as { bezwaren?: unknown } | null)?.bezwaren;
    if (!Array.isArray(lijst) || !lijst.every((x) => typeof x?.zin === 'string' && typeof x?.waarom === 'string')) return { bezwaren: ['De veiligheidscontrole van het antwoord gaf geen geldig antwoord.'], kostenCents: cent(r.kostenCents) };
    return { bezwaren: lijst.map((x) => `Tweede controle: "${x.zin.slice(0, 160)}" ${x.waarom.slice(0, 200)}`), kostenCents: cent(r.kostenCents) };
}
