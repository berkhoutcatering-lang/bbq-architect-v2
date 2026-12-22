'use client';

/**
 * Proef 1 op de telefoon: de dossierregel met de losse besluiten (H6) en het
 * telscherm bij het uitpakken (H4, ONTV-03). Schaduw: er verandert niets
 * buiten deze pagina. Herladen begint opnieuw.
 */
import { useMemo, useReducer, useState } from 'react';
import '@/styles/menu-hub.css';
import Button from '@/components/Button';
import { Proef1, type Besliskaart, type Kamerstand } from '@/lib/kantoor/dossier/proef1';

const kaart: React.CSSProperties = { background: 'var(--color-bg-elevated, #fff)', border: '1px solid var(--border, #ddd)', borderRadius: 12, padding: 14, color: 'var(--text, #111)' };
const knop: React.CSSProperties = { minHeight: 48, padding: '0 16px', borderRadius: 10, border: '1px solid var(--border, #ccc)', background: 'var(--color-bg-primary, var(--bg))', color: 'var(--text, #111)', fontSize: 16, fontWeight: 600 };
const klein: React.CSSProperties = { fontSize: 13, color: 'var(--muted, #666)' };
const STAND: Record<Kamerstand, { tekst: string; kleur: string }> = {
    klaar: { tekst: 'klaar', kleur: 'var(--success)' }, let_op: { tekst: 'let op', kleur: 'var(--warning)' }, bezig: { tekst: 'bezig', kleur: 'var(--info)' },
    wacht: { tekst: 'wacht', kleur: '#777' }, nog_niet: { tekst: 'nog niet', kleur: '#aaa' },
};

type Scherm = 'penthouse' | 'dossier' | 'tellen';

export default function Proefscherm() {
    const proef = useMemo(() => { const p = new Proef1(); p.biedAan(); return p; }, []);
    const [, ververs] = useReducer((x: number) => x + 1, 0);
    const [scherm, setScherm] = useState<Scherm>('penthouse');
    const regel = proef.regel();
    const geteld = proef.tellingen.length > 0;

    return (
        <main style={{ maxWidth: 480, margin: '0 auto', padding: '12px 12px 40px', display: 'grid', gap: 12, fontFamily: 'system-ui, sans-serif' }}>
            <div role="status" className="kf-banner" style={{ display: 'block', fontSize: 14 }}>
                <b>Schaduw · testfactuur F-TEST-001.</b> Er gaat niets naar buiten en de echte voorraad verandert niet.
            </div>

            {scherm === 'penthouse' && (
                <section style={{ display: 'grid', gap: 12 }}>
                    <h1 style={{ fontSize: 22, margin: '4px 0' }}>Penthouse</h1>
                    <Kop>Vraagt nu je aandacht ({regel.open > 0 || !geteld ? 1 : 0})</Kop>
                    <Button type="button" variant="ghost" onClick={() => setScherm(geteld ? 'dossier' : 'tellen')} style={{ ...kaart, justifyContent: 'flex-start', textAlign: 'left', whiteSpace: 'normal', height: 'auto' }}>
                        <span style={{ display: 'grid', gap: 4 }}>
                        <span style={{ fontSize: 17, fontWeight: 700 }}>{regel.titel}</span>
                        <span style={klein}>{geteld ? `${regel.open} van ${regel.besluiten} besluiten open` : 'wacht op de telling bij het uitpakken'}</span>
                        <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--brand)' }}>{geteld ? 'Open dossier →' : 'Tellen →'}</span>
                        </span>
                    </Button>
                    <Kop>Klaar</Kop>
                    <div style={kaart}><span style={klein}>Factuur gelezen, som klopt op de cent (€ 124,80). Bon in het archief.</span></div>
                    <Kop>Als je niets doet</Kop>
                    <div style={kaart}>{regel.alsJeNietsDoet}</div>
                </section>
            )}

            {scherm === 'tellen' && <Telscherm proef={proef} klaar={() => { ververs(); setScherm(proef.besluiten.length ? 'dossier' : 'penthouse'); }} terug={() => setScherm('penthouse')} />}

            {scherm === 'dossier' && (
                <section style={{ display: 'grid', gap: 12 }}>
                    <Button type="button" variant="ghost" onClick={() => setScherm('penthouse')} style={{ justifySelf: 'start' }}>← Penthouse</Button>
                    <h1 style={{ fontSize: 20, margin: 0 }}>Dossier {proef.dossier?.id} · Schoonoorder Blond</h1>
                    <div style={{ ...kaart, display: 'grid', gap: 6 }}>
                        {proef.route().map((r) => (
                            <div key={r.kamer} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8, alignItems: 'baseline' }}>
                                <span><b>{r.kamer}</b> <span style={klein}>{r.tekst}</span></span>
                                <span style={{ fontSize: 13, fontWeight: 700, color: STAND[r.stand].kleur }}>{STAND[r.stand].tekst}</span>
                            </div>
                        ))}
                    </div>
                    {proef.kaarten().map((k) => <Kaart key={k.besluit.id} k={k} tik={() => { proef.tik(k.besluit.id, k.besluit.versie); ververs(); }} />)}
                    {proef.besluiten.some((b) => b.status === 'open') && (
                        <>
                            <Button type="button" style={{ minHeight: 52 }} onClick={() => { proef.allesZoalsVoorgesteld(); ververs(); }}>
                                Alles zoals voorgesteld ({proef.besluiten.filter((b) => b.status === 'open' && !b.waarschuwing).length})
                            </Button>
                            <span style={klein}>Elk besluit krijgt een eigen akkoord. Een besluit met een waarschuwing staat er niet in.</span>
                        </>
                    )}
                    {!proef.barcode && !proef.besluiten.some((b) => b.actie === 'barcode') && <Button type="button" variant="ghost" onClick={() => { proef.scan('8719999990001'); ververs(); }}>Proefscan barcode</Button>}
                    <div style={kaart}>
                        <b>Schaduwstand</b>
                        <div style={klein}>Schoonoorder Blond: {proef.schaduwvoorraad.get('blond') ?? 0} · barcode: {proef.barcode ?? 'leeg tot de scan'}</div>
                        <div style={klein}>Acties buiten het kantoor: {proef.log.buitenKantoor}</div>
                    </div>
                </section>
            )}
        </main>
    );
}

function Kop({ children }: { children: React.ReactNode }) {
    return <h2 style={{ fontSize: 13, letterSpacing: 0.5, textTransform: 'uppercase', color: 'var(--muted, #666)', margin: '6px 0 0' }}>{children}</h2>;
}

function Kaart({ k, tik }: { k: Besliskaart; tik: () => void }) {
    const b = k.besluit;
    const klaar = b.status !== 'open';
    return (
        <article style={{ ...kaart, display: 'grid', gap: 8, opacity: klaar ? 0.75 : 1 }} aria-label={`Besluit ${b.actie}`}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <b style={{ fontSize: 16 }}>{b.voorstel}</b>
                <span style={klein}>versie {b.versie} · {b.status === 'uitgevoerd' ? 'uitgevoerd (schaduw)' : b.status}</span>
            </div>
            <div>{k.probleem}</div>
            <div style={klein}><b>Bewijs:</b> {k.bewijs.join(' · ')}</div>
            <div style={klein}><b>Gevolg:</b> {k.gevolg.map((g) => `${g.gegeven}: ${g.voor} → ${g.na}`).join(' · ')}</div>
            <div style={klein}><b>Advies:</b> {k.advies}</div>
            {!klaar && (
                <div style={{ display: 'grid', gap: 6 }}>
                    {k.knoppen.slice(0, 1).map((kn) => (
                        <Button key={kn.label} type="button" style={{ minHeight: 52, flexDirection: 'column' }} onClick={tik}>{kn.label}<span style={{ display: 'block', fontSize: 12, fontWeight: 400 }}>{kn.verandert}</span></Button>
                    ))}
                </div>
            )}
        </article>
    );
}

function Telscherm({ proef, klaar, terug }: { proef: Proef1; klaar: () => void; terug: () => void }) {
    const [dozen, setDozen] = useState(1);
    const [los, setLos] = useState(22);
    const [kapot, setKapot] = useState(0);
    const [hertel, setHertel] = useState(false);
    const [melding, setMelding] = useState<string | null>(null);
    const verwacht = proef.verwacht();
    const samen = dozen * 24 + los;

    function opslaan() {
        const u = proef.telIn({ dozen, los, inhoud: 24, kapot, door: 'Jan', foto: kapot > 0 });
        if (u.hertellen) { setHertel(true); setMelding(`Samen ${u.totaal}, verwacht ${verwacht}. Tel deze ene regel nog een keer.`); return; }
        klaar();
    }

    return (
        <section style={{ display: 'grid', gap: 12 }}>
            <Button type="button" variant="ghost" onClick={terug} style={{ justifySelf: 'start' }}>← Penthouse</Button>
            <div style={{ ...kaart, display: 'grid', gap: 12 }}>
                <div>
                    <div style={klein}>LEVERING BROUWERIJ TEST</div>
                    <b style={{ fontSize: 18 }}>Schoonoorder Blond · fles</b>
                    <div>Verwacht: 2 dozen van 24 = {verwacht} flessen</div>
                </div>
                <Getal label="Hoeveel volle dozen?" waarde={dozen} zet={setDozen} />
                <Getal label="Hoeveel losse flessen?" waarde={los} zet={setLos} />
                <div style={{ fontSize: 18 }}>Samen: <b>{samen}</b> flessen</div>
                <Getal label="Kapot of beschadigd?" waarde={kapot} zet={setKapot} />
                {melding && <div role="alert" className="kf-banner" style={{ display: 'block' }}>{hertel ? '↻ ' : ''}{melding}</div>}
                <div style={{ display: 'grid', gap: 8 }}>
                    <Button type="button" style={{ minHeight: 52 }} onClick={opslaan}>{hertel ? 'Hertelling opslaan' : 'Klopt, opslaan'}</Button>
                    <Button type="button" variant="ghost" style={{ minHeight: 48 }} onClick={() => { proef.telIn({ weetIkNiet: true, door: 'Jan' }); setMelding('Er verandert niets. Mathijs krijgt één melding.'); }}>Weet ik niet</Button>
                </div>
                <span style={klein}>De teller ziet geen prijs en geen factuur. Tellen boekt niets.</span>
            </div>
        </section>
    );
}

function Getal({ label, waarde, zet }: { label: string; waarde: number; zet: (n: number) => void }) {
    return (
        <label style={{ display: 'grid', gridTemplateColumns: '1fr auto', alignItems: 'center', gap: 8 }}>
            <span>{label}</span>
            <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <Button type="button" variant="ghost" aria-label={`${label} min`} style={{ ...knop, width: 48, padding: 0, justifyContent: 'center' }} onClick={() => zet(Math.max(0, waarde - 1))}>−</Button>
                <input className="kf-input" inputMode="numeric" value={waarde} onChange={(e) => zet(Math.max(0, Number(e.target.value.replace(/\D/g, '')) || 0))}
                    style={{ width: 56, height: 48, textAlign: 'center', fontSize: 18, borderRadius: 10, border: '1px solid var(--border, #ccc)' }} />
                <Button type="button" variant="ghost" aria-label={`${label} plus`} style={{ ...knop, width: 48, padding: 0, justifyContent: 'center' }} onClick={() => zet(waarde + 1)}>+</Button>
            </span>
        </label>
    );
}
