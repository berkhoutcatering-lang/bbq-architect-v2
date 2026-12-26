/**
 * Receptie — één ronde langs de nieuwe mail (server).
 *
 * Per mail van de laatste dagen: de Poortwachter herkent hem. Is het twijfel
 * (factuur, aanvraag of offerte van een onbekende) en is er nog geen
 * twijfelketting voor die mail, dan gaat hij naar de Twijfelrechter. Elk
 * voorstel wordt een ketting 'twijfel' die op je lijstje komt.
 *
 * Drankfacturen start de receptie hier niet zelf: de drankketen wacht tot de
 * factuur gelezen is en start dan via dezelfde Poortwachter (startKetting).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { isInhaalmail } from '@/lib/mail/terugkijken';
import { herken, KETTINGNAAM, type Mailgebeurtenis } from './poortwachter';
import { laadAfzenders, startKetting } from './poortwachterServer';
import { laadModi } from './schaduw';
import { MAX_MAILS, type Twijfelmail } from './twijfelrechter';
import type { Uitspraak } from './twijfelrechterServer';

export interface ReceptieUitslag {
    bekeken: number;
    herkend: Record<string, number>;
    twijfel: number;
    voorgesteld: number;
    mislukt: number;
    fouten: string[];
    kosten_cents: number;
}

type Rechter = (orgId: string, mails: Twijfelmail[]) => Promise<Uitspraak>;

interface Rij extends Mailgebeurtenis { stukje: string | null; ontvangen_at: string; created_at: string }

export async function draaiReceptie(sb: SupabaseClient, rechter: Rechter, opties: { dagen?: number; nu?: Date } = {}): Promise<ReceptieUitslag> {
    const nu = opties.nu ?? new Date();
    const vanaf = new Date(nu.getTime() - (opties.dagen ?? 3) * 86_400_000).toISOString();
    const uit: ReceptieUitslag = { bekeken: 0, herkend: {}, twijfel: 0, voorgesteld: 0, mislukt: 0, fouten: [], kosten_cents: 0 };

    const { data, error } = await sb
        .from('mail_berichten')
        .select('id, organization_id, van_naam, van_email, onderwerp, stukje, map, heeft_bijlage, van_mij, ontvangen_at, created_at')
        .gte('created_at', vanaf)
        .order('created_at', { ascending: true })
        .limit(500);
    if (error) throw new Error(`mail lezen: ${error.message}`);
    /* Een oude factuur die vannacht alsnog uit Gmail kwam (mail/oudeFacturen.ts) is geen nieuwe post. */
    const mails = ((data ?? []) as Rij[]).filter((m) => m.organization_id && !isInhaalmail(m));
    uit.bekeken = mails.length;
    if (mails.length === 0) return uit;

    const modi = await laadModi(sb);
    for (const orgId of new Set(mails.map((m) => m.organization_id as string))) {
        const afzenders = await laadAfzenders(sb, orgId);
        const twijfel: Rij[] = [];
        for (const m of mails.filter((x) => x.organization_id === orgId)) {
            const h = herken(m, afzenders);
            if (h.uitkomst === 'ketting') uit.herkend[h.ketting] = (uit.herkend[h.ketting] ?? 0) + 1;
            if (h.uitkomst === 'twijfel') twijfel.push(m);
        }
        uit.twijfel += twijfel.length;
        if (twijfel.length === 0) continue;

        /* Al eens voorgelegd (welke ketting dan ook voor deze mail)? Dan niet nog eens. */
        const { data: al, error: e2 } = await sb
            .from('kantoor_ketens')
            .select('bron_id')
            .eq('bron_type', 'mail_berichten')
            .in('bron_id', twijfel.map((m) => m.id));
        if (e2) throw new Error(`ketens lezen: ${e2.message}`);
        const gedaan = new Set((al ?? []).map((r) => r.bron_id as string));
        /* Eén mail per afzender per ronde: tien facturen van dezelfde groothandel is één vraag. */
        const perAfzender = new Map<string, Rij>();
        for (const m of twijfel) {
            const sleutel = (m.van_email ?? m.van_naam ?? m.id).toLowerCase();
            if (!gedaan.has(m.id) && !perAfzender.has(sleutel)) perAfzender.set(sleutel, m);
        }
        const open = [...perAfzender.values()].slice(0, MAX_MAILS);
        if (open.length === 0) continue;

        const uitspraak = await rechter(orgId, open);
        uit.kosten_cents += uitspraak.costCents;
        if (uitspraak.fout) { uit.mislukt++; uit.fouten.push(uitspraak.fout); }

        for (const v of uitspraak.voorstellen) {
            const m = open.find((x) => x.id === v.mail_id)!;
            const van = m.van_naam || m.van_email || 'onbekend';
            try {
                const start = await startKetting(sb, {
                    organization_id: orgId,
                    soort: 'twijfel',
                    bron_type: 'mail_berichten',
                    bron_id: m.id,
                    titel: `${van} · ${m.onderwerp ?? 'mail'}`,
                    status: 'wacht_op_jou',
                    akkoord_niveau: 1,
                    plan: {
                        voorstel: v.ketting,
                        voorstel_naam: KETTINGNAAM[v.ketting] ?? 'Geen ketting',
                        zekerheid: v.zekerheid,
                        reden: v.reden,
                        van_naam: m.van_naam,
                        van_email: m.van_email,
                        onderwerp: m.onderwerp,
                        map: m.map,
                        /* Kosten van de hele aanroep, gedeeld door alle mails van die ronde. */
                        aanroep: { kosten_cents: uitspraak.costCents, tokens: uitspraak.tokens ?? null, mails: open.length },
                    },
                }, modi);
                if (start.gestart) uit.voorgesteld++;
            } catch (e) {
                uit.mislukt++;
                uit.fouten.push(`${van}: ${e instanceof Error ? e.message : String(e)}`);
            }
        }
    }
    return uit;
}
