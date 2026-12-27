import { VEILIG, invoer, type VraagKamer } from '@/lib/kantoor/kamers/claude';
import { voorDeChef, type Bundel } from './bewijs';
import { poortAntwoord, POORT_RAMING_EUR } from './poort';
import { keur, type ChefAntwoord } from './keuring';

export const CHEF_MODEL = 'claude-sonnet-5-6';
/** Ruwe raming per aanroep in euro, voor de rem vooraf. */
export const CHEF_RAMING_EUR = 0.06;

/** De vaste instructie. Zonder receptuur: wat van het bedrijf is, komt per vraag uit de database. */
export const INSTRUCTIE = `Je bent de chef van een BBQ-bedrijf: een complete vakman met BBQ als specialiteit. Je praat met de eigenaar, zelf kok. Kort, op vakniveau, in gewoon Nederlands.

${VEILIG}

Je krijgt één vraag met genummerd bewijs, berekeningen, open blokkades en wat onbekend is. Je hebt niets anders. Je voert niets uit; je geeft advies.

Zo antwoord je:
- oordeel: eerst een echt oordeel in één of twee zinnen. Nooit alleen "dat moet je proeven".
- waarom: het mechanisme, in hooguit vier zinnen.
- weten: wat het bewijs zegt. Per punt de nummers waar het op rust.
- niet_weten: wat ontbreekt en de uitkomst kan veranderen.
- mogelijkheden: nul tot drie echte keuzes.
- tegenargument: het sterkste argument tegen je eigen oordeel.
- proef: de kleinste proef met één verschil. Schrijf op wat je verwacht.
- nu: wat hij vandaag kan doen.

Harde regels. Software keurt je antwoord en stuurt het terug als je er een breekt:
- Gebruik alleen nummers die je kreeg. Noem zelf geen bron, auteur, jaartal of link.
- Gebruik alleen getallen die in de vraag, het bewijs of de berekeningen staan, met dezelfde eenheid. Reken niet zelf. Alleen in "proef" mag je een nieuw gewicht, aantal of percentage voorstellen. Een temperatuur of tijd komt ook daar uit het bewijs; anders schrijf je "zoals je nu doet" of "iets korter".
- Een getal in "weten" staat in het nummer dat je erbij zet.
- Noem nooit een bewaartijd of houdbaarheid, ook niet in een proef. Schrijf dan "na je gewone bewaarroute".
- Zeg nooit dat iets veilig is, verkocht mag worden, vrijgegeven is of vrij is van een allergeen. Ook niet met andere woorden: geen "gerust", "geen probleem", "genoeg graden", "geen melk erin" of "geschikt voor".
- Een grens voor temperatuur, tijd, pH of nitriet die met veiligheid te maken heeft, noem je alleen in "weten" en alleen uit bewijs met sterkte "overheid".
- Gaat bewijs over een ander dier of een andere bereiding, dan zeg je dat in dezelfde zin.
- Bewijs dat "Verwachting" heet, breng je als verwachting en niet als feit.
- Jij hebt niets geproefd en niets gemeten. Een eigen meting noem je alleen als die in het bewijs staat.
- Eén partij is een aanwijzing, geen regel. Meer proevers van dezelfde partij maken er geen meer partijen van.
- Weet je het niet, dan is "dat staat er niet in" een goed antwoord.`;

export const TEGENLEZER = `${INSTRUCTIE}

Je bent nu de tweede lezer. Beantwoord de vraag zelfstandig en zoek extra hard naar wat ertegen pleit. Het eerste antwoord krijg je niet.`;

const s = { type: 'string' } as const;
const obj = (properties: Record<string, unknown>) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
export const SCHEMA = obj({
    oordeel: s, waarom: s, weten: { type: 'array', items: obj({ tekst: s, nrs: { type: 'array', items: s } }) }, niet_weten: { type: 'array', items: s },
    mogelijkheden: { type: 'array', items: obj({ naam: s, tekst: s }) }, tegenargument: s, proef: obj({ verschil: s, uitvoering: s, meten: s, verwachting: s }), nu: s,
});

/** De vorm nakijken. Klopt die niet, dan is er geen antwoord. */
export function leesAntwoord(json: unknown): ChefAntwoord | null {
    const o = json as Record<string, unknown> | null;
    const t = (v: unknown): v is string => typeof v === 'string';
    if (!o || typeof o !== 'object' || ![o.oordeel, o.waarom, o.tegenargument, o.nu].every(t)) return null;
    const lijst = (v: unknown): unknown[] | null => (Array.isArray(v) ? v : null);
    const weten = lijst(o.weten), niet = lijst(o.niet_weten), mog = lijst(o.mogelijkheden), p = o.proef as Record<string, unknown> | null;
    if (!weten || !niet || !mog || !p || !['verschil', 'uitvoering', 'meten', 'verwachting'].every((k) => t(p[k]))) return null;
    const w = weten as { tekst: unknown; nrs: unknown }[], m = mog as { naam: unknown; tekst: unknown }[];
    if (!w.every((x) => x && t(x.tekst) && Array.isArray(x.nrs)) || !niet.every(t) || !m.every((x) => x && t(x.naam) && t(x.tekst))) return null;
    return {
        oordeel: o.oordeel as string, waarom: o.waarom as string, weten: w.map((x) => ({ tekst: x.tekst as string, nrs: (x.nrs as unknown[]).map((n) => String(n).replace(/[[\]\s]/g, '')) })), niet_weten: niet as string[],
        mogelijkheden: m.map((x) => ({ naam: x.naam as string, tekst: x.tekst as string })), tegenargument: o.tegenargument as string, nu: o.nu as string,
        proef: { verschil: p.verschil as string, uitvoering: p.uitvoering as string, meten: p.meten as string, verwachting: p.verwachting as string },
    };
}

export interface Uitkomst { status: 'goed' | 'afgekeurd'; antwoord: ChefAntwoord | null; keuring: string[][]; kostenCents: number }

/** Vragen, keuren door software, nakijken door de tweede controle, hooguit één keer terug met de reden. Daarna is het klaar, goed of niet. */
export async function beantwoord(bundel: Bundel, vraag: VraagKamer, o: { model?: string; tegenlezen?: boolean; mag?: (eur: number) => Promise<boolean> } = {}): Promise<Uitkomst> {
    const basis = invoer(voorDeChef(bundel)), keuring: string[][] = [];
    let kostenCents = 0, terug = '';
    for (let ronde = 0; ronde < 2; ronde++) {
        if (ronde > 0 && o.mag && !(await o.mag(CHEF_RAMING_EUR))) break;
        const r = await vraag({ systeem: o.tegenlezen ? TEGENLEZER : INSTRUCTIE, vraag: basis + terug, model: o.model ?? CHEF_MODEL, effort: 'medium', maxTokens: 6000, schema: SCHEMA });
        kostenCents += r.kostenCents;
        const antwoord = leesAntwoord(r.json);
        const fout = antwoord ? keur(antwoord, bundel) : ['Het antwoord had niet de afgesproken vorm.'];
        // Alleen wat de software goedkeurt gaat naar de tweede controle. Zonder die controle komt er geen antwoord.
        if (antwoord && fout.length === 0) {
            if (o.mag && !(await o.mag(POORT_RAMING_EUR))) { keuring.push(['Er was geen budget meer om het antwoord na te kijken.']); break; }
            const p = await poortAntwoord(antwoord, bundel, vraag, o.model ?? CHEF_MODEL);
            kostenCents += p.kostenCents; fout.push(...p.bezwaren);
        }
        keuring.push(fout);
        if (antwoord && fout.length === 0) return { status: 'goed', antwoord, keuring, kostenCents };
        terug = `\n\nJe vorige antwoord is afgekeurd. Redenen:\n- ${fout.slice(0, 12).join('\n- ')}\nGeef een nieuw antwoord dat dit niet doet. Laat liever iets weg dan dat je het verzint.`;
    }
    return { status: 'afgekeurd', antwoord: null, keuring, kostenCents };
}
