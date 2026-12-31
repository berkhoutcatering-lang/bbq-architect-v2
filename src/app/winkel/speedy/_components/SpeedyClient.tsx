'use client';

/**
 * Het Speedy System in één scherm: producten met hun kostprijs en marge,
 * het dagplan (wat er de dag ervoor uit de vriezer moet), de souschef die
 * meedenkt, en de grondstoffen en bouwstenen waar alles op draait.
 * Alle getallen komen uit src/lib/speedy/rekenen.ts.
 */
import { useMemo, useState, useTransition, type ButtonHTMLAttributes } from 'react';
import { useRouter } from 'next/navigation';
import { Check, ChefHat, Link2, Plus, Search, SlidersHorizontal, Sparkles, Store, X, Zap } from 'lucide-react';
import '@/styles/menu-hub.css';
import '@/styles/winkel.css';
import '@/styles/speedy.css';
import { Werkblad, WerkbladKop, Cijfers, Cijfer, Tabs, Werkbalk, FilterChips, Blok, Leeg } from '@/components/werkblad/Werkblad';
import Button from '@/components/Button';
import SlideOverPanel from '@/components/SlideOverPanel';
import { useToast } from '@/components/Toast';
import {
    INSTELLING_GRENZEN, SOORTEN, STATUSSEN, TAKKEN, euro, gemiddeldPerTak, instellingenVan, kiloTekst, kostprijs, pct, prijsMeldingTekst, prijsVoorMarge,
    prijsWijzigingen, rekenPlan, toets, vorigeWeek,
    type Bouwsteen, type BouwsteenSoort, type Grondstof, type Product, type Regels, type Status, type Tak,
} from '@/lib/speedy/rekenen';
import { telInpak } from '@/lib/speedy/inpak';
import { controleerDag } from '@/lib/speedy/dagcontrole';
import type { LeverancierKoppeling, SpeedyData } from '@/lib/speedy/laden';
import type { SouschefAntwoord, SouschefIdee } from '@/lib/ai/speedySouschef';
import {
    bewaarBouwsteen, bewaarGrondstof, bewaarInstellingen, bewaarPlan, bewaarProduct, koppelGrondstof, laadStartset, neemLeveranciersprijsOver,
    ontkoppelVanToonbank, tikAf, vraagSouschef, verwijderBouwsteen, verwijderGrondstof, verwijderProduct, zetProductOpToonbank, zoekLeveranciersproduct,
} from '../actions';

type Tab = 'producten' | 'plan' | 'souschef' | 'grondstoffen' | 'bouwstenen';
const TABS: { id: Tab; label: string }[] = [
    { id: 'producten', label: 'Producten' },
    { id: 'plan', label: 'Dagplan' },
    { id: 'souschef', label: 'Souschef denkt mee' },
    { id: 'grondstoffen', label: 'Grondstoffen' },
    { id: 'bouwstenen', label: 'Bouwstenen' },
];

const takLabel = (t: Tak) => TAKKEN.find((x) => x.id === t)?.label ?? t;
const statusLabel = (s: Status) => STATUSSEN.find((x) => x.id === s)?.label ?? s;
const centen = (v: string) => Math.round(Number(v.replace(',', '.')) * 100);
const naarEuroVeld = (c: number) => (c / 100).toFixed(2).replace('.', ',');
const stuksTekst = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',');
/** Wat er nu bij de leverancier staat, per gekoppeld product: de invoer voor prijsWijzigingen. */
const kiloprijzen = (data: SpeedyData) => new Map<number, number | null>(Object.values(data.leverancier).map((k) => [k.id, k.kiloprijs_cents]));

/** Keuzeknopje (dag, bouwsteen, snelle vraag): één plek voor het hele scherm. */
function Chip({ className = 'sp-chip', ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
    return <button type="button" className={className} {...rest} />;
}

/** Een rij in een lijst die je kunt openen. */
function Rij({ className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
    return <button type="button" className={`wk-rij ${className}`} {...rest} />;
}

function TakPil({ tak }: { tak: Tak }) {
    return <span className={`sp-pil sp-tak-${tak}`}>{takLabel(tak)}</span>;
}

const DAG_NAMEN = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
function dagLabel(iso: string, vandaag: string): string {
    const d = new Date(`${iso}T12:00:00`);
    const kort = `${DAG_NAMEN[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`;
    return iso === vandaag ? `vandaag · ${kort}` : kort;
}
function plusDagen(iso: string, n: number): string {
    const d = new Date(`${iso}T12:00:00`);
    d.setDate(d.getDate() + n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** `startTab` komt uit de link (?tab=plan vanaf Vandaag); een onbekende waarde opent gewoon de producten. */
export default function SpeedyClient({ data, vandaag, morgen, startTab }: { data: SpeedyData; vandaag: string; morgen: string; startTab?: string }) {
    const router = useRouter();
    const toast = useToast();
    const [bezig, start] = useTransition();
    const [tab, setTab] = useState<Tab>(() => TABS.find((t) => t.id === startTab)?.id ?? 'producten');

    const G = useMemo(() => new Map(data.grondstoffen.map((g) => [g.id, g])), [data.grondstoffen]);
    const B = useMemo(() => new Map(data.bouwstenen.map((b) => [b.id, b])), [data.bouwstenen]);
    const P = useMemo(() => new Map(data.producten.map((p) => [p.id, p])), [data.producten]);
    const perTak = useMemo(() => gemiddeldPerTak(data.producten, G, B), [data.producten, G, B]);
    const morgenStuks = data.plan.filter((r) => r.datum === morgen).reduce((s, r) => s + r.stuks, 0);
    const [regelsOpen, setRegelsOpen] = useState(false);
    /* Het product dat open staat in de lade. Hier, zodat de knop in de kop een nieuw product kan beginnen. */
    const [openProduct, setOpenProduct] = useState<Product | null>(null);
    const kiesTab = (t: Tab) => { setTab(t); setOpenProduct(null); };
    /* Heeft de leverancier een andere kiloprijs dan wij? Dan staat dat bovenaan, met wat het met de marge doet. */
    const prijsMelding = useMemo(
        () => prijsMeldingTekst(prijsWijzigingen(data.grondstoffen.filter((g) => g.actief), kiloprijzen(data), data.producten, B, data.regels)),
        [data, B],
    );

    if (data.ontbreekt) {
        return (
            <Werkblad>
                <WerkbladKop titel="Speedy System" />
                <div className="wb-lijst">
                    <Leeg icoon={<Zap size={20} />} titel="Het Speedy System staat nog niet in de database" tekst="Eerst moet migratie 20261213120000_speedy_system draaien." />
                </div>
            </Werkblad>
        );
    }

    const leeg = data.grondstoffen.length === 0 && data.producten.length === 0;
    const actief = data.producten.filter((p) => p.status === 'actief').length;

    return (
        <Werkblad>
            <WerkbladKop
                titel="Speedy System"
                zin="Vlees uit de vriezer per stuk: kostprijs, marge en dagplan."
                actie={leeg ? undefined : <Button icon={<Plus size={14} />} onClick={() => { setTab('producten'); setOpenProduct({ ...LEEG_PRODUCT }); }}>Nieuw product</Button>}
                acties={leeg ? undefined : <Button variant="ghost" icon={<SlidersHorizontal size={14} />} onClick={() => setRegelsOpen(true)}>Regels</Button>}
            />

            {leeg ? (
                <div className="wb-lijst">
                    <Leeg
                        icoon={<Zap size={20} />}
                        titel="Nog leeg"
                        tekst="Laad de startset van 13 december: 9 grondstoffen (Kroon en Hummel), 13 bouwstenen en 26 producten. Daarna kun je alles aanpassen."
                        actie={
                            <Button disabled={bezig} onClick={() => start(async () => {
                                const r = await laadStartset();
                                if ('error' in r) { toast(r.error, 'error'); return; }
                                toast(`Startset geladen: ${r.data.producten} producten.`, 'success');
                                router.refresh();
                            })}>{bezig ? 'Laden…' : 'Startset laden'}</Button>
                        }
                    />
                </div>
            ) : (
                <>
                    <Cijfers>
                        <Cijfer kop="In de toonbank" waarde={String(actief)} sub={`van ${data.producten.filter((p) => p.status !== 'gestopt').length} producten`} />
                        <Cijfer kop="Marge basis" waarde={pct(perTak.basis.marge)} sub={perTak.basis.aantal ? `gem. ${euro(perTak.basis.kost_cents)} kostprijs` : 'nog geen basis'} />
                        <Cijfer kop="Marge plus" waarde={pct(perTak.plus.marge)} sub={perTak.plus.aantal ? `gem. ${euro(perTak.plus.kost_cents)} kostprijs` : 'nog geen plus'} />
                        <Cijfer kop="Morgen gepland" waarde={String(morgenStuks)} sub={morgenStuks ? 'stuks, zie dagplan' : 'nog niets gepland'} onClick={() => kiesTab('plan')} aan={tab === 'plan'} />
                    </Cijfers>

                    {prijsMelding && (
                        <div className="sp-melding" role="status">
                            <div>
                                <b>{prijsMelding.titel}</b>
                                <p>{prijsMelding.tekst} In Speedy verandert de prijs pas als je hem overneemt.</p>
                            </div>
                            {tab !== 'grondstoffen' && <Button variant="ghost" size="sm" onClick={() => kiesTab('grondstoffen')}>Bekijk grondstoffen</Button>}
                        </div>
                    )}

                    <Tabs opties={TABS} actief={tab} onKies={kiesTab} />

                    {tab === 'producten' && <ProductenTab data={data} G={G} B={B} open={openProduct} setOpen={setOpenProduct} />}
                    {tab === 'plan' && <PlanTab data={data} G={G} B={B} P={P} vandaag={vandaag} morgen={morgen} />}
                    {tab === 'souschef' && <SouschefTab G={G} B={B} R={data.regels} />}
                    {tab === 'grondstoffen' && <GrondstoffenTab data={data} />}
                    {tab === 'bouwstenen' && <BouwstenenTab data={data} />}
                    {regelsOpen && <RegelsEditor regels={data.regels} onClose={() => setRegelsOpen(false)} />}
                </>
            )}
        </Werkblad>
    );
}

/* ── Producten ────────────────────────────────────────────────────────────── */

const LEEG_PRODUCT: Product = {
    id: '', naam: '', tak: 'basis', status: 'idee', grondstof_id: null, gram_rauw: 100, verpakking_cents: 5,
    prijs_incl_cents: 150, btw_pct: 9, seconden_per_stuk: 15, thuis_bereiden: 'Pan, oven, BBQ', notitie: null, bron: 'zelf', artikel_id: null, bouwstenen: [],
};

function ProductenTab({ data, G, B, open, setOpen }: { data: SpeedyData; G: Map<string, Grondstof>; B: Map<string, Bouwsteen>; open: Product | null; setOpen: (p: Product | null) => void }) {
    const [takFilter, setTakFilter] = useState<Tak | 'alle'>('alle');
    const [toonGestopt, setToonGestopt] = useState(false);
    const R = data.regels;
    /* De tellers op de filterknoppen volgen "Ook gestopt". */
    const telbaar = data.producten.filter((p) => toonGestopt || p.status !== 'gestopt');
    const lijst = data.producten
        .filter((p) => (takFilter === 'alle' || p.tak === takFilter) && (toonGestopt || p.status !== 'gestopt'))
        .map((p) => ({ p, k: kostprijs(p, G, B, R.uurloonCents) }));
    const gSet = new Set(G.keys());
    const bSet = new Set(B.keys());

    return (
        <>
            <Werkbalk>
                <FilterChips<Tak | 'alle'>
                    label="Tak"
                    actief={takFilter}
                    onKies={setTakFilter}
                    opties={[
                        { id: 'alle', label: 'Alle', aantal: telbaar.length },
                        ...TAKKEN.map((t) => ({ id: t.id, label: t.label, aantal: telbaar.filter((p) => p.tak === t.id).length })),
                    ]}
                />
                {/* Een losse aan/uit-knop in dezelfde vorm als de filters. */}
                <FilterChips label="Gestopte producten" actief={toonGestopt ? 'gestopt' : ''} onKies={() => setToonGestopt(!toonGestopt)} opties={[{ id: 'gestopt', label: 'Ook gestopt' }]} />
            </Werkbalk>
            <div className="vd-raster"><Blok kop={`${lijst.length} ${lijst.length === 1 ? 'product' : 'producten'}`} breed={12}>
            <div className="wk-lijst">
                <div className="wk-rij wk-rij-kop sp-rij">
                    <span>Product</span>
                    <span className="wk-getal">Prijs</span>
                    <span className="wk-getal sp-alleen-breed">Kost</span>
                    <span className="wk-getal">Marge</span>
                    <span className="wk-getal" title="Verkochte stuks op de Toonbank, laatste 7 dagen">7 dgn</span>
                    <span className="wk-getal sp-alleen-breed">Winst*</span>
                </div>
                {lijst.length === 0 && <div className="wk-rij wk-stil" style={{ cursor: 'default' }}>Geen producten in deze selectie.</div>}
                {lijst.map(({ p, k }) => {
                    const fouten = toets(p, k, gSet, bSet, R).filter((t) => !t.ok).length;
                    return (
                        <Rij key={p.id} className="sp-rij" onClick={() => setOpen(p)}>
                            <span style={{ minWidth: 0 }}>
                                <div className="wk-naam"><TakPil tak={p.tak} />{p.naam}</div>
                                <div className="wk-klein">
                                    {statusLabel(p.status)}
                                    {p.status === 'actief' && !p.artikel_id ? ' · nog niet op de kassa' : ''}
                                    {p.bron === 'souschef' ? ' · van de souschef' : ''}
                                    {fouten > 0 ? <span className="sp-slecht"> · {fouten} {fouten === 1 ? 'regel' : 'regels'} niet gehaald</span> : null}
                                </div>
                            </span>
                            <span className="wk-getal">{euro(p.prijs_incl_cents)}</span>
                            <span className="wk-getal wk-stil sp-alleen-breed">{euro(k.totaal_cents)}</span>
                            <span className={`wk-getal ${k.marge != null && k.marge < R.minMarge[p.tak] ? 'sp-slecht' : ''}`}>{pct(k.marge)}</span>
                            <span className="wk-getal wk-stil">{p.artikel_id ? stuksTekst(data.verkocht[p.artikel_id] ?? 0) : '—'}</span>
                            <span className="wk-getal sp-alleen-breed">{euro(k.winst_na_arbeid_cents)}</span>
                        </Rij>
                    );
                })}
            </div>
            </Blok></div>
            <p className="wk-onder">* Winst per stuk na inkoop, verpakking en arbeid ({euro(R.uurloonCents)} per uur, zie Regels). Prijzen incl. btw, kosten ex btw. 7 dgn: verkochte stuks op de Toonbank in de laatste 7 dagen; een streepje betekent dat het product nog niet op de kassa staat.</p>
            {open && <ProductEditor product={open} data={data} G={G} B={B} onClose={() => setOpen(null)} />}
        </>
    );
}

function ProductEditor({ product, data, G, B, onClose }: { product: Product; data: SpeedyData; G: Map<string, Grondstof>; B: Map<string, Bouwsteen>; onClose: () => void }) {
    const router = useRouter();
    const toast = useToast();
    const [bezig, start] = useTransition();
    const [p, setP] = useState<Product>(product);
    const [prijs, setPrijs] = useState(naarEuroVeld(product.prijs_incl_cents));
    const zet = <K extends keyof Product>(k: K, v: Product[K]) => setP((o) => ({ ...o, [k]: v }));
    const R = data.regels;
    const huidig = { ...p, prijs_incl_cents: centen(prijs) || 0 };
    const k = kostprijs(huidig, G, B, R.uurloonCents);
    const regels = toets(huidig, k, new Set(G.keys()), new Set(B.keys()), R);
    const doel = prijsVoorMarge(k.totaal_cents, R.minMarge[p.tak], p.btw_pct);

    function wissel(id: string) {
        const heeft = p.bouwstenen.some((b) => b.bouwsteen_id === id);
        zet('bouwstenen', heeft ? p.bouwstenen.filter((b) => b.bouwsteen_id !== id) : [...p.bouwstenen, { bouwsteen_id: id, aantal: 1 }]);
    }

    return (
        <SlideOverPanel isOpen onClose={onClose} title={p.id ? p.naam || 'Product' : 'Nieuw product'} subtitle="Kostprijs en marge rekenen mee terwijl je typt." width="lg">
            <div className="sp-form">
                <label className="sp-breed">Naam<input className="kf-input" value={p.naam} onChange={(e) => zet('naam', e.target.value)} placeholder="Bijv. Slavink BBQ" /></label>
                <label>Tak
                    <select className="kf-input" value={p.tak} onChange={(e) => zet('tak', e.target.value as Tak)}>
                        {TAKKEN.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                    </select>
                </label>
                <label>Status
                    <select className="kf-input" value={p.status} onChange={(e) => zet('status', e.target.value as Status)}>
                        {STATUSSEN.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                    </select>
                </label>
                <label>Grondstof
                    <select className="kf-input" value={p.grondstof_id ?? ''} onChange={(e) => zet('grondstof_id', e.target.value || null)}>
                        <option value="">Geen</option>
                        {data.grondstoffen.filter((g) => g.actief || g.id === p.grondstof_id).map((g) => <option key={g.id} value={g.id}>{g.naam} ({euro(g.prijs_per_kg_cents)}/kg)</option>)}
                    </select>
                </label>
                <label>Gram rauw per stuk<input className="kf-input" inputMode="numeric" value={p.gram_rauw} onChange={(e) => zet('gram_rauw', Number(e.target.value) || 0)} /></label>
                <label>Verkoopprijs incl. btw (€)<input className="kf-input" inputMode="decimal" value={prijs} onChange={(e) => setPrijs(e.target.value)} /></label>
                <label>Seconden werk per stuk<input className="kf-input" inputMode="numeric" value={p.seconden_per_stuk} onChange={(e) => zet('seconden_per_stuk', Number(e.target.value) || 0)} /></label>
                <label>Verpakking per stuk (cent)<input className="kf-input" inputMode="numeric" value={p.verpakking_cents} onChange={(e) => zet('verpakking_cents', Number(e.target.value) || 0)} /></label>
                <label>Thuis bereiden<input className="kf-input" value={p.thuis_bereiden ?? ''} onChange={(e) => zet('thuis_bereiden', e.target.value)} placeholder="Pan, oven, BBQ" /></label>
                <div className="sp-breed">
                    <div style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 6 }}>Bouwstenen</div>
                    {SOORTEN.map((s) => {
                        const van = data.bouwstenen.filter((b) => b.soort === s.id && (b.actief || p.bouwstenen.some((x) => x.bouwsteen_id === b.id)));
                        if (van.length === 0) return null;
                        return (
                            <div key={s.id} style={{ marginBottom: 8 }}>
                                <div className="wk-klein" style={{ marginBottom: 4 }}>{s.label}</div>
                                <div className="sp-bouwstenen">
                                    {van.map((b) => (
                                        <Chip key={b.id} aria-pressed={p.bouwstenen.some((x) => x.bouwsteen_id === b.id)} onClick={() => wissel(b.id)}>
                                            {b.naam} · {euro(b.kosten_per_stuk_cents)}
                                        </Chip>
                                    ))}
                                </div>
                            </div>
                        );
                    })}
                </div>
                <label className="sp-breed">Notitie<textarea className="kf-input" rows={3} value={p.notitie ?? ''} onChange={(e) => zet('notitie', e.target.value)} placeholder="Receptuur, bereiding, wat Jan ervan vond…" /></label>
            </div>

            <div className="sp-som">
                <div><span>Kostprijs</span><b>{euro(k.totaal_cents)}</b></div>
                <div><span>Prijs ex btw</span><b>{euro(k.prijs_ex_cents)}</b></div>
                <div><span>Marge</span><b className={k.marge != null && k.marge < R.minMarge[p.tak] ? 'sp-slecht' : 'sp-goed'}>{pct(k.marge)}</b></div>
                <div><span>Winst na arbeid</span><b>{euro(k.winst_na_arbeid_cents)}</b></div>
            </div>
            <p className="wk-onder">Grondstof {euro(k.grondstof_cents)} + bouwstenen {euro(k.bouwstenen_cents)} + verpakking {euro(k.verpakking_cents)}. Voor {pct(R.minMarge[p.tak])} marge: vanaf {euro(doel)}.</p>
            <ul className="sp-toets">
                {regels.map((r) => (
                    <li key={r.melding} className={r.ok ? 'sp-goed' : 'sp-slecht'}>{r.ok ? <Check size={15} /> : <X size={15} />}<span>{r.melding}</span></li>
                ))}
            </ul>

            {p.id && (
                <ToonbankBlok
                    product={product}
                    data={data}
                    gewijzigd={huidig.naam !== product.naam || huidig.prijs_incl_cents !== product.prijs_incl_cents || huidig.btw_pct !== product.btw_pct}
                    nietGehaald={regels.filter((r) => !r.ok).length}
                    onKlaar={onClose}
                />
            )}

            <div className="sp-knoppen">
                <Button disabled={bezig} onClick={() => start(async () => {
                    const r = await bewaarProduct({ ...huidig, id: p.id || undefined });
                    if ('error' in r) { toast(r.error, 'error'); return; }
                    toast('Product bewaard.', 'success');
                    router.refresh();
                    onClose();
                })}>{bezig ? 'Bewaren…' : 'Bewaren'}</Button>
                {p.id && (
                    <Button variant="ghost" disabled={bezig} onClick={() => start(async () => {
                        if (!window.confirm(`${p.naam} verwijderen? Zet hem anders op Gestopt.`)) return;
                        const r = await verwijderProduct({ id: p.id });
                        if ('error' in r) { toast(r.error, 'error'); return; }
                        toast('Product verwijderd.', 'success');
                        router.refresh();
                        onClose();
                    })}>Verwijderen</Button>
                )}
            </div>
        </SlideOverPanel>
    );
}

/**
 * De Toonbank bij een product: op de kassa zetten (nieuw artikel of een
 * bestaand artikel koppelen), of zien wat er staat en wat er verkocht is.
 * Werkt op het bewaarde product, niet op wat er nog in het formulier staat.
 */
function ToonbankBlok({ product, data, gewijzigd, nietGehaald, onKlaar }: { product: Product; data: SpeedyData; gewijzigd: boolean; nietGehaald: number; onKlaar: () => void }) {
    const router = useRouter();
    const toast = useToast();
    const [bezig, start] = useTransition();
    const [kies, setKies] = useState('');
    const artikel = product.artikel_id ? data.artikelen.find((a) => a.id === product.artikel_id) ?? null : null;
    const bezet = new Set(data.producten.map((x) => x.artikel_id).filter(Boolean));
    const vrij = data.artikelen.filter((a) => !bezet.has(a.id));

    function zet(artikelId: string | null) {
        if (nietGehaald > 0 && !window.confirm(`${product.naam} haalt ${nietGehaald} ${nietGehaald === 1 ? 'regel' : 'regels'} van het systeem niet. Toch op de Toonbank zetten?`)) return;
        const bestaand = artikelId ? data.artikelen.find((a) => a.id === artikelId) : null;
        if (bestaand && bestaand.prijs_cents != null && bestaand.prijs_cents !== product.prijs_incl_cents
            && !window.confirm(`${bestaand.naam} kost op de Toonbank nu ${euro(bestaand.prijs_cents)}. Dat wordt ${euro(product.prijs_incl_cents)}, de prijs per stuk uit Speedy. Doorgaan?`)) return;
        start(async () => {
            const r = await zetProductOpToonbank({ productId: product.id, artikelId });
            if ('error' in r) { toast(r.error, 'error'); return; }
            toast(r.data.nieuw ? `${product.naam} staat op de Toonbank, bij Vers vlees.` : `${product.naam} is gekoppeld aan de Toonbank.`, 'success');
            router.refresh();
            onKlaar();
        });
    }

    return (
        <div className="sp-toonbank">
            <div className="wk-sectie" style={{ marginTop: 0 }}><Store size={14} aria-hidden="true" /> Toonbank</div>
            {product.artikel_id ? (
                <>
                    <p className="wk-onder" style={{ marginTop: 0 }}>
                        {artikel ? <>Staat op de kassa als <b>{artikel.naam}</b>{artikel.prijs_cents != null ? ` voor ${euro(artikel.prijs_cents)}` : ''}{artikel.actief && artikel.opToonbank ? '' : ' (staat daar nu uit)'}. </> : 'Gekoppeld aan een artikel op de kassa. '}
                        Verkocht in de laatste 7 dagen: <b>{stuksTekst(data.verkocht[product.artikel_id] ?? 0)}</b> stuks. Een andere prijs hier gaat bij het bewaren mee naar de kassa.
                    </p>
                    {artikel && artikel.prijs_cents != null && artikel.prijs_cents !== product.prijs_incl_cents && (
                        <p className="wk-onder sp-slecht">De kassa staat op {euro(artikel.prijs_cents)}, Speedy op {euro(product.prijs_incl_cents)}. Bewaar het product om de kassa gelijk te trekken.</p>
                    )}
                    <div className="sp-knoppen">
                        <Button variant="ghost" size="sm" disabled={bezig} onClick={() => start(async () => {
                            if (!window.confirm('De koppeling weghalen? Het artikel blijft op de Toonbank staan; uitzetten doe je in het assortiment.')) return;
                            const r = await ontkoppelVanToonbank({ productId: product.id });
                            if ('error' in r) { toast(r.error, 'error'); return; }
                            toast('Koppeling weggehaald.', 'success');
                            router.refresh();
                            onKlaar();
                        })}>Ontkoppelen</Button>
                    </div>
                </>
            ) : (
                <>
                    <p className="wk-onder" style={{ marginTop: 0 }}>
                        Nog niet op de kassa. Op de Toonbank zetten maakt een artikel in de groep Vers vlees voor {euro(product.prijs_incl_cents)} per stuk, {product.btw_pct}% btw.
                        {gewijzigd ? ' Bewaar eerst je wijzigingen.' : ''}
                    </p>
                    <div className="sp-knoppen">
                        <Button icon={<Store size={15} />} disabled={bezig || gewijzigd} onClick={() => zet(null)}>{bezig ? 'Bezig…' : 'Zet op de Toonbank'}</Button>
                    </div>
                    {vrij.length > 0 && (
                        <div className="sp-form" style={{ marginTop: 12 }}>
                            <label className="sp-breed">Of koppel aan een artikel dat er al staat
                                <select className="kf-input" value={kies} onChange={(e) => setKies(e.target.value)}>
                                    <option value="">Kies een artikel…</option>
                                    {vrij.map((a) => <option key={a.id} value={a.id}>{a.naam}{a.prijs_cents != null ? ` · ${euro(a.prijs_cents)}` : ''}{a.opToonbank ? '' : ' · nog niet op de kassa'}</option>)}
                                </select>
                            </label>
                        </div>
                    )}
                    {kies && (
                        <div className="sp-knoppen">
                            <Button variant="ghost" disabled={bezig || gewijzigd} onClick={() => zet(kies)}>Koppelen</Button>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}

/* ── Dagplan ──────────────────────────────────────────────────────────────── */

/** Lokale vergelijking met Gemaakt. Wisselen van dag, plan of artikel begint een nieuwe telling. */
function InpakControle({ naam, gemaakt, perBakje }: { naam: string; gemaakt: number; perBakje: number }) {
    const [eenheid, setEenheid] = useState('');
    const [stickers, setStickers] = useState('');
    const [apart, setApart] = useState('');
    const resultaat = telInpak(gemaakt, perBakje, eenheid, stickers, apart);
    const verschil = resultaat.verschil;
    const wat = eenheid === 'bakjes' ? 'bakjes' : 'stuks';
    const enkel = verschil != null && Math.abs(verschil) === 1;
    const verschilEenheid = enkel ? (eenheid === 'bakjes' ? 'bakje' : 'stuk') : wat;
    const invoer = { width: '100%', minWidth: 0, minHeight: 44, boxSizing: 'border-box' as const };

    return (
        <details style={{ marginTop: 8, overflowWrap: 'anywhere' }}>
            <summary style={{ cursor: 'pointer', padding: '10px 0' }}>{naam} · {gemaakt} gemaakt</summary>
            {perBakje > 1 && (
                <label className="wk-onder">Wat telt Gemaakt? · {perBakje} stuks per bakje
                    <select className="kf-input" aria-label={`Eenheid gemaakt ${naam}`} style={invoer} value={eenheid}
                        onChange={e => { setEenheid(e.target.value); setStickers(''); setApart(''); }}>
                        <option value="">Kies de eenheid</option>
                        <option value="stuks">Losse stuks</option>
                        <option value="bakjes">Hele bakjes</option>
                    </select>
                </label>
            )}
            {(perBakje === 1 || eenheid) && (
                <div className="sp-form" style={{ marginTop: 8 }}>
                    <label>Bakjes met sticker
                        <input className="kf-input" style={invoer} inputMode="numeric" autoComplete="off" aria-label={`Bakjes met sticker ${naam}`}
                            value={stickers} onChange={e => setStickers(e.target.value)} />
                    </label>
                    <label>Overige {wat} apart
                        <input className="kf-input" style={invoer} inputMode="numeric" autoComplete="off" aria-label={`Overige ${wat} apart ${naam}`}
                            value={apart} onChange={e => setApart(e.target.value)} />
                    </label>
                </div>
            )}
            <p role="status" className={`wk-onder${verschil ? ' sp-slecht' : ''}`}>
                {verschil == null ? resultaat.melding : verschil === 0 ? 'Telling sluit.'
                    : verschil > 0 ? `Nog te verklaren · ${verschil} ${verschilEenheid}.` : `Te veel geteld · ${-verschil} ${verschilEenheid}.`}
            </p>
        </details>
    );
}

function PlanTab({ data, G, B, P, vandaag, morgen }: { data: SpeedyData; G: Map<string, Grondstof>; B: Map<string, Bouwsteen>; P: Map<string, Product>; vandaag: string; morgen: string }) {
    const router = useRouter();
    const toast = useToast();
    const [bezig, start] = useTransition();
    const [datum, setDatum] = useState(morgen);
    const dagen = Array.from({ length: 7 }, (_, i) => plusDagen(vandaag, i));
    const vanDag = (d: string) => Object.fromEntries(data.plan.filter((r) => r.datum === d).map((r) => [r.product_id, r.stuks]));
    const [stuks, setStuks] = useState<Record<string, number>>(() => vanDag(morgen));
    /* Wat er in een aftikvak getypt staat en nog niet bewaard is, per planregel. */
    const [tik, setTik] = useState<Record<string, string>>({});
    const kiesDag = (d: string) => { setDatum(d); setStuks(vanDag(d)); setTik({}); };

    const isVandaag = datum === vandaag;
    const bewaard = new Map(data.plan.filter((r) => r.datum === datum).map((r) => [r.product_id, r]));
    const producten = data.producten.filter((p) => p.status === 'actief' || p.status === 'test' || (stuks[p.id] ?? 0) > 0);
    const regels = Object.entries(stuks).map(([product_id, n]) => ({ product_id, stuks: n }));
    const u = rekenPlan(regels, P, G, B, data.regels.uurloonCents);
    const [bekijk, setBekijk] = useState<string | null>(null);
    const geopend = bekijk ? P.get(bekijk) : undefined;
    const checks = controleerDag(producten, stuks, data.artikelen, data.dagcontrole);
    const nakijken = checks.filter(c => c.aandacht.length > 0);
    const onvolledig = data.planOnvolledig || Object.keys(stuks).some(id => stuks[id] > 0 && !P.has(id));
    const vriesDag = plusDagen(datum, -1);
    const dagVorigeWeek = plusDagen(datum, -7);
    const gemaaktSamen = [...bewaard.values()].reduce((som, r) => som + Math.min(r.gemaakt, r.stuks), 0);

    function kopieer() {
        const over = vorigeWeek(data.plan, dagVorigeWeek, new Set(data.producten.filter((p) => p.status !== 'gestopt').map((p) => p.id)));
        const aantal = Object.values(over).reduce((som, n) => som + n, 0);
        if (aantal === 0) { toast(`Op ${dagLabel(dagVorigeWeek, vandaag)} stond er niets in het plan.`, 'info'); return; }
        setStuks(over);
        toast(`Overgenomen van ${dagLabel(dagVorigeWeek, vandaag)}: ${aantal} stuks. Bewaar het plan om het vast te leggen.`, 'success');
    }

    function aftikken(planId: string, gemaakt: number) {
        start(async () => {
            const r = await tikAf({ planId, gemaakt });
            if ('error' in r) { toast(r.error, 'error'); return; }
            setTik((o) => { const n = { ...o }; delete n[planId]; return n; });
            router.refresh();
        });
    }

    return (
        <div className="vd-raster">
            <Blok kop="Wat er gemaakt wordt" breed={8}>
                <div className="sp-bouwstenen" style={{ margin: '8px 0 12px' }}>
                    {dagen.map((d) => <Chip key={d} aria-pressed={datum === d} onClick={() => kiesDag(d)}>{dagLabel(d, vandaag)}</Chip>)}
                </div>
                {producten.length === 0 ? (
                    <div className="kf-empty"><p>Zet eerst producten op Test of In de toonbank.</p></div>
                ) : (
                    <div className="wk-lijst">
                        <div className={`wk-rij wk-rij-kop sp-plan${isVandaag ? ' sp-plan-vandaag' : ''}`}>
                            <span>Product</span><span className="wk-getal">Stuks</span>
                            {isVandaag ? <><span className="wk-getal">Gemaakt</span><span /></> : <span className="wk-getal">Omzet</span>}
                        </div>
                        {producten.map((p) => {
                            const rij = bewaard.get(p.id);
                            return (
                                <div key={p.id} className={`wk-rij sp-plan${isVandaag ? ' sp-plan-vandaag' : ''}`}>
                                    <span className="wk-naam"><TakPil tak={p.tak} />{p.naam}</span>
                                    <input className="kf-input sp-getal-in" inputMode="numeric" aria-label={`Stuks ${p.naam}`} value={stuks[p.id] ?? ''} placeholder="0"
                                        onChange={(e) => setStuks((o) => ({ ...o, [p.id]: Math.max(0, Math.min(5000, Number(e.target.value.replace(/\D/g, '')) || 0)) }))} />
                                    {isVandaag ? (rij && rij.stuks > 0 ? (
                                        <>
                                            <input className="kf-input sp-getal-in" inputMode="numeric" aria-label={`Gemaakt ${p.naam}`} disabled={bezig}
                                                value={tik[rij.id] ?? String(rij.gemaakt)}
                                                onChange={(e) => setTik((o) => ({ ...o, [rij.id]: e.target.value.replace(/\D/g, '').slice(0, 4) }))}
                                                onBlur={() => { const n = tik[rij.id]; if (n != null && Number(n || 0) !== rij.gemaakt) aftikken(rij.id, Number(n || 0)); }} />
                                            <Chip aria-pressed={rij.gemaakt >= rij.stuks} disabled={bezig} aria-label={`${p.naam} ${rij.gemaakt >= rij.stuks ? 'is klaar' : 'klaar melden'}`}
                                                onClick={() => aftikken(rij.id, rij.gemaakt >= rij.stuks ? 0 : rij.stuks)}>
                                                {rij.gemaakt >= rij.stuks ? <><Check size={13} aria-hidden="true" /> Klaar</> : 'Klaar'}
                                            </Chip>
                                        </>
                                    ) : <><span className="wk-getal wk-stil">—</span><span /></>) : (
                                        <span className="wk-getal wk-stil">{(stuks[p.id] ?? 0) > 0 ? euro(p.prijs_incl_cents * (stuks[p.id] ?? 0)) : '—'}</span>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
                <div className="sp-knoppen">
                    <Button disabled={bezig} onClick={() => start(async () => {
                        /* Ook wat bewaard staat maar niet meer in de lijst: anders blijft een regel van een gestopt product hangen. */
                        const ids = new Set([...producten.map((p) => p.id), ...bewaard.keys()]);
                        const r = await bewaarPlan({ datum, regels: [...ids].map((id) => ({ product_id: id, stuks: stuks[id] ?? 0 })) });
                        if ('error' in r) { toast(r.error, 'error'); return; }
                        toast('Dagplan bewaard.', 'success');
                        router.refresh();
                    })}>{bezig ? 'Bewaren…' : 'Plan bewaren'}</Button>
                    <Button variant="ghost" disabled={bezig} onClick={kopieer}>Kopieer vorige week ({dagLabel(dagVorigeWeek, vandaag)})</Button>
                </div>
                {isVandaag && <p className="wk-onder">Aftikken: vul in hoeveel er gemaakt is, of tik op Klaar. Een regel aftikken kan zodra het plan bewaard is.</p>}
                {isVandaag && !onvolledig && checks.some(c => (bewaard.get(c.id)?.gemaakt ?? 0) > 0) && (
                    <details className="sp-toonbank">
                        <summary style={{ cursor: 'pointer' }}>Inpakcontrole · vandaag</summary>
                        <p className="wk-onder">Tel elk bakje met sticker één keer, ook bij een herdruk. Tel apart wat nog geen sticker heeft. Bij twijfel eerst natellen. Alleen vergelijken, zonder opslaan, printen of boeken.</p>
                        {bezig && <p className="wk-onder">Wacht tot de telling en het plan bewaard zijn.</p>}
                        <div hidden={bezig}>{checks.map(c => {
                            const rij = bewaard.get(c.id);
                            if (!rij || rij.gemaakt <= 0) return null;
                            const gewijzigd = stuks[c.id] !== rij.stuks || (tik[rij.id] != null && tik[rij.id] !== String(rij.gemaakt));
                            if (gewijzigd || !c.stuksPerBakje) return (
                                <p key={rij.id} className="wk-onder">{c.naam} · {gewijzigd
                                    ? 'Wacht tot de telling en het plan bewaard zijn.'
                                    : 'Controleer eerst de artikelkoppeling en de eenheid bij Kassa vóór productie.'}</p>
                            );
                            return <InpakControle key={`${datum}-${rij.id}-${rij.gemaakt}-${P.get(c.id)?.artikel_id}-${c.stuksPerBakje}`}
                                naam={c.naam} gemaakt={rij.gemaakt} perBakje={c.stuksPerBakje} />;
                        })}</div>
                    </details>
                )}
            </Blok>

            <Blok kop={`Samen · ${dagLabel(datum, vandaag)}`} breed={4}>
                <div className="sp-som" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                    <div><span>Stuks</span><b>{u.stuks}</b></div>
                    {isVandaag
                        ? <div><span>Gemaakt</span><b>{gemaaktSamen}</b></div>
                        : <div><span>Werk</span><b>{u.minuten >= 60 ? `${Math.floor(u.minuten / 60)} u ${u.minuten % 60} min` : `${u.minuten} min`}</b></div>}
                    <div><span>Omzet incl. btw</span><b>{euro(u.omzet_incl_cents)}</b></div>
                    <div><span>Winst na arbeid</span><b>{euro(u.winst_cents - u.arbeid_cents)}</b></div>
                </div>
                {onvolledig ? (
                    <p className="wk-onder sp-slecht">Dagplan niet volledig gelezen. Ververs vóór je de kassakoppelingen controleert.</p>
                ) : checks.length > 0 && (
                    <div className="sp-toonbank">
                        <div className="wk-sectie" style={{ marginTop: 0 }}>Kassa vóór productie</div>
                        <p className="wk-onder" role="status">{nakijken.length} van {checks.length} producten nakijken</p>
                        {nakijken.map(c => (
                            <div key={c.id} style={{ marginBottom: 12 }}>
                                <b>{c.naam}</b>
                                <ul className="sp-toets">{c.aandacht.map(zin => <li key={zin}>{zin}</li>)}</ul>
                                <Button variant="ghost" size="sm" disabled={bezig} onClick={() => setBekijk(c.id)}>Bekijk {c.naam}</Button>
                            </div>
                        ))}
                        <details>
                            <summary>Codes en etiketten</summary>
                            <ul className="sp-toets">
                                {checks.map(c => <li key={c.id}>{c.naam} · {c.route ?? 'route nog controleren'}</li>)}
                            </ul>
                            <p className="wk-onder">Test de eerste scan op de kassa. Deze controle boekt geen voorraad en toetst geen houdbaarheid of allergenen.</p>
                        </details>
                    </div>
                )}
                {geopend && <ProductEditor key={geopend.id} product={geopend} data={data} G={G} B={B} onClose={() => setBekijk(null)} />}
                <div className="wk-sectie">Uit de vriezer op {dagLabel(vriesDag, vandaag)}</div>
                {u.uitVriezer.length === 0 ? <p className="wk-onder">Nog niets gepland.</p> : (
                    <ul className="sp-toets">
                        {u.uitVriezer.map((v) => <li key={v.grondstof_id}><b style={{ minWidth: 64, display: 'inline-block' }}>{kiloTekst(v.kg)}</b> {v.naam}</li>)}
                    </ul>
                )}
                <p className="wk-onder">Ontdooien in de koelcel. Wat over is gaat naar de oven, broodjes of het buffet, nooit terug de vriezer in.</p>
                {u.bouwstenen.length > 0 && (
                    <>
                        <div className="wk-sectie">Bouwstenen klaarzetten</div>
                        <ul className="sp-toets">
                            {u.bouwstenen.map((b) => <li key={b.bouwsteen_id}><b style={{ minWidth: 64, display: 'inline-block' }}>{String(b.porties).replace('.', ',')}×</b> {b.naam}</li>)}
                        </ul>
                    </>
                )}
            </Blok>
        </div>
    );
}

/* ── Souschef ─────────────────────────────────────────────────────────────── */

const SNELLE_VRAGEN = [
    'Bedenk 5 nieuwe basisproducten die kinderen lekker vinden.',
    'Welke producten halen de marge niet en wat moet ik doen?',
    'Wat leg ik zaterdag in de toonbank, met 150 stuks?',
    'Bedenk 3 plusproducten voor een buffet.',
    'Wat kan ik met beenham van de smoker binnen dit systeem?',
];

function SouschefTab({ G, B, R }: { G: Map<string, Grondstof>; B: Map<string, Bouwsteen>; R: Regels }) {
    const router = useRouter();
    const toast = useToast();
    const [bezig, start] = useTransition();
    const [vraag, setVraag] = useState('');
    const [antwoord, setAntwoord] = useState<SouschefAntwoord | null>(null);
    const [toegevoegd, setToegevoegd] = useState<Set<string>>(new Set());

    function stel(v: string) {
        setVraag(v);
        start(async () => {
            const r = await vraagSouschef({ vraag: v });
            if ('error' in r) { toast(r.error, 'error'); return; }
            setAntwoord(r.data);
        });
    }

    function neemOver(i: SouschefIdee) {
        start(async () => {
            const r = await bewaarProduct({
                naam: i.naam, tak: i.tak, status: 'idee', grondstof_id: i.grondstof_id, gram_rauw: i.gram_rauw, verpakking_cents: 5,
                prijs_incl_cents: i.prijs_incl_cents, btw_pct: 9, seconden_per_stuk: i.seconden_per_stuk, thuis_bereiden: i.thuis_bereiden,
                notitie: [i.waarom, i.nieuwe_bouwsteen ? `Mist nog bouwsteen: ${i.nieuwe_bouwsteen}` : ''].filter(Boolean).join('\n'),
                bron: 'souschef', bouwstenen: i.bouwstenen,
            });
            if ('error' in r) { toast(r.error, 'error'); return; }
            setToegevoegd((o) => new Set(o).add(i.naam));
            toast(`${i.naam} staat bij Producten als idee.`, 'success');
            router.refresh();
        });
    }

    return (
        <div className="vd-raster">
            <Blok kop="Vraag de souschef" breed={12} rechts={<ChefHat size={15} aria-hidden="true" />}>
                <p className="wk-onder" style={{ marginTop: 0 }}>De souschef kent je grondstoffen, bouwstenen en producten. Hij bedenkt en beoordeelt; de marge rekent het systeem zelf na. Er wordt niets bewaard tot jij op Toevoegen klikt.</p>
                <div className="sp-bouwstenen" style={{ margin: '10px 0' }}>
                    {SNELLE_VRAGEN.map((v) => <Chip key={v} disabled={bezig} onClick={() => stel(v)}>{v}</Chip>)}
                </div>
                <textarea className="kf-input" rows={3} value={vraag} onChange={(e) => setVraag(e.target.value)} placeholder="Bijv. ik wil iets met kipdij en kaas voor de gourmet, onder de € 2,50" style={{ width: '100%' }} />
                <div className="sp-knoppen">
                    <Button disabled={bezig || vraag.trim().length < 3} onClick={() => stel(vraag)} icon={<Sparkles size={15} />}>{bezig ? 'De souschef denkt…' : 'Vraag'}</Button>
                </div>
            </Blok>

            {antwoord && (
                <Blok kop="Antwoord" breed={12}>
                    {antwoord.advies && <p className="sp-advies">{antwoord.advies}</p>}
                    {antwoord.ideeen.map((i) => {
                        const k = kostprijs({ ...i, verpakking_cents: 5, btw_pct: 9 }, G, B, R.uurloonCents);
                        const genoeg = k.marge != null && k.marge >= R.minMarge[i.tak];
                        return (
                            <div key={i.naam} className="sp-idee">
                                <h3><TakPil tak={i.tak} />{i.naam}</h3>
                                <div className="wk-klein" style={{ whiteSpace: 'normal' }}>
                                    {G.get(i.grondstof_id)?.naam} · {i.gram_rauw} g · {i.bouwstenen.map((b) => B.get(b.bouwsteen_id)?.naam).filter(Boolean).join(', ') || 'geen bouwstenen'} · {i.seconden_per_stuk} sec · {i.thuis_bereiden}
                                </div>
                                <div className="sp-som">
                                    <div><span>Prijs</span><b>{euro(i.prijs_incl_cents)}</b></div>
                                    <div><span>Kostprijs</span><b>{euro(k.totaal_cents)}</b></div>
                                    <div><span>Marge</span><b className={genoeg ? 'sp-goed' : 'sp-slecht'}>{pct(k.marge)}</b></div>
                                    <div><span>Winst na arbeid</span><b>{euro(k.winst_na_arbeid_cents)}</b></div>
                                </div>
                                <p className="wk-onder">{i.waarom}{i.nieuwe_bouwsteen ? ` Mist nog: ${i.nieuwe_bouwsteen}.` : ''}</p>
                                <Button variant="ghost" disabled={bezig || toegevoegd.has(i.naam)} onClick={() => neemOver(i)}>
                                    {toegevoegd.has(i.naam) ? <><Check size={15} /> Toegevoegd</> : <><Plus size={15} /> Toevoegen als idee</>}
                                </Button>
                            </div>
                        );
                    })}
                </Blok>
            )}
        </div>
    );
}

/* ── Grondstoffen ─────────────────────────────────────────────────────────── */

function GrondstoffenTab({ data }: { data: SpeedyData }) {
    const [open, setOpen] = useState<Grondstof | null>(null);
    const gebruik = (id: string) => data.producten.filter((p) => p.grondstof_id === id && p.status !== 'gestopt').length;
    return (
        <>
            <div className="wk-kop" style={{ marginBottom: 10 }}>
                <p className="wk-onder" style={{ margin: 0 }}>Wat er in de vriezer ligt. Pas de prijs aan als er een nieuwe prijslijst komt: alle marges rekenen mee. Hangt een grondstof aan de leverancierscatalogus, dan zie je hier wanneer de prijs daar verandert.</p>
                <Button variant="ghost" icon={<Plus size={15} />} onClick={() => setOpen({ id: '', naam: '', leverancier: null, prijs_per_kg_cents: 0, prijs_datum: null, notitie: null, actief: true, supplier_product_id: null })}>Grondstof</Button>
            </div>
            <div className="vd-raster"><Blok kop={`${data.grondstoffen.length} grondstoffen`} breed={12}>
            <div className="wk-lijst">
                <div className="wk-rij wk-rij-kop sp-basis"><span>Grondstof</span><span className="wk-getal">Prijs per kg</span><span className="wk-getal">In</span></div>
                {data.grondstoffen.map((g) => {
                    const k = g.supplier_product_id != null ? data.leverancier[String(g.supplier_product_id)] ?? null : null;
                    const anders = k?.kiloprijs_cents != null && k.kiloprijs_cents !== g.prijs_per_kg_cents;
                    return (
                    <Rij key={g.id} className="sp-basis" onClick={() => setOpen(g)}>
                        <span style={{ minWidth: 0 }}>
                            <div className="wk-naam">{g.naam}{!g.actief ? ' (niet actief)' : ''}</div>
                            <div className="wk-klein">
                                {[g.leverancier, g.prijs_datum ? `prijs van ${g.prijs_datum.split('-').reverse().join('-')}` : null].filter(Boolean).join(' · ')}
                                {anders && k?.kiloprijs_cents != null ? <span className="sp-slecht"> · bij de leverancier nu {euro(k.kiloprijs_cents)}</span>
                                    : g.supplier_product_id != null ? ' · gekoppeld aan de catalogus' : null}
                            </div>
                        </span>
                        <span className="wk-getal">{euro(g.prijs_per_kg_cents)}</span>
                        <span className="wk-getal wk-stil">{gebruik(g.id)}</span>
                    </Rij>
                    );
                })}
            </div>
            </Blok></div>
            {open && <GrondstofEditor g={open} data={data} onClose={() => setOpen(null)} />}
        </>
    );
}

function GrondstofEditor({ g, data, onClose }: { g: Grondstof; data: SpeedyData; onClose: () => void }) {
    const router = useRouter();
    const toast = useToast();
    const [bezig, start] = useTransition();
    const [v, setV] = useState({ ...g, prijs: naarEuroVeld(g.prijs_per_kg_cents) });
    return (
        <SlideOverPanel isOpen onClose={onClose} title={g.id ? g.naam : 'Nieuwe grondstof'} width="md">
            <div className="sp-form">
                <label className="sp-breed">Naam<input className="kf-input" value={v.naam} onChange={(e) => setV({ ...v, naam: e.target.value })} /></label>
                <label>Leverancier<input className="kf-input" value={v.leverancier ?? ''} onChange={(e) => setV({ ...v, leverancier: e.target.value })} /></label>
                <label>Prijs per kg ex btw (€)<input className="kf-input" inputMode="decimal" value={v.prijs} onChange={(e) => setV({ ...v, prijs: e.target.value })} /></label>
                <label>Datum prijslijst<input type="date" className="kf-input" value={v.prijs_datum ?? ''} onChange={(e) => setV({ ...v, prijs_datum: e.target.value || null })} /></label>
                <label>Actief
                    <select className="kf-input" value={v.actief ? 'ja' : 'nee'} onChange={(e) => setV({ ...v, actief: e.target.value === 'ja' })}><option value="ja">Ja</option><option value="nee">Nee</option></select>
                </label>
                <label className="sp-breed">Notitie<textarea className="kf-input" rows={2} value={v.notitie ?? ''} onChange={(e) => setV({ ...v, notitie: e.target.value })} /></label>
            </div>
            {g.id && <LeverancierBlok g={g} data={data} onKlaar={onClose} />}
            <div className="sp-knoppen">
                <Button disabled={bezig} onClick={() => start(async () => {
                    const r = await bewaarGrondstof({ id: g.id || undefined, naam: v.naam, leverancier: v.leverancier, prijs_per_kg_cents: centen(v.prijs), prijs_datum: v.prijs_datum, notitie: v.notitie, actief: v.actief });
                    if ('error' in r) { toast(r.error, 'error'); return; }
                    toast('Grondstof bewaard.', 'success'); router.refresh(); onClose();
                })}>{bezig ? 'Bewaren…' : 'Bewaren'}</Button>
                {g.id && <Button variant="ghost" disabled={bezig} onClick={() => start(async () => {
                    if (!window.confirm(`${g.naam} verwijderen?`)) return;
                    const r = await verwijderGrondstof({ id: g.id });
                    if ('error' in r) { toast(r.error, 'error'); return; }
                    toast('Grondstof verwijderd.', 'success'); router.refresh(); onClose();
                })}>Verwijderen</Button>}
            </div>
        </SlideOverPanel>
    );
}

/**
 * De leverancier bij een grondstof: koppelen aan een product uit de
 * leverancierscatalogus, zien wat de kilo daar nu kost en die prijs overnemen.
 * Overnemen gebeurt alleen met de knop; er verandert nooit vanzelf een prijs.
 */
function LeverancierBlok({ g, data, onKlaar }: { g: Grondstof; data: SpeedyData; onKlaar: () => void }) {
    const router = useRouter();
    const toast = useToast();
    const [bezig, start] = useTransition();
    const [zoek, setZoek] = useState(g.naam.split(/[\s(]/)[0] ?? '');
    const [treffers, setTreffers] = useState<LeverancierKoppeling[] | null>(null);
    const k = g.supplier_product_id != null ? data.leverancier[String(g.supplier_product_id)] ?? null : null;
    const nieuw = k?.kiloprijs_cents ?? null;
    const anders = nieuw != null && nieuw !== g.prijs_per_kg_cents;
    const onder = anders && k
        ? prijsWijzigingen([g], new Map([[k.id, nieuw]]), data.producten, new Map(data.bouwstenen.map((b) => [b.id, b])), data.regels).onderMarge
        : [];

    function zoekNu() {
        start(async () => {
            const r = await zoekLeveranciersproduct({ zoek });
            if ('error' in r) { toast(r.error, 'error'); return; }
            setTreffers(r.data);
        });
    }
    function koppel(id: number | null) {
        start(async () => {
            const r = await koppelGrondstof({ grondstofId: g.id, supplierProductId: id });
            if ('error' in r) { toast(r.error, 'error'); return; }
            toast(id == null ? 'Koppeling weggehaald.' : `${g.naam} hangt nu aan ${r.data.koppeling?.naam ?? 'de catalogus'}.`, 'success');
            router.refresh();
            onKlaar();
        });
    }

    return (
        <div className="sp-toonbank">
            <div className="wk-sectie" style={{ marginTop: 0 }}><Link2 size={14} aria-hidden="true" /> Leverancier</div>
            {g.supplier_product_id != null ? (
                <>
                    <p className="wk-onder" style={{ marginTop: 0 }}>
                        {k ? <>Gekoppeld aan <b>{k.naam}</b>{k.leverancier ? ` (${k.leverancier})` : ''}. </> : 'Gekoppeld, maar het product staat niet meer in de leverancierscatalogus. '}
                        {k && (nieuw != null ? <>Daar kost de kilo nu <b>{euro(nieuw)}</b> ex btw.</> : 'Uit dit product is geen kiloprijs te halen; vul de prijs hierboven zelf in.')}
                    </p>
                    {anders && nieuw != null && (
                        <p className="wk-onder sp-slecht">
                            In Speedy staat {euro(g.prijs_per_kg_cents)}. Met de prijs van de leverancier {onder.length === 0
                                ? 'halen alle producten hun marge nog.'
                                : `${onder.length === 1 ? 'komt 1 product' : `komen ${onder.length} producten`} onder de marge: ${onder.slice(0, 4).map((p) => p.naam).join(', ')}${onder.length > 4 ? ` en nog ${onder.length - 4}` : ''}.`}
                        </p>
                    )}
                    <div className="sp-knoppen">
                        {anders && nieuw != null && (
                            <Button size="sm" disabled={bezig} onClick={() => start(async () => {
                                const r = await neemLeveranciersprijsOver({ grondstofId: g.id });
                                if ('error' in r) { toast(r.error, 'error'); return; }
                                toast(`${g.naam} staat nu op ${euro(r.data.prijs_per_kg_cents)} per kg.`, 'success');
                                router.refresh();
                                onKlaar();
                            })}>{bezig ? 'Bezig…' : `Neem ${euro(nieuw)} over`}</Button>
                        )}
                        <Button variant="ghost" size="sm" disabled={bezig} onClick={() => koppel(null)}>Ontkoppelen</Button>
                    </div>
                </>
            ) : (
                <>
                    <p className="wk-onder" style={{ marginTop: 0 }}>Koppel deze grondstof aan een product uit de leverancierscatalogus. Komt er een nieuwe prijslijst binnen, dan zie je hier wat de kilo daar kost en wat dat met je marges doet. De prijs in Speedy verandert pas als je hem overneemt.</p>
                    <form className="sp-zoek" onSubmit={(e) => { e.preventDefault(); if (zoek.trim().length >= 2) zoekNu(); }}>
                        <input className="kf-input" aria-label="Zoek in de leverancierscatalogus" value={zoek} onChange={(e) => setZoek(e.target.value)} placeholder="Bijv. kipdij" />
                        <Button type="submit" variant="ghost" size="sm" icon={<Search size={14} />} disabled={bezig || zoek.trim().length < 2}>{bezig ? 'Zoeken…' : 'Zoek'}</Button>
                    </form>
                    {treffers && treffers.length === 0 && <p className="wk-onder">Niets gevonden in de leverancierscatalogus.</p>}
                    {treffers && treffers.length > 0 && (
                        <div className="wk-lijst" style={{ marginTop: 10 }}>
                            {treffers.map((t) => (
                                <Rij key={t.id} className="sp-treffer" disabled={bezig} onClick={() => koppel(t.id)}>
                                    <span style={{ minWidth: 0 }}>
                                        <div className="wk-naam">{t.naam}</div>
                                        <div className="wk-klein">{t.leverancier ?? 'Leverancier onbekend'}</div>
                                    </span>
                                    <span className={`wk-getal ${t.kiloprijs_cents == null ? 'wk-stil' : ''}`}>{t.kiloprijs_cents == null ? 'geen kiloprijs' : `${euro(t.kiloprijs_cents)}/kg`}</span>
                                </Rij>
                            ))}
                        </div>
                    )}
                </>
            )}
        </div>
    );
}

/* ── Regels ───────────────────────────────────────────────────────────────── */

function RegelsEditor({ regels, onClose }: { regels: Regels; onClose: () => void }) {
    const router = useRouter();
    const toast = useToast();
    const [bezig, start] = useTransition();
    const begin = instellingenVan(regels);
    const [uurloon, setUurloon] = useState(naarEuroVeld(begin.uurloon_cents));
    const [marge, setMarge] = useState<Record<Tak, string>>({
        basis: String(begin.min_marge_pct.basis), plus: String(begin.min_marge_pct.plus), smoker: String(begin.min_marge_pct.smoker), inkoop: String(begin.min_marge_pct.inkoop),
    });
    return (
        <SlideOverPanel isOpen onClose={onClose} title="Regels" subtitle="Waar Speedy mee rekent. Geldt voor alle producten." width="md">
            <div className="sp-form">
                <label className="sp-breed">Uurloon (€ per uur)
                    <input className="kf-input" inputMode="decimal" value={uurloon} onChange={(e) => setUurloon(e.target.value)} />
                </label>
                {TAKKEN.map((t) => (
                    <label key={t.id}>Minimale marge {t.label.toLowerCase()} (%)
                        <input className="kf-input" inputMode="numeric" value={marge[t.id]}
                            onChange={(e) => setMarge((o) => ({ ...o, [t.id]: e.target.value.replace(/\D/g, '').slice(0, 2) }))} />
                    </label>
                ))}
            </div>
            <p className="wk-onder">Het uurloon bepaalt de winst na arbeid. De minimale marge is de grens per tak: een product dat eronder zit krijgt een rode regel, en bij een nieuwe prijs van de leverancier tellen we hoeveel producten eronder komen. Marge tussen {INSTELLING_GRENZEN.margePct.min} en {INSTELLING_GRENZEN.margePct.max} procent.</p>
            <div className="sp-knoppen">
                <Button disabled={bezig} onClick={() => start(async () => {
                    const r = await bewaarInstellingen({
                        uurloon_cents: centen(uurloon),
                        min_marge_pct: { basis: marge.basis, plus: marge.plus, smoker: marge.smoker, inkoop: marge.inkoop },
                    });
                    if ('error' in r) { toast(r.error, 'error'); return; }
                    toast('Regels bewaard.', 'success');
                    router.refresh();
                    onClose();
                })}>{bezig ? 'Bewaren…' : 'Bewaren'}</Button>
            </div>
        </SlideOverPanel>
    );
}

/* ── Bouwstenen ───────────────────────────────────────────────────────────── */

function BouwstenenTab({ data }: { data: SpeedyData }) {
    const [open, setOpen] = useState<Bouwsteen | null>(null);
    const gebruik = (id: string) => data.producten.filter((p) => p.status !== 'gestopt' && p.bouwstenen.some((b) => b.bouwsteen_id === id)).length;
    return (
        <>
            <div className="wk-kop" style={{ marginBottom: 10 }}>
                <p className="wk-onder" style={{ margin: 0 }}>Hoe vaker een bouwsteen terugkomt, hoe sneller je werkt. Maak ze in batch.</p>
                <Button variant="ghost" icon={<Plus size={15} />} onClick={() => setOpen({ id: '', naam: '', soort: 'smaak', kosten_per_stuk_cents: 5, herkomst: 'zelf', notitie: null, actief: true })}>Bouwsteen</Button>
            </div>
            <div className="vd-raster"><Blok kop={`${data.bouwstenen.length} bouwstenen`} breed={12}>
            <div className="wk-lijst">
                <div className="wk-rij wk-rij-kop sp-basis"><span>Bouwsteen</span><span className="wk-getal">Per stuk</span><span className="wk-getal">In</span></div>
                {data.bouwstenen.map((b) => (
                    <Rij key={b.id} className="sp-basis" onClick={() => setOpen(b)}>
                        <span style={{ minWidth: 0 }}>
                            <div className="wk-naam">{b.naam}{!b.actief ? ' (niet actief)' : ''}</div>
                            <div className="wk-klein">{SOORTEN.find((s) => s.id === b.soort)?.label} · {b.herkomst === 'zelf' ? 'zelf maken' : 'inkoop'}{b.notitie ? ` · ${b.notitie}` : ''}</div>
                        </span>
                        <span className="wk-getal">{euro(b.kosten_per_stuk_cents)}</span>
                        <span className="wk-getal wk-stil">{gebruik(b.id)}</span>
                    </Rij>
                ))}
            </div>
            </Blok></div>
            {open && <BouwsteenEditor b={open} onClose={() => setOpen(null)} />}
        </>
    );
}

function BouwsteenEditor({ b, onClose }: { b: Bouwsteen; onClose: () => void }) {
    const router = useRouter();
    const toast = useToast();
    const [bezig, start] = useTransition();
    const [v, setV] = useState({ ...b, kosten: naarEuroVeld(b.kosten_per_stuk_cents) });
    return (
        <SlideOverPanel isOpen onClose={onClose} title={b.id ? b.naam : 'Nieuwe bouwsteen'} width="md">
            <div className="sp-form">
                <label className="sp-breed">Naam<input className="kf-input" value={v.naam} onChange={(e) => setV({ ...v, naam: e.target.value })} /></label>
                <label>Soort
                    <select className="kf-input" value={v.soort} onChange={(e) => setV({ ...v, soort: e.target.value as BouwsteenSoort })}>
                        {SOORTEN.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                    </select>
                </label>
                <label>Kosten per stuk ex btw (€)<input className="kf-input" inputMode="decimal" value={v.kosten} onChange={(e) => setV({ ...v, kosten: e.target.value })} /></label>
                <label>Herkomst
                    <select className="kf-input" value={v.herkomst} onChange={(e) => setV({ ...v, herkomst: e.target.value as 'zelf' | 'inkoop' })}><option value="zelf">Zelf maken</option><option value="inkoop">Inkoop</option></select>
                </label>
                <label>Actief
                    <select className="kf-input" value={v.actief ? 'ja' : 'nee'} onChange={(e) => setV({ ...v, actief: e.target.value === 'ja' })}><option value="ja">Ja</option><option value="nee">Nee</option></select>
                </label>
                <label className="sp-breed">Notitie<textarea className="kf-input" rows={2} value={v.notitie ?? ''} onChange={(e) => setV({ ...v, notitie: e.target.value })} placeholder="Recept, batchgrootte, houdbaarheid…" /></label>
            </div>
            <div className="sp-knoppen">
                <Button disabled={bezig} onClick={() => start(async () => {
                    const r = await bewaarBouwsteen({ id: b.id || undefined, naam: v.naam, soort: v.soort, kosten_per_stuk_cents: centen(v.kosten), herkomst: v.herkomst, notitie: v.notitie, actief: v.actief });
                    if ('error' in r) { toast(r.error, 'error'); return; }
                    toast('Bouwsteen bewaard.', 'success'); router.refresh(); onClose();
                })}>{bezig ? 'Bewaren…' : 'Bewaren'}</Button>
                {b.id && <Button variant="ghost" disabled={bezig} onClick={() => start(async () => {
                    if (!window.confirm(`${b.naam} verwijderen?`)) return;
                    const r = await verwijderBouwsteen({ id: b.id });
                    if ('error' in r) { toast(r.error, 'error'); return; }
                    toast('Bouwsteen verwijderd.', 'success'); router.refresh(); onClose();
                })}>Verwijderen</Button>}
            </div>
        </SlideOverPanel>
    );
}
