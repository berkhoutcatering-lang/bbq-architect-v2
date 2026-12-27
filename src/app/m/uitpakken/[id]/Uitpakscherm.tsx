'use client';

/**
 * Uitpakscherm (telefoon). Scan een product, tik af wat er goed binnen is,
 * meld wat er mis is (te weinig, kapot). Pas bij "Klaar" gaat het de
 * voorraad in, alles in één keer. In schaduw kun je scannen en tellen, maar
 * niet boeken.
 *
 * Een handscanner werkt als toetsenbord: hij typt de code en drukt Enter.
 */
import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ArrowLeft, Check, CheckCircle2, Eye, ScanBarcode, Undo2 } from 'lucide-react';
import '@/styles/menu-hub.css';
import Button from '@/components/Button';
import BarcodeScanner from '@/components/BarcodeScanner';
import { AFWIJKING_TEKST, klaarOmTeBoeken, verschilDelen, type Afwijking } from '@/lib/kantoor/ontvangst/aftik';
import type { ScanUitslag } from '@/lib/kantoor/ontvangst/scan';
import { verkleinFoto } from '@/app/souschef/_lib/useSouschef';
import { geteld, klaar, koppel, koppelProduct, scan, tikAf, tikTerug, zetFactuuraantal, zoekProduct, type Productkeuze } from '../actions';

export interface UitpakRegel {
    id: string;
    naam: string;
    bron: string;
    nieuw: boolean;
    foto: string | null;
    maat: string;
    /** In stuks. Null: dat staat niet op de factuur. */
    gefactureerd: number | null;
    opFactuur: number | null;
    /** Dit aantal vulde de eigenaar zelf in, dus hij mag een tikfout ook verbeteren. */
    zelfIngevuld?: boolean;
    eenheid: string | null;
    /** Stuks per eenheid: van de factuur of uit de koppeling. */
    inhoud: number | null;
    dozen: number | null;
    telInhoud: number | null;
    los: number | null;
    kapot: number;
    kapotFoto: string | null;
    gekoppeld: boolean;
    /** De factuur noemt een ander aantal per doos dan de vorige keer. Dan weten we het niet, tot er gekeken is. */
    andersPer?: { factuur: number; vorige: number } | null;
    ontvangen: number | null;
    afwijking: Afwijking | null;
    notitie: string | null;
    barcode: string | null;
    afgetikt: boolean;
    /** De eigenaar stuurde deze regel terug: waarom hij opnieuw geteld moet worden. */
    opnieuw?: string | null;
}

interface Props { invoerId: string; leverancier: string; datum: string | null; geboekt: boolean; schaduw: boolean; regels: UitpakRegel[];
    /** Van een gelezen factuur: verschillen gaan naar de besluitenlijst, en boeken doet dit scherm niet. */
    kantoor: boolean; magTellen: boolean; eigenaar: boolean;
    /** De factuur telt nog niet op: er kan een product op de lijst ontbreken. */
    onzeker?: boolean;
    /** Alleen voor de eigenaar: het adres van de factuur. */
    papier?: string | null }

const kaart: React.CSSProperties = { background: 'var(--color-bg-elevated)', border: '1px solid var(--border)', borderRadius: 12, color: 'var(--text)' };

type Melding = { soort: 'fout' | 'let_op' | 'goed'; tekst: string } | null;

export default function Uitpakscherm({ invoerId, leverancier, datum, geboekt, schaduw, regels, kantoor, magTellen, eigenaar, onzeker, papier = null }: Props) {
    const router = useRouter();
    const [code, setCode] = useState('');
    const [camera, setCamera] = useState(false);
    const [open, setOpen] = useState<string | null>(() => regels.find((r) => !r.afgetikt || r.opnieuw != null)?.id ?? null);
    const [melding, setMelding] = useState<Melding>(null);
    const [kiezen, setKiezen] = useState<Extract<ScanUitslag, { soort: 'koppel' }> | null>(null);
    const [bezig, setBezig] = useState<string | null>(null);
    const [klaarUit, setKlaarUit] = useState<{ nieuweProducten: number; barcodes: number; zin?: string } | null>(null);
    const invoerRef = useRef<HTMLInputElement>(null);

    const stand = useMemo(() => klaarOmTeBoeken(regels.map((r) => ({ overslaan: false, afgetikt: r.afgetikt }))), [regels]);
    const afgetikt = regels.filter((r) => r.afgetikt).length;

    async function doeScan(ruw: string) {
        const c = ruw.trim();
        setCode('');
        if (!c) return;
        setBezig('scan');
        const r = await scan({ invoerId, code: c });
        setBezig(null);
        invoerRef.current?.focus();
        if ('error' in r) { setMelding({ soort: 'fout', tekst: r.error }); return; }
        const u = r.data;
        if (u.soort === 'gevonden') { setMelding({ soort: 'goed', tekst: `${u.naam}` }); setOpen(u.regelId); setKiezen(null); return; }
        if (u.soort === 'koppel') { setMelding(null); setKiezen(u); return; }
        setKiezen(null);
        setMelding({ soort: u.soort === 'onbekend' ? 'let_op' : 'fout', tekst: u.melding });
    }

    async function doeKoppel(regelId: string) {
        if (!kiezen) return;
        setBezig(`k:${regelId}`);
        const r = await koppel({ invoerId, regelId, code: kiezen.code });
        setBezig(null);
        if ('error' in r) { setMelding({ soort: 'fout', tekst: r.error }); return; }
        setKiezen(null);
        setMelding({ soort: 'goed', tekst: `Barcode ${r.data.code} gekoppeld.` });
        setOpen(regelId);
        router.refresh();
    }

    async function doeGeteld() {
        setBezig('klaar');
        const r = await geteld({ invoerId }).catch(() => ({ error: 'Geen verbinding. Je telling is bewaard, probeer het zo nog eens.' }));
        setBezig(null);
        if ('error' in r) { setMelding({ soort: 'fout', tekst: r.error }); return; }
        const { verschillen: n, zin } = r.data;
        if (r.data.geboekt) { setKlaarUit({ nieuweProducten: 0, barcodes: 0, zin }); router.refresh(); return; }
        setMelding(n > 0 ? { soort: 'goed', tekst: `Geteld. ${n} ${n === 1 ? 'verschil staat' : 'verschillen staan'} op de besluitenlijst.${zin ? ` ${zin}` : ''}` }
            : zin ? { soort: 'let_op', tekst: `Geteld. ${zin}` } : { soort: 'goed', tekst: 'Geteld. Alles klopt met de factuur.' });
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    async function doeKlaar() {
        setBezig('klaar');
        const r = await klaar({ invoerId });
        setBezig(null);
        if ('error' in r) { setMelding({ soort: 'fout', tekst: r.error }); return; }
        setKlaarUit(r.data);
        router.refresh();
    }

    if (geboekt || klaarUit) {
        return (
            <div className="mobile-safe-bottom" style={{ padding: '24px var(--space-mobile-edge, 16px)', maxWidth: 560, margin: '0 auto' }}>
                <div style={{ ...kaart, padding: 24, textAlign: 'center' }}>
                    <CheckCircle2 size={40} style={{ color: 'var(--success)' }} />
                    <h1 className="chassis-titel" style={{ margin: '10px 0 6px' }}>In de voorraad</h1>
                    <p style={{ color: 'var(--muted)', margin: 0 }}>
                        {leverancier}: {afgetikt} {afgetikt === 1 ? 'regel' : 'regels'} geboekt.
                        {klaarUit?.zin && klaarUit.zin !== 'De levering staat in de voorraad.' && <> {klaarUit.zin}</>}
                        {klaarUit && klaarUit.nieuweProducten > 0 && <> {klaarUit.nieuweProducten} nieuw als concept (nog niet in de kassa).</>}
                        {klaarUit && klaarUit.barcodes > 0 && <> {klaarUit.barcodes} barcodes gekoppeld.</>}
                    </p>
                    <Link href="/m/uitpakken" className="btn btn-ghost" style={{ marginTop: 16, display: 'inline-flex' }}>Terug naar de lijst</Link>
                </div>
            </div>
        );
    }

    return (
        <div className="mobile-safe-bottom" style={{ padding: '16px var(--space-mobile-edge, 16px) 120px', maxWidth: 560, margin: '0 auto' }}>
            <Link href="/m/uitpakken" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--muted)', fontSize: 14, textDecoration: 'none' }}><ArrowLeft size={16} /> Uitpakken</Link>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', margin: '6px 0 12px', gap: 12 }}>
                <h1 className="chassis-titel" style={{ margin: 0 }}>{leverancier}</h1>
                <span style={{ color: 'var(--muted)', fontSize: 14, whiteSpace: 'nowrap' }}>{afgetikt}/{regels.length} geteld{datum ? ` · ${new Date(`${datum}T12:00:00`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })}` : ''}</span>
            </div>

            {schaduw && (
                <div className="kf-banner" style={{ marginBottom: 12, display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                    <Eye size={16} style={{ marginTop: 2, flex: '0 0 16px' }} />
                    <span style={{ fontSize: 14 }}><strong>Alleen meekijken.</strong> Scannen en tellen kan gewoon en blijft bewaard. De voorraad verandert niet.</span>
                </div>
            )}

            {onzeker && (
                <div className="kf-banner" style={{ marginBottom: 12, display: 'flex', gap: 8, alignItems: 'flex-start', borderColor: 'rgba(245,158,11,.5)' }}>
                    <AlertTriangle size={16} style={{ marginTop: 2, flex: '0 0 16px' }} />
                    <span style={{ fontSize: 14 }}><strong>De factuur klopt nog niet helemaal.</strong> Tel gewoon wat er binnen is. Zit er iets in de doos dat hier niet staat? Zet dat apart en meld het.</span>
                </div>
            )}

            {!magTellen && <div className="kf-banner" style={{ marginBottom: 12 }}>Je kunt hier alleen kijken. De eigenaar bepaalt wie mag tellen.</div>}

            {/* Scannen */}
            <form onSubmit={(e) => { e.preventDefault(); void doeScan(code); }} style={{ ...kaart, display: 'flex', alignItems: 'center', gap: 8, padding: '0 6px 0 12px', height: 52, position: 'sticky', top: 8, zIndex: 5 }}>
                <ScanBarcode size={18} style={{ color: 'var(--muted)' }} />
                <input ref={invoerRef} value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoFocus placeholder="Scan een product" aria-label="Barcode"
                    style={{ flex: 1, background: 'none', border: 'none', color: 'var(--text)', fontSize: 16, outline: 'none', minWidth: 0 }} />
                <Button type="button" variant="ghost" size="sm" onClick={() => setCamera(true)}>Camera</Button>
            </form>
            <BarcodeScanner isOpen={camera} onClose={() => setCamera(false)} onScan={(c) => { setCamera(false); void doeScan(c); }} />

            {melding && (
                <div role="status" className="kf-banner" style={{ marginTop: 10, display: 'flex', gap: 8, alignItems: 'flex-start',
                    borderColor: melding.soort === 'goed' ? 'rgba(34,197,94,.45)' : melding.soort === 'let_op' ? 'rgba(245,158,11,.5)' : 'rgba(239,68,68,.55)' }}>
                    {melding.soort === 'goed' ? <Check size={16} style={{ marginTop: 2 }} /> : <AlertTriangle size={16} style={{ marginTop: 2 }} />}
                    <span style={{ fontSize: 14 }}>{melding.tekst}</span>
                </div>
            )}

            {kiezen && (
                <div style={{ ...kaart, marginTop: 10, padding: 14, borderColor: 'rgba(245,158,11,.5)' }}>
                    <div style={{ fontWeight: 600, marginBottom: 4 }}>Onbekende barcode {kiezen.code}</div>
                    <div style={{ color: 'var(--muted)', fontSize: 14, marginBottom: 10 }}>Welk product heb je in je hand?</div>
                    <div style={{ display: 'grid', gap: 8 }}>
                        {kiezen.kandidaten.map((k) => (
                            <Button key={k.id} type="button" variant="ghost" disabled={bezig !== null} loading={bezig === `k:${k.id}`} onClick={() => void doeKoppel(k.id)}
                                style={{ justifyContent: 'flex-start', minHeight: 48, textAlign: 'left', fontSize: 15 }}>{k.naam}</Button>
                        ))}
                        <Button type="button" variant="ghost" size="sm" onClick={() => setKiezen(null)}>Geen van deze</Button>
                    </div>
                </div>
            )}

            {/* De regels */}
            <div style={{ display: 'grid', gap: 10, marginTop: 14 }}>
                {regels.map((r) => (
                    <RegelKaart key={r.id} invoerId={invoerId} r={r} magTellen={magTellen} koppelen={kantoor && eigenaar} papier={papier} kantoor={kantoor} open={open === r.id} onOpen={() => setOpen(open === r.id ? null : r.id)}
                        onKlaar={(volgende) => { setOpen(volgende ? regels.find((x) => !x.afgetikt && x.id !== r.id)?.id ?? null : null); router.refresh(); invoerRef.current?.focus(); }}
                        onFout={(t) => setMelding({ soort: 'fout', tekst: t })} />
                ))}
            </div>

            {/* Klaar */}
            <div style={{ position: 'fixed', left: 0, right: 0, bottom: 0, padding: '12px var(--space-mobile-edge, 16px) calc(12px + env(safe-area-inset-bottom))', background: 'var(--color-bg-primary, var(--bg))', borderTop: '1px solid var(--border)', zIndex: 10 }}>
                <div style={{ maxWidth: 560, margin: '0 auto' }}>
                    {kantoor ? <Button style={{ width: '100%', justifyContent: 'center', minHeight: 52 }} disabled={!magTellen || !stand.ok || bezig !== null} loading={bezig === 'klaar'} onClick={() => void doeGeteld()}>
                        {stand.ok ? 'Klaar met tellen' : `Nog ${stand.open} te tellen`}
                    </Button> : <Button style={{ width: '100%', justifyContent: 'center', minHeight: 52 }} disabled={schaduw || !stand.ok || bezig !== null} loading={bezig === 'klaar'} onClick={() => void doeKlaar()}>
                        {stand.ok ? (schaduw ? 'Alles geteld. Er wordt niets geboekt.' : 'Klaar · in de voorraad') : `Nog ${stand.open} af te tikken`}
                    </Button>}
                </div>
            </div>
        </div>
    );
}

const veld: React.CSSProperties = { width: '100%', minWidth: 0, height: 52, textAlign: 'center', fontSize: 20, fontWeight: 600, borderRadius: 12, border: '1px solid var(--border)', background: 'var(--color-bg-primary, var(--bg))', color: 'var(--text)' };

/** Alleen cijfers; met `komma` ook een half aantal, zoals 2,5 kilo. */
export const cijfers = (t: string, komma = false) => (komma ? t.replace(/\./g, ',').replace(/[^\d,]/g, '').replace(/,(?=.*,)/g, '') : t.replace(/\D/g, ''));

function Getal({ label, waarde, zet, komma = false }: { label: string; waarde: string; zet: (v: string) => void; komma?: boolean }) {
    return <label style={{ display: 'grid', gap: 4, fontSize: 13, color: 'var(--muted)', minWidth: 0 }}>{label}
        <input value={waarde} placeholder="0" inputMode={komma ? 'decimal' : 'numeric'} onChange={(e) => zet(cijfers(e.target.value, komma))} style={veld} />
    </label>;
}

/** De eigenaar zegt één keer welk product dit is. Daarna weet het kantoor het. */
function Productkoppeling({ invoerId, r, onKlaar, onFout }: { invoerId: string; r: UitpakRegel; onKlaar: () => void; onFout: (t: string) => void }) {
    const [open, setOpen] = useState(false);
    const [tekst, setTekst] = useState(r.bron);
    const [keuzes, setKeuzes] = useState<Productkeuze[] | null>(null);
    const [gekozen, setGekozen] = useState<Productkeuze | null>(null);
    const [per, setPer] = useState(r.inhoud === null ? '' : String(r.inhoud));
    const [bezig, setBezig] = useState(false);
    const los = r.eenheid ?? 'eenheid';

    async function zoek(t: string) {
        setBezig(true);
        const u = await zoekProduct({ tekst: t, factuur: r.bron }).catch(() => ({ error: 'Geen verbinding.' }));
        setBezig(false);
        if ('error' in u) { onFout(u.error); return; }
        setGekozen(null); setKeuzes(u.data);
    }
    async function bewaar() {
        if (!gekozen) return;
        setBezig(true);
        const u = await koppelProduct({ invoerId, regelId: r.id, productId: gekozen.id, perEenheid: Number(per) }).catch(() => ({ error: 'Geen verbinding.' }));
        setBezig(false);
        if ('error' in u) { onFout(u.error); return; }
        setOpen(false); onKlaar();
    }

    if (!open) return <Button type="button" variant="ghost" style={{ width: '100%', justifyContent: 'center', minHeight: 44, marginTop: 10 }} onClick={() => { setOpen(true); void zoek(tekst); }}>{r.gekoppeld ? 'Ander product of aantal' : 'Welk product is dit?'}</Button>;
    return (
        <div style={{ display: 'grid', gap: 10, marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
            <span style={{ fontSize: 13, color: 'var(--muted)' }}>Op de factuur: {r.bron}</span>
            <form onSubmit={(e) => { e.preventDefault(); void zoek(tekst); }} style={{ display: 'flex', gap: 8 }}>
                <input value={tekst} onChange={(e) => setTekst(e.target.value)} aria-label="Zoek een product" className="kf-input" style={{ flex: 1, minWidth: 0, fontSize: 16 }} />
                <Button type="submit" variant="ghost" loading={bezig && !gekozen}>Zoek</Button>
            </form>
            {keuzes?.length === 0 && <span style={{ fontSize: 14, color: 'var(--muted)' }}>Niets gevonden. Staat het bier nog niet in de winkel, dan kun je wel gewoon tellen.</span>}
            {keuzes?.map((k) => <Button key={k.id} type="button" variant={gekozen?.id === k.id ? 'brand' : 'ghost'} aria-pressed={gekozen?.id === k.id} onClick={() => setGekozen(k)} style={{ justifyContent: 'flex-start', minHeight: 44, textAlign: 'left' }}>{k.naam}{k.letOp ? ` · let op: ${k.letOp}` : ''}</Button>)}
            {gekozen?.letOp && <span role="status" style={{ fontSize: 14, color: 'var(--warning)' }}>Op de factuur staat {gekozen.letOp}. Dit is waarschijnlijk een ander product.</span>}
            {gekozen && <>
                <Getal label={`Hoeveel stuks zitten er in één ${los}?`} waarde={per} zet={setPer} />
                <Button type="button" style={{ justifyContent: 'center', minHeight: 48 }} disabled={Number(per) <= 0} loading={bezig} onClick={() => void bewaar()}>Bewaar</Button>
            </>}
            <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>Annuleer</Button>
        </div>
    );
}

/** Het aantal op de factuur was niet te lezen. Zonder dat aantal boekt het kantoor niet. Tot het boeken blijft het te verbeteren. */
function Factuuraantal({ invoerId, r, papier, onKlaar, onFout }: { invoerId: string; r: UitpakRegel; papier: string | null; onKlaar: () => void; onFout: (t: string) => void }) {
    const nu = r.opFactuur === null ? '' : String(r.opFactuur).replace('.', ',');
    const [aantal, setAantal] = useState(nu);
    const [bezig, setBezig] = useState(false);
    const n = Number(aantal.replace(',', '.'));
    async function bewaar() {
        setBezig(true);
        const u = await zetFactuuraantal({ invoerId, regelId: r.id, aantal: n }).catch(() => ({ error: 'Geen verbinding.' }));
        setBezig(false);
        if ('error' in u) { onFout(u.error); return; }
        onKlaar();
    }
    return (
        <form onSubmit={(e) => { e.preventDefault(); void bewaar(); }} style={{ display: 'grid', gap: 10, marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
            <span style={{ fontSize: 14 }}>{nu ? 'Dit aantal vulde je zelf in. Klopt het niet? Verbeter het hier.' : 'Het aantal op de factuur kon ik niet lezen.'}</span>
            {papier && <a href={papier} target="_blank" rel="noreferrer">Bekijk de factuur</a>}
            <Getal label={`Hoeveel ${r.eenheid ? `(${r.eenheid.toLowerCase()}) ` : ''}staan er op de factuur?`} waarde={aantal} zet={setAantal} komma />
            <Button type="submit" style={{ justifyContent: 'center', minHeight: 48 }} disabled={!(n > 0) || aantal === nu} loading={bezig}>{nu ? 'Verbeter' : 'Bewaar'}</Button>
        </form>
    );
}

function RegelKaart({ invoerId, r, open, magTellen, koppelen, papier, kantoor, onOpen, onKlaar, onFout }: {
    invoerId: string; r: UitpakRegel; open: boolean; magTellen: boolean; koppelen: boolean; papier: string | null; kantoor: boolean; onOpen: () => void; onKlaar: (volgende: boolean) => void; onFout: (t: string) => void;
}) {
    const g = r.gefactureerd;
    /* Zonder dozen op de factuur tel je los. */
    const perDoos = r.inhoud !== null && r.inhoud > 1;
    const tekst = (n: number | null) => (n === null ? '' : String(n));
    const [dozen, setDozen] = useState(tekst(r.dozen));
    const [inhoud, setInhoud] = useState<string | null>(r.telInhoud === null ? null : String(r.telInhoud));
    const [los, setLos] = useState(tekst(r.los));
    const [kapot, setKapot] = useState(r.kapot ? String(r.kapot) : '');
    const [foto, setFoto] = useState<string | null>(null);
    const [notitie, setNotitie] = useState(r.notitie ?? '');
    const [bezig, setBezig] = useState(false);
    const inh = inhoud ?? (perDoos ? String(r.inhoud) : '');
    const heel = Number(dozen) * Number(inh) + Number(los) - Number(kapot);
    const ingevuld = dozen !== '' || los !== '';

    async function tik(v: { dozen: number; inhoud: number; los: number; kapot: number }) {
        setBezig(true);
        const u = await tikAf({ invoerId, regelId: r.id, ...v, foto: v.kapot > 0 ? foto : null, notitie: notitie.trim() || null }).catch(() => ({ error: 'Geen verbinding. Deze regel is niet bewaard.' }));
        setBezig(false);
        if ('error' in u) { onFout(u.error); return; }
        onKlaar(true);
    }
    async function kiesFoto(bestand: File | undefined) {
        if (!bestand) return;
        try { setFoto((await verkleinFoto(bestand, 1200, 0.7)).url); } catch { onFout('Deze foto kan ik niet openen. Maak een nieuwe.'); }
    }
    async function terug() {
        setBezig(true);
        const u = await tikTerug({ invoerId, regelId: r.id });
        setBezig(false);
        if ('error' in u) { onFout(u.error); return; }
        onKlaar(false);
    }

    const status = r.afgetikt
        ? (r.afwijking ? `${r.ontvangen} binnen · ${verschilDelen(g, r.ontvangen ?? 0, r.kapot).join(' · ') || AFWIJKING_TEKST[r.afwijking]}` : `${r.ontvangen} binnen`)
        : g === null ? `${r.opFactuur ?? '?'} ${r.eenheid ?? ''} op de factuur, aantal stuks onbekend` : `${g} op de factuur`;

    return (
        <div style={{ ...kaart, padding: 0, overflow: 'hidden', borderColor: open ? 'var(--brand)' : r.opnieuw != null ? 'var(--warning)' : r.afgetikt ? 'rgba(34,197,94,.35)' : 'var(--border)' }}>
            <Button type="button" variant="ghost" onClick={onOpen} aria-expanded={open}
                style={{ display: 'block', width: '100%', padding: 12, border: 'none', borderRadius: 0, background: 'none', color: 'var(--text)', textAlign: 'left', font: 'inherit' }}>
                <span style={{ display: 'flex', width: '100%', alignItems: 'center', gap: 12 }}>
                <span style={{ width: 44, height: 44, borderRadius: 8, background: '#fff', flex: '0 0 44px', display: 'grid', placeItems: 'center', overflow: 'hidden' }}>
                    {r.foto
                        // eslint-disable-next-line @next/next/no-img-element
                        ? <img src={r.foto} alt="" width={44} height={44} style={{ objectFit: 'contain', width: 44, height: 44 }} />
                        : <ScanBarcode size={18} style={{ color: '#999' }} />}
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontWeight: 600, fontSize: 15, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: open ? 'normal' : 'nowrap' }}>{r.naam}</span>
                    <span style={{ fontSize: 13, color: 'var(--muted)', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <span>{status}</span>
                        {r.maat && <span>· {r.maat}</span>}
                        {r.nieuw && <span style={{ color: 'var(--brand)' }}>· nieuw</span>}
                        {/* Alleen wie een barcode mag koppelen krijgt te zien dat die er nog niet is. */}
                        {(r.barcode || koppelen || !kantoor) && <span style={{ color: r.barcode ? 'var(--muted)' : 'var(--warning)' }}>· {r.barcode ? 'barcode ✓' : 'nog scannen'}</span>}
                    </span>
                </span>
                {r.afgetikt && r.opnieuw == null && <CheckCircle2 size={22} style={{ color: 'var(--success)', flex: '0 0 22px' }} />}
                </span>
            </Button>
            {r.opnieuw != null && <p role="status" style={{ fontSize: 14, color: 'var(--warning)', margin: 0, padding: '0 12px 12px' }}>Opnieuw tellen{r.opnieuw ? `: ${r.opnieuw}` : '.'}</p>}

            {open && (
                <div style={{ padding: '0 12px 14px', borderTop: '1px solid var(--border)' }}>
                    {r.afgetikt ? (
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 12, gap: 8 }}>
                            <span style={{ fontSize: 14, color: 'var(--muted)' }}>
                                {r.notitie ?? 'Geteld.'}{r.kapotFoto && <> <a href={r.kapotFoto} target="_blank" rel="noreferrer">Foto</a></>}
                            </span>
                            {magTellen && <Button type="button" variant="ghost" size="sm" disabled={bezig} icon={<Undo2 size={14} />} onClick={() => void terug()}>{r.opnieuw != null ? 'Tel opnieuw' : 'Wijzig'}</Button>}
                        </div>
                    ) : magTellen && (
                        <>
                            {r.andersPer && <p role="status" style={{ fontSize: 14, color: 'var(--warning)', margin: '12px 0 0' }}>Op de factuur staan er {r.andersPer.factuur} in een {(r.eenheid ?? 'doos').toLowerCase()}, de vorige keer waren het er {r.andersPer.vorige}. Kijk in de doos en vul in wat je telt.</p>}
                            {g !== null && g > 0 && Number.isInteger(g) && (
                                <Button style={{ width: '100%', justifyContent: 'center', minHeight: 52, marginTop: 12 }} loading={bezig} disabled={ingevuld || kapot !== ''} onClick={() => void tik(perDoos && r.opFactuur !== null && Number.isInteger(r.opFactuur) && r.opFactuur * r.inhoud! === g ? { dozen: r.opFactuur, inhoud: r.inhoud!, los: 0, kapot: 0 } : { dozen: 0, inhoud: 0, los: g, kapot: 0 })}>
                                    Geteld: alle {g} heel binnen
                                </Button>
                            )}
                            <div style={{ fontSize: 13, color: 'var(--muted)', margin: '14px 0 6px' }}>{g === null ? 'Tel wat er binnen is.' : 'Klopt het niet? Vul in wat je telt.'}</div>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                                <Getal label="Dozen" waarde={dozen} zet={setDozen} />
                                <Getal label="Stuks per doos" waarde={inh} zet={setInhoud} />
                                <Getal label="Los" waarde={los} zet={setLos} />
                                <Getal label="Waarvan kapot" waarde={kapot} zet={setKapot} />
                            </div>
                            {Number(kapot) > 0 && (
                                <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
                                    <label className="btn btn-ghost" style={{ minHeight: 48, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                                        {foto || r.kapotFoto ? 'Foto gemaakt. Nieuwe maken' : 'Maak een foto van wat kapot is'}
                                        <input type="file" accept="image/*" capture="environment" onChange={(e) => void kiesFoto(e.target.files?.[0])} style={{ position: 'absolute', opacity: 0, width: 1, height: 1 }} />
                                    </label>
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    {foto && <img src={foto} alt="Wat er kapot is" style={{ width: '100%', maxHeight: 160, objectFit: 'cover', borderRadius: 12 }} />}
                                </div>
                            )}
                            {ingevuld && (Number(kapot) > 0 || heel !== g) && (
                                <input value={notitie} onChange={(e) => setNotitie(e.target.value)} placeholder="Notitie (hoeft niet)" aria-label="Notitie" className="kf-input" style={{ marginTop: 10, width: '100%', fontSize: 16 }} />
                            )}
                            {ingevuld && (
                                <div style={{ fontSize: 14, marginTop: 10, color: heel === g && !Number(kapot) ? 'var(--muted)' : 'var(--warning)' }}>
                                    {[`${heel} heel binnen`, ...verschilDelen(g, heel, Number(kapot))].join(', ')}{g !== null && heel === g && !Number(kapot) ? ', klopt met de factuur' : ''}
                                </div>
                            )}
                            <Button variant="ghost" style={{ width: '100%', justifyContent: 'center', minHeight: 48, marginTop: 10 }} disabled={!ingevuld || heel < 0} loading={bezig} onClick={() => void tik({ dozen: Number(dozen), inhoud: Number(inh), los: Number(los), kapot: Number(kapot) })}>
                                Bewaar deze telling
                            </Button>
                        </>
                    )}
                    {koppelen && (r.opFactuur === null || r.zelfIngevuld) && <Factuuraantal key={`aantal-${r.opFactuur}`} invoerId={invoerId} r={r} papier={papier} onFout={onFout} onKlaar={() => onKlaar(false)} />}
                    {koppelen && <Productkoppeling key={String(r.gekoppeld)} invoerId={invoerId} r={r} onFout={onFout} onKlaar={() => onKlaar(false)} />}
                    {kantoor && !koppelen && !r.gekoppeld && <p style={{ fontSize: 13, color: 'var(--muted)', margin: '10px 0 0' }}>De eigenaar koppelt dit nog aan een product.</p>}
                </div>
            )}
        </div>
    );
}
