'use client';
/**
 * InkoopLijst — hoofd-component van /inkoop (bucket D · P0-2)
 * ───────────────────────────────────────────────────────────
 * Vervangt het oude tab-systeem (leveranciers/bonnen/archief) door één
 * focus: "Wat moet ik bestellen om mijn minimale voorraad op peil te houden én de
 * events komende 14 dagen te kunnen koken, per leverancier?".
 *
 * Per leverancier-card:
 *   - header: naam · type · items-count · €totaal · deadline-pill · bel-link
 *   - rij per ingredient: naam · inline qty-edit (debounce 500ms → updateOverride)
 *     · prijs · totaal · "x" om te verwijderen · "shuffle" om ander leverancier te kiezen
 *   - footer: [Edit lijst] [PDF preview] [Verstuur naar X] of [Print + Bel]
 *
 * Optimistic UI via useOptimistic: qty-edit verschijnt direct in het scherm
 * en wordt geldig zodra de server bevestigt; bij error revert + toast.
 */
import {
    useCallback,
    useEffect,
    useMemo,
    useOptimistic,
    useRef,
    useState,
    useTransition,
} from 'react';
import {
    ShoppingCart,
    Truck,
    Store,
    Clock,
    Phone,
    FileText,
    Send,
    X,
    AlertTriangle,
    Loader2,
    Pencil,
    Printer,
    Repeat2,
    ChevronDown,
    ChevronRight,
    ExternalLink,
    Link2,
    Filter,
    CalendarDays,
    Check,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/ConfirmDialog';
import InkoopEmpty from './InkoopEmpty';
import { Leeg } from '@/components/werkblad/Werkblad';
import MissingSupplierBanner from './MissingSupplierBanner';
import { formatEur } from '@/lib/format';

import {
    updateOverrideAction,
    sendOrderToSupplierAction,
    markeerBesteldAction,
    linkSupplierProductAction,
} from '../actions';
import type {
    BestelvoorstelSummary,
    BestelvoorstelLeverancier,
    BestelvoorstelItem,
} from '@/lib/dal/bestelvoorstel';

interface InkoopLijstProps {
    initialSummary: BestelvoorstelSummary;
    leveranciers: Array<{ id: number; naam: string; type: string; email: string | null; tel: string | null }>;
    events_count: number;
    has_menu_items: boolean;
    /** "Mee met de volgende bestelling" vanuit een webshop-vakje: markeer de regels van dat vakje. */
    letOp?: { label: string; datum: string; eventIds: number[] } | null;
    plek: 'keuken' | 'winkel';
}

export default function InkoopLijst(props: InkoopLijstProps) {
    const router = useRouter();
    const showToast = useToast();
    const summary = props.initialSummary;
    const [pdfPreviewFor, setPdfPreviewFor] = useState<BestelvoorstelLeverancier | null>(null);

    // Optimistic state — voor inline qty-edit/remove flow.
    type Patch =
        | { kind: 'qty'; inventory_id: number; qty: number }
        | { kind: 'remove'; inventory_id: number }
        | { kind: 'move'; inventory_id: number; to_leverancier_id: number }
        | { kind: 'reset_qty'; inventory_id: number };
    const [optimisticSummary, applyPatch] = useOptimistic<BestelvoorstelSummary, Patch>(
        summary,
        function (state, patch) {
            const next: BestelvoorstelSummary = {
                ...state,
                per_leverancier: state.per_leverancier.map(function (lev) {
                    return { ...lev, items: lev.items.map(function (it) { return { ...it }; }) };
                }),
            };
            if (patch.kind === 'qty') {
                next.per_leverancier.forEach(function (lev) {
                    lev.items.forEach(function (it) {
                        if (it.inventory_id === patch.inventory_id) {
                            it.qty = patch.qty;
                            if (it.unit_price_eur != null) {
                                it.est_total_eur = Math.round(patch.qty * it.unit_price_eur * 100) / 100;
                            }
                            it.override_applied = true;
                        }
                    });
                    lev.subtotal_eur = Math.round(
                        lev.items.reduce((s, it) => s + it.est_total_eur, 0) * 100,
                    ) / 100;
                });
            } else if (patch.kind === 'remove') {
                next.per_leverancier.forEach(function (lev) {
                    lev.items = lev.items.filter(function (it) { return it.inventory_id !== patch.inventory_id; });
                    lev.subtotal_incomplete = lev.items.some(function (it) { return it.price_unknown; });
                    lev.subtotal_eur = Math.round(
                        lev.items.reduce((s, it) => s + it.est_total_eur, 0) * 100,
                    ) / 100;
                });
                next.per_leverancier = next.per_leverancier.filter(function (l) { return l.items.length > 0; });
            } else if (patch.kind === 'reset_qty') {
                next.per_leverancier.forEach(function (lev) {
                    lev.items.forEach(function (it) {
                        if (it.inventory_id === patch.inventory_id) {
                            it.qty = it.original_qty;
                            if (it.unit_price_eur != null) {
                                it.est_total_eur = Math.round(it.original_qty * it.unit_price_eur * 100) / 100;
                            }
                            it.override_applied = false;
                        }
                    });
                });
            }
            const totalItems = next.per_leverancier.reduce((s, l) => s + l.items.length, 0);
            const totalEur = next.per_leverancier.reduce((s, l) => s + l.subtotal_eur, 0);
            next.totals = { ...state.totals, items_total: totalItems, estimated_total_eur: Math.round(totalEur * 100) / 100 };
            return next;
        },
    );

    // Banner data berekenen.
    const unboundItems = useMemo(function () {
        const unknown = optimisticSummary.per_leverancier.find(function (l) { return l.leverancier_id == null; });
        return unknown
            ? unknown.items.map(function (it) { return { ...it, _orig_leverancier_id: null as null | number }; })
            : [];
    }, [optimisticSummary.per_leverancier]);

    const knownBuckets = optimisticSummary.per_leverancier.filter(function (l) { return l.leverancier_id != null; });

    const vakje = optimisticSummary.vakje;
    /* Staat er iets zonder aantal, dan is "je voorraad dekt alles" niet waar. */
    const zonderAantal = (optimisticSummary.keuken_zonder_aantal?.length ?? 0) > 0;
    const letOpIds = useMemo(function () { return new Set(props.letOp?.eventIds ?? []); }, [props.letOp]);
    const letOpTreffers = useMemo(function () {
        if (letOpIds.size === 0) return 0;
        return optimisticSummary.per_leverancier.reduce(function (s, l) {
            return s + l.items.filter(function (it) { return it.events.some(function (e) { return letOpIds.has(e.event_id); }); }).length;
        }, 0);
    }, [optimisticSummary, letOpIds]);

    // Lege-state pad.
    if (
        optimisticSummary.per_leverancier.length === 0
        && optimisticSummary.unmatched_ingredients.length === 0
    ) {
        if (zonderAantal) return vakje ? <VakjeStrook vakje={vakje} /> : null;
        if (vakje) {
            return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    <VakjeStrook vakje={vakje} />
                    <div style={{ padding: 24, borderRadius: 14, background: 'var(--card)', border: '1px solid var(--border)', color: 'var(--muted)', fontSize: 14 }}>
                        Niets te bestellen. Alles voor dit vakje is op voorraad{optimisticSummary.door_onderweg.length > 0 ? ' of al onderweg' : ''}, of de artikelen zijn nog niet aan een gerecht of voorraad-item gekoppeld (zie <Link href="/verkoop/webshop#artikelen" style={{ color: 'var(--brand-gold)' }}>Webshop · Artikelen</Link>).
                    </div>
                </div>
            );
        }
        if (props.plek === 'winkel') {
            return (
                <div className="wb-lijst">
                    <Leeg
                        icoon={<ShoppingCart size={20} />}
                        titel="Niets te bestellen voor de winkel"
                        tekst="Zet een product op de lijst met Bestellen in de lade, of vul bij Bestelinstellingen een minimum in."
                        actie={<Link href="/voorraad/winkel" className="btn btn-brand">Naar Assortiment</Link>}
                    />
                </div>
            );
        }
        return (
            <InkoopEmpty
                eventsInWindow={props.events_count}
                hasMenuItems={props.has_menu_items}
                onderweg={optimisticSummary.door_onderweg.length > 0}
            />
        );
    }

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {vakje && <VakjeStrook vakje={vakje} />}
            {props.letOp && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderRadius: 12, border: '1px solid rgba(234,183,80,.4)', background: 'rgba(234,183,80,.08)', fontSize: 13 }}>
                    <Filter size={15} style={{ color: 'var(--brand-gold)', flexShrink: 0 }} />
                    <span style={{ flex: 1, minWidth: 0 }}>
                        <b>{props.letOp.label}</b>{' '}
                        {letOpTreffers > 0
                            ? (letOpTreffers === 1 ? '— 1 regel van dit vakje staat op de lijst en is gemarkeerd.' : `— ${letOpTreffers} regels van dit vakje staan op de lijst en zijn gemarkeerd.`)
                            : `— staat nog niet op deze lijst: de dag valt buiten de ${optimisticSummary.totals.window_days} dagen, of alles is al op voorraad.`}
                    </span>
                    <Link href="/verkoop/webshop" className="btn btn-ghost btn-sm">Terug naar het vakje</Link>
                </div>
            )}
            {!vakje && <WinkelKeuzeBalk summary={optimisticSummary} />}
            <Header summary={optimisticSummary} />

            <MissingSupplierBanner
                unboundItems={unboundItems}
                unmatchedIngredients={optimisticSummary.unmatched_ingredients}
                leveranciers={props.leveranciers}
                onAssigned={() => router.refresh()}
            />

            {knownBuckets.length === 0 && unboundItems.length === 0 && !zonderAantal
                ? (
                    <InkoopEmpty
                        eventsInWindow={props.events_count}
                        hasMenuItems={props.has_menu_items}
                        onderweg={optimisticSummary.door_onderweg.length > 0}
                    />
                )
                : null}

            {knownBuckets.map(function (bucket) {
                return (
                    <SupplierCard
                        key={String(bucket.leverancier_id)}
                        bucket={bucket}
                        leveranciers={props.leveranciers}
                        applyPatch={applyPatch}
                        onPDF={() => setPdfPreviewFor(bucket)}
                        onAfterSend={() => router.refresh()}
                        letOpIds={letOpIds}
                        winkelId={optimisticSummary.winkel?.id ?? null}
                    />
                );
            })}

            {optimisticSummary.winkel && optimisticSummary.niet_bij_winkel.length > 0 && (
                <NietBijWinkel summary={optimisticSummary} />
            )}

            {vakje && (
                <VakjeKeuze
                    vakje={vakje}
                    buckets={knownBuckets}
                    onVerstuurd={() => router.refresh()}
                    showToast={showToast}
                />
            )}

            {pdfPreviewFor && (
                <PdfPreviewModal
                    bucket={pdfPreviewFor}
                    winkelId={optimisticSummary.winkel?.id ?? null}
                    onClose={() => setPdfPreviewFor(null)}
                    onAfterSend={function () {
                        setPdfPreviewFor(null);
                        router.refresh();
                    }}
                    showToast={showToast}
                />
            )}
        </div>
    );
}

/* ── Webshop-vakje (docs/webshop-beheer-bouwplan.md §4.5) ─────────────────── */

function VakjeStrook({ vakje }: { vakje: NonNullable<BestelvoorstelSummary['vakje']> }) {
    return (
        <div style={{
            display: 'flex', alignItems: 'center', gap: 14, padding: '12px 16px', borderRadius: 12,
            border: '1px solid rgba(234,183,80,.4)', background: 'rgba(234,183,80,.08)',
        }}>
            <Filter size={16} style={{ color: 'var(--brand-gold)', flexShrink: 0 }} />
            <div style={{ flex: 1, minWidth: 0, fontSize: 14 }}>
                <span style={{ fontWeight: 600 }}>Inkoop voor {vakje.label}</span>
                <span style={{ color: 'var(--muted)' }}> · alleen wat dit vakje nodig heeft, zonder je minimale voorraad</span>
            </div>
            <Link href="/verkoop/webshop" className="btn btn-ghost" style={{ whiteSpace: 'nowrap' }}>Terug naar het vakje</Link>
        </div>
    );
}

/* De twee keuzes onderaan een vakje-lijst. "Mee met de volgende bestelling" is
   een link: het vakje telt al mee op de gewone lijst zodra het in het venster
   valt. "Bestel alleen dit" verstuurt élke leverancier-bestelling van dit vakje
   achter elkaar, met dezelfde actie als de losse Verstuur-knop. */
function VakjeKeuze({ vakje, buckets, onVerstuurd, showToast }: {
    vakje: NonNullable<BestelvoorstelSummary['vakje']>;
    buckets: BestelvoorstelLeverancier[];
    onVerstuurd: () => void;
    showToast: (msg: any, type?: any) => void;
}) {
    const confirm = useConfirm();
    const [isPending, startTransition] = useTransition();
    const verstuurbaar = buckets.filter(function (b) { return b.concept_order_id && b.leverancier_email && b.items.length > 0; });
    const handmatig = buckets.filter(function (b) { return b.items.length > 0 && !b.leverancier_email; });
    const zonderPrijs = buckets.reduce(function (s, b) { return s + b.items.filter(function (it) { return it.price_unknown; }).length; }, 0);
    const vanaf = (function () {
        const d = new Date(vakje.datum + 'T00:00:00');
        d.setDate(d.getDate() - 14);
        return d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' });
    })();

    async function bestelAlleenDit() {
        const ok = await confirm({
            title: `${verstuurbaar.length} ${verstuurbaar.length === 1 ? 'bestelling' : 'bestellingen'} versturen voor ${vakje.label}?`,
            description: `${verstuurbaar.map(function (b) { return `${b.leverancier_naam} (${bedragTekst(b.subtotal_eur, b.items)})`; }).join(', ')}. Elke leverancier krijgt een e-mail met PDF. De vaste ronde blijft zoals hij is.${handmatig.length ? ` ${handmatig.map(function (b) { return b.leverancier_naam; }).join(', ')} heeft geen e-mailadres: die haal je zelf via de PDF.` : ''}`,
            confirmText: 'Bestel alleen dit',
        });
        if (!ok) return;
        startTransition(async function () {
            const gelukt: string[] = [];
            const mislukt: string[] = [];
            for (const b of verstuurbaar) {
                let res = await sendOrderToSupplierAction({ concept_order_id: b.concept_order_id!, winkel_id: null });
                if (!res.ok && res.misschien_weg && await confirm({ title: `Toch versturen naar ${b.leverancier_naam}?`, description: res.error, confirmText: 'Toch versturen' })) {
                    res = await sendOrderToSupplierAction({ concept_order_id: b.concept_order_id!, winkel_id: null, toch: true });
                }
                if (res.ok && res.email_delivered) gelukt.push(`${b.leverancier_naam} (${res.ordernummer})`);
                else if (res.ok) mislukt.push(`${b.leverancier_naam}: de mail ging niet weg`);
                else mislukt.push(`${b.leverancier_naam}: ${res.error || 'onbekend'}`);
            }
            if (gelukt.length) showToast(`Verstuurd: ${gelukt.join(' · ')}`, mislukt.length ? 'warning' : 'success');
            if (mislukt.length) showToast(`Niet verstuurd — ${mislukt.join(' · ')}`, 'error');
            onVerstuurd();
        });
    }

    const kaart: React.CSSProperties = { padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 12, borderRadius: 14, background: 'var(--card)', border: '1px solid var(--border)' };
    return (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12 }}>
            <div style={kaart}>
                <div>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>Mee met de volgende bestelling</div>
                    <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 4, textWrap: 'pretty' }}>
                        {vakje.buiten_venster ? `Staat vanaf ${vanaf} vanzelf op de lijst. Je hoeft nu niets te doen.` : 'Staat al op de gewone lijst, bij je vaste leveranciers. Je hoeft nu niets te doen.'}
                    </div>
                </div>
                <Link href={`/inkoop?let=${encodeURIComponent(vakje.sleutel)}`} className="btn btn-ghost" style={{ alignSelf: 'flex-start' }}>
                    <CalendarDays size={14} /> Bekijk de gewone lijst
                </Link>
            </div>
            <div style={kaart}>
                <div>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>Bestel alleen dit</div>
                    <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 4, textWrap: 'pretty' }}>
                        {verstuurbaar.length === 0
                            ? (handmatig.length ? 'Geen leverancier met e-mailadres — haal het zelf via de PDF per leverancier.' : 'Niets te versturen.')
                            : `${verstuurbaar.length} losse ${verstuurbaar.length === 1 ? 'bestelling' : 'bestellingen'}, nu verstuurd. De vaste ronde blijft zoals hij is.`}
                    </div>
                </div>
                <button type="button" className="btn btn-brand" style={{ alignSelf: 'flex-start' }} disabled={isPending || verstuurbaar.length === 0} onClick={bestelAlleenDit}>
                    <Send size={14} /> {isPending ? 'Versturen…' : 'Bestel alleen dit'}
                </button>
                {zonderPrijs > 0 && (
                    <div style={{ fontSize: 12, color: 'var(--amber, #f59e0b)', display: 'flex', gap: 6, alignItems: 'center' }}>
                        <AlertTriangle size={12} /> {zonderPrijs} {zonderPrijs === 1 ? 'regel' : 'regels'} zonder prijs — telt niet mee in het totaal
                    </div>
                )}
            </div>
        </div>
    );
}

/* "Vandaag naar de …": één winkel voor de hele ronde (golf 3, docs/
   leveranciersvoorkeur-plan.md). De knoppen zijn de leveranciers met een
   voorkeur-rang; "Zoals gekoppeld" = elk item bij zijn vaste leverancier.
   De keuze staat in de URL, dus herladen of delen geeft dezelfde lijst. */
function WinkelKeuzeBalk({ summary }: { summary: BestelvoorstelSummary }) {
    const router = useRouter();
    if (summary.winkel_keuzes.length === 0) return null;
    const actief = summary.winkel?.id ?? null;
    const knop = (id: number | null, label: string, sub: string | null) => {
        const on = actief === id;
        return (
            <button
                key={String(id)}
                type="button"
                onClick={() => router.push(id == null ? '/inkoop' : `/inkoop?winkel=${id}`)}
                aria-pressed={on}
                style={{
                    display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 1,
                    padding: '8px 14px', borderRadius: 10, cursor: 'pointer', fontFamily: 'inherit',
                    background: on ? 'rgba(234,183,80,.10)' : 'transparent',
                    border: on ? '1px solid rgba(234,183,80,.35)' : '1px solid var(--border)',
                    color: on ? 'var(--brand, #eab750)' : 'var(--text)',
                }}
            >
                <span style={{ fontSize: 13, fontWeight: 600 }}>{label}</span>
                {sub && <span style={{ fontSize: 11, color: 'var(--muted)' }}>{sub}</span>}
            </button>
        );
    };
    return (
        <div style={{
            display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
            padding: '10px 14px', borderRadius: 'var(--radius-md, 12px)',
            background: 'var(--card)', border: '1px solid var(--border)',
        }}>
            <Store size={16} style={{ color: 'var(--muted)' }} />
            <span style={{ fontSize: 12, color: 'var(--muted)', marginRight: 4 }}>Bestellen bij</span>
            {knop(null, 'Zoals gekoppeld', 'elk item bij zijn vaste leverancier')}
            {summary.winkel_keuzes.map((k) => knop(k.id, k.naam, k.rang === 1 ? 'rekent ook de kostprijs' : `${k.rang}e keus`))}
            {summary.winkel && (
                <span style={{ fontSize: 12, color: 'var(--muted)', marginLeft: 'auto' }}>
                    Alles voor deze ronde naar {summary.winkel.naam}; je vaste koppelingen blijven staan.
                </span>
            )}
        </div>
    );
}

/* Wat de gekozen winkel niet heeft. Die regels blijven bij hun vaste
   leverancier — zet de balk terug op "Zoals gekoppeld" om ze daar te bestellen. */
function NietBijWinkel({ summary }: { summary: BestelvoorstelSummary }) {
    const items = summary.niet_bij_winkel;
    const naam = summary.winkel?.naam ?? 'deze winkel';
    return (
        <article style={{
            background: 'var(--card)', border: '1px solid rgba(239,68,68,.25)',
            borderRadius: 'var(--radius-lg, 14px)', overflow: 'hidden',
        }}>
            <div style={{ padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 14, borderBottom: '1px solid var(--border)' }}>
                <div style={{
                    width: 40, height: 40, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center',
                    background: 'rgba(239,68,68,.08)', border: '1px solid rgba(239,68,68,.22)', color: 'var(--red, #ef4444)', flexShrink: 0,
                }}>
                    <AlertTriangle size={18} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 16, fontWeight: 600 }}>Niet bij {naam} ({items.length})</div>
                    <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3 }}>
                        Niet gevonden in de catalogus van {naam}. Deze regels blijven bij hun vaste leverancier — kies bovenaan “Zoals gekoppeld” om ze daar te bestellen, of koppel ze aan een {naam}-product onder Leveranciers.
                    </div>
                </div>
            </div>
            <div>
                {items.map((it, i) => (
                    <div key={it.winkel_product_id ?? it.inventory_id} style={{
                        display: 'flex', alignItems: 'center', gap: 12, padding: '10px 18px',
                        borderBottom: i === items.length - 1 ? 'none' : '1px solid var(--border)', fontSize: 13,
                    }}>
                        <span style={{ fontWeight: 600, flex: 1, minWidth: 0 }}>{it.naam}</span>
                        <span style={{ color: 'var(--muted)', fontVariantNumeric: 'tabular-nums' }}>{fmtQty(it.qty, it.unit)}</span>
                        <span style={{ color: 'var(--muted)', fontSize: 12 }}>
                            → {it.vaste_leverancier_naam ?? 'nog te kiezen'}
                        </span>
                    </div>
                ))}
            </div>
        </article>
    );
}

/* Mist er een prijs, dan is het bedrag niet het totaal: dat staat er dan bij. */
const aantalZonderPrijs = (items: BestelvoorstelItem[]) => items.filter(function (it) { return it.price_unknown; }).length;
function bedragTekst(eur: number, items: BestelvoorstelItem[]): string {
    const zonder = aantalZonderPrijs(items);
    if (!zonder) return formatEur(eur);
    return zonder === items.length ? 'prijs niet bekend' : `minstens ${formatEur(eur)}, ${zonder} zonder prijs`;
}

function Header({ summary }: { summary: BestelvoorstelSummary }) {
    const zonder = aantalZonderPrijs(summary.per_leverancier.flatMap(function (l) { return l.items; }));
    return (
        <div
            style={{
                display: 'flex',
                gap: 12,
                flexWrap: 'wrap',
            }}
        >
            <KpiTile icon={<ShoppingCart size={17} />} value={summary.totals.items_total} sub="items te bestellen" />
            <KpiTile icon={<Truck size={17} />} value={summary.totals.leveranciers_count} sub="leveranciers" />
            <KpiTile
                icon={<span style={{ fontSize: 16, fontWeight: 700 }}>€</span>}
                value={zonder === summary.totals.items_total && zonder > 0 ? 'Onbekend' : `${zonder ? 'minstens ' : ''}${formatEur(summary.totals.estimated_total_eur)}`}
                sub={`${summary.vakje ? 'geschat · dit vakje' : `geschat · volgende ${summary.totals.window_days}d`}${zonder ? ` · ${zonder} zonder prijs` : ''}`}
            />
        </div>
    );
}

function KpiTile({ icon, value, sub }: { icon: React.ReactNode; value: React.ReactNode; sub: string }) {
    return (
        <div
            style={{
                flex: 1,
                minWidth: 180,
                display: 'flex',
                alignItems: 'center',
                gap: 14,
                padding: '14px 18px',
                borderRadius: 'var(--radius-md, 12px)',
                background: 'var(--card)',
                border: '1px solid var(--border)',
            }}
        >
            <div
                style={{
                    width: 38,
                    height: 38,
                    borderRadius: 10,
                    background: 'var(--brand-tint-subtle, rgba(234,183,80,.08))',
                    border: '1px solid var(--brand-tint-border, rgba(234,183,80,.2))',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--brand-gold, #eab750)',
                    flexShrink: 0,
                }}
            >
                {icon}
            </div>
            <div>
                <div style={{ fontSize: 22, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
                <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 1 }}>{sub}</div>
            </div>
        </div>
    );
}

interface SupplierCardProps {
    bucket: BestelvoorstelLeverancier;
    leveranciers: Array<{ id: number; naam: string; type: string; email: string | null; tel: string | null }>;
    applyPatch: (patch: any) => void;
    onPDF: () => void;
    onAfterSend: () => void;
    /** Event-id's (of pseudo-id's van een webshop-dag) waarvan de regels gemarkeerd worden. */
    letOpIds?: Set<number>;
    /** De winkel waar deze ronde alles heen gaat; bepaalt mee welke regels er op de lijst staan. */
    winkelId: number | null;
}

function SupplierCard({ bucket, leveranciers, applyPatch, onPDF, onAfterSend, letOpIds, winkelId }: SupplierCardProps) {
    const isManual = !bucket.leverancier_email;
    const showToast = useToast();
    const [besteldBezig, startBesteld] = useTransition();
    const markeerBesteld = () => startBesteld(async function () {
        const res = await markeerBesteldAction({ concept_order_id: bucket.concept_order_id, winkel_id: winkelId, gezien: bucket.items.map(function (it) { return { id: String(it.winkel_product_id ?? it.inventory_id), aantal: it.qty }; }) });
        if (res.ok === false) { showToast(res.error, 'error'); onAfterSend(); return; }
        showToast(`Besteld bij ${bucket.leverancier_naam}. Het staat nu onder Onderweg.`, 'success');
        onAfterSend();
    });
    const earliestEventDate = useMemo(function () {
        const dates = bucket.items.flatMap(function (it) { return it.events.map(function (e) { return e.event_date; }); });
        if (dates.length === 0) return null;
        return dates.sort()[0];
    }, [bucket.items]);

    /* Bestel-vóór-deadline = eerste event − levertijd van DEZE leverancier. Is de
       levertijd niet ingevuld, dan staat dat er en geen verzonnen dag. */
    const deadlinePill = useMemo(function () {
        if (!earliestEventDate) return null;
        const lead = bucket.lead_time_days;
        if (lead == null) return { text: 'levertijd niet ingevuld', urgent: false, imperative: true };
        const orderBy = new Date(earliestEventDate + 'T00:00:00');
        orderBy.setDate(orderBy.getDate() - lead);
        const diff = Math.ceil((orderBy.getTime() - new Date().getTime()) / 86400000);
        if (diff <= 0) return { text: 'nu bestellen', urgent: true, imperative: true };
        if (diff <= 2) return { text: `over ${diff}d`, urgent: true };
        if (diff <= 7) return { text: `over ${diff}d`, urgent: false };
        return { text: orderBy.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }), urgent: false };
    }, [earliestEventDate, bucket.lead_time_days]);

    return (
        <article
            style={{
                background: 'var(--card)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-lg, 14px)',
                overflow: 'hidden',
            }}
        >
            {/* Header */}
            <div
                style={{
                    padding: '14px 18px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 14,
                    borderBottom: '1px solid var(--border)',
                }}
            >
                <div
                    style={{
                        width: 40,
                        height: 40,
                        borderRadius: 10,
                        background: isManual ? 'rgba(239,68,68,.08)' : 'rgba(234,183,80,.10)',
                        border: isManual ? '1px solid rgba(239,68,68,.22)' : '1px solid rgba(234,183,80,.22)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: isManual ? 'var(--red, #ef4444)' : 'var(--brand, #eab750)',
                        flexShrink: 0,
                    }}
                >
                    {isManual ? <Store size={18} /> : <ShoppingCart size={18} />}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 16, fontWeight: 600 }}>{bucket.leverancier_naam}</div>
                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            marginTop: 3,
                            fontSize: 12,
                            color: 'var(--muted)',
                            flexWrap: 'wrap',
                        }}
                    >
                        <span>{bucket.items.length} item{bucket.items.length === 1 ? '' : 's'}</span>
                        <span>·</span>
                        <span style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--text)' }}>
                            {bedragTekst(bucket.subtotal_eur, bucket.items)}
                        </span>
                        {deadlinePill && (
                            <>
                                <span>·</span>
                                <span
                                    style={{
                                        color: deadlinePill.urgent ? 'var(--amber, #f59e0b)' : 'var(--muted)',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 4,
                                    }}
                                >
                                    <Clock size={11} /> {deadlinePill.imperative ? deadlinePill.text : `bestel vóór ${deadlinePill.text}`}
                                </span>
                            </>
                        )}
                        {bucket.leverancier_phone && (
                            <>
                                <span>·</span>
                                <a
                                    href={`tel:${bucket.leverancier_phone.replace(/[^+\d]/g, '')}`}
                                    style={{
                                        color: 'var(--cyan, #06b6d4)',
                                        textDecoration: 'none',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 4,
                                    }}
                                >
                                    <Phone size={11} /> {bucket.leverancier_phone}
                                </a>
                            </>
                        )}
                    </div>
                </div>
                {isManual && (
                    <span
                        style={{
                            fontSize: 10,
                            padding: '4px 10px',
                            borderRadius: 999,
                            background: 'rgba(239,68,68,.12)',
                            color: 'var(--red, #ef4444)',
                            fontWeight: 700,
                            letterSpacing: 0.4,
                            textTransform: 'uppercase',
                        }}
                    >
                        Handmatig
                    </span>
                )}
            </div>

            {/* Items */}
            <div>
                {bucket.items.map(function (item, idx) {
                    if (item.plek === 'winkel') {
                        return <WinkelItemRow key={'w-' + item.winkel_product_id} item={item} isLast={idx === bucket.items.length - 1} />;
                    }
                    return (
                        <ItemRow
                            key={item.inventory_id}
                            item={item}
                            bucket={bucket}
                            otherSuppliers={leveranciers.filter(function (l) { return l.id !== bucket.leverancier_id; })}
                            isLast={idx === bucket.items.length - 1}
                            applyPatch={applyPatch}
                            letOp={!!letOpIds && letOpIds.size > 0 && item.events.some(function (e) { return letOpIds.has(e.event_id); })}
                        />
                    );
                })}
            </div>

            {/* Footer */}
            <div
                style={{
                    padding: '12px 18px',
                    borderTop: '1px solid var(--border)',
                    background: 'color-mix(in srgb, var(--text) 2%, transparent)',
                    display: 'flex',
                    gap: 8,
                    flexWrap: 'wrap',
                    alignItems: 'center',
                }}
            >
                <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={onPDF}
                    aria-label="Open PDF-preview"
                >
                    <FileText size={14} /> PDF preview
                </button>
                <button type="button" className={isManual ? 'btn btn-brand btn-sm' : 'btn btn-ghost btn-sm'} style={isManual ? { order: 2 } : undefined}
                    disabled={besteldBezig || !bucket.concept_order_id} onClick={markeerBesteld}>
                    <Check size={14} /> Ik heb dit besteld
                </button>
                {isManual ? (
                    <>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={onPDF}>
                            <Printer size={14} /> Print
                        </button>
                        {bucket.leverancier_phone && (
                            <a
                                href={`tel:${bucket.leverancier_phone.replace(/[^+\d]/g, '')}`}
                                className="btn btn-ghost btn-sm"
                                style={{ marginLeft: 'auto', textDecoration: 'none' }}
                            >
                                <Phone size={14} /> Bel met lijst
                            </a>
                        )}
                    </>
                ) : (
                    <button
                        type="button"
                        className="btn btn-brand btn-sm"
                        onClick={onPDF}
                        style={{ marginLeft: 'auto' }}
                        disabled={!bucket.concept_order_id}
                    >
                        <Send size={14} /> Verstuur naar {firstWord(bucket.leverancier_naam)}
                    </button>
                )}
            </div>
        </article>
    );
}

function firstWord(s: string): string {
    return (s || '').split(/\s+/)[0] || s;
}

interface ItemRowProps {
    item: BestelvoorstelItem;
    bucket: BestelvoorstelLeverancier;
    otherSuppliers: Array<{ id: number; naam: string }>;
    isLast: boolean;
    applyPatch: (patch: any) => void;
    /** Gemarkeerd: deze regel hoort bij het vakje waar je vandaan kwam. */
    letOp?: boolean;
}

/* Een winkelregel (docs/voorraad-bouwplan.md "Winkel bestellen"): het minimum
   en de besteleenheid van het winkelproduct bepalen het aantal. Aanpassen doe
   je bij het product zelf; bij ontvangst gaat het naar de winkelvoorraad. */
function WinkelItemRow({ item, isLast }: { item: BestelvoorstelItem; isLast: boolean }) {
    /* De regel waarom staat er altijd (Voorraad aan, V4): "7 st. vrij · minimum 10 st. · aanvullen tot 30 st. → … → 1 krat (24)". */
    return (
        <div style={{ padding: '12px 18px', borderBottom: isLast ? 'none' : '1px solid var(--border)', fontSize: 13 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                                <span style={{ fontWeight: 600, flex: 1, minWidth: 140 }}>{item.naam}</span>
                <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{item.pack_label ?? fmtQty(item.qty, item.unit)}</span>
                <span style={{ color: 'var(--muted)', fontVariantNumeric: 'tabular-nums', minWidth: 70, textAlign: 'right' }}>{item.price_unknown ? 'prijs ?' : formatEur(item.est_total_eur)}</span>
                <Link href={`/voorraad/winkel?product=${item.winkel_product_id}`} style={{ color: 'var(--brand)', fontSize: 12 }}>aanpassen</Link>
            </div>
            {item.uitleg && <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>{item.uitleg}</div>}
            {item.rounding_reason === 'no_pack' && <div style={{ fontSize: 12, color: 'var(--brand-gold, #eab750)', marginTop: 4 }}>Besteleenheid nog niet ingevuld: nu 1-op-1. Vul hem in bij het product (krat, doos, wiel).</div>}
        </div>
    );
}

function ItemRow({ item, bucket, otherSuppliers, isLast, applyPatch, letOp }: ItemRowProps) {
    const showToast = useToast();
    const [editing, setEditing] = useState(false);
    const [qtyDraft, setQtyDraft] = useState(item.qty);
    const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [isPending, startTransition] = useTransition();
    const [showAlt, setShowAlt] = useState(false);
    const [showWhy, setShowWhy] = useState(false);
    // Koppel-helper: suggesties uit de gesynct catalogus, jij bevestigt.
    const router = useRouter();
    const [showLink, setShowLink] = useState(false);
    const [suggestions, setSuggestions] = useState<any[] | null>(null);
    const [loadingSug, setLoadingSug] = useState(false);
    const [linking, setLinking] = useState(false);

    useEffect(function () { setQtyDraft(item.qty); }, [item.qty]);

    async function openLink() {
        const next = !showLink;
        setShowLink(next);
        if (!next || suggestions !== null || !bucket.leverancier_id) return;
        setLoadingSug(true);
        try {
            const r = await fetch(`/api/leveranciers/${bucket.leverancier_id}/products?q=${encodeURIComponent(item.naam)}`);
            const d = await r.json();
            setSuggestions(((d.products || []) as any[]).slice(0, 6));
        } catch {
            setSuggestions([]);
        } finally {
            setLoadingSug(false);
        }
    }

    async function pickSupplierProduct(spId: number) {
        setLinking(true);
        const res = await linkSupplierProductAction({ inventory_id: item.inventory_id, supplier_product_id: spId });
        setLinking(false);
        if (!res.ok) { showToast(res.error || 'Koppelen mislukt', 'error'); return; }
        showToast('Gekoppeld — je kunt dit nu in 1 klik bestellen.', 'success');
        setShowLink(false);
        router.refresh();
    }

    function persistQty(nextQty: number) {
        if (!bucket.concept_order_id) {
            showToast('Order kon niet opgeslagen worden — herlaad pagina', 'error');
            return;
        }
        if (nextQty === item.original_qty) {
            // Reset terug naar berekende waarde.
            applyPatch({ kind: 'reset_qty', inventory_id: item.inventory_id });
            startTransition(async function () {
                await updateOverrideAction({
                    concept_order_id: bucket.concept_order_id!,
                    inventory_id: item.inventory_id,
                    override_qty: null,
                });
            });
            return;
        }
        applyPatch({ kind: 'qty', inventory_id: item.inventory_id, qty: nextQty });
        startTransition(async function () {
            const res = await updateOverrideAction({
                concept_order_id: bucket.concept_order_id!,
                inventory_id: item.inventory_id,
                override_qty: nextQty,
            });
            if (!res.ok) {
                showToast(res.error || 'Opslaan mislukt', 'error');
            }
        });
    }

    function onQtyChange(v: number) {
        setQtyDraft(v);
        if (debounceRef.current) clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(function () { persistQty(v); }, 500);
    }

    function commitNow() {
        if (debounceRef.current) clearTimeout(debounceRef.current);
        setEditing(false);
        if (qtyDraft !== item.qty) persistQty(qtyDraft);
    }

    function handleRemove() {
        if (!bucket.concept_order_id) return;
        applyPatch({ kind: 'remove', inventory_id: item.inventory_id });
        startTransition(async function () {
            const res = await updateOverrideAction({
                concept_order_id: bucket.concept_order_id!,
                inventory_id: item.inventory_id,
                removed: true,
            });
            if (!res.ok) showToast(res.error || 'Verwijderen mislukt', 'error');
        });
    }

    function handleMove(toLevId: number) {
        if (!bucket.concept_order_id) return;
        // We hebben de NIEUWE leverancier-order_id nodig zodra de override
        // door bestelvoorstel.ts in een andere bucket terechtkomt. Voor nu
        // updaten we op de huidige order — refresh() haalt de nieuwe state.
        startTransition(async function () {
            const res = await updateOverrideAction({
                concept_order_id: bucket.concept_order_id!,
                inventory_id: item.inventory_id,
                override_leverancier_id: toLevId,
            });
            if (!res.ok) showToast(res.error || 'Verplaatsen mislukt', 'error');
            else showToast('Verplaatst — pagina ververst', 'success');
            // We laten de optimistic state staan; router.refresh in parent regelt sync.
            setShowAlt(false);
        });
    }

    return (
        <div
            style={{
                padding: '12px 18px',
                borderBottom: isLast ? 'none' : '1px solid var(--border)',
                display: 'flex',
                alignItems: 'flex-start',
                gap: 14,
                opacity: isPending ? 0.7 : 1,
                transition: 'opacity .15s',
                boxShadow: letOp ? 'inset 3px 0 0 var(--brand-gold, #eab750)' : undefined,
                background: letOp ? 'rgba(234,183,80,.05)' : undefined,
            }}
        >
            <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 500, marginBottom: 4, display: 'flex', alignItems: 'center', gap: 8 }}>
                    {item.naam}
                    {item.override_applied && (
                        <span
                            title={`Berekend: ${item.original_qty} ${item.unit}`}
                            style={{
                                fontSize: 9,
                                padding: '2px 6px',
                                borderRadius: 999,
                                background: 'rgba(234,183,80,.12)',
                                color: 'var(--brand, #eab750)',
                                fontWeight: 700,
                                letterSpacing: 0.4,
                                textTransform: 'uppercase',
                            }}
                        >
                            aangepast
                        </span>
                    )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    {editing ? (
                        <input
                            type="number"
                            step={0.1}
                            min={0}
                            value={qtyDraft}
                            autoFocus
                            onChange={(e) => onQtyChange(Number(e.target.value))}
                            onBlur={commitNow}
                            onKeyDown={(e) => { if (e.key === 'Enter') commitNow(); }}
                            aria-label={`Aantal ${item.naam}`}
                            style={{
                                width: 80,
                                padding: '4px 8px',
                                borderRadius: 6,
                                border: '1px solid var(--brand)',
                                background: 'var(--bg-subtle, var(--card-solid))',
                                color: 'var(--text)',
                                fontSize: 13,
                                fontVariantNumeric: 'tabular-nums',
                            }}
                        />
                    ) : (
                        <button
                            type="button"
                            onClick={() => setEditing(true)}
                            aria-label={`Wijzig aantal ${item.naam}`}
                            style={{
                                fontSize: 13,
                                fontWeight: 600,
                                fontVariantNumeric: 'tabular-nums',
                                padding: '3px 10px',
                                borderRadius: 6,
                                background: item.override_applied ? 'rgba(234,183,80,.10)' : 'rgba(255,255,255,.04)',
                                border: item.override_applied
                                    ? '1px solid rgba(234,183,80,.3)'
                                    : '1px solid var(--border)',
                                cursor: 'text',
                                color: 'var(--text)',
                            }}
                        >
                            {fmtQty(qtyDraft, item.unit)}
                            <Pencil size={10} style={{ marginLeft: 6, opacity: 0.6 }} />
                        </button>
                    )}
                    <span style={{ fontSize: 12, color: 'var(--muted)' }}>×</span>
                    <span style={{ fontSize: 13, color: 'var(--muted)', fontVariantNumeric: 'tabular-nums' }}>
                        {item.unit_price_eur != null
                            ? `${fmtEur(item.unit_price_eur)}/${item.unit}`
                            : 'prijs onbekend'}
                    </span>
                    <span
                        style={{
                            fontSize: 14,
                            fontWeight: 600,
                            fontVariantNumeric: 'tabular-nums',
                            marginLeft: 'auto',
                            color: item.price_unknown ? 'var(--muted)' : undefined,
                        }}
                    >
                        {item.price_unknown ? 'n.t.b.' : fmtEur(item.est_total_eur)}
                    </span>
                </div>
                {item.winkel_product && item.winkel_product.name !== item.naam && (
                    <div style={{ marginTop: 5, fontSize: 11, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}
                        title={item.winkel_product.confidence === 'hoog' ? 'Op naam gevonden in de catalogus' : 'Twijfel — controleer dit product'}>
                        <span style={{
                            display: 'inline-block', width: 7, height: 7, borderRadius: 999,
                            background: item.winkel_product.confidence === 'hoog' ? 'var(--green, #22c55e)'
                                : item.winkel_product.confidence === 'middel' ? 'var(--brand, #eab750)' : 'var(--red, #ef4444)',
                        }} />
                        <span style={{ color: 'var(--muted)' }}>bij {firstWord(bucket.leverancier_naam)}:</span>
                        <span style={{ color: 'var(--text)' }}>{item.winkel_product.name}</span>
                        {item.price_source === 'catalogus' && <span style={{ color: 'var(--muted)' }}>· catalogusprijs</span>}
                    </div>
                )}
                {item.pack_label && (
                    <div style={{ marginTop: 5, fontSize: 11, color: 'var(--muted)', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <span>nodig {fmtQty(item.qty_needed, item.unit)}</span>
                        <span style={{ color: 'var(--border)' }}>→</span>
                        <span
                            style={{
                                padding: '1px 7px',
                                borderRadius: 999,
                                background: 'color-mix(in srgb, var(--text) 5%, transparent)',
                                border: '1px solid var(--border)',
                                fontWeight: 600,
                                color: 'var(--text)',
                            }}
                        >
                            {item.pack_label}
                        </span>
                    </div>
                )}
                {item.events.length > 0 && (
                    <div style={{ marginTop: 6, fontSize: 11, color: 'var(--muted)' }}>
                        ↳ {item.events.map(function (e) {
                            return `${shortDate(e.event_date)} · ${e.event_name}`;
                        }).join('  ·  ')}
                    </div>
                )}
                {/* Bestel-in-1-klik. Exact gekoppeld product → open de productpagina bij
                    de leverancier (boem, bestellen maar). Nog niet gekoppeld → zoek 'm in je
                    gesynchroniseerde catalogus (daar staat de prijs + een link naar de
                    leverancier, en je kunt 'm meteen koppelen). */}
                {item.product_url ? (
                    <a
                        href={item.product_url}
                        target="_blank"
                        rel="noreferrer"
                        title={`Opent de productpagina bij ${bucket.leverancier_naam} — leg daar ${item.packs ?? Math.max(1, Math.ceil(item.qty))}× in je mandje.`}
                        style={{
                            marginTop: 8, display: 'inline-flex', alignItems: 'center', gap: 7,
                            fontSize: 12.5, fontWeight: 700, padding: '7px 13px', borderRadius: 9,
                            background: 'var(--brand-tint-subtle, rgba(234,183,80,.08))',
                            border: '1px solid var(--brand-tint-border, rgba(234,183,80,.3))',
                            color: 'var(--brand, #eab750)', textDecoration: 'none', width: 'fit-content',
                        }}
                    >
                        <ShoppingCart size={13} /> Bestel {item.packs ?? Math.max(1, Math.ceil(item.qty))}× op {firstWord(bucket.leverancier_naam)}
                        <ExternalLink size={11} style={{ opacity: 0.7 }} />
                    </a>
                ) : bucket.leverancier_id != null ? (
                    <button
                        type="button"
                        onClick={openLink}
                        title={`Koppel "${item.naam}" aan een ${bucket.leverancier_naam}-product → daarna bestel je 't in 1 klik`}
                        style={{
                            marginTop: 8, display: 'inline-flex', alignItems: 'center', gap: 7,
                            fontSize: 12.5, fontWeight: 600, padding: '7px 13px', borderRadius: 9,
                            background: 'color-mix(in srgb, var(--text) 4%, transparent)', border: '1px solid var(--border)',
                            color: 'var(--text)', cursor: 'pointer', width: 'fit-content',
                        }}
                    >
                        <Link2 size={13} style={{ opacity: 0.8 }} /> Koppel aan {firstWord(bucket.leverancier_naam)}
                        {showLink ? <ChevronDown size={12} style={{ opacity: 0.6 }} /> : <ChevronRight size={12} style={{ opacity: 0.6 }} />}
                    </button>
                ) : null}
                {showLink && bucket.leverancier_id != null && (
                    <div style={{ marginTop: 8, padding: 12, background: 'color-mix(in srgb, var(--text) 3%, transparent)', border: '1px solid var(--border)', borderRadius: 10 }}>
                        <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 8 }}>
                            Kies het {bucket.leverancier_naam}-product voor <strong style={{ color: 'var(--text)' }}>{item.naam}</strong>:
                        </div>
                        {loadingSug ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--muted)', fontSize: 12, padding: '6px 0' }}>
                                <Loader2 size={13} className="animate-spin" /> Suggesties laden…
                            </div>
                        ) : suggestions && suggestions.length > 0 ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                {suggestions.map(function (s: any) {
                                    return (
                                        <button
                                            key={s.id}
                                            type="button"
                                            disabled={linking}
                                            onClick={() => pickSupplierProduct(s.id)}
                                            style={{
                                                display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
                                                textAlign: 'left', padding: '8px 10px', borderRadius: 8,
                                                background: 'var(--card-solid, #221f1a)', border: '1px solid var(--border)',
                                                color: 'var(--text)', cursor: linking ? 'default' : 'pointer', fontSize: 12.5,
                                            }}
                                        >
                                            <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name}</span>
                                            <span style={{ flexShrink: 0, fontWeight: 700, color: 'var(--brand, #eab750)', fontVariantNumeric: 'tabular-nums' }}>{sugPerUnit(s)}</span>
                                        </button>
                                    );
                                })}
                                <Link
                                    href={`/leveranciers/${bucket.leverancier_id}/producten?q=${encodeURIComponent(item.naam)}`}
                                    style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2, textDecoration: 'none', width: 'fit-content' }}
                                >
                                    meer in catalogus →
                                </Link>
                            </div>
                        ) : (
                            <p style={{ fontSize: 12, color: 'var(--muted)', margin: 0 }}>
                                Geen suggesties gevonden.{' '}
                                <Link href={`/leveranciers/${bucket.leverancier_id}/producten?q=${encodeURIComponent(item.naam)}`} style={{ color: 'var(--brand, #eab750)' }}>Zoek zelf in de catalogus →</Link>
                            </p>
                        )}
                    </div>
                )}
                {/* Waarom dit aantal — volledige opbouw zodat een sceptische operator
                    het kan narekenen (fix #4). Alle data zit al in de regel. */}
                <button
                    type="button"
                    onClick={() => setShowWhy(function (v) { return !v; })}
                    style={{ marginTop: 6, background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--muted)', fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                    {showWhy ? <ChevronDown size={12} /> : <ChevronRight size={12} />} waarom dit aantal?
                </button>
                {showWhy && (
                    <div style={{ marginTop: 6, padding: '10px 12px', background: 'color-mix(in srgb, var(--text) 3%, transparent)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 11.5, color: 'var(--muted)' }}>
                        {item.events.map(function (e) {
                            return (
                                <div key={e.event_id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '2px 0' }}>
                                    <span>{shortDate(e.event_date)} · {e.event_name}</span>
                                    <span style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--text)' }}>{fmtQty(e.qty, item.unit)}</span>
                                </div>
                            );
                        })}
                        {item.events.length > 0 && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '3px 0', borderTop: '1px solid var(--border)', marginTop: 4 }}>
                                <span>events samen</span>
                                <span style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--text)' }}>{fmtQty(item.reserved_qty, item.unit)}</span>
                            </div>
                        )}
                        {item.derving_pct > 0 && item.reserved_qty > 0 && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '2px 0' }}>
                                <span>+ {item.derving_pct}% marge (derving)</span>
                                <span style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--text)' }}>{fmtQty(item.reserved_buffered_qty, item.unit)}</span>
                            </div>
                        )}
                        {/* Par staat LOS van de events: dit is wat je wilt overhouden nádat
                            de cateringen eruit zijn. Zonder deze regel telt de opbouw niet
                            meer op en lijkt er een aantal uit de lucht te vallen. */}
                        {(item.par_level ?? 0) > 0 && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '2px 0', borderTop: item.events.length === 0 ? '1px solid var(--border)' : undefined, marginTop: item.events.length === 0 ? 4 : undefined }}>
                                <span>{item.events.length > 0 ? '+ minimaal in huis houden' : 'minimaal in huis houden'}</span>
                                <span style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--text)' }}>{fmtQty(item.target_qty, item.unit)}</span>
                            </div>
                        )}
                        {item.current_stock > 0 && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '2px 0' }}>
                                <span>− al op voorraad</span>
                                <span style={{ fontVariantNumeric: 'tabular-nums' }}>−{fmtQty(item.current_stock, item.unit)}</span>
                            </div>
                        )}
                        {item.in_flight_qty > 0 && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '2px 0' }}>
                                <span>− al onderweg</span>
                                <span style={{ fontVariantNumeric: 'tabular-nums' }}>−{fmtQty(item.in_flight_qty, item.unit)}</span>
                            </div>
                        )}
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '3px 0', borderTop: '1px solid var(--border)', marginTop: 4, fontWeight: 600, color: 'var(--text)' }}>
                            <span>= tekort</span>
                            <span style={{ fontVariantNumeric: 'tabular-nums' }}>{fmtQty(item.original_qty, item.unit)}</span>
                        </div>
                        {/* Bij een handmatige qty-override wijkt het bestelde aantal af van
                            de berekende tekort — toon dat als aparte regel zodat de optelsom
                            blijft kloppen (i.p.v. '= tekort' met de override te vervuilen). */}
                        {Math.abs((item.original_qty ?? 0) - item.qty_needed) > 0.001 && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '2px 0', fontStyle: 'italic' }}>
                                <span>→ handmatig gezet op</span>
                                <span style={{ fontVariantNumeric: 'tabular-nums' }}>{fmtQty(item.qty_needed, item.unit)}</span>
                            </div>
                        )}
                        {item.pack_label && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '2px 0', color: 'var(--brand, #eab750)' }}>
                                <span>→ afgerond op pak</span>
                                <span style={{ fontVariantNumeric: 'tabular-nums' }}>{item.pack_label}</span>
                            </div>
                        )}
                    </div>
                )}
                {showAlt && otherSuppliers.length > 0 && (
                    <div style={{ marginTop: 8, padding: 10, background: 'color-mix(in srgb, var(--text) 3%, transparent)', borderRadius: 8 }}>
                        <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 6 }}>Verplaats naar:</div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {otherSuppliers.slice(0, 5).map(function (s) {
                                return (
                                    <button
                                        key={s.id}
                                        type="button"
                                        className="btn btn-ghost btn-sm"
                                        onClick={() => handleMove(s.id)}
                                        style={{ fontSize: 11 }}
                                    >
                                        {s.naam}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}
            </div>
            <div style={{ display: 'flex', gap: 4, flexShrink: 0, marginTop: 2 }}>
                {otherSuppliers.length > 0 && (
                    <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        title="Verplaats naar andere leverancier"
                        aria-label="Verplaats naar andere leverancier"
                        onClick={() => setShowAlt((v) => !v)}
                        style={{ width: 30, height: 30 }}
                    >
                        <Repeat2 size={14} />
                    </button>
                )}
                <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    title="Verwijder uit lijst"
                    aria-label="Verwijder uit lijst"
                    onClick={handleRemove}
                    style={{ width: 30, height: 30 }}
                >
                    <X size={14} />
                </button>
            </div>
        </div>
    );
}

// ── PDF preview modal ─────────────────────────────────────────────────
function PdfPreviewModal({
    bucket,
    winkelId,
    onClose,
    onAfterSend,
    showToast,
}: {
    bucket: BestelvoorstelLeverancier;
    winkelId: number | null;
    onClose: () => void;
    onAfterSend: () => void;
    showToast: (msg: any, type?: any) => void;
}) {
    const [note, setNote] = useState('');
    const [isPending, startTransition] = useTransition();
    /* Misschien is hij al gemaild. Dan eerst dit lezen, en pas daarna kan het toch. */
    const [waarschuwing, setWaarschuwing] = useState<string | null>(null);

    const subtotaal = bucket.subtotal_eur;
    // Voor preview-tegel: BTW raming via 9% default — definitieve waarden komen uit server (zie actions.ts).
    const btwLaag = Math.round(subtotaal * 0.09 * 100) / 100;
    const totaal = Math.round((subtotaal + btwLaag) * 100) / 100;

    function handleSend() {
        if (!bucket.concept_order_id) {
            showToast('Geen order_id — herlaad de pagina', 'error');
            return;
        }
        startTransition(async function () {
            const res = await sendOrderToSupplierAction({
                concept_order_id: bucket.concept_order_id!,
                note: note || undefined,
                winkel_id: winkelId ?? null,
                toch: waarschuwing !== null,
            });
            setWaarschuwing(!res.ok && res.misschien_weg ? res.error : null);
            if (!res.ok) {
                if (res.misschien_weg) return;
                showToast(res.error || 'Versturen mislukt', 'error');
                return;
            }
            if (res.email_delivered) {
                showToast(`Verstuurd naar ${bucket.leverancier_naam} (${res.ordernummer})`, 'success');
            } else {
                showToast(`De mail is niet verstuurd: ${res.email_error || 'onbekende fout'}. De bestelling staat nog op de lijst. Bestel je zelf, druk dan op Ik heb dit besteld.`, 'warning');
            }
            onAfterSend();
        });
    }

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label="PDF preview"
            onClick={onClose}
            style={{
                position: 'fixed',
                inset: 0,
                background: 'rgba(0,0,0,.6)',
                backdropFilter: 'blur(4px)',
                zIndex: 1000,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 24,
            }}
        >
            <div
                onClick={(e) => e.stopPropagation()}
                style={{
                    width: 'min(900px, 100%)',
                    maxHeight: '90vh',
                    display: 'flex',
                    flexDirection: 'column',
                    background: 'var(--card-solid, #221f1a)',
                    border: '1px solid var(--border)',
                    borderRadius: 16,
                    overflow: 'hidden',
                    boxShadow: '0 24px 64px rgba(0,0,0,.5)',
                }}
            >
                <header
                    style={{
                        padding: '16px 22px',
                        borderBottom: '1px solid var(--border)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                    }}
                >
                    <div>
                        <div
                            style={{
                                fontSize: 10,
                                color: 'var(--brand-gold, #eab750)',
                                letterSpacing: 1.4,
                                textTransform: 'uppercase',
                                fontWeight: 700,
                                marginBottom: 4,
                            }}
                        >
                            PDF preview
                        </div>
                        <div style={{ fontSize: 18, fontWeight: 600 }}>Bestelling {bucket.leverancier_naam}</div>
                    </div>
                    <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        onClick={onClose}
                        aria-label="Sluiten"
                    >
                        <X size={16} />
                    </button>
                </header>

                <div style={{ flex: 1, overflow: 'auto', padding: 24, background: '#0f0d0b' }}>
                    <div
                        style={{
                            maxWidth: 640,
                            margin: '0 auto',
                            background: '#fff',
                            color: '#111',
                            borderRadius: 4,
                            padding: '40px 36px',
                            fontFamily: 'Helvetica, Arial, sans-serif',
                            fontSize: 13,
                        }}
                    >
                        <div style={{ marginBottom: 24 }}>
                            <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: 1, color: '#eab750' }}>
                                BBQ ARCHITECT
                            </div>
                            <div style={{ fontSize: 10, color: '#888', marginTop: 2 }}>
                                Bestelling — preview
                            </div>
                        </div>
                        <div style={{ fontSize: 11, fontWeight: 700, color: '#333', marginBottom: 4 }}>
                            Aan: {bucket.leverancier_naam}
                        </div>
                        {bucket.leverancier_email && (
                            <div style={{ fontSize: 10, color: '#666' }}>{bucket.leverancier_email}</div>
                        )}
                        <div style={{ height: 1, background: '#ece2ce', margin: '14px 0' }} />

                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
                            <thead>
                                <tr style={{ borderBottom: '1.5px solid #222', textAlign: 'left' }}>
                                    <th style={{ padding: '6px 0', fontWeight: 600 }}>Product</th>
                                    <th style={{ padding: '6px 0', fontWeight: 600, textAlign: 'right' }}>Hoeveelheid</th>
                                    <th style={{ padding: '6px 0', fontWeight: 600, textAlign: 'right' }}>Prijs/eenheid</th>
                                    <th style={{ padding: '6px 0', fontWeight: 600, textAlign: 'right' }}>Totaal</th>
                                </tr>
                            </thead>
                            <tbody>
                                {bucket.items.map(function (it) {
                                    return (
                                        <tr key={it.winkel_product_id ?? it.inventory_id} style={{ borderBottom: '1px solid #eee' }}>
                                            <td style={{ padding: '8px 0' }}>
                                                <div style={{ fontWeight: 500 }}>{it.naam}</div>
                                                {it.events.length > 0 && (
                                                    <div style={{ fontSize: 9, color: '#999', marginTop: 2 }}>
                                                        {it.events.map(function (e) { return e.event_name; }).slice(0, 3).join(' · ')}
                                                    </div>
                                                )}
                                            </td>
                                            <td style={{ padding: '8px 0', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                                {fmtQty(it.qty, it.unit)}
                                            </td>
                                            <td style={{ padding: '8px 0', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                                {it.unit_price_eur != null ? fmtEur(it.unit_price_eur) : '—'}
                                            </td>
                                            <td style={{ padding: '8px 0', textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
                                                {it.price_unknown ? '—' : fmtEur(it.est_total_eur)}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>

                        <div style={{ height: 1, background: '#222', margin: '14px 0' }} />
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 28, fontSize: 11 }}>
                            <div>
                                <div style={{ color: '#888' }}>Subtotaal excl. BTW</div>
                                <div style={{ color: '#888', marginTop: 3 }}>BTW (raming)</div>
                                <div style={{ fontWeight: 700, marginTop: 8, fontSize: 13, color: '#111' }}>Totaal incl. BTW</div>
                            </div>
                            <div style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                <div>{fmtEur(subtotaal)}</div>
                                <div style={{ marginTop: 3 }}>{fmtEur(btwLaag)}</div>
                                <div style={{ fontWeight: 700, marginTop: 8, fontSize: 13 }}>{fmtEur(totaal)}</div>
                            </div>
                        </div>
                        <div style={{ fontSize: 9, color: '#aaa', marginTop: 18 }}>
                            {bucket.subtotal_incomplete ? `Van ${aantalZonderPrijs(bucket.items)} van de ${bucket.items.length} producten is de prijs niet bekend; die zitten niet in dit totaal. ` : ''}BTW-split per item (9% / 21%) wordt definitief berekend bij verzenden.
                        </div>
                    </div>
                </div>

                {waarschuwing && <p role="alert" style={{ margin: 0, padding: '12px 22px', borderTop: '1px solid var(--border)', fontSize: 14, lineHeight: 1.5 }}>{waarschuwing}</p>}

                <footer
                    style={{
                        padding: '14px 22px',
                        borderTop: '1px solid var(--border)',
                        display: 'flex',
                        alignItems: 'flex-end',
                        gap: 14,
                        background: 'color-mix(in srgb, var(--text) 2%, transparent)',
                    }}
                >
                    <div style={{ flex: 1 }}>
                        <label htmlFor="send-note" style={{ fontSize: 11, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>
                            Notitie (optioneel)
                        </label>
                        <textarea
                            id="send-note"
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            placeholder="Bijv. 'Levering vóór 08:00 graag'"
                            rows={2}
                            style={{
                                width: '100%',
                                padding: '8px 12px',
                                borderRadius: 8,
                                border: '1px solid var(--border)',
                                background: 'var(--bg-subtle, var(--card-solid))',
                                color: 'var(--text)',
                                fontSize: 12,
                                fontFamily: 'inherit',
                                resize: 'vertical',
                            }}
                        />
                    </div>
                    <div style={{ display: 'flex', gap: 10, flexShrink: 0 }}>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} disabled={isPending}>
                            Annuleer
                        </button>
                        <button
                            type="button"
                            className="btn btn-brand btn-sm"
                            onClick={handleSend}
                            disabled={isPending || !bucket.concept_order_id}
                        >
                            {isPending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                            {isPending ? 'Versturen…' : waarschuwing ? 'Toch versturen' : 'Verstuur'}
                        </button>
                    </div>
                </footer>
            </div>
        </div>
    );
}

// ── Formatters ───────────────────────────────────────────────────────
function fmtEur(n: number): string {
    return (Number(n) || 0).toLocaleString('nl-NL', { style: 'currency', currency: 'EUR' });
}
function sugPerUnit(s: { per_kg: number | null; per_liter: number | null; per_piece: number | null }): string {
    if (s.per_kg != null) return `${formatEur(Number(s.per_kg))}/kg`;
    if (s.per_liter != null) return `${formatEur(Number(s.per_liter))}/l`;
    if (s.per_piece != null) return `${formatEur(Number(s.per_piece))}/st`;
    return '—';
}
function fmtQty(n: number, unit: string): string {
    const v = Number(n) || 0;
    if (Number.isInteger(v) || v >= 100) return Math.round(v) + ' ' + unit;
    if (v >= 10) return v.toFixed(1) + ' ' + unit;
    return v.toFixed(2) + ' ' + unit;
}
function shortDate(iso: string): string {
    try {
        const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);
        return d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' });
    } catch { return iso; }
}
