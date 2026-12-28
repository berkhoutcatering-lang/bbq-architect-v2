'use client';

/**
 * Vakjes — het hoofdscherm van /verkoop/webshop.
 * Ontwerp: artboards 01–03 en 09. Plan §3.1.
 *
 * Elke kaart is één dag. Eén primaire knop (Kookbord); Inkoop is secundair;
 * Bestel is een menu met twee keuzes. Tellingen zijn de som van de orders
 * eronder. Wat de AI las staat altijd naast de originele opmerking.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { CalendarDays, Check, ChevronDown, ChevronUp, CircleAlert, ClipboardList, Flame, IdCard, Loader2, MailWarning, MapPin, RotateCcw, Search, Send, ShoppingCart, Sparkles, TriangleAlert, Truck, AlertTriangle, Mail, ScanLine, Wallet } from 'lucide-react';
import Button from '@/components/Button';
import { Tafel } from '@/components/werkblad/Werkblad';
import { formatEur } from '@/lib/format';
import { leesWebshopHash, zonderPrijs } from '@/lib/winkel/bestellingLink';
import { wensenSamenvatting } from '@/lib/winkel/plaatsing';
import { BRON_LABEL, BTW_TARIEVEN, isZelfIngevoerd, letOpPunten, OP_MAAT_SLUG, type BtwTarief } from '@/lib/winkel/handmatig';
import { vulRegelPrijsIn, zetRegelBtw, zetRegelLeeftijd } from '../invoeren';
import { betaaltAanBalie, restOpen as heeftOpenRest, welkeStapNodig, type Melding as OphaalMelding, type OphaalKeuze } from '@/lib/winkel/ophalen';
import Drawer from './Drawer';
import ProductiePaneel, { EtiketKnop, useEtiketPrinter } from './ProductiePaneel';
import {
    afstandLabel, bouwVakjes, dagenTot, datumKort, datumLang, mailNietAangekomen, opmerkingNietGelezen, tijdvak, vakjeNaam,
    type ArtikelRij, type ComponentRij, type MomentRij, type OrderRij, type Vakje, type VakjeRegel, type Wensen,
} from '../_lib/vakjes';
import { boekRestBetaling, plaatsOpnieuw, scanDoos, zetKlaargezet, zetOpgehaald, zetWensenHandmatig, type ScanUitkomst } from '../actions';
import { leesEuro } from '../_lib/vakjes';

type Melding = (tekst: string, soort?: 'success' | 'error' | 'info') => void;

interface Props {
    /** false = het laden mislukte: dan weten we niet of iets ontbreekt. */
    gelezen: boolean;
    orders: OrderRij[];
    artikelen: ArtikelRij[];
    momenten: MomentRij[];
    /** De inhoud van elke regel (S7), voor productie, inpakken en etiket. */
    componenten: ComponentRij[];
    vandaag: string;
    herlaad: () => Promise<void>;
    melding: Melding;
    /** Bestellingen met winkelwaar die nog apart gezet moet worden. */
    apart?: number;
    naarApart?: () => void;
}

type Filter = 'alles' | 'nietGeplaatst' | 'nietGelezen';

const eur = (c: number) => formatEur(c / 100);
const refundOpen = (o: OrderRij) => o.refund_status === 'mislukt' || o.refund_status === 'nodig';

export default function VakjesPaneel({ gelezen, orders, artikelen, momenten, componenten, vandaag, apart = 0, naarApart, herlaad, melding }: Props) {
    const [filter, setFilter] = useState<Filter>('alles');
    const [openSleutel, setOpenSleutel] = useState<string | null>(null);
    const [bezig, setBezig] = useState<string | null>(null);
    const [zoek, setZoek] = useState('');
    const [productieSleutel, setProductieSleutel] = useState<string | null>(null);
    /* Via een link (Mijn lijstje, de planning): één bestelling open, of de lijst zonder prijs. */
    const [link, setLink] = useState(() => leesWebshopHash(typeof window === 'undefined' ? '' : window.location.hash));
    useEffect(() => {
        const volg = () => setLink(leesWebshopHash(window.location.hash));
        window.addEventListener('hashchange', volg);
        return () => window.removeEventListener('hashchange', volg);
    }, []);
    function zetLink(nieuw: { order: string | null; prijs: boolean }) {
        setLink(nieuw);
        if (window.location.hash) window.history.replaceState(null, '', window.location.pathname);
    }

    const vakjes = useMemo(() => bouwVakjes(orders, artikelen, momenten, vandaag), [orders, artikelen, momenten, vandaag]);
    const betaald = useMemo(() => orders.filter((o) => o.status === 'betaald'), [orders]);
    const mislukt = useMemo(() => betaald.filter((o) => o.plaatsing_status === 'mislukt'), [betaald]);
    const tel = {
        nietGeplaatst: vakjes.reduce((s, v) => s + v.nietGeplaatst, 0),
        nietGelezen: betaald.filter(opmerkingNietGelezen).length,
        refund: orders.filter(refundOpen).length,
        mail: orders.filter(mailNietAangekomen).length,
    };

    const zichtbaar = vakjes.filter((v) => {
        if (filter === 'nietGeplaatst') return v.nietGeplaatst > 0;
        if (filter === 'nietGelezen') return v.nietGelezen > 0;
        return true;
    });
    const open = openSleutel ? vakjes.find((v) => v.sleutel === openSleutel) ?? null : null;
    const productie = productieSleutel ? vakjes.find((v) => v.sleutel === productieSleutel) ?? null : null;

    /* De balie: zoek op ordernummer of naam (S5). Toont de treffers boven de vakjes. */
    const treffers = useMemo(() => {
        const q = zoek.trim().toLowerCase();
        if (q.length < 2) return [];
        return orders.filter((o) => o.nummer.toLowerCase().includes(q) || o.contact_naam.toLowerCase().includes(q)).slice(0, 8);
    }, [zoek, orders]);
    const prijsloos = useMemo(() => zonderPrijs(orders, vandaag), [orders, vandaag]);
    const gelinkt = link.order ? orders.find((o) => o.nummer === link.order) ?? null : null;
    const vakjeVanOrder = (o: OrderRij) => vakjes.find((v) => v.orders.some((x) => x.id === o.id)) ?? null;

    async function opnieuw(o: OrderRij) {
        setBezig(`plaats:${o.id}`);
        try {
            const r = await plaatsOpnieuw({ orderId: o.id });
            if ('error' in r) { melding(r.error, 'error'); return; }
            if (r.data.status === 'mislukt') melding(`Nog niet gelukt: ${r.data.fout ?? 'onbekend'}`, 'error');
            else melding(r.data.status === 'geplaatst' ? 'Order ligt in zijn vakje' : 'Order ligt in de vaste bak', 'success');
            await herlaad();
        } finally { setBezig(null); }
    }

    return (
        <>
            {gelezen && <Tafel taken={[
                tel.nietGeplaatst > 0 && {
                    titel: `${tel.nietGeplaatst} ${tel.nietGeplaatst === 1 ? 'bestelling is' : 'bestellingen zijn'} niet geplaatst`,
                    sub: 'Betaald, maar nog niet in de agenda gezet.',
                    onClick: () => setFilter(filter === 'nietGeplaatst' ? 'alles' : 'nietGeplaatst'), aan: filter === 'nietGeplaatst',
                },
                tel.nietGelezen > 0 && {
                    titel: `${tel.nietGelezen} ${tel.nietGelezen === 1 ? 'opmerking' : 'opmerkingen'} nog niet gelezen`,
                    sub: 'Een klant schreef iets bij de bestelling.',
                    onClick: () => setFilter(filter === 'nietGelezen' ? 'alles' : 'nietGelezen'), aan: filter === 'nietGelezen',
                },
                (prijsloos.length > 0 || link.prijs) && {
                    titel: prijsloos.length === 0 ? 'Alle bestellingen hebben een prijs' : `${prijsloos.length} ${prijsloos.length === 1 ? 'bestelling heeft' : 'bestellingen hebben'} nog geen prijs`,
                    sub: 'De klant hoort de prijs nog van je.',
                    onClick: () => zetLink({ order: null, prijs: !link.prijs }), aan: link.prijs,
                },
                apart > 0 && {
                    titel: `${apart} ${apart === 1 ? 'bestelling moet' : 'bestellingen moeten'} nog uit het schap`,
                    sub: 'Winkelwaar uit de webshop die je apart zet.',
                    onClick: naarApart,
                },
            ]} />}
            <BalieScan herlaad={herlaad} melding={melding} />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <div className="ws-zoek" style={{ height: 44, width: 340, maxWidth: '100%' }}><Search size={14} style={{ color: 'var(--muted)' }} /><input placeholder="Zoek order: HB-2026-0042 of naam" value={zoek} onChange={(e) => setZoek(e.target.value)} /></div>
            </div>

            {!gelezen && <div className="ws-leeg" role="alert">De bestellingen konden niet geladen worden. Ververs de pagina.</div>}
            {gelezen && link.order && !gelinkt && <div className="ws-leeg" role="status">Bestelling {link.order} staat niet in de webshop.</div>}
            {gelezen && link.prijs && (
                <section className="panel" style={{ padding: 0 }} aria-label="Bestellingen zonder prijs">
                    {prijsloos.length === 0 && <div className="ws-leeg" style={{ padding: 16 }}>Alle bestellingen hebben een prijs.</div>}
                    {prijsloos.map((o) => (
                        <Button key={o.id} variant="ghost" className="ws-prijsregel" onClick={() => setLink({ ...link, order: o.nummer })}>
                            <span><b>{o.contact_naam}</b><small className="ws-mono">{o.nummer} · {datumKort(o.winkel_order_regels.map((r) => r.klaar_op).sort()[0]!)}</small></span>
                            <span>{o.winkel_order_regels.filter((r) => r.prijs_volgt).map((r) => `${r.aantal}× ${r.naam}`).join(', ')}</span>
                        </Button>
                    ))}
                </section>
            )}

            {zoek.trim().length >= 2 && (
                <div className="panel" style={{ padding: 0 }}>
                    {treffers.length === 0 && <div className="ws-leeg" style={{ padding: 16 }}>Geen order gevonden voor “{zoek.trim()}”.</div>}
                    {treffers.map((o) => {
                        const v = vakjeVanOrder(o);
                        return (
                            <div key={o.id} className="ws-tabel-rij" style={{ gridTemplateColumns: 'minmax(0,1.4fr) minmax(0,2fr) auto', cursor: v ? 'pointer' : 'default' }} onClick={() => { if (v) { setOpenSleutel(v.sleutel); setZoek(''); } }}>
                                <div><div style={{ fontSize: 14, fontWeight: 600 }}>{o.contact_naam}</div><div className="ws-mono" style={{ fontSize: 12, color: 'var(--muted)' }}>{o.nummer} · {o.status}{v ? ` · ${datumKort(v.datum)}` : ''}</div></div>
                                <div style={{ fontSize: 13, color: 'var(--muted)' }}>{regelsKort(o)}</div>
                                <div onClick={(e) => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-end' }}>
                                    <RestBetaling order={o} herlaad={herlaad} melding={melding} />
                                    <Opgehaald order={o} herlaad={herlaad} melding={melding} />
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Wat buiten de vakjes aandacht vraagt: plaatsing mislukt, terugbetaling, mail. */}
            {mislukt.map((o) => (
                <Banner key={`p${o.id}`} soort="vuur" icon={<CircleAlert size={18} />}
                    titel={`Ligt in geen vakje · ${o.nummer} · ${o.contact_naam}`}
                    tekst={`${regelsKort(o)} · ${eur(o.totaal_cents)} · betaald ${o.betaald_at ? tijdstip(o.betaald_at) : ''}. ${o.plaatsing_fout ?? 'De plaatsing is niet gelukt.'}`}
                    actie={<Button variant="ghost" icon={<RotateCcw size={14} />} loading={bezig === `plaats:${o.id}`} onClick={() => opnieuw(o)}>Plaats opnieuw</Button>} />
            ))}
            {orders.filter(refundOpen).map((o) => (
                <Banner key={`r${o.id}`} soort="vuur" icon={<AlertTriangle size={18} />}
                    titel={`Terugbetaling zelf regelen · ${o.nummer} · ${o.contact_naam}`}
                    tekst={`${eur(o.totaal_cents)} betaald na het verlopen van de reservering en de plek was weg. Terugstorten via myPOS ${o.refund_status === 'mislukt' ? `is mislukt — ${o.refund_fout ?? 'onbekend'}` : 'is nog niet gedaan'}.`} />
            ))}
            {orders.filter(mailNietAangekomen).map((o) => (
                <Banner key={`m${o.id}`} soort="warn" icon={<Mail size={18} />}
                    titel={`Bevestiging niet aangekomen · ${o.nummer} · ${o.contact_naam}`}
                    tekst={`${o.mail_fout ?? 'De mail is niet verstuurd.'} Mail de klant zelf op ${o.contact_email}.`}
                    actie={<a className="btn btn-ghost" href={`mailto:${o.contact_email}?subject=${encodeURIComponent(`Je bestelling ${o.nummer}`)}`}>Mail de klant</a>} />
            ))}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {zichtbaar.length === 0 && <div className="ws-leeg" style={{ padding: 24, textAlign: 'center' }}>Niets in deze selectie.</div>}
                {zichtbaar.map((v) => (
                    <VakjeKaart key={v.sleutel} v={v} artikelen={artikelen} vandaag={vandaag} bezig={bezig} onOpen={() => setOpenSleutel(v.sleutel)} onOpnieuw={opnieuw} />
                ))}
            </div>

            {gelinkt && !open && <OrderDrawer order={gelinkt} vakje={vakjeVanOrder(gelinkt)} artikelen={artikelen} onClose={() => zetLink({ ...link, order: null })} onDag={(sleutel) => { zetLink({ ...link, order: null }); setOpenSleutel(sleutel); }} herlaad={herlaad} melding={melding} />}
            {open && !productie && (
                open.soort === 'vaste_bak'
                    ? <VandaagDrawer v={open} vandaag={vandaag} onClose={() => setOpenSleutel(null)} herlaad={herlaad} melding={melding} />
                    : <VakjeDrawer v={open} artikelen={artikelen} vandaag={vandaag} onClose={() => setOpenSleutel(null)} herlaad={herlaad} melding={melding} onOpnieuw={opnieuw} bezig={bezig} onProductie={() => setProductieSleutel(open.sleutel)} />
            )}
            {productie && <ProductiePaneel v={productie} artikelen={artikelen} componenten={componenten} onClose={() => setProductieSleutel(null)} melding={melding} />}
        </>
    );
}

/* ── Hulpjes ───────────────────────────────────────────────────────────────── */

function regelsKort(o: OrderRij): string {
    return o.winkel_order_regels.map((r) => `${r.aantal}× ${r.naam}`).join(', ');
}
function tijdstip(iso: string): string {
    return new Date(iso).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
function soortLabel(v: Vakje): string {
    if (v.soort === 'vaste_bak') return 'vaste bak';
    return v.soort === 'dag' ? 'afhaaldag' : 'afhaalmoment';
}
function eenheidWoord(n: number, eenheid: string): string {
    if (eenheid === 'planken') return n === 1 ? 'plank' : 'planken';
    if (eenheid === 'dozen') return n === 1 ? 'doos' : 'dozen';
    return n === 1 ? 'stuk' : 'stuks';
}

function Banner({ soort, icon, titel, tekst, actie }: { soort: 'vuur' | 'warn'; icon: ReactNode; titel: string; tekst: string; actie?: ReactNode }) {
    const kleur = soort === 'vuur' ? 'var(--ws-vuur)' : 'var(--ws-warn)';
    return (
        <div className="ws-banner" style={soort === 'warn' ? { borderColor: 'rgba(245,158,11,.3)', background: 'rgba(245,158,11,.05)' } : undefined}>
            <span style={{ color: kleur, display: 'flex' }}>{icon}</span>
            <div style={{ minWidth: 0 }}>
                <div className="ws-banner-titel" style={{ color: kleur }}>{titel}</div>
                <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 3, textWrap: 'pretty' }}>{tekst}</div>
            </div>
            {actie ?? <span />}
        </div>
    );
}

function Merktekens({ v }: { v: Vakje }) {
    const items: ReactNode[] = [];
    if (v.soort === 'vaste_bak') {
        if (v.verzenden > 0) items.push(<span key="verz" className="ws-merk"><Truck size={13} />{v.verzenden} verzenden</span>);
        if (v.regels.length > 0) items.push(<span key="klaar" className="ws-merk"><Check size={13} />{v.klaargezet.klaar} van {v.klaargezet.totaal} klaargezet</span>);
    }
    for (const a of v.allergenen) items.push(<span key={`a${a.naam}`} className="ws-merk ws-merk-warn"><TriangleAlert size={13} />allergie: {a.naam} ({a.aantal})</span>);
    if (v.nietGelezen > 0) items.push(<span key="lees" className="ws-merk ws-merk-warn"><MailWarning size={13} />{v.nietGelezen} {v.nietGelezen === 1 ? 'opmerking' : 'opmerkingen'} niet gelezen</span>);
    const zelf = v.orders.filter((o) => isZelfIngevoerd(o.bron));
    const harde = zelf.filter((o) => (o.wensen?.overig.length ?? 0) > 0).length;
    if (harde > 0) items.push(<span key="harde" className="ws-merk ws-merk-warn"><TriangleAlert size={13} />! harde regels ({harde})</span>);
    const volgt = v.orders.reduce((n, o) => n + o.winkel_order_regels.filter((r) => r.prijs_volgt).length, 0);
    if (volgt > 0) items.push(<span key="volgt" className="ws-merk ws-merk-warn"><Wallet size={13} />{volgt} prijs volgt</span>);
    if (zelf.length > 0) items.push(<span key="zelf" className="ws-merk"><Mail size={13} />{zelf.length} zelf ingevoerd</span>);
    for (const naam of v.ongekoppeld) items.push(<span key={`o${naam}`} className="ws-merk ws-merk-warn"><Sparkles size={13} />nog geen gerecht of product: {naam}</span>);
    if (v.nietGeplaatst > 0) {
        const fout = v.orders.find((o) => o.plaatsing_fout)?.plaatsing_fout;
        items.push(<span key="np" className="ws-merk ws-merk-vuur"><CircleAlert size={13} />niet geplaatst{fout ? ` — ${fout}` : ''}</span>);
    }
    if (items.length === 0) return null;
    return <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{items}</div>;
}

function Capaciteit({ v }: { v: Vakje }) {
    if (!v.capaciteit) return null;
    const { bezet, totaal, eenheid } = v.capaciteit;
    const vol = totaal > 0 && bezet >= totaal;
    const pct = totaal > 0 ? Math.min(100, Math.round((bezet / totaal) * 100)) : 0;
    return (
        <div className={`ws-balk${vol ? ' ws-balk-vol' : ''}`}>
            <div className="ws-balk-spoor"><div className="ws-balk-vul" style={{ width: `${pct}%` }} /></div>
            <span className="ws-balk-tekst">{bezet} / {totaal} {eenheid}{vol ? ' · vol' : ''}</span>
        </div>
    );
}

/** Menu met twee keuzes onder één knop. Nooit twee knoppen naast Kookbord en Inkoop. */
function BestelMenu({ v, vandaag, vol = false }: { v: Vakje; vandaag: string; vol?: boolean }) {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        const f = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
        window.addEventListener('mousedown', f);
        return () => window.removeEventListener('mousedown', f);
    }, [open]);
    const dagen = dagenTot(v.datum, vandaag);
    const inVenster = dagen <= 14;
    const vanaf = (() => { const d = new Date(v.datum + 'T00:00:00'); d.setDate(d.getDate() - 14); return datumKort(d.toLocaleDateString('en-CA')); })();
    const leeg = v.regels.length === 0;
    return (
        <div className="ws-menu-anker" ref={ref}>
            <button type="button" className="btn btn-ghost" disabled={leeg} onClick={() => setOpen((x) => !x)} style={open ? { color: 'var(--text)', borderColor: 'var(--border-strong)' } : undefined}>
                Bestel {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
            {open && (
                <div className="ws-menu">
                    <Link prefetch={false} className="ws-menu-item" href={`/inkoop?let=${encodeURIComponent(v.sleutel)}`}>
                        <span style={{ color: 'var(--brand-gold)', display: 'flex', paddingTop: 2 }}><CalendarDays size={15} /></span>
                        <div><b>Mee met de volgende bestelling</b><span>{inVenster ? 'Staat op de lijst van vandaag, bij de vaste leveranciers — de regels zijn gemarkeerd.' : `Staat vanaf ${vanaf} vanzelf op de lijst.`}</span></div>
                    </Link>
                    <Link prefetch={false} className="ws-menu-item" href={`/inkoop?vakje=${encodeURIComponent(v.sleutel)}`}>
                        <span style={{ color: 'var(--brand-gold)', display: 'flex', paddingTop: 2 }}><Send size={15} /></span>
                        <div><b>Bestel alleen dit</b><span>Een losse bestelling voor alleen dit vakje, per leverancier. De vaste ronde blijft zoals hij is.</span></div>
                    </Link>
                    {v.nietGeplaatst > 0 && <div className="ws-menu-voet" style={{ color: 'var(--ws-vuur)' }}><CircleAlert size={12} />{v.nietGeplaatst} niet geplaatste {v.nietGeplaatst === 1 ? 'order zit' : 'orders zitten'} hier niet in</div>}
                    {vol && <div className="ws-menu-voet" style={{ color: 'var(--ws-warn)' }}><TriangleAlert size={12} />dit vak is vol</div>}
                </div>
            )}
        </div>
    );
}

function Acties({ v, vandaag, bezig, onOpnieuw, primairKlas }: { v: Vakje; vandaag: string; bezig: string | null; onOpnieuw: (o: OrderRij) => void; primairKlas?: string }) {
    const mislukt = v.orders.find((o) => o.plaatsing_status === 'mislukt' || v.regels.some((x) => x.order.id === o.id && x.regel.event_id == null && x.regel.moment_id));
    return (
        <div className="ws-vakje-acties" onClick={(e) => e.stopPropagation()}>
            {v.soort !== 'vaste_bak' && v.eventId != null && (
                <Link prefetch={false} className={`btn btn-brand ${primairKlas ?? 'ws-primair'}`} href={`/keuken/kookbord?event=${v.eventId}`}><Flame size={14} /> Kookbord</Link>
            )}
            {v.soort !== 'vaste_bak' && v.eventId == null && mislukt && (
                <Button className={primairKlas ?? 'ws-primair'} icon={<RotateCcw size={14} />} loading={bezig === `plaats:${mislukt.id}`} onClick={() => onOpnieuw(mislukt)}>Plaats opnieuw</Button>
            )}
            <Link prefetch={false} className="btn btn-ghost" href={`/inkoop?vakje=${encodeURIComponent(v.sleutel)}`}><ShoppingCart size={14} /> Inkoop</Link>
            <BestelMenu v={v} vandaag={vandaag} vol={Boolean(v.capaciteit && v.capaciteit.bezet >= v.capaciteit.totaal)} />
        </div>
    );
}

/* ── Kaart ─────────────────────────────────────────────────────────────────── */

function VakjeKaart({ v, artikelen, vandaag, bezig, onOpen, onOpnieuw }: { v: Vakje; artikelen: ArtikelRij[]; vandaag: string; bezig: string | null; onOpen: () => void; onOpnieuw: (o: OrderRij) => void }) {
    const dagen = dagenTot(v.datum, vandaag);
    const sub = v.soort === 'vaste_bak' ? 'Klaarzetten & verzenden'
        : v.soort === 'moment' ? `${tijdvak(v.moment!) ?? ''} · ${v.capaciteit?.eenheid ?? 'planken'}`
            : vakjeNaam(v, artikelen);
    const leeg = v.regels.length === 0;
    return (
        <div className={`smoke-card ws-vakje${v.nietGeplaatst > 0 ? ' ws-vakje-vuur' : ''}`} onClick={onOpen} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(); }}>
            <div>
                <div className="ws-eyebrow">{afstandLabel(dagen)} · {soortLabel(v)}</div>
                <div className="ws-vakje-datum">{datumLang(v.datum)}</div>
                <div className="ws-vakje-sub">{sub}</div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
                {leeg ? (
                    <div className="ws-leeg">Nog geen orders. Zodra iemand op de website afrekent, staat hij hier.</div>
                ) : (
                    <>
                        <div className="ws-vakje-tel">
                            {v.orders.length} {v.orders.length === 1 ? 'order' : 'orders'}
                            {v.soort === 'moment' && v.capaciteit && <> · {v.regels.length} {eenheidWoord(v.regels.length, v.capaciteit.eenheid)}</>}
                            {v.personen > 0 && <> · {v.personen} {v.personen === 1 ? 'persoon' : 'personen'}</>}
                        </div>
                        <div className="ws-vakje-wat">
                            {v.perArtikel.map((p) => <span key={p.artikel_id}><b>{p.aantal}{v.soort === 'vaste_bak' ? '×' : ''}</b> {p.dieet === 'vegetarisch' && v.soort !== 'vaste_bak' ? 'vegetarisch' : p.naam}</span>)}
                            {v.dozen && <span><b>{v.dozen.totaal}</b> {v.dozen.totaal === 1 ? 'doos' : 'dozen'} · {v.dozen.groot} groot, {v.dozen.klein} klein</span>}
                            {v.capaciteit && v.soort === 'moment' && <span>capaciteit {v.capaciteit.bezet} / {v.capaciteit.totaal} {v.capaciteit.eenheid}</span>}
                        </div>
                        {v.soort === 'dag' && <Capaciteit v={v} />}
                    </>
                )}
                <Merktekens v={v} />
            </div>
            {leeg ? <div /> : <Acties v={v} vandaag={vandaag} bezig={bezig} onOpnieuw={onOpnieuw} />}
        </div>
    );
}

/* ── Vakje open (moment / dag) ─────────────────────────────────────────────── */

function VakjeDrawer({ v, artikelen, vandaag, onClose, herlaad, melding, onOpnieuw, bezig, onProductie }: { v: Vakje; artikelen: ArtikelRij[]; vandaag: string; onClose: () => void; herlaad: () => Promise<void>; melding: Melding; onOpnieuw: (o: OrderRij) => void; bezig: string | null; onProductie: () => void }) {
    const dagen = dagenTot(v.datum, vandaag);
    const top = v.perArtikel.slice(0, 2);
    const { printerId } = useEtiketPrinter();
    const artikelOpId = new Map(artikelen.map((a) => [a.id, a]));
    const restOpen = v.orders.filter((o) => o.status === 'betaald' && heeftOpenRest(o)).length;
    return (
        <Drawer title={datumLang(v.datum)} subtitle={`${vakjeNaam(v, artikelen)} · ${soortLabel(v)}${v.moment && tijdvak(v.moment) ? ` · ${tijdvak(v.moment)}` : ''} · ${afstandLabel(dagen).toLowerCase()}`} onClose={onClose} width={600}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                <div className="ws-tegels">
                    {top.map((p) => <div key={p.artikel_id} className="ws-tegel"><b>{p.aantal}</b><span>{p.dieet === 'vegetarisch' ? 'vegetarisch' : p.naam}</span></div>)}
                    <div className="ws-tegel"><b>{v.personen || v.stuks}</b><span>{v.personen ? 'personen' : 'stuks'} · {v.orders.length} {v.orders.length === 1 ? 'order' : 'orders'}</span></div>
                    {v.capaciteit && <div className="ws-tegel"><b>{v.capaciteit.bezet} / {v.capaciteit.totaal}</b><span>{v.capaciteit.eenheid}{v.dozen ? ` · ${v.dozen.groot} groot, ${v.dozen.klein} klein` : ''}</span></div>}
                </div>
                <Merktekens v={v} />
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <Acties v={v} vandaag={vandaag} bezig={bezig} onOpnieuw={onOpnieuw} primairKlas="" />
                    <Button variant="ghost" icon={<ClipboardList size={14} />} onClick={onProductie}>Productie & inpakken</Button>
                    {restOpen > 0 && <span className="ws-merk ws-merk-warn"><Wallet size={13} />{restOpen} {restOpen === 1 ? 'order' : 'orders'} met rest in de winkel</span>}
                </div>

                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 6 }}>
                    <div className="ws-eyebrow">Orders · {v.orders.length}</div>
                    <div className="ws-mono" style={{ fontSize: 12, color: 'var(--muted)' }}>{eur(v.totaalCents)}</div>
                </div>
                <div style={{ marginTop: -10 }}>
                    {v.orders.map((o) => (
                        <OrderBlok key={o.id} order={o} regels={v.regels.filter((x) => x.order.id === o.id)} datum={v.datum} printerId={printerId} artikelOpId={artikelOpId} herlaad={herlaad} melding={melding} />
                    ))}
                </div>
            </div>
        </Drawer>
    );
}

/** Eén bestelling: ophalen, betalen, prijs, wensen. Zelfde blok in de lade van de dag en in de lade van één bestelling. */
function OrderBlok({ order: o, regels, datum, printerId, artikelOpId, herlaad, melding }: { order: OrderRij; regels: VakjeRegel[]; datum: string; printerId: ReturnType<typeof useEtiketPrinter>['printerId']; artikelOpId: Map<string, ArtikelRij>; herlaad: () => Promise<void>; melding: Melding }) {
    return (
        <div className="ws-order">
            <div className="ws-order-kop">
                <div className="ws-order-naam">{o.contact_naam}<span className="ws-order-nummer">{o.nummer}</span>{isZelfIngevoerd(o.bron) && <span className="ws-merk" style={{ marginLeft: 8, height: 22 }}>{BRON_LABEL[o.bron]}</span>}{o.winkel_order_regels.some((r) => r.alcohol) && <span className="ws-merk ws-merk-warn" style={{ marginLeft: 8, height: 22 }}>18+</span>}</div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    {o.status === 'betaald' && <EtiketKnop orderId={o.id} printerId={printerId} aantal={o.winkel_order_regels.reduce((s, r) => s + (artikelOpId.get(r.artikel_id)?.schaal_verdeling ? Math.max(1, Math.ceil(r.aantal / 5)) : r.aantal), 0)} melding={melding} />}
                    <div className="ws-mono" style={{ fontSize: 13 }}>{eur(o.totaal_cents)}</div>
                </div>
            </div>
            <div className="ws-order-wat">{regelsKort(o)} · {datumKort(datum)}{dozenTekst(regels)}</div>
            <RestBetaling order={o} herlaad={herlaad} melding={melding} />
            <Opgehaald order={o} herlaad={herlaad} melding={melding} />
            <div className="ws-order-wat"><a href={`mailto:${o.contact_email}`} style={{ color: 'var(--brand-gold)' }}>{o.contact_email}</a>{o.contact_telefoon && <> · <a href={`tel:${o.contact_telefoon}`} style={{ color: 'var(--brand-gold)' }}>{o.contact_telefoon}</a></>}</div>
            {o.plaatsing_status === 'mislukt' && <span className="ws-merk ws-merk-vuur" style={{ alignSelf: 'flex-start' }}><CircleAlert size={13} />niet geplaatst — {o.plaatsing_fout}</span>}
            {isZelfIngevoerd(o.bron) ? <><ZelfIngevoerd order={o} herlaad={herlaad} melding={melding} /><WensenBlok kaal order={o} herlaad={herlaad} melding={melding} /></> : <><WensenBlok order={o} herlaad={herlaad} melding={melding} />{o.winkel_order_regels.some((r) => r.slug === OP_MAAT_SLUG) && <div className="ws-wensen"><RegelsOpMaat order={o} herlaad={herlaad} melding={melding} /></div>}</>}
        </div>
    );
}

/** Eén bestelling, geopend vanaf Mijn lijstje, de planning of de lijst zonder prijs. */
function OrderDrawer({ order: o, vakje, artikelen, onClose, onDag, herlaad, melding }: { order: OrderRij; vakje: Vakje | null; artikelen: ArtikelRij[]; onClose: () => void; onDag: (sleutel: string) => void; herlaad: () => Promise<void>; melding: Melding }) {
    const { printerId } = useEtiketPrinter();
    const datum = o.winkel_order_regels.map((r) => r.klaar_op).sort()[0] ?? vakje?.datum ?? null;
    return (
        <Drawer title={o.contact_naam} subtitle={[o.nummer, datum && datumLang(datum), o.status !== 'betaald' && o.status].filter(Boolean).join(' · ')} onClose={onClose} width={600}
            footer={vakje && <Button variant="ghost" icon={<CalendarDays size={14} />} onClick={() => onDag(vakje.sleutel)}>Alles van deze dag</Button>}>
            <OrderBlok order={o} regels={vakje?.regels.filter((x) => x.order.id === o.id) ?? []} datum={datum ?? ''} printerId={printerId} artikelOpId={new Map(artikelen.map((a) => [a.id, a]))} herlaad={herlaad} melding={melding} />
        </Drawer>
    );
}

function dozenTekst(regels: VakjeRegel[]): string {
    const a = regels[0]?.artikel;
    if (!a || a.capaciteit_soort !== 'dozen' || !a.doos_klein_max || !a.doos_groot) return '';
    const totaal = regels.reduce((s, r) => s + r.regel.aantal, 0);
    return totaal <= a.doos_klein_max ? ' · kleine doos' : totaal <= a.doos_groot ? ' · grote doos' : '';
}

/* ── Vandaag open (vaste bak) ──────────────────────────────────────────────── */

function VandaagDrawer({ v, vandaag, onClose, herlaad, melding }: { v: Vakje; vandaag: string; onClose: () => void; herlaad: () => Promise<void>; melding: Melding }) {
    const [bezig, setBezig] = useState<number | null>(null);
    async function vink(regelId: number, klaargezet: boolean) {
        setBezig(regelId);
        try {
            let r = await zetKlaargezet({ regelId, klaargezet });
            /* Allergieslot: eerst bevestigen dat iemand gekeken heeft. */
            if ('nakijken' in r && window.confirm(`${r.error}\n\nHeb je dit nagekeken? We bewaren wie dit nakeek en wanneer.`)) r = await zetKlaargezet({ regelId, klaargezet, nagekeken: true });
            else if ('nakijken' in r) return;
            if ('error' in r) { melding(r.error, 'error'); return; }
            await herlaad();
        } finally { setBezig(null); }
    }
    const dagen = dagenTot(v.datum, vandaag);
    return (
        <Drawer title={`${afstandLabel(dagen)} · ${datumLang(v.datum)}`} subtitle={`Vaste bak · klaarzetten & verzenden · ${v.orders.length} ${v.orders.length === 1 ? 'order' : 'orders'}`} onClose={onClose} width={600}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                <div className="ws-onderschrift" style={{ textWrap: 'pretty' }}>Alles zonder afhaalmoment komt hier: meenemen of verzenden. Vink af wat klaarstaat.</div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <Link prefetch={false} className="btn btn-ghost" href={`/inkoop?vakje=${encodeURIComponent(v.sleutel)}`}><ShoppingCart size={14} /> Inkoop</Link>
                    <BestelMenu v={v} vandaag={vandaag} />
                    <div className="ws-mono" style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--muted)' }}>{v.klaargezet.klaar} / {v.klaargezet.totaal} klaargezet</div>
                </div>
                <div className="ws-eyebrow" style={{ marginTop: 6 }}>Klaarzetten · {v.regels.length}</div>
                <div style={{ marginTop: -10 }}>
                    {v.regels.length === 0 && <div className="ws-leeg" style={{ padding: '12px 0' }}>Nog niets voor vandaag.</div>}
                    {v.regels.map(({ regel, order }) => {
                        const af = Boolean(regel.klaargezet_at);
                        const verzend = order.leverwijze === 'verzenden';
                        return (
                            <div key={regel.id} className={`ws-klaar${af ? ' ws-klaar-af' : ''}`}>
                                <button type="button" className="ws-vink" role="checkbox" aria-checked={af} aria-label={af ? 'Niet klaargezet' : 'Klaargezet'} disabled={bezig === regel.id} onClick={() => vink(regel.id, !af)}>
                                    <span>{bezig === regel.id ? <Loader2 size={14} style={{ color: 'var(--muted)' }} /> : af ? <Check size={15} /> : null}</span>
                                </button>
                                <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 4 }}>
                                    <div>
                                        <div className="ws-klaar-titel">{regel.aantal}× {regel.naam}</div>
                                        <div style={{ fontSize: 12, color: af ? 'inherit' : 'var(--muted)', marginTop: 2 }}>
                                            {order.contact_naam} · <span className="ws-mono">{order.nummer}</span> · {verzend ? `verzenden${order.leverkosten_cents ? ` · incl. ${eur(order.leverkosten_cents)} verzendkosten` : ''}` : 'meenemen'}
                                            {af && regel.klaargezet_at && <> · klaargezet {new Date(regel.klaargezet_at).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}</>}
                                        </div>
                                    </div>
                                    {!af && verzend && order.adres && (
                                        <div className="ws-adres"><span style={{ color: 'var(--muted)', display: 'flex', paddingTop: 2 }}><MapPin size={14} /></span><div>{order.contact_naam}<br />{order.adres.straat}<br />{order.adres.postcode} {order.adres.plaats}</div></div>
                                    )}
                                    {!af && (
                                        <div style={{ display: 'flex', gap: 8 }}>
                                            <Button icon={verzend ? <Truck size={14} /> : <Check size={14} />} loading={bezig === regel.id} onClick={() => vink(regel.id, true)}>{verzend ? 'Verzonden' : 'Klaargezet'}</Button>
                                        </div>
                                    )}
                                    {order.opmerking && <WensenBlok order={order} herlaad={herlaad} melding={melding} />}
                                </div>
                                <div className="ws-mono" style={{ fontSize: 13, paddingTop: 4 }}>{eur(regel.bedrag_cents)}</div>
                            </div>
                        );
                    })}
                </div>
            </div>
        </Drawer>
    );
}

/* ── De balie: een doos scannen (S7) ─────────────────────────────────────────
   De handscanner typt de QR (de hele URL) in het veld en drukt op Enter. Eén
   scan = die doos is opgehaald. Bij een reservering eerst contant of pin, bij
   alcohol "ID gezien / Geweigerd" (BA-10). */

type RestKeuze = 'contant' | 'pin' | null;
type LeeftijdKeuze = 'vastgesteld' | 'geweigerd' | null;

function BalieScan({ herlaad, melding }: { herlaad: () => Promise<void>; melding: Melding }) {
    const [invoer, setInvoer] = useState('');
    const [bezig, setBezig] = useState(false);
    const [laatste, setLaatste] = useState<{ invoer: string; uit: ScanUitkomst; restMethode: RestKeuze } | null>(null);

    async function scan(tekst: string, restMethode: RestKeuze = null, leeftijd: LeeftijdKeuze = null) {
        if (!tekst.trim()) return;
        setBezig(true);
        try {
            const r = await scanDoos({ invoer: tekst, restMethode, leeftijd });
            if ('error' in r) { melding(r.error, 'error'); return; }
            setLaatste({ invoer: tekst, uit: r.data, restMethode });
            setInvoer('');
            if (r.data.uitkomst === 'opgehaald' || r.data.uitkomst === 'geweigerd') await herlaad();
        } finally { setBezig(false); }
    }

    const u = laatste?.uit;
    return (
        <div className="panel" style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <form onSubmit={(e) => { e.preventDefault(); void scan(invoer); }} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <div className="ws-zoek" style={{ height: 40, flex: 1, minWidth: 220 }}>
                    <ScanLine size={15} style={{ color: 'var(--muted)' }} />
                    <input placeholder="Scan de QR op de doos (of plak de code)" value={invoer} onChange={(e) => setInvoer(e.target.value)} aria-label="Doos scannen" autoComplete="off" />
                </div>
                <Button size="sm" loading={bezig} type="submit">Opgehaald</Button>
            </form>
            {u && (
                <div className="ws-rest" style={{ borderColor: u.uitkomst === 'opgehaald' ? 'rgba(34,197,94,.45)' : undefined }}>
                    {u.uitkomst === 'opgehaald' && <>
                        <span style={{ color: 'var(--green)', display: 'flex' }}><Check size={15} /></span>
                        <div style={{ flex: 1, fontSize: 13 }}>
                            <b>{u.klant}</b> · <span className="ws-mono">{u.nummer}</span> · {u.doos} ({u.volgnr}/{u.totaal}) opgehaald{u.rest_geboekt ? ` · rest ${u.rest_geboekt} geboekt` : ''}.
                            {u.nog_open > 0 ? <> Nog <b>{u.nog_open}</b> {u.nog_open === 1 ? 'doos' : 'dozen'} van deze order.</> : u.regels_zonder_etiket > 0 ? ' Van deze order is nog niet alles geëtiketteerd.' : ' Order compleet.'}
                        </div>
                    </>}
                    {u.uitkomst === 'al_opgehaald' && <div style={{ flex: 1, fontSize: 13 }}>Al opgehaald om {new Date(u.opgehaald_at).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}: {u.doos} van {u.klant} (<span className="ws-mono">{u.nummer}</span>). Er is niets dubbel geboekt.</div>}
                    {u.uitkomst === 'rest_nodig' && <>
                        <span style={{ color: 'var(--ws-warn)', display: 'flex' }}><Wallet size={14} /></span>
                        <div style={{ flex: 1, fontSize: 13 }}><b>{u.klant}</b> · <span className="ws-mono">{u.nummer}</span>{u.reeds_cents > 0 ? ` · reeds betaald ${eur(u.reeds_cents)}` : ''} · te betalen: <b>{eur(u.rest_cents)}</b></div>
                        <Button size="sm" variant="ghost" disabled={bezig} onClick={() => scan(laatste!.invoer, 'contant')}>Contant</Button>
                        <Button size="sm" disabled={bezig} onClick={() => scan(laatste!.invoer, 'pin')}>Pin</Button>
                    </>}
                    {u.uitkomst === 'leeftijd_nodig' && <>
                        <span style={{ color: 'var(--ws-warn)', display: 'flex' }}><IdCard size={14} /></span>
                        <div style={{ flex: 1, fontSize: 13 }}><b>{u.klant}</b> · <span className="ws-mono">{u.nummer}</span> · {u.doos}: er zit alcohol in. Vraag om een ID (18+).</div>
                        <Button size="sm" variant="ghost" disabled={bezig} onClick={() => scan(laatste!.invoer, laatste!.restMethode, 'geweigerd')}>Geweigerd</Button>
                        <Button size="sm" disabled={bezig} onClick={() => scan(laatste!.invoer, laatste!.restMethode, 'vastgesteld')}>ID gezien</Button>
                    </>}
                    {u.uitkomst === 'geweigerd' && <div style={{ flex: 1, fontSize: 13 }}>Geweigerd: {u.doos} van {u.klant} (<span className="ws-mono">{u.nummer}</span>) gaat niet mee. Dat is vastgelegd; er is niets afgeboekt en geen rest geboekt.</div>}
                    {u.uitkomst === 'te_weinig_voorraad' && <div style={{ flex: 1, fontSize: 13 }}>Te weinig voorraad om {u.doos} van <span className="ws-mono">{u.nummer}</span> in te pakken. Er is niets geboekt. Tel het schap en corrigeer de voorraad.</div>}
                    {u.uitkomst === 'niet_betaald' && <div style={{ flex: 1, fontSize: 13 }}>Order <span className="ws-mono">{u.nummer}</span> is niet betaald ({u.status}). Niet meegeven.</div>}
                    {u.uitkomst === 'onbekend' && <div style={{ flex: 1, fontSize: 13 }}>Deze code kennen we niet. Zoek de order op nummer of naam.</div>}
                </div>
            )}
        </div>
    );
}

/* ── De balie: ophalen (BA-2) ────────────────────────────────────────────────
   Eén databasefunctie (winkel_order_ophalen) doet alles in één transactie:
   controleert betaald en al opgehaald, pakt in wat nog niet ingepakt is
   (verkoop_online), boekt de rest en zet de order op opgehaald. Op het scherm
   eerst 18+ (ID gezien / Geweigerd), dan de rest (contant / pin), dan
   Opgehaald. Ongedaan maken kan alleen dezelfde dag en zet alleen de status
   terug; voorraad en rest blijven staan. */

const linkKnop = { fontSize: 12, color: 'var(--muted)', background: 'none', border: 'none', textDecoration: 'underline', cursor: 'pointer', padding: 0 } as const;

function Opgehaald({ order: o, herlaad, melding }: { order: OrderRij; herlaad: () => Promise<void>; melding: Melding }) {
    const [bezig, setBezig] = useState(false);
    const [keuze, setKeuze] = useState<OphaalKeuze>({});
    const [laatste, setLaatste] = useState<OphaalMelding | null>(null);
    if (o.status !== 'betaald') return null;
    const regels = o.winkel_order_regels;
    const ophaalOrder = { ...o, regels };
    const stap = welkeStapNodig(ophaalOrder, keuze);
    const rest = heeftOpenRest(o);
    const ingepakt = regels.length > 0 && regels.every((r) => r.klaargezet_at || r.opgehaald_at);

    function toon(m: OphaalMelding) {
        setLaatste(m);
        melding(m.tekst, m.soort);
    }

    async function haalOp(k: OphaalKeuze) {
        setBezig(true);
        try {
            const r = await zetOpgehaald({ orderId: o.id, opgehaald: true, restMethode: k.restMethode ?? null, leeftijd: k.leeftijd ?? null });
            if ('error' in r) { melding(r.error, 'error'); return; }
            toon(r.data.melding);
            const u = r.data.uitkomst.uitkomst;
            /* Vraagt de database toch nog iets (iemand anders was sneller), dan
               die stap opnieuw; anders schoon beginnen. */
            if (u === 'leeftijd_nodig') setKeuze({ restMethode: k.restMethode });
            else if (u === 'rest_nodig') setKeuze({ leeftijd: k.leeftijd === 'vastgesteld' ? 'vastgesteld' : null });
            else setKeuze({});
            if (u === 'opgehaald' || u === 'al_opgehaald' || u === 'geweigerd') await herlaad();
        } finally { setBezig(false); }
    }

    async function terug() {
        setBezig(true);
        try {
            const r = await zetOpgehaald({ orderId: o.id, opgehaald: false });
            if ('error' in r) { melding(r.error, 'error'); return; }
            toon(r.data.melding);
            if (r.data.uitkomst.uitkomst === 'teruggezet') await herlaad();
        } finally { setBezig(false); }
    }

    const uitkomstRegel = laatste && (
        <div className="ws-order-wat" style={{ color: laatste.soort === 'error' ? 'var(--ws-vuur)' : laatste.soort === 'success' ? 'var(--green)' : 'var(--muted)', textWrap: 'pretty' }}>{laatste.tekst}</div>
    );

    if (stap === 'al_opgehaald') {
        const t = regels.map((r) => r.opgehaald_at).filter((x): x is string => !!x).sort().at(-1);
        return (
            <>
                <div className="ws-order-wat" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Check size={13} style={{ color: 'var(--green)' }} />Opgehaald {t ? new Date(t).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}
                    <button type="button" onClick={() => void terug()} disabled={bezig} style={linkKnop} title="Alleen dezelfde dag; voorraad en rest blijven staan">ongedaan</button>
                </div>
                {uitkomstRegel}
            </>
        );
    }

    let inhoud: ReactNode;
    if (stap === 'leeftijd' || stap === 'geweigerd') {
        inhoud = (
            <div className="ws-rest">
                <span style={{ color: 'var(--ws-warn)', display: 'flex' }}><IdCard size={14} /></span>
                <div style={{ flex: 1, minWidth: 0, fontSize: 13 }}><b>18+</b> · controleer de leeftijd (ID) vóór je meegeeft{rest ? <> · daarna rest <b>{eur(o.rest_cents)}</b></> : null}
                    {o.leeftijd_geweigerd_at && <> · <span style={{ color: 'var(--ws-vuur)' }}>eerder geweigerd {new Date(o.leeftijd_geweigerd_at).toLocaleString('nl-NL', { timeZone: 'Europe/Amsterdam', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></>}
                </div>
                <Button size="sm" variant="ghost" loading={bezig} disabled={bezig} onClick={() => void haalOp({ leeftijd: 'geweigerd' })}>Geweigerd</Button>
                <Button size="sm" disabled={bezig} onClick={() => setKeuze({ ...keuze, leeftijd: 'vastgesteld' })}>ID gezien</Button>
            </div>
        );
    } else if (stap === 'rest') {
        inhoud = (
            <div className="ws-rest">
                <span style={{ color: 'var(--ws-warn)', display: 'flex' }}><Wallet size={14} /></span>
                <div style={{ flex: 1, minWidth: 0, fontSize: 13 }}>{o.betaalwijze === 'bij_afhalen'
                    ? <>Betalen bij afhalen: <b>{eur(o.rest_cents)}</b></>
                    : <><b>Reeds betaald {eur(o.nu_te_betalen_cents)}</b> · te betalen in de winkel: <b>{eur(o.rest_cents)}</b></>}</div>
                <Button size="sm" variant="ghost" disabled={bezig} onClick={() => setKeuze({ ...keuze, restMethode: 'contant' })}>Contant</Button>
                <Button size="sm" disabled={bezig} onClick={() => setKeuze({ ...keuze, restMethode: 'pin' })}>Pin</Button>
            </div>
        );
    } else {
        const gekozen = keuze.leeftijd === 'vastgesteld' || keuze.restMethode;
        inhoud = (
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                {keuze.leeftijd === 'vastgesteld' && <span className="ws-merk" style={{ height: 24 }}><IdCard size={13} />ID gezien</span>}
                {keuze.restMethode && rest && <span className="ws-merk" style={{ height: 24 }}><Wallet size={13} />rest {eur(o.rest_cents)} {keuze.restMethode}</span>}
                {gekozen && <button type="button" onClick={() => setKeuze({})} disabled={bezig} style={linkKnop}>wijzig</button>}
                <Button size="sm" variant={ingepakt ? 'brand' : 'ghost'} icon={<Check size={14} />} loading={bezig} onClick={() => void haalOp(keuze)}
                    title={ingepakt ? undefined : 'Nog niet alles is ingepakt: dat gebeurt nu, en wordt afgeboekt'}>
                    Opgehaald
                </Button>
            </div>
        );
    }
    return <>{inhoud}{uitkomstRegel}</>;
}

/* ── De balie: het restbedrag (S5) ───────────────────────────────────────────
   De rest wordt geboekt bij het ophalen (hierboven), in dezelfde transactie.
   Los boeken alleen nog voor een order die al is meegegeven zonder rest (van
   vóór BA-2). */

function RestBetaling({ order: o, herlaad, melding }: { order: OrderRij; herlaad: () => Promise<void>; melding: Melding }) {
    const [bezig, setBezig] = useState<'contant' | 'pin' | null>(null);
    if (!betaaltAanBalie(o.betaalwijze) || o.status !== 'betaald') return null;
    if (o.rest_betaald_at) {
        const wanneer = new Date(o.rest_betaald_at).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        if (o.betaalwijze === 'bij_afhalen') {
            return <div className="ws-order-wat" style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Check size={13} style={{ color: 'var(--green)' }} />{eur(o.rest_cents)} {o.rest_betaalmethode ?? ''} betaald aan de balie {wanneer}</div>;
        }
        return <div className="ws-order-wat" style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Check size={13} style={{ color: 'var(--green)' }} />Reservering {eur(o.nu_te_betalen_cents)} online · rest {eur(o.rest_cents)} {o.rest_betaalmethode ?? ''} betaald {wanneer}</div>;
    }
    const regels = o.winkel_order_regels;
    if (!heeftOpenRest(o) || !(regels.length > 0 && regels.every((r) => r.opgehaald_at))) return null;
    async function boek(methode: 'contant' | 'pin') {
        setBezig(methode);
        try {
            const r = await boekRestBetaling({ orderId: o.id, methode });
            if ('error' in r) { melding(r.error, 'error'); return; }
            melding(r.data.uitkomst === 'al_geboekt' ? 'Het rest was al geboekt' : `Rest ${eur(o.rest_cents)} geboekt (${methode})`, 'success');
            await herlaad();
        } finally { setBezig(null); }
    }
    return (
        <div className="ws-rest">
            <span style={{ color: 'var(--ws-warn)', display: 'flex' }}><Wallet size={14} /></span>
            <div style={{ flex: 1, minWidth: 0, fontSize: 13 }}><b>Meegegeven zonder {o.betaalwijze === 'bij_afhalen' ? 'betaling' : 'rest'}</b>{o.betaalwijze === 'bij_afhalen' ? '' : ` · reeds betaald ${eur(o.nu_te_betalen_cents)}`} · nog te ontvangen: <b>{eur(o.rest_cents)}</b></div>
            <Button size="sm" variant="ghost" loading={bezig === 'contant'} disabled={bezig != null} onClick={() => boek('contant')}>Contant</Button>
            <Button size="sm" loading={bezig === 'pin'} disabled={bezig != null} onClick={() => boek('pin')}>Pin</Button>
        </div>
    );
}

/* ── Wat de AI las, naast het origineel ────────────────────────────────────── */

const LEGE_WENSEN: Wensen = { vegetarisch: 0, veganistisch: 0, glutenvrij: 0, allergenen: [], overig: [] };

/**
 * Een zelf ingevoerde bestelling: de let-op-punten met !, de toelichting per
 * regel, en bij "prijs volgt" een vakje om de prijs alsnog in te vullen.
 */
function ZelfIngevoerd({ order: o, herlaad, melding }: { order: OrderRij; herlaad: () => Promise<void>; melding: Melding }) {
    const punten = letOpPunten(o.wensen);
    const dieet = [o.wensen?.vegetarisch ? `${o.wensen.vegetarisch} vegetarisch` : null, o.wensen?.veganistisch ? `${o.wensen.veganistisch} veganistisch` : null].filter(Boolean);
    const metUitleg = o.winkel_order_regels.filter((r) => r.toelichting || r.prijs_volgt || r.slug === OP_MAAT_SLUG);
    if (!punten.length && !dieet.length && !metUitleg.length && !o.opmerking) return null;
    return (
        <div className={`ws-wensen${punten.length ? ' ws-wensen-warn' : ''}`}>
            {(punten.length > 0 || dieet.length > 0) && (
                <div className="ws-wensen-kop" style={{ flexWrap: 'wrap', gap: 6 }}>
                    {punten.map((p) => <span key={p} className="ws-merk ws-merk-warn"><TriangleAlert size={13} />{p}</span>)}
                    {dieet.map((d) => <span key={d} className="ws-merk">{d}</span>)}
                </div>
            )}
            <RegelsOpMaat order={o} herlaad={herlaad} melding={melding} />
        </div>
    );
}

/** Regels op maat en regels met uitleg: btw, 18+ en een prijs die nog moet komen. Ook voor een websiteregel met een onbekend artikel. */
function RegelsOpMaat({ order: o, herlaad, melding }: { order: OrderRij; herlaad: () => Promise<void>; melding: Melding }) {
    const metUitleg = o.winkel_order_regels.filter((r) => r.toelichting || r.prijs_volgt || r.slug === OP_MAAT_SLUG);
    const [prijzen, setPrijzen] = useState<Record<number, string>>({});
    const [bezig, setBezig] = useState<number | null>(null);
    async function bewaar(regelId: number) {
        const c = leesEuro(prijzen[regelId] ?? '');
        if (c == null) { melding('Vul een prijs in, bijvoorbeeld 45,00.', 'error'); return; }
        setBezig(regelId);
        try {
            const r = await vulRegelPrijsIn({ regelId, stukCenten: c });
            if ('error' in r) { melding(r.error, 'error'); return; }
            melding('Prijs staat erin; het totaal is bijgewerkt.', 'success');
            await herlaad();
        } finally { setBezig(null); }
    }
    async function zetBtw(regelId: number, btwPct: BtwTarief) {
        setBezig(regelId);
        try {
            const r = await zetRegelBtw({ regelId, btwPct });
            if ('error' in r) { melding(r.error, 'error'); return; }
            melding(`Btw staat op ${btwPct}%.`, 'success');
            await herlaad();
        } finally { setBezig(null); }
    }
    async function zetLeeftijd(regelId: number, alcohol: boolean) {
        setBezig(regelId);
        try {
            const r = await zetRegelLeeftijd({ regelId, alcohol });
            if ('error' in r) { melding(r.error, 'error'); return; }
            melding(alcohol ? 'De kassa vraagt bij het ophalen om de leeftijd.' : '18+ staat uit.', 'success');
            await herlaad();
        } finally { setBezig(null); }
    }
    /* Na afrekenen in de kassa staat de btw op de bon: dan niet meer wijzigen. */
    const btwVast = !!o.rest_betaald_at;
    return (
        <>
            {metUitleg.map((r) => (
                <div key={r.id} className="ws-wensen-origineel" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span><b>{r.aantal}× {r.naam}</b>{r.toelichting ? ` — ${r.toelichting}` : ''}</span>
                    {r.slug === OP_MAAT_SLUG && r.btw_pct != null && (
                        <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                            <span className="ws-onderschrift">Btw</span>
                            <span className="ws-keuze" role="radiogroup" aria-label={`Btw voor ${r.naam}`}>
                                {BTW_TARIEVEN.map((p) => (
                                    <label key={p}>
                                        <input type="radio" name={`btw-${r.id}`} checked={r.btw_pct === p} disabled={btwVast || bezig === r.id} onChange={() => void zetBtw(r.id, p)} />{p}%
                                    </label>
                                ))}
                            </span>
                            <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center', minHeight: 44 }}>
                                <input type="checkbox" checked={!!r.alcohol} disabled={!!r.opgehaald_at || bezig === r.id} onChange={(e) => void zetLeeftijd(r.id, e.target.checked)} />18+
                            </label>
                            {r.btw_pct !== 21 && /wijn|bier|cava|prosecco|champagne|cr[eé]mant|servies|verhuur/i.test(r.naam) && <span style={{ color: 'var(--ws-warn)', fontSize: 13 }}>Drank met alcohol, servies en verhuur: 21%</span>}
                        </span>
                    )}
                    {r.prijs_volgt && (
                        <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                            <span style={{ color: 'var(--ws-warn)', fontWeight: 600 }}>Prijs volgt</span>
                            <input inputMode="decimal" aria-label={`Prijs per stuk voor ${r.naam}`} placeholder="prijs per stuk" value={prijzen[r.id] ?? ''} onChange={(e) => setPrijzen((p) => ({ ...p, [r.id]: e.target.value }))} style={{ width: 120 }} />
                            <Button size="sm" loading={bezig === r.id} onClick={() => void bewaar(r.id)}>Prijs opslaan</Button>
                        </span>
                    )}
                </div>
            ))}
        </>
    );
}

/** kaal: de opmerking en de wensen staan er al boven (zelf ingevoerd); dan alleen de knop en het formulier. */
function WensenBlok({ order: o, kaal = false, herlaad, melding }: { order: OrderRij; kaal?: boolean; herlaad: () => Promise<void>; melding: Melding }) {
    const [form, setForm] = useState<null | { vegetarisch: string; veganistisch: string; glutenvrij: string; allergenen: string; overig: string }>(null);
    const [bezig, setBezig] = useState(false);
    const opmerking = o.opmerking?.trim();
    const nietGelezen = opmerkingNietGelezen(o);
    const samenvatting = wensenSamenvatting(o.wensen);

    async function bewaar(w: Wensen) {
        setBezig(true);
        try {
            const r = await zetWensenHandmatig({ orderId: o.id, wensen: w });
            if ('error' in r) { melding(r.error, 'error'); return; }
            melding('Wensen gezet en het vakje opnieuw geteld', 'success');
            setForm(null);
            await herlaad();
        } finally { setBezig(false); }
    }
    function openForm() {
        const w = o.wensen ?? LEGE_WENSEN;
        setForm({ vegetarisch: String(w.vegetarisch), veganistisch: String(w.veganistisch), glutenvrij: String(w.glutenvrij), allergenen: w.allergenen.join(', '), overig: w.overig.join('; ') });
    }
    function uitForm(): Wensen | null {
        if (!form) return null;
        const n = (s: string) => { const v = Number(s); return Number.isInteger(v) && v >= 0 ? v : NaN; };
        const veg = n(form.vegetarisch), vegan = n(form.veganistisch), gf = n(form.glutenvrij);
        if ([veg, vegan, gf].some(Number.isNaN)) { melding('Aantallen zijn hele getallen, 0 of meer.', 'error'); return null; }
        return {
            vegetarisch: veg, veganistisch: vegan, glutenvrij: gf,
            allergenen: form.allergenen.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
            overig: form.overig.split(';').map((s) => s.trim()).filter(Boolean),
        };
    }

    const formulier = form && (
        <div className="ws-wensen-form">
            <div className="field"><label>Vegetarisch</label><input inputMode="numeric" value={form.vegetarisch} onChange={(e) => setForm({ ...form, vegetarisch: e.target.value })} /></div>
            <div className="field"><label>Veganistisch</label><input inputMode="numeric" value={form.veganistisch} onChange={(e) => setForm({ ...form, veganistisch: e.target.value })} /></div>
            <div className="field"><label>Glutenvrij</label><input inputMode="numeric" value={form.glutenvrij} onChange={(e) => setForm({ ...form, glutenvrij: e.target.value })} /></div>
            <div className="field full"><label>Allergenen</label><input placeholder="noten, pinda, lactose" value={form.allergenen} onChange={(e) => setForm({ ...form, allergenen: e.target.value })} /><div className="field-hint">Gescheiden door komma’s</div></div>
            <div className="field full"><label>Overig</label><input placeholder="graag bellen; komt om half elf" value={form.overig} onChange={(e) => setForm({ ...form, overig: e.target.value })} /><div className="field-hint">Gescheiden door puntkomma’s</div></div>
            <div className="full" style={{ display: 'flex', gap: 8 }}>
                <Button icon={<Check size={14} />} loading={bezig} onClick={() => { const w = uitForm(); if (w) void bewaar(w); }}>Opslaan</Button>
                <Button variant="ghost" onClick={() => setForm(null)}>Annuleren</Button>
            </div>
        </div>
    );
    /* Zonder opmerking is er niets te lezen, maar het antwoord op de allergievraag moet er wel in kunnen. */
    if (kaal || !opmerking) {
        if (form) return <div className="ws-wensen">{formulier}</div>;
        return (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                {!kaal && samenvatting && <span className="ws-merk ws-merk-warn">{samenvatting}</span>}
                <Button variant="ghost" size="sm" onClick={openForm}>{samenvatting ? 'Wensen wijzigen' : 'Wensen of allergie invullen'}</Button>
            </div>
        );
    }
    return (
        <div className={`ws-wensen${nietGelezen ? ' ws-wensen-warn' : ''}`}>
            <div className="ws-wensen-kop">
                {nietGelezen ? (
                    <>
                        <span style={{ color: 'var(--ws-warn)', display: 'flex' }}><MailWarning size={14} /></span>
                        <div style={{ flex: 1, minWidth: 0 }}><span style={{ fontWeight: 600, color: 'var(--ws-warn)' }}>Opmerking niet gelezen — lees zelf</span><span style={{ color: 'var(--muted)' }}> · {o.wensen_bron === 'mislukt' ? 'de AI kon het niet lezen' : 'nog niet gelezen'}</span></div>
                        {!form && <Button variant="ghost" size="sm" icon={<Check size={12} />} loading={bezig} onClick={() => bewaar(LEGE_WENSEN)}>Gelezen</Button>}
                        {!form && <Button variant="ghost" size="sm" onClick={openForm}>Wensen zetten</Button>}
                    </>
                ) : (
                    <>
                        <span style={{ color: 'var(--brand-gold)', display: 'flex' }}><Sparkles size={14} /></span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                            <span style={{ fontWeight: 600 }}>{samenvatting ? `Uit de opmerking: ${samenvatting}` : 'Uit de opmerking: geen wensen'}</span>
                            <span style={{ color: 'var(--muted)' }}> — {o.wensen_bron === 'handmatig' ? 'door jou gezet' : 'gelezen door AI'}</span>
                        </div>
                        {!form && <Button variant="ghost" size="sm" onClick={openForm}>Klopt niet</Button>}
                    </>
                )}
            </div>
            <div className="ws-wensen-origineel">“{opmerking}”</div>
            {formulier}
        </div>
    );
}
