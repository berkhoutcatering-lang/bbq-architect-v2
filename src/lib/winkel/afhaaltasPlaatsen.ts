/**
 * Voorraad aan, V2 — de afhaaltas als winkelorder opslaan. Het rekenwerk staat
 * in afhaaltas.ts; hier de database, langs dezelfde weg als Bestelling
 * invoeren (src/app/verkoop/webshop/invoeren.ts):
 *
 *   1. de order via de databasefunctie van de website (store.plaatsOrder),
 *      die weigert wat er niet vrij is (WK002/WK009);
 *   2. bron 'website' en de lead erbij;
 *   3. op 'betaald' voor het online deel (€ 0): betalen bij afhalen, de kassa
 *      vraagt het hele bedrag. Vanaf hier reserveert hij, tot het klaarzetten;
 *   4. in de agenda (plaatsBestelling), zodat hij in de vakjes en op de
 *      afhaallijst van de kassa staat.
 *
 * Er gaat geen extra mail uit: de lead en zijn mails blijven zoals ze zijn.
 * Idempotent op de lead (sleutel `lead-<id>`). Gooit nooit.
 */
import 'server-only';
import { randomBytes } from 'node:crypto';
import type { createServiceSupabase } from '@/lib/supabase-server';
import { afhaaltasOpmerking, planAfhaaltas, type Afhaaltas } from './afhaaltas';
import { momentVoor } from './momentVoor';
import { plaatsBestelling } from './plaatsing';
import { dagInWoorden } from './rekenen';
import type { Tenant, WinkelStore } from './store';

type Sb = ReturnType<typeof createServiceSupabase>;

export interface AfhaaltasLead {
    id: number;
    naam: string;
    email: string;
    telefoon: string | null;
}

export type AfhaaltasPlaatsing = { ok: true; nummer: string; nieuw: boolean; nakijken: string[] } | { ok: false; reden: string };

const REDEN: Record<string, string> = {
    WK001: 'De afhaaldag is vol.',
    WK002: 'Een artikel is net uitverkocht.',
    WK003: 'De afhaaldag is niet (meer) beschikbaar.',
    WK004: 'Een artikel staat uit (Webshop → Artikelen).',
    WK005: 'De webshop heeft nog geen instellingen.',
    WK008: 'De groep van een artikel zit vol.',
    WK009: 'Een onderdeel is net op.',
};

/** Zonder "prijs volgt" weigert het scherm een prijs: dan moet de bestelling opnieuw. */
const NIET_IN_TE_VULLEN = (naam: string) => `Bij ${naam} is de prijs niet in te vullen. Annuleer deze bestelling en voer hem opnieuw in.`;

export async function plaatsAfhaaltas(sb: Sb, store: WinkelStore, tenant: Tenant, lead: AfhaaltasLead, a: Afhaaltas): Promise<AfhaaltasPlaatsing> {
    try {
        const sleutel = `lead-${lead.id}`;
        const bestaand = await store.vindOrderOpSleutel(tenant.orgId, sleutel);
        if (bestaand && bestaand.status === 'betaald') return { ok: true, nummer: bestaand.nummer, nieuw: false, nakijken: [] };

        const bronnen = await store.laadBronnen(tenant.orgId);
        if (!bronnen) return { ok: false, reden: REDEN.WK005! };
        const uit = planAfhaaltas(a, bronnen);
        if (uit.ok === false) return { ok: false, reden: uit.reden };
        const plan = uit.plan;

        /* Per groep en dag één moment; een vaste dag die er niet is, valt terug op op-maat. */
        const momenten = new Map<string, string>();
        const zoek = async (groep: string, vasteDag: boolean, datum: string): Promise<string> => {
            const k = `${groep}|${vasteDag}|${datum}`;
            const al = momenten.get(k);
            if (al) return al;
            const id = (await momentVoor(sb, tenant.orgId, groep, datum, null, vasteDag))
                ?? (await momentVoor(sb, tenant.orgId, 'op-maat', datum, null, false));
            if (!id) throw new Error(`Geen afhaalmoment voor ${datum}`);
            momenten.set(k, id);
            return id;
        };
        const regels = [];
        for (const r of plan.regels) {
            regels.push({ ...r, moment_id: await zoek(r.groep, r.vasteDag, r.datum), afhaalmoment: `Afhalen op ${dagInWoorden(r.datum)}` });
        }
        const orderMoment = regels.find((r) => r.datum === plan.eersteDag)!.moment_id;

        let order = bestaand;
        if (!order) {
            const geplaatst = await store.plaatsOrder({
                orgId: tenant.orgId,
                sleutel,
                token: randomBytes(32).toString('hex'),
                leverwijze: 'afhalen',
                momentId: orderMoment,
                contact: { naam: lead.naam, email: lead.email, telefoon: lead.telefoon ?? '' },
                adres: null,
                opmerking: afhaaltasOpmerking(a, plan),
                subtotaalCenten: plan.subtotaalCenten,
                leverkostenCenten: 0,
                totaalCenten: plan.subtotaalCenten,
                btwCenten: plan.btwCenten,
                terugUrl: '',
                regels,
                betaalwijze: 'bij_afhalen',
                nuTeBetalenCenten: 0,
                restCenten: plan.subtotaalCenten,
            });
            if (geplaatst.ok === false) return { ok: false, reden: REDEN[geplaatst.code] ?? `Opslaan mislukt (${geplaatst.detail ?? geplaatst.code}).` };
            order = geplaatst.waarde;
            const { error } = await sb.from('winkel_orders').update({ bron: 'website', lead_id: lead.id }).eq('id', order.id);
            if (error) console.warn('[afhaaltas] bron/lead bij order', order.nummer, 'niet gezet:', error.message);
        }

        /* "Prijs volgt" en de toelichting kent de databasefunctie niet; zonder deze stap is de prijs niet in te vullen. */
        const nakijken = [...plan.nakijken];
        if (plan.regels.some((r) => r.prijs_volgt)) {
            const opgeslagen = await store.laadRegels(order.id);
            for (const [i, p] of plan.regels.entries()) {
                if (!p.prijs_volgt) continue;
                if (!opgeslagen[i]) { nakijken.push(NIET_IN_TE_VULLEN(p.naam)); continue; }
                const { error } = await sb.from('winkel_order_regels').update({ prijs_volgt: true, toelichting: p.toelichting }).eq('id', opgeslagen[i]!.id);
                if (error) {
                    console.warn('[afhaaltas] prijs volgt bij order', order.nummer, 'niet gezet:', error.message);
                    nakijken.push(NIET_IN_TE_VULLEN(p.naam));
                }
            }
        }

        const b = await store.bevestigBetaling(order.id, { trnref: null, centen: 0, methode: 'bij_afhalen' });
        if (b !== 'betaald' && b !== 'al_betaald') return { ok: false, reden: b === 'vol' ? REDEN.WK001! : `Order ${order.nummer} staat erin, maar bevestigen mislukte.` };

        const bijgewerkt = (await store.vindOrderOpToken(tenant.orgId, order.token)) ?? { ...order, status: 'betaald' as const };
        const pl = await plaatsBestelling(store, tenant, bijgewerkt);
        if (pl.fout) console.warn('[afhaaltas] agenda-plaatsing', order.nummer, ':', pl.fout);
        return { ok: true, nummer: order.nummer, nieuw: !bestaand, nakijken };
    } catch (e) {
        console.error('[afhaaltas] plaatsen mislukt:', e instanceof Error ? e.message : e);
        return { ok: false, reden: e instanceof Error ? e.message : 'onbekende fout' };
    }
}
