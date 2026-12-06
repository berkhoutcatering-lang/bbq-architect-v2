'use client';
// Het keukenscherm. Kleur betekent hier iets: oranje = bijna tijd, groen = klaar.
// Ontwerp: bord "Advies · keukenscherm" op het souschef-canvas.
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { supabaseAnon } from '@/lib/supabase';
import type { ReceptKaart } from '@/lib/souschef/kaarten';
import { isSchermSleutel, nieuweSchermSleutel, schermKanaal, type Stand } from '@/lib/souschef/scherm';
import Button from '@/components/Button';
import { KEUKEN } from '@/lib/souschef/kleuren';
import css from './scherm.module.css';

const K = KEUKEN;
const LETTER = "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Inter', 'Helvetica Neue', Arial, sans-serif";
const OPSLAG = 'scherm-sleutel';

interface Bestelling { nummer: string; naam: string; wens: string; opgehaald: boolean; regels: { naam: string; aantal: number; toelichting: string }[] }
interface Klus { id: number; tekst: string; klaar: boolean; tijd: string | null; gerecht_id: string | null; component_id: number | null }
interface Groep { vak: string; soorten: number; per_soort: number; eenheid: string }
interface Werklijst { dag: string; ophalen: Bestelling[]; snijlijst: { totalen: (Groep & { planken: string[] })[]; perBon: unknown[] }; klussen: Klus[]; notities: { tekst: string; herinner_at: string | null }[] }
type Antwoord =
    | { status: 'wacht'; tot: string | null }
    | { status: 'gekoppeld'; naam: string | null; kanaal: string; stand: { weergave: Stand['weergave']; gezet_door: string; gezet_at: string }; inhoud: Werklijst | ReceptKaart; nu: string };

function sleutelVanDitScherm(): string {
    const er = localStorage.getItem(OPSLAG);
    if (isSchermSleutel(er)) return er;
    const nieuw = nieuweSchermSleutel((n) => crypto.getRandomValues(new Uint8Array(n)));
    localStorage.setItem(OPSLAG, nieuw);
    return nieuw;
}

const klok = (d: Date) => new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
const datumTekst = (d: Date) => new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', weekday: 'long', day: 'numeric', month: 'long' }).format(d);
const uurInAmsterdam = (d: Date) => Number(new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', hour: '2-digit', hour12: false }).format(d));
const minutenTot = (tijd: string, nu: Date) => {
    const [u, m] = tijd.split(':').map(Number);
    const [nu_u, nu_m] = klok(nu).split(':').map(Number);
    return u * 60 + m - (nu_u * 60 + nu_m);
};

export default function Scherm() {
    const [sleutel, setSleutel] = useState<string | null>(null);
    const [code, setCode] = useState<string | null>(null);
    const [data, setData] = useState<Antwoord | null>(null);
    const [fout, setFout] = useState<string | null>(null);
    const [laatst, setLaatst] = useState<number>(Date.now());
    const [nu, setNu] = useState(() => new Date());
    const [stap, setStap] = useState(0);
    const [snijlijst, setSnijlijst] = useState(false);
    const receptId = useRef<string | null>(null);

    const meldAan = useCallback(async (s: string) => {
        const r = await fetch('/api/scherm/aanmelden', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sleutel: s }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { setFout(j.error ?? 'Aanmelden lukte niet.'); return; }
        setFout(null);
        if (j.status === 'wacht') setCode(j.code);
    }, []);

    const haal = useCallback(async (s: string, init?: RequestInit) => {
        try {
            const r = await fetch('/api/scherm/stand', { ...init, headers: { 'x-scherm-sleutel': s, 'Content-Type': 'application/json' }, cache: 'no-store' });
            if (r.status === 401) { await meldAan(s); return; }
            const j = (await r.json()) as Antwoord;
            if (!r.ok) throw new Error();
            setData(j);
            setLaatst(Date.now());
            setFout(null);
            if (j.status === 'gekoppeld') setCode(null);
            /* Code verlopen terwijl het scherm sliep (timers staan stil in een verborgen tabblad): nieuwe halen. */
            if (j.status === 'wacht' && (!j.tot || Date.parse(j.tot) < Date.now())) await meldAan(s);
            if (j.status === 'gekoppeld' && j.stand.weergave === 'recept') {
                const id = (j.inhoud as ReceptKaart).id + (j.stand.gezet_at ?? '');
                if (receptId.current !== id) { receptId.current = id; setStap(0); }
            } else receptId.current = null;
        } catch { /* de balk "Geen verbinding" laat het zien */ }
    }, [meldAan]);

    /* Opstarten: sleutel, aanmelden als dat nodig is, eerste keer ophalen. */
    useEffect(() => {
        const s = sleutelVanDitScherm();
        setSleutel(s);
        void (async () => {
            /* Nog niet gekoppeld (nieuw of herladen): altijd een verse code, want de oude staat alleen als hash bewaard. */
            const r = await fetch('/api/scherm/stand', { headers: { 'x-scherm-sleutel': s }, cache: 'no-store' });
            const j = r.ok ? await r.json().catch(() => null) as { status?: string } | null : null;
            if (r.status === 401 || j?.status === 'wacht') await meldAan(s);
            await haal(s);
        })();
    }, [haal, meldAan]);

    /* Wachten op koppelen: elke 3 s kijken; na 10 minuten een nieuwe code. Gekoppeld: elke 30 s (vangnet). */
    const gekoppeld = data?.status === 'gekoppeld';
    useEffect(() => {
        if (!sleutel) return;
        const t = setInterval(() => void haal(sleutel), gekoppeld ? 30_000 : 3_000);
        return () => clearInterval(t);
    }, [sleutel, gekoppeld, haal]);
    useEffect(() => {
        if (!sleutel || gekoppeld) return;
        const t = setInterval(() => void meldAan(sleutel), 9.5 * 60_000);
        return () => clearInterval(t);
    }, [sleutel, gekoppeld, meldAan]);

    /* Seintje van de telefoon: meteen ophalen. */
    const kanaal = data?.status === 'gekoppeld' ? data.kanaal : null;
    useEffect(() => {
        if (!kanaal || !sleutel || !supabaseAnon) return;
        const ch = supabaseAnon.channel(schermKanaal(kanaal)).on('broadcast', { event: 'ververs' }, () => void haal(sleutel)).subscribe();
        return () => { void supabaseAnon?.removeChannel(ch); };
    }, [kanaal, sleutel, haal]);

    /* Klok, en om 04:00 herladen voor de nieuwe dag. */
    useEffect(() => {
        const t = setInterval(() => {
            const d = new Date();
            setNu(d);
            if (uurInAmsterdam(d) === 4 && d.getMinutes() === 0 && d.getSeconds() < 15) window.location.reload();
        }, 15_000);
        return () => clearInterval(t);
    }, []);

    const zet = (stand: { weergave: Stand['weergave']; verwijzing?: Record<string, string> }) => {
        if (!sleutel) return;
        setSnijlijst(false);
        void haal(sleutel, { method: 'POST', body: JSON.stringify({ weergave: stand.weergave, verwijzing: stand.verwijzing ?? {} }) });
    };

    const zonderContact = Date.now() - laatst > 90_000;
    const basis: CSSProperties = { position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', fontFamily: LETTER, color: '#fff', background: K.bg };

    if (!data || data.status === 'wacht') {
        return (
            <main style={{ ...basis, alignItems: 'center', justifyContent: 'center', gap: 28, textAlign: 'center', padding: 40 }}>
                <span style={{ fontSize: 22, color: K.grijs }}>Dit scherm is nog niet gekoppeld</span>
                <span aria-label="Koppelcode" style={{ fontSize: 'min(22vw, 160px)', fontWeight: 700, letterSpacing: '0.08em', fontVariantNumeric: 'tabular-nums' }}>{code ?? '······'}</span>
                <span style={{ fontSize: 26, maxWidth: 760, lineHeight: 1.35 }}>Zeg tegen de souschef op je telefoon:<br /><strong>“koppel scherm {code ?? '…'}”</strong></span>
                <span style={{ fontSize: 17, color: K.stil }}>De code verandert elke 10 minuten.</span>
                {fout && <span style={{ fontSize: 18, color: K.oranje }}>{fout}</span>}
            </main>
        );
    }

    const balk = zonderContact && (
        <div role="status" style={{ background: K.oranje, color: K.bg, fontWeight: 600, fontSize: 18, padding: '10px 40px' }}>Geen verbinding sinds {klok(new Date(laatst))}. Het scherm probeert het opnieuw.</div>
    );

    if (data.stand.weergave === 'recept') {
        const r = data.inhoud as ReceptKaart;
        const i = Math.min(stap, Math.max(0, r.stappen.length - 1));
        const huidig = r.stappen[i];
        return (
            <main style={basis}>
                {balk}
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', padding: '28px 40px', gap: 24, minHeight: 0 }}>
                    <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 20 }}>
                        <Knop onClick={() => zet({ weergave: 'vandaag' })}>‹ Vandaag</Knop>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, minWidth: 0 }}>
                            <h1 style={{ margin: 0, fontWeight: 700, fontSize: 36, letterSpacing: '-0.02em', textAlign: 'center' }}>{r.naam}</h1>
                            <span style={{ fontSize: 17, color: K.grijs }}>{[r.ondertitel, data.stand.gezet_door === 'telefoon' ? `gezet vanaf de telefoon, ${klok(new Date(data.stand.gezet_at))}` : null].filter(Boolean).join(' · ')}</span>
                        </div>
                        <span style={{ fontWeight: 700, fontSize: 32, color: K.grijs, fontVariantNumeric: 'tabular-nums' }}>{r.stappen.length ? `${i + 1}/${r.stappen.length}` : ''}</span>
                    </header>
                    {r.stappen.length === 0 ? (
                        <Leeg>Bij dit recept staan nog geen stappen.</Leeg>
                    ) : (
                        <div style={{ flex: 1, display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)', gap: 28, minHeight: 0 }}>
                            <div style={{ background: K.kaart, borderRadius: 20, padding: '40px 44px', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 18, minHeight: 0 }}>
                                <span style={{ fontWeight: 600, fontSize: 20, color: K.grijs }}>Stap {huidig.nr}</span>
                                <p style={{ margin: 0, fontWeight: 700, fontSize: huidig.tekst.length > 90 ? 40 : 54, lineHeight: 1.1, letterSpacing: '-0.02em', textWrap: 'balance', overflow: 'hidden' }}>{huidig.tekst}</p>
                                <div style={{ display: 'flex', gap: 12, paddingTop: 22 }}>
                                    <Knop groot onClick={() => setStap(Math.max(0, i - 1))} uit={i === 0}>‹ Vorige</Knop>
                                    <Knop groot wit onClick={() => setStap(Math.min(r.stappen.length - 1, i + 1))} uit={i === r.stappen.length - 1}>Volgende stap ›</Knop>
                                </div>
                            </div>
                            <ol style={{ margin: 0, padding: '8px 0', listStyle: 'none', overflowY: 'auto' }}>
                                {r.ingredienten.length > 0 && (
                                    <li style={{ padding: '0 16px 14px', fontSize: 17, color: K.grijs, lineHeight: 1.4 }}>{r.ingredienten.join(' · ')}</li>
                                )}
                                {r.stappen.map((s, n) => (
                                    <li key={s.nr}>
                                        <Button variant="ghost" type="button" className={css.rij} onClick={() => setStap(n)} style={{ width: '100%', display: 'flex', gap: 8, alignItems: 'center', minHeight: 52, padding: '0 16px', marginBottom: 4, borderRadius: 12, border: 0, fontFamily: 'inherit', fontSize: 21, textAlign: 'left', cursor: 'pointer', background: n === i ? K.knop : 'transparent', color: n === i ? '#fff' : n < i ? K.klaar : K.grijs, fontWeight: n === i ? 600 : 400, textDecoration: n < i ? 'line-through' : 'none' }}>
                                            <span style={{ width: 30, flex: 'none', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{s.nr}</span>
                                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.tekst}</span>
                                        </Button>
                                    </li>
                                ))}
                            </ol>
                        </div>
                    )}
                </div>
            </main>
        );
    }

    const w = data.inhoud as Werklijst;
    const nogOphalen = w.ophalen.filter((b) => !b.opgehaald);
    const opgehaald = w.ophalen.filter((b) => b.opgehaald);
    const heeftSnij = w.snijlijst.totalen.length > 0;
    return (
        <main style={basis}>
            {balk}
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', padding: '32px 40px 28px', gap: 28, minHeight: 0 }}>
                <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 20 }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 18 }}>
                        <h1 style={{ margin: 0, fontWeight: 700, fontSize: 44, letterSpacing: '-0.02em' }}>{snijlijst ? 'Snijlijst' : 'Vandaag te doen'}</h1>
                        {data.naam && <span style={{ fontSize: 20, color: K.grijs }}>{data.naam}</span>}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 14 }}>
                        <span style={{ fontSize: 20, color: K.grijs }}>{datumTekst(nu)}</span>
                        <span style={{ fontWeight: 700, fontSize: 44, fontVariantNumeric: 'tabular-nums' }}>{klok(nu)}</span>
                    </div>
                </header>

                {snijlijst ? (
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 12, minHeight: 0, overflowY: 'auto' }}>
                        <div><Knop onClick={() => setSnijlijst(false)}>‹ Vandaag</Knop></div>
                        {w.snijlijst.totalen.map((t) => (
                            <div key={t.vak + t.eenheid} style={{ background: K.kaart, borderRadius: 16, padding: '18px 22px', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 16 }}>
                                <span style={{ fontSize: 28, fontWeight: 600 }}>{t.vak}{t.soorten > 1 ? `, ${t.soorten} soorten` : ''}</span>
                                <span style={{ fontSize: 28, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{String(t.per_soort).replace('.', ',')} {t.eenheid}{t.soorten > 1 ? ' per soort' : ''}</span>
                            </div>
                        ))}
                    </div>
                ) : (
                    <div style={{ flex: 1, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.4fr)', gap: 28, minHeight: 0 }}>
                        <section aria-label="Ophalen" style={{ display: 'flex', flexDirection: 'column', gap: 12, minHeight: 0, overflowY: 'auto' }}>
                            <Kop>Ophalen</Kop>
                            {w.ophalen.length === 0 && <Leeg>Vandaag haalt niemand iets op.</Leeg>}
                            {nogOphalen.map((b) => (
                                <div key={b.nummer} style={{ background: K.kaart, borderRadius: 16, padding: '20px 22px', borderLeft: `8px solid ${K.rand}`, display: 'flex', flexDirection: 'column', gap: 6 }}>
                                    <span style={{ fontSize: 24, fontWeight: 600 }}>{b.naam || b.nummer}</span>
                                    <span style={{ fontSize: 20, color: K.zacht }}>{b.regels.map((r) => `${r.aantal} × ${r.naam}`).join(', ')}</span>
                                    {b.wens && <span style={{ fontSize: 18, color: K.grijs, fontStyle: 'italic' }}>{b.wens}</span>}
                                </div>
                            ))}
                            {opgehaald.map((b) => (
                                <Klaar key={b.nummer}>{b.naam || b.nummer} opgehaald</Klaar>
                            ))}
                        </section>

                        <section aria-label="Klussen" style={{ display: 'flex', flexDirection: 'column', gap: 12, minHeight: 0, overflowY: 'auto' }}>
                            <Kop>Klussen</Kop>
                            {heeftSnij && (
                                <Tegel onClick={() => setSnijlijst(true)} titel="Borrelplanken snijden" onder={`${w.snijlijst.totalen.length} vakken voor ${w.snijlijst.perBon.length} planken`} knop="Snijlijst" />
                            )}
                            {w.klussen.filter((k) => !k.klaar).map((k) => {
                                const recept = k.gerecht_id ? { id: k.gerecht_id, bron: 'gerecht' } : k.component_id ? { id: String(k.component_id), bron: 'component' } : null;
                                const over = k.tijd ? minutenTot(k.tijd, nu) : null;
                                const bijna = over !== null && over <= 30 && over >= -15;
                                return (
                                    <Tegel key={k.id} titel={k.tekst} onder={k.tijd ? (bijna ? (over >= 0 ? `Om ${k.tijd} · over ${over} min` : `Om ${k.tijd} · nu`) : `Om ${k.tijd}`) : null} oranje={bijna}
                                        knop={recept ? 'Recept' : null} onClick={recept ? () => zet({ weergave: 'recept', verwijzing: recept }) : undefined} />
                                );
                            })}
                            {w.notities.map((n, i) => <Tegel key={'n' + i} titel={n.tekst} onder={n.herinner_at ? `Om ${klok(new Date(n.herinner_at))}` : null} />)}
                            {w.klussen.filter((k) => k.klaar).map((k) => <Klaar key={k.id}>{k.tekst}</Klaar>)}
                            {!heeftSnij && w.klussen.length === 0 && w.notities.length === 0 && <Leeg>Geen klussen voor vandaag.</Leeg>}
                        </section>
                    </div>
                )}

                <footer style={{ display: 'flex', justifyContent: 'space-between', fontSize: 16, color: K.stil, gap: 20 }}>
                    <span>Tik op een klus voor het recept. Of zeg het tegen de souschef op je telefoon.</span>
                    <span>Oranje = bijna tijd · groen = klaar</span>
                </footer>
            </div>
        </main>
    );
}

function Kop({ children }: { children: ReactNode }) {
    return <h2 style={{ margin: 0, fontWeight: 600, fontSize: 18, letterSpacing: '0.06em', textTransform: 'uppercase', color: K.grijs }}>{children}</h2>;
}

function Leeg({ children }: { children: ReactNode }) {
    return <p style={{ margin: 0, fontSize: 22, color: K.stil, padding: '8px 0' }}>{children}</p>;
}

function Klaar({ children }: { children: ReactNode }) {
    return (
        <div style={{ minHeight: 72, border: `1px solid ${K.knop}`, borderRadius: 16, padding: '0 24px', display: 'flex', alignItems: 'center', gap: 14, color: K.stil }}>
            <span aria-hidden="true" style={{ width: 32, height: 32, flex: 'none', borderRadius: 16, background: K.groen, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={K.wit} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7" /></svg>
            </span>
            <span style={{ fontSize: 22, textDecoration: 'line-through' }}>{children}</span>
        </div>
    );
}

function Tegel({ titel, onder, knop, oranje, onClick }: { titel: string; onder?: string | null; knop?: string | null; oranje?: boolean; onClick?: () => void }) {
    const inhoud = (
        <>
            <span style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                <span style={{ fontSize: 28, fontWeight: 600 }}>{titel}</span>
                {onder && <span style={{ fontSize: 18, color: oranje ? K.oranje : K.grijs }}>{onder}</span>}
            </span>
            {knop && <span style={{ height: 56, padding: '0 22px', flex: 'none', borderRadius: 28, background: knop === 'Recept' ? K.wit : K.knop, color: knop === 'Recept' ? K.bg : '#fff', display: 'flex', alignItems: 'center', fontSize: 19, fontWeight: 600 }}>{knop}</span>}
        </>
    );
    const stijl: CSSProperties = { minHeight: 104, background: K.kaart, border: 0, borderLeft: oranje ? `8px solid ${K.oranje}` : 0, borderRadius: 16, padding: '0 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, color: '#fff', fontFamily: 'inherit', textAlign: 'left' };
    return onClick ? <Button variant="ghost" type="button" className={css.vul} onClick={onClick} style={{ ...stijl, cursor: 'pointer' }}>{inhoud}</Button> : <div style={stijl}>{inhoud}</div>;
}

function Knop({ children, onClick, groot, wit, uit }: { children: ReactNode; onClick: () => void; groot?: boolean; wit?: boolean; uit?: boolean }) {
    return (
        <Button variant="ghost" type="button" onClick={onClick} disabled={uit} style={{ height: groot ? 72 : 56, padding: groot ? '0 36px' : '0 22px', borderRadius: 36, border: 0, background: wit ? K.wit : K.knop, color: wit ? K.bg : '#fff', fontFamily: 'inherit', fontSize: groot ? 21 : 19, fontWeight: 600, cursor: uit ? 'default' : 'pointer', opacity: uit ? 0.4 : 1 }}>
            {children}
        </Button>
    );
}
