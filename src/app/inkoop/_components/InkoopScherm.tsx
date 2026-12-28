/**
 * /inkoop — full-page InkoopLijst (bucket D · P0-1)
 * ─────────────────────────────────────────────────
 * Strip: het oude tab-systeem (leveranciers/bonnen/archief) is dood.
 *  - Bon-scanner → /bonnen (bucket E)
 *  - Leveranciers-CRUD → /leveranciers (eigen pagina)
 *  - Bon-archief → /archief
 *
 * Wat blijft: één doel — "wat moet ik vandaag bestellen, per leverancier".
 * Server-side data fetch via buildBestelvoorstel (math is deterministisch);
 * de UI doet alleen presentatie + optimistic overrides via Server Actions.
 */
import { redirect } from 'next/navigation';
import { createServerSupabase } from '@/lib/supabase-server';
import Link from 'next/link';
import { WINKEL_BESTELLING, buildBestelvoorstel, type BestelPlek } from '@/lib/dal/bestelvoorstel';
import { dagPseudoEventId, resolveVakje } from '@/lib/dal/vakje';
import { leveringBij, leveringVraag } from '@/lib/kantoor/bestellen/blad';
import { laadLeveringen, winkelproducten } from '@/lib/kantoor/bestellen/klaarzetten';
import { oudeBestellingZin } from '@/lib/kantoor/bestellen/teLaat';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';
import '@/styles/menu-hub.css';
import { Werkblad, WerkbladKop, Tabs, Leeg, Melding } from '@/components/werkblad/Werkblad';
import { RequireTier } from '@/components/PaywallPrompt';
import InkoopLijst from './InkoopLijst';
import ZonderAantal from './ZonderAantal';
import OntvangstSectie, { type SentOrder } from './OntvangstSectie';
import FactuurNaarVoorraadButton from './FactuurNaarVoorraadButton';

interface Zoek { winkel?: string; vakje?: string; let?: string }

/** De bestellijst van de keuken (/inkoop) en die van de winkel (/winkel/bestellijst). */
export default async function InkoopScherm({ sp, plek }: { sp: Zoek; plek: BestelPlek }) {
    /* ?winkel=<leverancier-id> = "vandaag naar de …": elke regel naar die winkel.
       Zonder param: elk item bij zijn vaste leverancier. In de URL, zodat een
       herlaad of een gedeelde link dezelfde lijst geeft.
       ?vakje=<sleutel> = alleen wat dit webshop-vakje nodig heeft (plan §4.5).
       ?let=<sleutel>   = de gewone lijst, met de regels van dat vakje gemarkeerd. */
    const winkelParam = Number(sp?.winkel);
    const winkel = Number.isInteger(winkelParam) && winkelParam > 0 ? winkelParam : null;
    const opWinkel = plek === 'winkel';
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) redirect(`/login?next=${opWinkel ? '/winkel/bestellijst' : '/inkoop'}`);

    const { data: member } = await sb
        .from('organization_members')
        .select('organization_id')
        .eq('user_id', user.id)
        .eq('status', 'active')
        .limit(1)
        .single();

    const orgId = member?.organization_id;
    if (!orgId) redirect('/onboarding');

    /* Parallel fetch — bestelvoorstel + leveranciers + verzonden orders.
       Hier stond ook een losse getInventoryWithDemand() voor de empty-state,
       maar buildBestelvoorstel roept diezelfde functie intern al aan (stap 1).
       Die draaide dus twee keer naast elkaar, elk goed voor acht queries op een
       rij. De twee getallen die de empty-state nodig had komen nu mee in
       summary.demand_meta. */
    const vakje = sp?.vakje ? await resolveVakje(sb, orgId, sp.vakje) : null;
    const vakjeOnbekend = Boolean(sp?.vakje) && !vakje;
    const letOpVakje = !vakje && sp?.let ? await resolveVakje(sb, orgId, sp.let) : null;
    const letOp = letOpVakje
        ? { label: letOpVakje.label, datum: letOpVakje.datum, eventIds: [letOpVakje.eventId ?? dagPseudoEventId(letOpVakje.datum)] }
        : null;

    const [summary, leveranciersRes, sentOrdersRes, geboekt] = await Promise.all([
        buildBestelvoorstel(sb, orgId, 14, { persistConcepts: true, winkel, vakje, plek }).catch((e) => {
            console.error('[/inkoop] buildBestelvoorstel failed', e);
            return null;
        }),
        sb.from('leveranciers')
            .select('id, naam, type, email, tel')
            .eq('organization_id', orgId)
            .order('naam', { ascending: true }),
        // Verzonden orders + hun regels voor de "Onderweg"-sectie (ontvangst-loop).
        sb.from('concept_inkoop_orders')
            .select('id, leverancier_id, sent_at, window_end, total_eur, vakje, vakje_label, send_note, created_at, inkoop_order_lines(id, inventory_id, winkel_product_id, naam, qty_ordered, qty_received, unit, unit_price_eur)')
            .eq('organization_id', orgId)
            .eq('status', 'sent')
            .order('sent_at', { ascending: false }),
        /* Wat het kantoor al telde en boekte. Niet te lezen: de knop zelf kijkt het bij het boeken nog eens na. */
        laadLeveringen(sb, orgId).catch((e) => { console.error('[/inkoop] leveringen lezen', e); return null; }),
    ]);

    const leveranciers = (leveranciersRes.data || []) as Array<{
        id: number;
        naam: string;
        type: string;
        email: string | null;
        tel: string | null;
    }>;

    const events_count = summary?.demand_meta.events_in_window_count ?? 0;
    const has_menu_items = summary?.demand_meta.has_menu_items ?? false;

    // Verzonden orders → "Onderweg"-sectie (leverancier-naam erbij, alleen met regels).
    const levById = new Map(leveranciers.map((l) => [l.id, l.naam]));
    const sentOrders: SentOrder[] = (((sentOrdersRes.data as any[]) || [])
        .filter((o) => (o.vakje === WINKEL_BESTELLING) === opWinkel)
        .map((o) => ({ o, l: geboekt && leveringBij({ leverancier_id: o.leverancier_id, sent_at: o.sent_at, notitie: o.send_note, gemaakt: o.created_at, producten: winkelproducten(o.inkoop_order_lines ?? []) }, geboekt.leveringen, geboekt.gekoppeld) }))
        .map(({ o, l }) => ({
            id: o.id as string,
            leverancier_naam: o.leverancier_id != null ? (levById.get(o.leverancier_id) || 'Onbekende leverancier') : 'Nog te kiezen',
            sent_at: o.sent_at ?? null,
            window_end: o.window_end ?? null,
            total_eur: o.total_eur == null ? null : Number(o.total_eur),
            levering: leveringVraag(l || null),
            vakje_label: o.vakje === WINKEL_BESTELLING ? null : (o.vakje_label as string | null) ?? null,
            lines: ((o.inkoop_order_lines as any[]) || []).map((l) => ({
                id: l.id as string,
                inventory_id: l.inventory_id == null ? null : Number(l.inventory_id),
                naam: l.naam as string,
                qty_ordered: Number(l.qty_ordered) || 0,
                qty_received: l.qty_received == null ? null : Number(l.qty_received),
                unit: (l.unit as string) || '',
                unit_price_eur: l.unit_price_eur == null ? null : Number(l.unit_price_eur),
            })),
        }))
        .filter((o) => o.lines.length > 0));

    if (!summary) {
        return (
            <RequireTier feature="inkoop">
                <Werkblad>
                    <WerkbladKop titel={opWinkel ? 'Bestellijst' : 'Inkoop'} />
                    <div className="wb-lijst">
                        <Leeg titel="De bestellijst kon niet laden" tekst="Probeer de pagina te herladen." />
                    </div>
                </Werkblad>
            </RequireTier>
        );
    }

    const zonder = summary.keuken_zonder_aantal ?? [];
    const vandaag = amsterdamDag(new Date());
    const oud = oudeBestellingZin(sentOrders, summary.door_onderweg, vandaag);
    return (
        <RequireTier feature="inkoop">
            <Werkblad>
                <WerkbladKop
                    titel={summary.vakje ? 'Wat je hiervoor bestelt' : opWinkel ? 'Bestellijst' : 'Inkoop'}
                    zin={summary.vakje
                        ? 'Alleen wat dit vakje nodig heeft, afgerond op wat je kunt bestellen.'
                        : opWinkel ? undefined : `Aanvullen en bestellen voor de events van de komende ${summary.totals.window_days} dagen.`}
                    actie={!summary.vakje && !opWinkel ? <FactuurNaarVoorraadButton /> : undefined}
                    uitleg={opWinkel ? undefined : {
                        intro: 'Per leverancier zie je wat er besteld moet worden voor je events.',
                        punten: [
                            { lead: 'Pas een aantal aan:', text: 'klik op de hoeveelheid. Je wijziging blijft bewaard.' },
                            { lead: 'Verstuur de lijst', text: 'naar je leverancier per e-mail, met de pdf in de bijlage.' },
                            { lead: 'Geen leverancier?', text: 'Kies er een in de gele balk bovenaan, dan is de bestelling compleet.' },
                        ],
                    }}
                />

                {vakjeOnbekend && (
                    <Melding actie={<Link href="/verkoop/webshop">Naar Webshop</Link>}>
                        Dit vakje heeft nog geen event: de orders zijn nog niet geplaatst. Klik bij Webshop op Plaats opnieuw. Hieronder staat de gewone lijst.
                    </Melding>
                )}

                {(opWinkel ? summary.winkel_leesfout : summary.keuken_leesfout) && (
                    <Melding>Niet alles kon gelezen worden, dus deze lijst kan te kort zijn of verkeerde aantallen hebben. Bestel hier nu niet van; herlaad de pagina.</Melding>
                )}

                {!summary.vakje && (
                    <Tabs
                        label="Bestellijst van"
                        actief={opWinkel ? 'winkel' : 'keuken'}
                        opties={[
                            { id: 'keuken', label: 'Keuken', href: '/inkoop' },
                            { id: 'winkel', label: 'Winkel', href: '/winkel/bestellijst' },
                        ]}
                    />
                )}

                {oud && <Melding actie={<Link href="/inkoop#onderweg">Bekijk Onderweg</Link>}>{oud}</Melding>}

                {zonder.length > 0 && (
                    <Melding actie={<a href="#zonder-aantal">Bekijk ze</a>}>
                        {zonder.length === 1 ? 'Eén ingrediënt staat onderaan zonder aantal: het is nog nooit geteld.' : `${zonder.length} ingrediënten staan onderaan zonder aantal: ze zijn nog nooit geteld.`}
                    </Melding>
                )}

                <InkoopLijst
                    initialSummary={summary}
                    leveranciers={leveranciers}
                    events_count={events_count}
                    has_menu_items={has_menu_items}
                    letOp={letOp}
                    plek={plek}
                />

                {zonder.length > 0 && <ZonderAantal regels={zonder} leveranciers={leveranciers} vakje={summary.vakje?.sleutel ?? null} />}

                {!summary.vakje && <OntvangstSectie orders={sentOrders} vandaag={vandaag} />}
            </Werkblad>
        </RequireTier>
    );
}
