/**
 * De echte opslag van de Toonbank-API: Supabase met de service-role client.
 *
 * Service_role gaat langs RLS. Daarom filtert elke query hier zelf op
 * organization_id (die van de apparaatsleutel), en lopen schrijfacties die
 * atomair moeten zijn via de databasefuncties uit
 * 20261028130000_toonbank_apparaten (koppelen, inlogteller, apparaat gezien).
 * Gooit bij een databasefout: de route maakt er 500 serverfout van; een getal
 * of uitkomst wordt nooit geraden.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { createServiceSupabase } from '@/lib/supabase-server';
import { bonKopUitInstellingen, type InstellingenRuw } from './bonKop';
import {
    OngeldigeMelding,
    type Apparaat, type CatalogusRuw, type PartijRuw, type DagstaatStand, type InlogTeller, type JournaalOpslagRuw, type KoppelKandidaat, type Koppeling, type Medewerker,
    type OphaalVraagRuw, type Pinbetaling, type Sessie, type StatusBron, type ToonbankStore, type VerwerktRij, type WegzetTaakRij, type WegzetVraagRuw,
    type CadeaubonReserveerFout, type CadeaubonReserveerRuw, type CadeaubonStand, type CadeaubonStatusRuw, type CadeaubonVrijgeefRuw,
    type PakjeBinnenRuw,
    type CodeArtikelRuw,
    type BestellingMakenRuw, type BestellingWijzigRuw, type PakketMakenRuw,
} from './store';
import { supabaseEanOpslag } from '@/lib/winkel/eanKoppelen';

/** De functie of kolom bestaat nog niet (de migratie is nog niet gedraaid). */
const NOG_NIET_GEMIGREERD = new Set(['42703', '42P01', '42883', 'PGRST202', 'PGRST204', 'PGRST205']);

const CADEAUBON_STATUSSEN: readonly CadeaubonStatusRuw[] = ['actief', 'leeg', 'verlopen', 'geblokkeerd'];
const RESERVEER_FOUTEN: readonly CadeaubonReserveerFout[] = ['cadeaubon_onbekend', 'cadeaubon_geblokkeerd', 'cadeaubon_verlopen', 'cadeaubon_saldo_te_laag', 'reservering_anders'];

/** jsonb van toonbank_cadeaubon_opzoeken → CadeaubonStand; getallen kunnen als tekst komen. */
export function naarCadeaubonStand(r: Record<string, unknown>): CadeaubonStand {
    const n = (v: unknown) => Math.max(0, Math.trunc(Number(v ?? 0)) || 0);
    const status = CADEAUBON_STATUSSEN.includes(r.status as CadeaubonStatusRuw) ? (r.status as CadeaubonStatusRuw) : 'geblokkeerd';
    return {
        code: String(r.code),
        status,
        saldo_cents: n(r.saldo_cents),
        gereserveerd_cents: n(r.gereserveerd_cents),
        beschikbaar_cents: status === 'actief' ? n(r.beschikbaar_cents) : 0,
        waarde_cents: n(r.waarde_cents),
        geldig_tot: typeof r.geldig_tot === 'string' && r.geldig_tot ? r.geldig_tot.slice(0, 10) : null,
    };
}

/** jsonb van toonbank_cadeaubon_reserveren → CadeaubonReserveerRuw; tijden als ISO. */
/** Het jsonb-antwoord van winkel_stuk_binnen_prijscode; nr (de PLU) heet in het contract plu. */
export function naarPakjeBinnenRuw(r: Record<string, unknown>): PakjeBinnenRuw {
    if (r.uitkomst === 'binnen') {
        return {
            uitkomst: 'binnen', stuk_id: String(r.stuk_id), product_id: String(r.product_id), naam: String(r.naam ?? ''),
            plu: String(r.nr), prijs_cents: Number(r.prijs_cents), tht: String(r.tht).slice(0, 10),
        };
    }
    if (r.uitkomst === 'onbekend') return { uitkomst: 'onbekend', plu: String(r.nr), prijs_cents: Number(r.prijs_cents) };
    if (r.uitkomst === 'controlecijfer') return { uitkomst: 'controlecijfer' };
    return { uitkomst: 'geen_prijscode' };
}

export function naarReserveerRuw(r: Record<string, unknown>): CadeaubonReserveerRuw {
    if (r.ok === true) {
        return {
            ok: true,
            reservering_id: String(r.reservering_id),
            code: String(r.code),
            bedrag_cents: Number(r.bedrag_cents),
            beschikbaar_na_cents: Math.max(0, Number(r.beschikbaar_na_cents ?? 0)),
            verloopt_at: new Date(String(r.verloopt_at)).toISOString(),
        };
    }
    const fout = RESERVEER_FOUTEN.includes(r.fout as CadeaubonReserveerFout) ? (r.fout as CadeaubonReserveerFout) : 'cadeaubon_onbekend';
    return { ok: false, fout, beschikbaar_cents: Math.max(0, Number(r.beschikbaar_cents ?? 0)), geldig_tot: typeof r.geldig_tot === 'string' ? r.geldig_tot : null };
}

const APPARAAT_KOLOMMEN = 'id, organization_id, naam, code, locatie, ingetrokken_at, hoogste_volgnummer_gemeld, bevestigd_tot_volgnummer';
const PINBETALING_KOLOMMEN = 'organization_id, apparaat_id, poging_id, bon_id, bonnummer, bedrag_cents, mypos_terminal_id, mypos_payment_id, stand, mypos_status, mypos_referentie, melding';
const SESSIE_KOLOMMEN = 'id, organization_id, apparaat_id, medewerker_id, rol, doel, geldig_tot, beeindigd_at';

function naarPinbetaling(r: Record<string, unknown>): Pinbetaling {
    const s = (v: unknown) => (v == null ? null : String(v));
    const stand = String(r.stand);
    return {
        organization_id: String(r.organization_id),
        apparaat_id: String(r.apparaat_id),
        poging_id: String(r.poging_id),
        bon_id: String(r.bon_id),
        bonnummer: String(r.bonnummer),
        bedrag_cents: Number(r.bedrag_cents),
        mypos_terminal_id: String(r.mypos_terminal_id),
        mypos_payment_id: s(r.mypos_payment_id),
        stand: stand === 'gelukt' || stand === 'mislukt' || stand === 'geannuleerd' ? stand : 'wacht',
        mypos_status: s(r.mypos_status),
        mypos_referentie: s(r.mypos_referentie),
        melding: s(r.melding),
    };
}

export class OpslagFout extends Error {
    constructor(waar: string, public readonly oorzaak: { code?: string | null; message?: string } | null) {
        super(`${waar}: ${oorzaak?.message ?? 'onbekende fout'}`);
        this.name = 'OpslagFout';
    }
}

function naarApparaat(r: Record<string, unknown>): Apparaat {
    return {
        id: String(r.id),
        organization_id: String(r.organization_id),
        naam: String(r.naam),
        code: String(r.code),
        locatie: r.locatie === 'event' ? 'event' : 'winkel',
        ingetrokken_at: (r.ingetrokken_at as string | null) ?? null,
        hoogste_volgnummer_gemeld: Number(r.hoogste_volgnummer_gemeld ?? 0),
        bevestigd_tot_volgnummer: Number(r.bevestigd_tot_volgnummer ?? 0),
    };
}

export function maakToonbankSupabaseStore(client?: SupabaseClient): ToonbankStore {
    const sb = client ?? createServiceSupabase();

    return {
        async koppelKandidaten() {
            const { data, error } = await sb.rpc('toonbank_koppel_kandidaten');
            if (error) throw new OpslagFout('toonbank_koppel_kandidaten', error);
            return ((data ?? []) as Record<string, unknown>[]).map((r): KoppelKandidaat => ({
                apparaat_id: String(r.apparaat_id),
                organization_id: String(r.organization_id),
                koppelcode_hash: String(r.koppelcode_hash),
            }));
        },

        async koppelMislukt(bron) {
            const { data, error } = await sb.rpc('toonbank_koppel_mislukt', { p_bron: bron });
            if (error) throw new OpslagFout('toonbank_koppel_mislukt', error);
            return Number(data ?? 0);
        },

        async koppelGeblokkeerd(bron) {
            const { data, error } = await sb.rpc('toonbank_koppel_geblokkeerd', { p_bron: bron });
            if (error) throw new OpslagFout('toonbank_koppel_geblokkeerd', error);
            return data === true;
        },

        async koppelAf(apparaatId, sleutelHash, sleutelPrefix) {
            const { data, error } = await sb.rpc('toonbank_koppel_af', { p_apparaat_id: apparaatId, p_sleutel_hash: sleutelHash, p_sleutel_prefix: sleutelPrefix });
            if (error) throw new OpslagFout('toonbank_koppel_af', error);
            if (!data) return null;
            const r = data as Record<string, unknown>;
            return { apparaat_id: String(r.apparaat_id), organization_id: String(r.organization_id), code: String(r.code), naam: String(r.naam) } satisfies Koppeling;
        },

        async apparaatOpSleutel(sleutelHash) {
            const { data, error } = await sb.from('toonbank_apparaten').select(APPARAAT_KOLOMMEN).eq('sleutel_hash', sleutelHash).maybeSingle();
            if (error) throw new OpslagFout('toonbank_apparaten', error);
            return data ? naarApparaat(data as Record<string, unknown>) : null;
        },

        async medewerkers(orgId) {
            const { data, error } = await sb.from('personeel')
                .select('id, naam, toonbank_rol')
                .eq('organization_id', orgId)
                .eq('actief', true)
                .not('toonbank_rol', 'is', null)
                .order('naam');
            if (error) throw new OpslagFout('personeel', error);
            return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
                id: String(r.id),
                naam: String(r.naam),
                toonbank_rol: r.toonbank_rol === 'eigenaar' ? 'eigenaar' as const : 'medewerker' as const,
            }));
        },

        async medewerker(orgId, id) {
            const { data, error } = await sb.from('personeel')
                .select('id, organization_id, naam, actief, toonbank_rol, kds_pin_hash, kds_pin_lockout_until')
                .eq('organization_id', orgId)
                .eq('id', id)
                .maybeSingle();
            if (error) throw new OpslagFout('personeel', error);
            if (!data) return null;
            const r = data as Record<string, unknown>;
            return {
                id: String(r.id),
                organization_id: String(r.organization_id),
                naam: String(r.naam),
                actief: !!r.actief,
                toonbank_rol: r.toonbank_rol === 'eigenaar' || r.toonbank_rol === 'medewerker' ? r.toonbank_rol : null,
                kds_pin_hash: (r.kds_pin_hash as string | null) ?? null,
                kds_pin_lockout_until: (r.kds_pin_lockout_until as string | null) ?? null,
            } satisfies Medewerker;
        },

        async inlogcodeMislukt(orgId, medewerkerId, apparaatId) {
            const { data, error } = await sb.rpc('toonbank_inlogcode_mislukt', { p_org: orgId, p_medewerker_id: medewerkerId, p_apparaat_id: apparaatId });
            if (error) throw new OpslagFout('toonbank_inlogcode_mislukt', error);
            const r = (data ?? {}) as Record<string, unknown>;
            return { mislukt: Number(r.mislukt ?? 0), over: Number(r.over ?? 0), geblokkeerd_tot: (r.geblokkeerd_tot as string | null) ?? null } satisfies InlogTeller;
        },

        async maakSessie(s) {
            const { data, error } = await sb.from('toonbank_sessies').insert(s).select('id').single();
            if (error || !data) throw new OpslagFout('toonbank_sessies', error);
            return { id: String((data as { id: string }).id) };
        },

        async sessieOpToken(orgId, apparaatId, tokenHash) {
            /* Review M2 K7: alleen zolang de persoon actief is en een Toonbank-rol heeft. Gaat de
               rol op NULL of actief op false, dan werkt een lopende dienst van 12 uur niet meer
               (de trigger op personeel beëindigt hem ook; dit is de tweede dam). */
            const { data, error } = await sb.from('toonbank_sessies')
                .select(`${SESSIE_KOLOMMEN}, personeel!inner(actief, toonbank_rol)`)
                .eq('organization_id', orgId)
                .eq('apparaat_id', apparaatId)
                .eq('token_hash', tokenHash)
                .eq('personeel.actief', true)
                .not('personeel.toonbank_rol', 'is', null)
                .maybeSingle();
            if (error) throw new OpslagFout('toonbank_sessies', error);
            if (!data) return null;
            const { personeel: _p, ...sessie } = data as unknown as Sessie & { personeel: unknown };
            void _p;
            return sessie;
        },

        async status(orgId, apparaatId, gezien) {
            const { data, error } = await sb.rpc('toonbank_status', {
                p_org: orgId, p_apparaat_id: apparaatId, p_volgnummer: gezien.volgnummer,
                p_app_versie: gezien.app_versie, p_contract_versie: gezien.contract_versie,
            });
            if (error) throw new OpslagFout('toonbank_status', error);
            return naarStatus(data as Record<string, unknown>);
        },

        async codeArtikel(orgId, artikelId) {
            const { data: art, error } = await sb.from('winkel_artikelen').select('id, verkoop_per')
                .eq('id', artikelId).eq('organization_id', orgId).maybeSingle();
            if (error) throw new OpslagFout('winkel_artikelen', error);
            if (!art) return null;
            const { data: slots, error: e2 } = await sb.from('winkel_artikel_slots').select('standaard_product_id, hoeveelheid')
                .eq('artikel_id', artikelId).eq('organization_id', orgId);
            if (e2) throw new OpslagFout('winkel_artikel_slots', e2);
            const onderdelen = ((slots ?? []) as { standaard_product_id: string | null; hoeveelheid: unknown }[])
                .map((s) => ({ product_id: s.standaard_product_id, hoeveelheid: Number(s.hoeveelheid) }));
            let product: CodeArtikelRuw['product'] = null;
            if (onderdelen.length === 1 && onderdelen[0]!.product_id) {
                const { data: p, error: e3 } = await sb.from('winkel_producten').select('id, naam, actief, eenheid, binnen_per_sticker, prijscode_nr')
                    .eq('id', onderdelen[0]!.product_id).eq('organization_id', orgId).maybeSingle();
                if (e3) throw new OpslagFout('winkel_producten', e3);
                if (p) {
                    const r = p as Record<string, unknown>;
                    product = {
                        id: String(r.id), naam: String(r.naam), actief: r.actief === true, eenheid: String(r.eenheid ?? 'stuk'),
                        binnen_per_sticker: r.binnen_per_sticker === true, prijscode_nr: (r.prijscode_nr as string | null) ?? null,
                    };
                }
            }
            return { artikel_id: String((art as { id: string }).id), verkoop_per: ((art as { verkoop_per?: string | null }).verkoop_per) ?? null, onderdelen, product };
        },

        eanOpslag(orgId) {
            return supabaseEanOpslag(sb, orgId);
        },

        async catalogusVersie(orgId) {
            const { data, error } = await sb.from('winkel_catalogus_versie').select('versie').eq('organization_id', orgId).maybeSingle();
            if (error) throw new OpslagFout('winkel_catalogus_versie', error);
            return Number((data as { versie?: unknown } | null)?.versie ?? 0);
        },

        async catalogus(orgId) {
            const { data, error } = await sb.rpc('toonbank_catalogus', { p_org: orgId });
            if (error) throw new OpslagFout('toonbank_catalogus', error);
            return data as CatalogusRuw;
        },

        async voorraadStand(orgId) {
            const { data, error } = await sb.rpc('winkel_voorraad_stand', { p_org: orgId });
            if (error) throw new OpslagFout('winkel_voorraad_stand', error);
            const r = (data ?? {}) as Record<string, unknown>;
            return { versie: Number(r.versie ?? 0), vrij_verloopt_at: (r.vrij_verloopt_at as string | null) ?? null };
        },

        async vrij(orgId) {
            const { data, error } = await sb.rpc('toonbank_vrij', { p_org: orgId });
            if (error) throw new OpslagFout('toonbank_vrij', error);
            return data as { versie: number; volledig: boolean; vrij_verloopt_at: string | null; producten: unknown[] };
        },

        async wegzetTaken(orgId) {
            const { data, error } = await sb.from('winkel_wegzet_taken')
                .select('order_id, nummer, naam, afhaalmoment, ophalen_binnen_24u, regels')
                .eq('organization_id', orgId)
                .order('afhaalmoment', { ascending: true, nullsFirst: false })
                .order('order_id');
            if (error) throw new OpslagFout('winkel_wegzet_taken', error);
            return (data ?? []) as WegzetTaakRij[];
        },

        async wegzetVraag(v) {
            const { data, error } = await sb.rpc('toonbank_wegzet_vraag', {
                p_org: v.orgId, p_apparaat_id: v.apparaatId, p_order_id: v.orderId, p_actie: v.actie,
                p_gebeurtenis_id: v.gebeurtenisId, p_moment: v.moment, p_medewerker_id: v.medewerkerId,
                p_contract_versie: v.contractVersie, p_reden: v.reden,
            });
            if (error) throw new OpslagFout('toonbank_wegzet_vraag', error);
            return data as WegzetVraagRuw;
        },

        async afhaallijst(orgId, datum, metBestellingen = false) {
            const { data, error } = await sb.rpc('toonbank_afhaallijst', { p_org: orgId, p_datum: datum, p_met_bestellingen: metBestellingen });
            if (error) throw new OpslagFout('toonbank_afhaallijst', error);
            return data as { versie: number; datum: string; orders: unknown[] };
        },

        async scan(orgId, code) {
            const { data, error } = await sb.rpc('scan_resolve', { p_org: orgId, p_code: code });
            if (error) throw new OpslagFout('scan_resolve', error);
            return (data ?? { soort: 'onbekend', code }) as Record<string, unknown>;
        },

        /* ── BA-9 ── */
        async journaalOpslaan(o) {
            const { data, error } = await sb.rpc('toonbank_journaal_opslaan', {
                p_org: o.orgId, p_apparaat: o.apparaatId, p_meldingen: o.meldingen,
                p_contract_versie: o.contractVersie, p_contract_verouderd: o.verouderd,
                p_schema_fouten: o.schemaFouten && Object.keys(o.schemaFouten).length ? o.schemaFouten : null,
            });
            if (error) {
                if (error.code === '22023') {
                    let index: number | null = null;
                    try { index = Number((JSON.parse(error.details ?? '{}') as { index?: unknown }).index ?? NaN); } catch { /* geen details */ }
                    throw new OngeldigeMelding(error.message, Number.isInteger(index) ? index : null);
                }
                throw new OpslagFout('toonbank_journaal_opslaan', error);
            }
            return naarJournaalOpslag(data as Record<string, unknown>);
        },

        async verwerkWachtrij(orgId, apparaatId) {
            const { data, error } = await sb.rpc('toonbank_verwerk_wachtrij', { p_org: orgId, p_apparaat: apparaatId });
            if (error) throw new OpslagFout('toonbank_verwerk_wachtrij', error);
            return naarVerwerkt((data as { verwerkt?: unknown } | null)?.verwerkt);
        },

        async wachtrijTeVerwerken(orgId, apparaatId) {
            const { data, error } = await sb.from('toonbank_journaal')
                .select('id')
                .eq('organization_id', orgId)
                .eq('apparaat_id', apparaatId)
                .eq('verwerk_status', 'wacht')
                .or('pogingen.eq.0,fout_code.in.(40P01,40001,55P03)')
                .limit(1);
            if (error) throw new OpslagFout('toonbank_journaal', error);
            return (data ?? []).length > 0;
        },

        /* ── BA-10 ── */
        async ophaalVraag(v) {
            const { data, error } = await sb.rpc('toonbank_ophaal_vraag', {
                p_org: v.orgId, p_apparaat_id: v.apparaatId, p_soort: v.soort, p_order_id: v.orderId, p_code: v.code,
                p_gebeurtenis_id: v.gebeurtenisId, p_moment: v.moment, p_medewerker_id: v.medewerkerId, p_bon_id: v.bonId,
                p_rest_methode: v.restMethode, p_rest_bedrag_cents: v.restBedragCents, p_leeftijd: v.leeftijd, p_contract_versie: v.contractVersie,
                p_leeftijd_at: v.leeftijdAt,
            });
            if (error) throw new OpslagFout('toonbank_ophaal_vraag', error);
            return data as OphaalVraagRuw;
        },

        async dagstaatOverzicht(orgId, apparaatId, datum) {
            const { data, error } = await sb.rpc('toonbank_dagstaat_overzicht', { p_org: orgId, p_apparaat_id: apparaatId, p_datum: datum });
            if (error) throw new OpslagFout('toonbank_dagstaat_overzicht', error);
            return (data ?? {}) as Record<string, unknown>;
        },

        async dagstaatStand(orgId, dagstaatId) {
            const { data, error } = await sb.from('toonbank_dagstaten').select('status, verschillen').eq('organization_id', orgId).eq('id', dagstaatId).maybeSingle();
            if (error) throw new OpslagFout('toonbank_dagstaten', error);
            if (!data) return null;
            const r = data as { status: string; verschillen: { veld: string; tablet_cents: unknown; ba_cents: unknown }[] | null };
            return {
                status: String(r.status),
                verschillen: (r.verschillen ?? []).map((x) => ({ veld: String(x.veld), tablet_cents: Number(x.tablet_cents), ba_cents: Number(x.ba_cents) })),
            } satisfies DagstaatStand;
        },

        /* ── Contract 1.3: pinnen via de koppeling met de myPOS ── */
        async myposTerminal(orgId, apparaatId) {
            const { data, error } = await sb.from('toonbank_apparaten')
                .select('naam, mypos_terminal_id')
                .eq('organization_id', orgId).eq('id', apparaatId).maybeSingle();
            // 42703: de kolom bestaat nog niet (migratie 20261029100000 nog niet gedraaid): koppeling uit.
            if (error?.code === '42703') return null;
            if (error) throw new OpslagFout('toonbank_apparaten.mypos_terminal_id', error);
            const r = data as { naam?: unknown; mypos_terminal_id?: unknown } | null;
            return r && typeof r.mypos_terminal_id === 'string' && r.mypos_terminal_id ? { terminal_id: r.mypos_terminal_id, naam: String(r.naam ?? '') } : null;
        },

        async pinbetaling(orgId, pogingId) {
            const { data, error } = await sb.from('toonbank_pinbetalingen').select(PINBETALING_KOLOMMEN)
                .eq('organization_id', orgId).eq('poging_id', pogingId).maybeSingle();
            if (error) throw new OpslagFout('toonbank_pinbetalingen', error);
            return data ? naarPinbetaling(data as Record<string, unknown>) : null;
        },

        async maakPinbetaling(p) {
            const { data, error } = await sb.from('toonbank_pinbetalingen')
                .upsert(p, { onConflict: 'organization_id,poging_id', ignoreDuplicates: true })
                .select(PINBETALING_KOLOMMEN);
            if (error) throw new OpslagFout('toonbank_pinbetalingen', error);
            const nieuw = Array.isArray(data) && data.length > 0;
            if (nieuw) return { rij: naarPinbetaling((data as Record<string, unknown>[])[0]!), nieuw };
            const { data: oud, error: e2 } = await sb.from('toonbank_pinbetalingen').select(PINBETALING_KOLOMMEN)
                .eq('organization_id', p.organization_id).eq('poging_id', p.poging_id).single();
            if (e2) throw new OpslagFout('toonbank_pinbetalingen', e2);
            return { rij: naarPinbetaling(oud as Record<string, unknown>), nieuw: false };
        },

        async werkPinbetalingBij(orgId, pogingId, wijziging) {
            const { data, error } = await sb.from('toonbank_pinbetalingen')
                .update({ ...wijziging, updated_at: new Date().toISOString() })
                .eq('organization_id', orgId).eq('poging_id', pogingId)
                .select(PINBETALING_KOLOMMEN).maybeSingle();
            if (error) throw new OpslagFout('toonbank_pinbetalingen', error);
            return data ? naarPinbetaling(data as Record<string, unknown>) : null;
        },

        /* ── Contract 1.2: cadeaubonnen ── */
        async cadeaubonAan(orgId) {
            const { data, error } = await sb.from('winkel_instellingen')
                .select('toonbank_cadeaubon_aan')
                .eq('organization_id', orgId).maybeSingle();
            // De kolom bestaat nog niet (migratie 20261029120000 nog niet gedraaid): uit.
            if (error && NOG_NIET_GEMIGREERD.has(String(error.code))) return false;
            if (error) throw new OpslagFout('winkel_instellingen.toonbank_cadeaubon_aan', error);
            return (data as { toonbank_cadeaubon_aan?: unknown } | null)?.toonbank_cadeaubon_aan === true;
        },

        /* ── Contract 1.4: stickers ── */
        async gewichtToegestaan(orgId) {
            const { data, error } = await sb.from('winkel_instellingen')
                .select('toonbank_gewicht_toegestaan')
                .eq('organization_id', orgId).maybeSingle();
            // Zonder migratie 20261103120000: uit.
            if (error && NOG_NIET_GEMIGREERD.has(String(error.code))) return false;
            if (error) throw new OpslagFout('winkel_instellingen.toonbank_gewicht_toegestaan', error);
            return (data as { toonbank_gewicht_toegestaan?: unknown } | null)?.toonbank_gewicht_toegestaan === true;
        },

        /* ── Stap K1: de kassa schrijft mee (migratie 20270102090000) ── */
        async metenAan(orgId) {
            const { data, error } = await sb.from('winkel_instellingen')
                .select('toonbank_meten_aan')
                .eq('organization_id', orgId).maybeSingle();
            if (error && NOG_NIET_GEMIGREERD.has(String(error.code))) return false;
            if (error) throw new OpslagFout('winkel_instellingen.toonbank_meten_aan', error);
            return (data as { toonbank_meten_aan?: unknown } | null)?.toonbank_meten_aan === true;
        },

        async bewaarMeetregels(orgId, apparaatId, regels) {
            const { data, error } = await sb.from('toonbank_meetregels')
                .upsert(regels.map((r) => ({
                    organization_id: orgId, apparaat_id: apparaatId, meet_id: r.meet_id, soort: r.soort,
                    moment: r.moment, app_versie: r.app_versie, online: r.online, bon_id: r.bon_id, gegevens: r.gegevens,
                })), { onConflict: 'organization_id,meet_id', ignoreDuplicates: true })
                .select('meet_id');
            if (error) throw new OpslagFout('toonbank_meetregels', error);
            return data?.length ?? 0;
        },

        async zetPinReden(orgId, pogingId, reden) {
            const { error } = await sb.from('toonbank_pinbetalingen')
                .update({ mypos_reden: reden })
                .eq('organization_id', orgId).eq('poging_id', pogingId);
            if (error) throw new OpslagFout('toonbank_pinbetalingen.mypos_reden', error);
        },

        async bonKop(orgId) {
            const { data, error } = await sb.from('settings')
                .select('bedrijfsnaam,adres,kvk,btw,btw_nummer')
                .eq('organization_id', orgId).maybeSingle();
            if (error) throw new OpslagFout('settings (bon_kop)', error);
            return bonKopUitInstellingen(data as InstellingenRuw | null);
        },

        async partijen(orgId) {
            const { data, error } = await sb.rpc('toonbank_partijen', { p_org: orgId });
            if (error && NOG_NIET_GEMIGREERD.has(String(error.code))) return [];
            if (error) throw new OpslagFout('toonbank_partijen', error);
            return ((data as { partijen?: PartijRuw[] } | null)?.partijen ?? []);
        },

        async cadeaubon(orgId, code) {
            const { data, error } = await sb.rpc('toonbank_cadeaubon_opzoeken', { p_org: orgId, p_code: code });
            // Zonder de migratie kent BBQ Architect geen enkele cadeaubon.
            if (error && NOG_NIET_GEMIGREERD.has(String(error.code))) return null;
            if (error) throw new OpslagFout('toonbank_cadeaubon_opzoeken', error);
            return data ? naarCadeaubonStand(data as Record<string, unknown>) : null;
        },

        async cadeaubonReserveren(v) {
            const { data, error } = await sb.rpc('toonbank_cadeaubon_reserveren', {
                p_org: v.orgId, p_apparaat_id: v.apparaatId, p_code: v.code, p_reservering_id: v.reserveringId,
                p_bon_id: v.bonId, p_bedrag_cents: v.bedragCents, p_medewerker_id: v.medewerkerId,
            });
            if (error && NOG_NIET_GEMIGREERD.has(String(error.code))) return { ok: false, fout: 'cadeaubon_onbekend', beschikbaar_cents: 0 };
            if (error) throw new OpslagFout('toonbank_cadeaubon_reserveren', error);
            return naarReserveerRuw((data ?? {}) as Record<string, unknown>);
        },

        async pakjeBinnen(v) {
            const { data, error } = await sb.rpc('winkel_stuk_binnen_prijscode', {
                p_org: v.orgId, p_code: v.code, p_tht: v.tht, p_product: v.productId, p_stuk_id: v.stukId,
            });
            if (error?.code === '23505') return { uitkomst: 'nummer_bezet', melding: error.message };
            if (error?.code === 'P0002') return { uitkomst: 'product_onbekend' };
            if (error) throw new OpslagFout('winkel_stuk_binnen_prijscode', error);
            return naarPakjeBinnenRuw((data ?? {}) as Record<string, unknown>);
        },

        async pakjeWeg(orgId, stukId) {
            const { data, error } = await sb.rpc('winkel_stuk_weg', { p_org: orgId, p_stuk_id: stukId });
            if (error && NOG_NIET_GEMIGREERD.has(String(error.code))) return false;
            if (error) throw new OpslagFout('winkel_stuk_weg', error);
            return (data as { weg?: boolean } | null)?.weg === true;
        },

        async cadeaubonVrijgeven(v) {
            const { data, error } = await sb.rpc('toonbank_cadeaubon_vrijgeven', {
                p_org: v.orgId, p_apparaat_id: v.apparaatId, p_code: v.code, p_reservering_id: v.reserveringId, p_medewerker_id: v.medewerkerId,
            });
            if (error && NOG_NIET_GEMIGREERD.has(String(error.code))) return { ok: false, fout: 'cadeaubon_onbekend' };
            if (error) throw new OpslagFout('toonbank_cadeaubon_vrijgeven', error);
            const r = (data ?? {}) as Record<string, unknown>;
            if (r.ok !== true) return { ok: false, fout: 'cadeaubon_onbekend' } satisfies CadeaubonVrijgeefRuw;
            return {
                ok: true, reservering_id: String(r.reservering_id), vrijgegeven: r.vrijgegeven === true,
                beschikbaar_cents: Math.max(0, Number(r.beschikbaar_cents ?? 0)),
            } satisfies CadeaubonVrijgeefRuw;
        },

        /* ── Contract 1.4: kadopakketten en bestellingen ── */
        async pakketMaken(v) {
            const { data, error } = await sb.rpc('toonbank_pakket_maken', {
                p_org: v.orgId, p_apparaat_id: v.apparaatId, p_gebeurtenis_id: v.gebeurtenisId, p_goedkeuring_id: v.goedkeuringId,
                p_naam: v.naam, p_prijs_cents: v.prijsCents, p_inhoud: v.inhoud,
            });
            if (error) throw new OpslagFout('toonbank_pakket_maken', error);
            return data as PakketMakenRuw;
        },

        async bestellingMaken(v) {
            const { data, error } = await sb.rpc('toonbank_bestelling_maken', {
                p_org: v.orgId, p_gebeurtenis_id: v.gebeurtenisId, p_naam: v.naam, p_ophaaldag: v.ophaaldag, p_regels: v.regels, p_medewerker_id: v.medewerkerId,
            });
            if (error) throw new OpslagFout('toonbank_bestelling_maken', error);
            return data as BestellingMakenRuw;
        },

        async bestellingWijzigen(orgId, orderId, actie, ophaaldag) {
            const { data, error } = await sb.rpc('toonbank_bestelling_wijzigen', { p_org: orgId, p_order_id: orderId, p_actie: actie, p_ophaaldag: ophaaldag });
            if (error) throw new OpslagFout('toonbank_bestelling_wijzigen', error);
            return data as BestellingWijzigRuw;
        },
    };
}

/** jsonb van toonbank_journaal_opslaan → JournaalOpslagRuw (bigint kan als tekst komen). */
export function naarJournaalOpslag(r: Record<string, unknown>): JournaalOpslagRuw {
    return {
        resultaten: ((r.resultaten as Record<string, unknown>[] | null) ?? []).map((x) => ({
            gebeurtenis_id: String(x.gebeurtenis_id),
            journaal: x.journaal === 'bestond' ? 'bestond' as const : 'nieuw' as const,
            journaal_id: Number(x.journaal_id),
            verwerking: String(x.verwerking ?? 'wacht'),
            soort: String(x.soort ?? ''),
        })),
        bevestigd_tot_volgnummer: Number(r.bevestigd_tot_volgnummer ?? 0),
    };
}

/** De lijst uit toonbank_verwerk_wachtrij → VerwerktRij[]. */
export function naarVerwerkt(lijst: unknown): VerwerktRij[] {
    return ((lijst as Record<string, unknown>[] | null) ?? []).map((x) => ({
        journaal_id: Number(x.journaal_id),
        gebeurtenis_id: String(x.gebeurtenis_id),
        soort: String(x.soort ?? ''),
        status: String(x.status ?? 'wacht'),
        product_ids: ((x.product_ids as unknown[] | null) ?? []).map(String),
    }));
}

/** jsonb van toonbank_status → StatusBron; bigint/numeric kan als tekst komen, tijden als ISO met Z. */
export function naarStatus(r: Record<string, unknown>): StatusBron {
    const n = (v: unknown) => Number(v ?? 0);
    const t = (v: unknown) => (v == null ? null : new Date(String(v)).toISOString());
    const a = (r.apparaat ?? {}) as Record<string, unknown>;
    const i = (r.instellingen ?? {}) as Record<string, unknown>;
    return {
        servertijd: t(r.servertijd) ?? new Date().toISOString(),
        apparaat: { apparaat_id: String(a.apparaat_id), code: String(a.code), naam: String(a.naam) },
        catalogus_versie: n(r.catalogus_versie),
        voorraad_versie: n(r.voorraad_versie),
        vrij_verloopt_at: t(r.vrij_verloopt_at),
        afhaallijst_versie: n(r.afhaallijst_versie),
        wegzetten_open: n(r.wegzetten_open),
        wegzetten_binnen_24u: n(r.wegzetten_binnen_24u),
        hoogste_volgnummer_gemeld: n(r.hoogste_volgnummer_gemeld),
        bevestigd_tot_volgnummer: n(r.bevestigd_tot_volgnummer),
        hoogste_bon_volgnummer: n(r.hoogste_bon_volgnummer),
        instellingen: {
            alcohol_toegestaan: i.alcohol_toegestaan === true,
            contant_aan: i.contant_aan !== false,
            contant_limiet_cents: Math.min(n(i.contant_limiet_cents) || 300_000, 300_000),
            beschikbaar_grens: n(i.beschikbaar_grens) || 5,
        },
        te_controleren: n(r.te_controleren),
    };
}
