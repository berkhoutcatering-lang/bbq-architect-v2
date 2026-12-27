/**
 * Fotokijker, Fotobewerker en Beeldkeurder achter elkaar, op verzoek van Mathijs.
 * Hooguit twee pogingen per foto, voor altijd: elke poging wordt eerst
 * opgeschreven en dan pas betaald. Keurt de Beeldkeurder alles af, dan blijft de
 * voorzichtige versie staan, met de reden en een advies erbij.
 */
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BUCKET } from '../content/conceptenServer';
import type { VraagKamer } from '../kamers/claude';
import { bewerkFoto } from './bewerken';
import { MAX_POGINGEN, type FotoInhoud } from './gedeeld';
import { keur, KEURDER_SCHATTING_EUR, type Keuring } from './keurder';
import { kijkNaarFoto, KIJKER_MODEL, KIJKER_SCHATTING_EUR, type Kijkopties } from './kijker';
import { bewaarVersie, FotoFout, geschikteMaten, maakVersie } from './opslag';

export interface Betaald {
    kijker: VraagKamer;
    keurder: VraagKamer;
    /** Bewaakt het AI-plafond; false = niet betalen. */
    mag: (schattingEur: number) => Promise<boolean>;
}
interface Rij { inhoud: FotoInhoud; opmerkingen: string[]; updated_at: string }

export async function verbeterFoto(sb: SupabaseClient, orgId: string, id: string, ai: Betaald): Promise<{ goedgekeurd: boolean }> {
    const { data, error } = await sb.from('kantoor_concepten').select('inhoud, opmerkingen, updated_at').eq('organization_id', orgId).eq('soort', 'foto').eq('id', id).maybeSingle();
    if (error) throw new Error(`foto lezen: ${error.message}`);
    if (!data) throw new FotoFout('Deze foto bestaat niet meer.', 404);
    const rij = data as Rij;
    let { inhoud, updated_at: stempel } = rij;
    const op = () => new FotoFout('Deze foto is al twee keer bekeken. Maak liever een nieuwe foto.', 409);
    if ((inhoud.ai?.pogingen ?? 0) >= MAX_POGINGEN) throw op();

    /** Alleen als niemand er intussen aan zat; zo betaalt een dubbele klik niet dubbel. */
    const schrijf = async (nieuw: FotoInhoud, rest: Record<string, unknown> = {}) => {
        const nu = new Date(Math.max(Date.now(), Date.parse(stempel) + 1)).toISOString();
        const { data: raak, error: e } = await sb.from('kantoor_concepten').update({ inhoud: nieuw, updated_at: nu, ...rest })
            .eq('organization_id', orgId).eq('id', id).eq('updated_at', stempel).select('updated_at');
        if (e) throw new Error(`foto bewaren: ${e.message}`);
        if (!raak?.length) throw new FotoFout('Deze foto is intussen veranderd. Open hem opnieuw.', 409);
        inhoud = nieuw; stempel = (raak[0] as { updated_at: string }).updated_at;
    };
    const betaal = async (eur: number) => { if (!(await ai.mag(eur))) throw new FotoFout('Het AI-budget voor deze maand is op. Je foto is niet veranderd.', 402); };

    const { data: blob, error: leesfout } = await sb.storage.from(BUCKET).download(inhoud.paden.origineel);
    if (leesfout || !blob) throw new FotoFout('Het origineel is niet te laden. Probeer het zo nog eens.', 404);
    const bron = Buffer.from(await blob.arrayBuffer());

    let terug: Kijkopties['terug'], keuring: Keuring | null = null;
    const noteer = (extra: Partial<NonNullable<FotoInhoud['ai']>>): FotoInhoud => ({ ...inhoud, ai: { pogingen: 0, kostenCents: 0, goedgekeurd: false, oordeel: null, reden: null, advies: null, ...inhoud.ai, ...extra } });
    while ((inhoud.ai?.pogingen ?? 0) < MAX_POGINGEN) {
        await betaal(KIJKER_SCHATTING_EUR);
        await schrijf(noteer({ pogingen: (inhoud.ai?.pogingen ?? 0) + 1 }));
        const poging = inhoud.ai!.pogingen;
        try {
            const g = await kijkNaarFoto(ai.kijker, bron, inhoud.soort, { terug });
            inhoud = noteer({ kostenCents: inhoud.ai!.kostenCents + g.kostenCents, oordeel: g.oordeel });
            if (!g.standen.product) {
                keuring = { goed: false, reden: 'het product is niet duidelijk te zien', advies: 'Zet één product vrij in beeld, helemaal zichtbaar.', kostenCents: 0 };
                break;
            }
            const r = await bewerkFoto(bron, { standen: g.standen, soort: inhoud.soort, producten: g.producten });
            const v = await maakVersie(bron, r, `-${poging}`);
            if (r.gemeten) await betaal(KEURDER_SCHATTING_EUR);
            keuring = r.gemeten ? await keur(ai.keurder, r, v.voorKlein, v.naKlein) : { goed: false, reden: 'het product is niet goed los te zien van de achtergrond', advies: 'Zorg voor meer verschil tussen het product en de achtergrond.', kostenCents: 0 };
            inhoud = noteer({ kostenCents: inhoud.ai!.kostenCents + keuring.kostenCents });
            if (keuring.goed) {
                const paden = await bewaarVersie(sb, inhoud.paden, v);
                const bytes = inhoud.bytes + v.bestanden.reduce((n, [, d]) => n + d.length, 0);
                const meldingen = [...g.meldingen, ...r.meldingen, ...(g.producten > 1 ? ['Er staan meer producten op de foto.'] : [])];
                await schrijf({ ...noteer({ goedgekeurd: true, reden: null, advies: keuring.advies }), keuze: null, paden, bytes, maat: v.maat, standen: g.standen, product_kader: v.product, geschikt: geschikteMaten(v) },
                    { status: 'concept', bestand_pad: paden.na, opmerkingen: [...rij.opmerkingen, ...meldingen], ai_model: KIJKER_MODEL });
                return { goedgekeurd: true };
            }
            terug = { voorstel: g.voorstel, reden: keuring.reden ?? 'niet goed genoeg' };
        } catch (e) {
            if (e instanceof FotoFout) throw e;
            console.error('[fotostraat] slim bewerken mislukt', e instanceof Error ? e.message : e);
            throw new FotoFout('De Fotokijker gaf geen bruikbaar antwoord. Je foto is niet veranderd.', 502);
        }
    }
    await schrijf(noteer({ goedgekeurd: false, reden: keuring?.reden ?? null, advies: keuring?.advies ?? null }), { ai_model: KIJKER_MODEL });
    return { goedgekeurd: false };
}
