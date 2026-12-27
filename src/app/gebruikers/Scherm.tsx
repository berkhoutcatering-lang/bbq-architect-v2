'use client';
/** Gebruikers: de lijst, uitnodigen, en wie er mag tellen. Zonder database, zodat het los te bekijken is. */
import { useState, type ReactNode } from 'react';
import { ChefHat, Copy, Shield, ShieldCheck, UserPlus, Users } from 'lucide-react';
import Button from '@/components/Button';
import { Blok, Label, Leeg, Lijst, Melding, Rij, Werkblad, WerkbladKop, type LabelToon } from '@/components/werkblad/Werkblad';
import type { OrganizationMember } from '@/types';
import type { Telrechten } from './actions';
import '../instellingen/onderdelen/onderdelen.css';

const ROLLEN = ['Admin', 'Pitmaster', 'Medewerker'] as const;
const rolIcon: Record<string, ReactNode> = { Admin: <ShieldCheck size={12} />, Pitmaster: <ChefHat size={12} />, Medewerker: <Shield size={12} /> };
const statusToon: Record<string, LabelToon> = { active: 'goed', invited: 'let', inactive: 'stil' };
const statusLabel: Record<string, string> = { active: 'Actief', invited: 'Uitgenodigd', inactive: 'Inactief' };

type Lid = Pick<OrganizationMember, 'id' | 'user_id' | 'role' | 'status' | 'naam' | 'email'>;

export interface Props {
    members: Lid[];
    userId: string | null;
    isAdmin: boolean;
    /** Null: nog niet geladen of niet te lezen. { aan: false }: dit deel bestaat nog niet. */
    tellen: Telrechten | null;
    telFout?: string | null;
    onUitnodigen: (email: string, rol: string) => Promise<{ link: string } | { error: string }>;
    onTelrecht: (userId: string, actief: boolean) => Promise<{ error: string } | null>;
}

export default function Scherm({ members, userId, isAdmin, tellen, telFout, onUitnodigen, onTelrecht }: Props) {
    const [open, setOpen] = useState(false);
    const magTellers = isAdmin && tellen?.aan === true;

    return (
        <Werkblad maat="smal">
            <WerkbladKop
                titel="Gebruikers"
                aantal={members.length}
                actie={isAdmin ? <Button icon={<UserPlus size={14} />} onClick={() => setOpen(true)}>Uitnodigen</Button> : undefined}
                uitleg={{
                    intro: 'Wie mag er in deze BBQ Architect-omgeving? Hier nodig je teamleden uit en geef je ze een rol.',
                    punten: [
                        { lead: 'Uitnodigen', text: 'maakt een link die je zelf doorstuurt. Alleen een admin kan dit.' },
                        { lead: 'De rol', text: 'bepaalt wat iemand mag zien en doen.' },
                        { lead: 'Het label', text: 'laat zien of iemand actief is of nog uitgenodigd.' },
                        ...(magTellers ? [{ lead: 'Alleen tellen', text: 'is voor wie leveringen telt en geen prijzen hoeft te zien. Die persoon wordt geen teamlid.' }] : []),
                    ],
                }}
            />

            {open && isAdmin && <Uitnodigen metTeller={magTellers} onUitnodigen={onUitnodigen} onSluit={() => setOpen(false)} />}
            {isAdmin && telFout && <Melding>{telFout}</Melding>}

            <Lijst>
                {members.length === 0 && (
                    <Leeg icoon={<Users size={20} />} titel="Nog geen teamleden" tekst="Nodig je team uit om samen te werken in BBQ Architect."
                        actie={isAdmin && !open ? <Button icon={<UserPlus size={14} />} onClick={() => setOpen(true)}>Teamlid uitnodigen</Button> : undefined} />
                )}
                {members.map((m) => (
                    <Rij key={m.id} voor={(m.naam || '?').charAt(0).toUpperCase()}
                        titel={<>{m.naam || 'Onbekend'}{m.user_id === userId && <span style={{ color: 'var(--muted)', fontWeight: 400 }}> (jij)</span>}</>}
                        sub={m.email}
                        rechts={<>
                            <Label toon={m.role === 'Admin' ? 'merk' : 'stil'}>{rolIcon[m.role]}{m.role}</Label>
                            <Label toon={statusToon[m.status] || 'stil'}>{statusLabel[m.status] || m.status}</Label>
                        </>} />
                ))}
            </Lijst>

            {isAdmin && tellen?.aan === true && <MagTellen members={members} tellen={tellen} onTelrecht={onTelrecht} />}
        </Werkblad>
    );
}

/** Eén schakelaar per persoon, met erbij of die prijzen kan zien. */
function MagTellen({ members, tellen, onTelrecht }: { members: Lid[]; tellen: Extract<Telrechten, { aan: true }>; onTelrecht: Props['onTelrecht'] }) {
    const [bezig, setBezig] = useState<string | null>(null);
    const [fout, setFout] = useState<string | null>(null);
    const mensen = [
        ...tellen.tellers.map((t) => ({ id: t.userId, naam: t.naam || t.email || 'Onbekend', email: t.email, aan: t.actief, sub: 'Alleen tellen, ziet geen prijzen' })),
        ...members.filter((m) => m.status === 'active' && m.role !== 'Admin').map((m) => ({ id: m.user_id, naam: m.naam || m.email || 'Onbekend', email: m.email ?? null, aan: tellen.leden.includes(m.user_id), sub: 'Gewoon lid, kan ook prijzen zien' })),
    ];
    async function zet(id: string, actief: boolean) {
        setBezig(id); setFout(null);
        const r = await onTelrecht(id, actief).catch(() => ({ error: 'Geen verbinding. Er is niets veranderd.' }));
        setBezig(null);
        if (r) setFout(r.error);
    }
    return (
        <div style={{ marginTop: 16 }}>
            {fout && <Melding>{fout}</Melding>}
            <Lijst kop="Mag tellen" voet={<span>Dit gaat over leveringen tellen bij Uitpakken. Jij als eigenaar mag dat altijd. Mag iemand geen prijzen zien? Nodig die persoon dan uit als Alleen tellen.</span>}>
                {mensen.length === 0 && <Leeg titel="Nog niemand" tekst="Nodig iemand uit en kies bij de rol: Alleen tellen." />}
                {mensen.map((p) => (
                    <Rij key={p.id} voor={p.naam.charAt(0).toUpperCase()} titel={p.naam} sub={p.sub} midden={p.email}
                        rechts={<button type="button" role="switch" aria-checked={p.aan} aria-label={`Mag tellen: ${p.naam}`} disabled={bezig !== null} onClick={() => void zet(p.id, !p.aan)}
                            style={{ minWidth: 46, minHeight: 44, padding: 0, border: 0, borderRadius: 14, background: 'none', display: 'grid', placeItems: 'center', cursor: 'pointer', opacity: bezig === p.id ? 0.55 : 1 }}>
                            {/* Elke knop is op een telefoon minstens 44 hoog; de schakelaar staat erin en houdt zo zijn vorm. */}
                            <span className={'od-schakelaar' + (p.aan ? ' od-schakelaar--aan' : '')}><span className="od-schakelaar-knop" /></span></button>} />
                ))}
            </Lijst>
        </div>
    );
}

/** De app maakt geen accounts aan. Zonder deze stappen strandt een nieuwe teller bij het inloggen. */
export function TellerUitleg() {
    return (
        <div style={{ margin: '12px 0 0', fontSize: 13.5, color: 'var(--muted)', display: 'grid', gap: 8 }}>
            <p style={{ margin: 0 }}>Deze persoon ziet alleen de leveringen om te tellen. Geen prijzen, geen klanten en geen omzet.</p>
            <p style={{ margin: 0 }}>Maak eerst zelf een account voor deze persoon. Dat doet de app niet:</p>
            <ol style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 4 }}>
                <li>Open Supabase en ga naar Authentication, dan Users.</li>
                <li>Kies Add user. Vul hetzelfde e-mailadres in en bedenk een wachtwoord. Laat Auto Confirm User aan staan.</li>
                <li>Geef het wachtwoord zelf door. Stuur daarna pas de link van deze uitnodiging.</li>
            </ol>
        </div>
    );
}

function Uitnodigen({ metTeller, onUitnodigen, onSluit }: { metTeller: boolean; onUitnodigen: Props['onUitnodigen']; onSluit: () => void }) {
    const [email, setEmail] = useState('');
    const [rol, setRol] = useState('Medewerker');
    const [bezig, setBezig] = useState(false);
    const [uit, setUit] = useState<{ link: string; voor: string; teller: boolean } | { error: string } | null>(null);
    const [gekopieerd, setGekopieerd] = useState(false);

    async function maak() {
        setBezig(true); setUit(null); setGekopieerd(false);
        const r = await onUitnodigen(email, rol).catch(() => ({ error: 'Geen verbinding. Er is geen uitnodiging gemaakt.' }));
        setBezig(false);
        if ('error' in r) { setUit(r); return; }
        setUit({ link: r.link, voor: email.trim(), teller: rol === 'Teller' });
        setEmail(''); setRol('Medewerker');
    }

    return (
        <div className="vd-raster" style={{ marginBottom: 16 }}>
            <Blok breed={12} kop="Teamlid uitnodigen">
                <div className="form-grid" style={{ marginTop: 12 }}>
                    <div className="field">
                        <label htmlFor="uitnodig-email">Email</label>
                        <input id="uitnodig-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="collega@bedrijf.nl" />
                    </div>
                    <div className="field">
                        <label htmlFor="uitnodig-rol">Rol</label>
                        <select id="uitnodig-rol" value={rol} onChange={(e) => setRol(e.target.value)}>
                            {ROLLEN.map((r) => <option key={r} value={r}>{r}</option>)}
                            {metTeller && <option value="Teller">Alleen tellen (ziet geen prijzen)</option>}
                        </select>
                    </div>
                </div>
                {rol === 'Teller' && <TellerUitleg />}
                {uit && ('error' in uit ? (
                    <div role="status" style={{ marginTop: 12, padding: '8px 12px', borderRadius: 8, fontSize: 13, background: 'var(--status-danger-bg)', color: 'var(--status-danger-text)', border: '1px solid var(--status-danger-border)' }}>{uit.error}</div>
                ) : (
                    <div role="status" style={{ marginTop: 12, padding: 12, borderRadius: 8, fontSize: 13.5, display: 'grid', gap: 8, background: 'var(--status-success-bg)', color: 'var(--status-success-text)', border: '1px solid var(--status-success-border)' }}>
                        <span>De uitnodiging voor {uit.voor} staat klaar. Er is geen mail verstuurd: stuur deze link zelf. Hij werkt 7 dagen en alleen met dit e-mailadres.{uit.teller && ' Is er nog geen account met dit e-mailadres? Maak dat eerst in Supabase, anders lukt inloggen niet.'}</span>
                        <span style={{ overflowWrap: 'anywhere', color: 'var(--text)' }}>{uit.link}</span>
                        <Button variant="ghost" size="sm" icon={<Copy size={14} />} style={{ justifySelf: 'start', minHeight: 40 }} onClick={() => void navigator.clipboard?.writeText(uit.link).then(() => setGekopieerd(true), () => setGekopieerd(false))}>{gekopieerd ? 'Gekopieerd' : 'Kopieer de link'}</Button>
                    </div>
                ))}
                <div style={{ marginTop: 16, display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
                    <Button variant="ghost" onClick={onSluit}>Sluiten</Button>
                    <Button icon={<UserPlus size={14} />} onClick={() => void maak()} disabled={bezig || !email.trim()} loading={bezig}>Maak uitnodiging</Button>
                </div>
            </Blok>
        </div>
    );
}
