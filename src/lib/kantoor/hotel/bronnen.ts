/**
 * Haalt alles op wat het hotel nodig heeft (server, service-rol, altijd
 * gefilterd op jouw organisatie). Elke bron mag ontbreken: een tabel die nog
 * niet bestaat of een fout maakt die bron leeg, nooit het hele scherm stuk.
 */
import { alleenEcht, laadModi, modusVan, standVan, zonderProeflijsten, type Modi } from '../schaduw';
import { isTestwerk } from '../testwerk';
import type { SupabaseClient } from '@supabase/supabase-js';
import { leesKoppelingen, leesKosten, leesLogboek, maakBolletjes } from '@/lib/onderhoud/server';
import { amsterdamDag } from '@/lib/onderhoud/kosten';
import { laadHerinneringen } from '@/lib/mail/herinnering';
import { amsterdamDatum } from '@/lib/souschef/tijd';
import { maakKaarten, type DossierRij, type KetenRij as FactuurRij } from '../dossier/kaart';
import { eenKeerVragen } from '../dossier/herken';
import { factuurbord, type Bordkaart } from './factuurbord';
import { leesLeveranciers, nieuweNummers, type Nummers } from '@/app/kantoor/besluiten/laad';
import { laadNacht } from './nacht';
import type { Bronnen, KetenRij, OpdrachtRij } from './stand';

function eis<T>(r: { data: unknown; error: unknown }): T[] {
    if (r.error) throw r.error;
    return (r.data ?? []) as T[];
}

/** De gelezen facturen van de laatste dertig dagen, en oudere zolang ze op jou wachten (net als de besluitenlijst). */
interface Levering { dossier_id: string | null; status: string; voorraad_invoer_regels?: { afgetikt_at: string | null; overslaan: boolean | null }[] }
function allesGeteld(l: Pick<Levering, 'voorraad_invoer_regels'>): boolean {
    const regels = (l.voorraad_invoer_regels ?? []).filter((r) => !r.overslaan);
    return regels.length > 0 && regels.every((r) => r.afgetikt_at);
}

interface Schaptaak { dossier_id: string; object: string; versie: number; taakstatus: string; updated_at: string; bewijs: { uitgevoerd?: { overgeslagen?: { mist: string[] }[] } } | null }
/** Leveringen waar na zijn ja nog een product op hem wacht. Alleen de laatste ronde telt, en net als op Besluiten twee maanden lang. Op gewicht valt hier niets in te vullen. */
function schapRest(taken: Schaptaak[], grens: string): Set<string> {
    const laatste = new Map([...taken].sort((a, b) => Number(a.object.split('#')[1]) - Number(b.object.split('#')[1]) || a.versie - b.versie).map((t) => [t.dossier_id, t]));
    return new Set([...laatste.values()].filter((t) => ['uitgevoerd', 'bevestigd'].includes(t.taakstatus) && t.updated_at >= grens && t.bewijs?.uitgevoerd?.overgeslagen?.some((x) => !x.mist.includes('gewicht'))).map((t) => t.dossier_id));
}

async function laadFacturen(svc: SupabaseClient, orgId: string, sinds: string, schakelaars: Promise<Modi>): Promise<OpdrachtRij[]> {
    const ketens = eis<FactuurRij>(await svc.from('kantoor_ketens').select('id, titel, created_at, plan')
        .eq('organization_id', orgId).eq('soort', 'levering').eq('bron_type', 'kantoor_post').order('created_at', { ascending: false }).limit(500));
    const ids = ketens.map((k) => k.plan?.dossier_id).filter((x): x is string => Boolean(x));
    if (!ketens.length) return [];
    /* In groepjes: honderden codes in één vraag wordt een te lang adres. */
    const groepen = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100));
    const per = async <T,>(f: (g: string[]) => PromiseLike<{ data: unknown; error: unknown }>) => (await Promise.all(groepen.map(async (g) => eis<T>(await f(g))))).flat();
    const [dossiers, tellingen, vragen, schaptaken, { alle, eigen }, modi] = await Promise.all([
        per<DossierRij>((g) => svc.from('kantoor_dossiers').select('id, status, soort, vraag, leverancier_id, hoort_bij').eq('organization_id', orgId).in('id', g)),
        per<Levering>((g) => svc.from('voorraad_invoer').select('dossier_id, status, voorraad_invoer_regels(afgetikt_at, overslaan)').eq('organization_id', orgId).neq('status', 'verworpen').in('dossier_id', g)),
        per<{ dossier_id: string; taak_id: string }>((g) => svc.from('kantoor_opdrachten').select('dossier_id, taak_id').eq('organization_id', orgId).in('taak_id', ['VERSCHIL-01', 'SCHAP-01']).eq('taakstatus', 'akkoord_nodig').in('dossier_id', g)),
        per<Schaptaak>((g) => svc.from('kantoor_opdrachten').select('dossier_id, object, versie, taakstatus, updated_at, bewijs').eq('organization_id', orgId).eq('taak_id', 'SCHAP-01').in('dossier_id', g)),
        leesLeveranciers(svc, orgId),
        schakelaars,
    ]);
    const rest = schapRest(schaptaken, new Date(new Date(sinds).getTime() - 30 * 86_400_000).toISOString());
    const levOp = new Map(alle.map((l) => [l.id, l]));
    const dossierOp = new Map(dossiers.map((d) => [d.id, d]));
    const sindsOp = new Map(ketens.map((k) => [k.id, k.created_at]));
    const levVan = (k: { dossierId: string | null }) => dossierOp.get(k.dossierId ?? '')?.leverancier_id ?? null;
    const kaarten = maakKaarten(ketens, dossiers, new Map(alle.map((l) => [l.id, l.naam]))).map((k): Omit<Bordkaart, 'nieuweNummers'> & { nieuweNummers: Nummers | null } => {
        const l = levOp.get(levVan(k) ?? -1);
        const t = tellingen.find((x) => x.dossier_id === k.dossierId);
        return { ...k, sinds: sindsOp.get(k.id)!, echt: modusVan(modi, 'levering') === 'echt', telling: !t ? null : t.status !== 'concept' ? 'geboekt' : allesGeteld(t) ? 'geteld' : 'open', verschillen: vragen.filter((v) => v.dossier_id === k.dossierId && v.taak_id === 'VERSCHIL-01').length, schap: vragen.some((v) => v.dossier_id === k.dossierId && v.taak_id === 'SCHAP-01'), schapRest: rest.has(k.dossierId ?? ''), nieuweNummers: l && k.stand !== 'dubbel' ? nieuweNummers(k.nummers, l, alle, eigen) : null };
    });
    const bord = factuurbord(eenKeerVragen(kaarten, levVan).map((k) => ({ ...k, nieuweNummers: k.nieuweNummers !== null })));
    const wacht = new Set(bord.filter((r) => r.status === 'wacht_op_jou').map((r) => r.keten_id));
    return bord.filter((r) => r.created_at >= sinds || wacht.has(r.keten_id));
}

/**
 * De koppelingen die nu niet werken, op naam. De koppelingwachter kijkt voor alle
 * bedrijven tegelijk; een Gmail of kassa van een ander bedrijf hoort hier niet.
 */
export async function kapotteKoppelingen(svc: SupabaseClient, orgId: string): Promise<string[]> {
    const { koppelingen, gelezen } = await leesKoppelingen(svc);
    if (!gelezen) throw new Error('koppelingen niet te lezen');
    const rood = koppelingen.filter((k) => k.kleur === 'rood');
    const heeft = (naam: string) => rood.some((k) => k.naam === naam);
    const [gmail, pin] = await Promise.all([
        heeft('Gmail') ? svc.from('google_koppelingen').select('email').eq('organization_id', orgId) : null,
        heeft('myPOS') ? svc.from('toonbank_pinbetalingen').select('id').eq('organization_id', orgId).limit(1) : null,
    ]);
    const adressen = gmail ? eis<{ email: string | null }>(gmail).map((r) => r.email) : [], pint = pin ? eis<{ id: string }>(pin).length > 0 : false;
    return [...new Set(rood.filter((k) => (k.naam === 'Gmail' ? !k.wie || adressen.includes(k.wie) : k.naam === 'myPOS' ? pint : true)).map((k) => k.naam))];
}

/** `userId`: voor wie; alleen zijn eigen mail telt mee. */
export async function laadBronnen(svc: SupabaseClient, orgId: string, nu = new Date(), userId?: string): Promise<Bronnen> {
    const sinds = new Date(nu.getTime() - 30 * 86_400_000).toISOString();
    const datum = amsterdamDatum(nu);
    /* Wat er op jou kan wachten maar niet gelezen kon worden: "niets wacht" is dan niet te zeggen. */
    const mist = new Set<string>();
    const veilig = async <T,>(f: () => Promise<T>, terug: T, wat?: string): Promise<T> => {
        try {
            return await f();
        } catch {
            if (wat) mist.add(wat);
            return terug;
        }
    };

    /* Vier bronnen hebben de schakelaars nodig; één keer lezen is genoeg. */
    const schakelaars = laadModi(svc);
    schakelaars.catch(() => { /* elke bron vangt dit zelf op */ });

    const [opdrachten, ketens, bolletjes, keuzes, wachtend, kosten, teUitpakken, paspoorten, studioFotos, concepten, facturen, herinneringen, nacht, kapot] = await Promise.all([
        veilig<OpdrachtRij[] | null>(async () => {
            /* Taken van een dossier (taak_id) horen niet op dit bord en zouden het vullen. */
            const { data, error } = await svc.from('kantoor_opdrachten')
                .select('id, keten_id, kamer, wie, onderwerp, status, kosten_cents, fout, created_at, updated_at')
                .eq('organization_id', orgId).is('taak_id', null).gte('created_at', sinds).order('created_at', { ascending: false }).limit(600);
            if (error) throw error;
            return ((data ?? []) as OpdrachtRij[]).filter((o) => !isTestwerk(o.onderwerp));
        }, null, 'het werk van het team'),
        veilig<KetenRij[]>(async () => {
            /* Kunnen we de schakelaars niet lezen, dan is het proef: zonder dat akkoord wacht er niets op jou. */
            const modi = await schakelaars.catch((): Modi => { mist.add('vragen'); return new Map(); });
            const ketens = () => svc.from('kantoor_ketens').select('id, soort, titel, status, modus, created_at, updated_at, plan').eq('organization_id', orgId).neq('soort', 'levering');
            /* Wat op jou wacht blijft staan, hoe oud het ook is. */
            const [recent, wacht] = await Promise.all([
                ketens().gte('created_at', sinds).order('created_at', { ascending: false }).limit(200),
                ketens().eq('status', 'wacht_op_jou').order('created_at', { ascending: false }).limit(200),
            ]);
            const data = [...new Map([...eis<KetenRij>(recent), ...eis<KetenRij>(wacht)].map((k) => [k.id, k])).values()];
            /* Alleen het oordeel van de reviewer uit het plan meenemen, niet het hele plan. */
            return data.filter((k) => !isTestwerk(k.titel)).map((k) => {
                const review = ((k.plan ?? {}) as { review?: { goed?: boolean; punten?: string[] } }).review;
                return { ...k, proef: standVan(modi, k) === 'schaduw', plan: review ? { review } : null } as KetenRij;
            });
        }, [], 'vragen'),
        veilig(async () => {
            const l = await leesLogboek(svc, nu);
            return maakBolletjes(l, nu).map((b) => ({ taak: b.taak, kleur: b.kleur, reden: b.reden, laatsteRun: b.laatsteRun }));
        }, [], 'de vaste taken'),
        veilig(async () => {
            const rijen = eis<{ vraag: string; gekozen: string | null; keten_id: string }>(await svc.from('kantoor_keuzes').select('vraag, gekozen, positie, keten_id')
                .eq('organization_id', orgId).eq('datum', datum).order('positie'));
            if (rijen.length === 0) return [];
            /* Wat intussen op schaduw staat, is geen keuze meer. */
            const echt = eis<{ id: string }>(await alleenEcht(svc.from('kantoor_ketens').select('id').eq('organization_id', orgId).in('id', rijen.map((k) => k.keten_id)), await schakelaars));
            const echtIds = new Set(echt.map((k) => k.id));
            return rijen.filter((k) => k.gekozen || echtIds.has(k.keten_id)).map((k) => ({ vraag: k.vraag, gekozen: k.gekozen ?? null }));
        }, [], 'vragen'),
        veilig(async () => {
            const { count } = await alleenEcht(svc.from('kantoor_ketens').select('id', { count: 'exact', head: true })
                .eq('organization_id', orgId).eq('status', 'wacht_op_jou'), await schakelaars);
            return count ?? 0;
        }, 0),
        veilig(async () => {
            const k = await leesKosten(svc, nu, orgId);
            const vandaag = amsterdamDag(nu);
            const per = new Map<string, number>();
            for (const d of k.dagen) per.set(d.ketting, (per.get(d.ketting) ?? 0) + d.eur);
            return {
                vandaagEur: k.gelezen ? k.vandaagEur : null,
                veertienEur: k.dagen.filter((d) => d.dag <= vandaag).reduce((s, d) => s + d.eur, 0),
                perKetting: [...per].map(([ketting, eur]) => ({ ketting, eur })).sort((a, b) => b.eur - a.eur).slice(0, 6),
            };
        }, { vandaagEur: null, veertienEur: 0, perKetting: [] }),
        veilig(async () => {
            const lijsten = eis<Pick<Levering, 'dossier_id' | 'voorraad_invoer_regels'> & { ketting_id: string | null }>(await svc.from('voorraad_invoer').select('ketting_id, dossier_id, voorraad_invoer_regels(afgetikt_at, overslaan)')
                .eq('organization_id', orgId).eq('status', 'concept').not('ketting_id', 'is', null).limit(200))
                /* Alles al geteld: dan valt er niets meer uit te pakken. Wat er dan nog moet, staat op het bord van de factuur. */
                .filter((r) => r.ketting_id && !(r.dossier_id && allesGeteld(r)));
            /* Een telling bij een gelezen factuur doe jij, ook in schaduw. Een lijst van de drankketen alleen als die echt draait. */
            return (await zonderProeflijsten(svc, orgId, lijsten)).length;
        }, 0, 'leveringen'),
        veilig(async () => {
            const { data, error } = await svc.from('product_paspoort').select('vakjes, updated_at, winkel_producten(naam)')
                .eq('organization_id', orgId).order('updated_at', { ascending: false }).limit(20);
            if (error) throw error;
            return (data ?? []).map((p) => ({
                naam: ((p.winkel_producten as unknown as { naam?: string } | null)?.naam) ?? 'Product',
                vakjes: (p.vakjes ?? {}) as Record<string, { status: string; melding?: string | null }>,
                updated_at: p.updated_at as string,
            }));
        }, [], 'de paspoorten'),
        veilig(async () => {
            const { data, error } = await svc.from('studio_fotos').select('sleutel, goed, created_at').order('created_at', { ascending: false }).limit(20);
            if (error) throw error;
            return (data ?? []) as { sleutel: string; goed: boolean; created_at: string }[];
        }, [], 'de foto’s'),
        veilig(async () => {
            const { data, error } = await svc.from('kantoor_concepten').select('soort, titel, status, opmerkingen, created_at')
                .eq('organization_id', orgId)
                /* Foto's horen bij de Fotostraat; één shoot zou de andere concepten uit deze lijst duwen. */
                .not('soort', 'in', '("foto","shootplan")')
                .order('created_at', { ascending: false }).limit(60);
            if (error) throw error;
            return (data ?? []).map((c) => ({
                soort: c.soort as string, titel: c.titel as string, status: c.status as string,
                opmerkingen: Array.isArray(c.opmerkingen) ? c.opmerkingen.length : 0, created_at: c.created_at as string,
            }));
        }, [], 'de voorstellen'),
        veilig(() => laadFacturen(svc, orgId, sinds, schakelaars), [], 'facturen'),
        veilig(async () => (userId ? laadHerinneringen(svc, orgId, userId) : []), [], 'betalingsherinneringen'),
        laadNacht(svc, orgId, nu, userId),
        veilig(() => kapotteKoppelingen(svc, orgId), [], 'de koppelingen'),
    ]);

    return { nu, opdrachten, ketens, bolletjes, keuzes, wachtendOpJou: wachtend, kosten, teUitpakken, paspoorten, studioFotos, concepten, facturen, herinneringen, nacht, kapot, mist: [...mist], bron: 'live' };
}
