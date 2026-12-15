'use client';
import { useEffect, useState } from 'react';
import { useOrg } from '@/lib/OrgContext';
import { useAuth } from '@/lib/AuthContext';
import Button from '@/components/Button';
import { LoadingState } from '@/components/LoadingState';
import { Werkblad, WerkbladKop, Lijst, Rij, Label, Leeg, Blok, type LabelToon } from '@/components/werkblad/Werkblad';
import { UserPlus, Mail, Shield, ShieldCheck, ChefHat, Users } from 'lucide-react';

const ROLLEN = ['Admin', 'Pitmaster', 'Medewerker'] as const;

export default function Gebruikers() {
    const { members, orgId, isAdmin, refetchMembers } = useOrg();
    const { user } = useAuth();
    const [showInvite, setShowInvite] = useState(false);
    const [inviteEmail, setInviteEmail] = useState('');
    const [inviteRole, setInviteRole] = useState<string>('Medewerker');
    const [inviting, setInviting] = useState(false);
    const [inviteMsg, setInviteMsg] = useState('');
    /* Teamleden laadt OrgContext niet meer vanzelf (scheelde twee vragen op
       elke pagina); deze pagina vraagt ze zelf op. */
    const [membersLoaded, setMembersLoaded] = useState(false);
    useEffect(function () {
        if (!orgId) return;
        Promise.resolve(refetchMembers()).finally(function () { setMembersLoaded(true); });
    }, [orgId, refetchMembers]);

    async function handleInvite() {
        if (!inviteEmail || !orgId) return;
        setInviting(true);
        setInviteMsg('');

        const res = await fetch('/api/org/invite', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                email: inviteEmail,
                role: inviteRole,
                organizationId: orgId,
            }),
        });

        if (res.ok) {
            const { invitation } = await res.json();
            setInviteMsg('Uitnodiging verstuurd! Token: ' + invitation.token);
            setInviteEmail('');
            setInviteRole('Medewerker');
            refetchMembers();
        } else {
            const err = await res.json();
            setInviteMsg('Fout: ' + (err.error || 'Onbekende fout'));
        }
        setInviting(false);
    }

    const rolIcon: Record<string, React.ReactNode> = {
        Admin: <ShieldCheck size={12} />,
        Pitmaster: <ChefHat size={12} />,
        Medewerker: <Shield size={12} />,
    };

    const statusToon: Record<string, LabelToon> = {
        active: 'goed',
        invited: 'let',
        inactive: 'stil',
    };

    const statusLabel: Record<string, string> = {
        active: 'Actief',
        invited: 'Uitgenodigd',
        inactive: 'Inactief',
    };

    if (!orgId || !membersLoaded) {
        return <LoadingState label="Gebruikers laden" />;
    }

    const fout = inviteMsg.startsWith('Fout');

    return (
        <Werkblad maat="smal">
            <WerkbladKop
                titel="Gebruikers"
                aantal={members.length}
                actie={isAdmin ? (
                    <Button
                        icon={<UserPlus size={14} />}
                        onClick={function () { setShowInvite(true); setInviteMsg(''); }}
                    >
                        Uitnodigen
                    </Button>
                ) : undefined}
                uitleg={{
                    intro: 'Wie mag er in deze BBQ Architect-omgeving? Hier nodig je teamleden uit en geef je ze een rol.',
                    punten: [
                        { lead: 'Uitnodigen', text: 'geeft een teamlid toegang via e-mail. Alleen een admin kan dit.' },
                        { lead: 'De rol', text: 'bepaalt wat iemand mag zien en doen.' },
                        { lead: 'Het label', text: 'laat zien of iemand actief is of nog uitgenodigd.' },
                    ],
                }}
            />

            {showInvite && isAdmin && (
                <div className="vd-raster" style={{ marginBottom: 16 }}>
                    <Blok breed={12} kop="Teamlid uitnodigen">
                        <div className="form-grid" style={{ marginTop: 12 }}>
                            <div className="field">
                                <label>Email</label>
                                <input
                                    type="email"
                                    value={inviteEmail}
                                    onChange={function (e) { setInviteEmail(e.target.value); }}
                                    placeholder="collega@bedrijf.nl"
                                />
                            </div>
                            <div className="field">
                                <label>Rol</label>
                                <select value={inviteRole} onChange={function (e) { setInviteRole(e.target.value); }}>
                                    {ROLLEN.map(function (r) { return <option key={r} value={r}>{r}</option>; })}
                                </select>
                            </div>
                        </div>
                        {inviteMsg && (
                            <div role="status" style={{
                                marginTop: 12, padding: '8px 12px', borderRadius: 8, fontSize: 13, overflowWrap: 'anywhere',
                                background: fout ? 'var(--status-danger-bg)' : 'var(--status-success-bg)',
                                color: fout ? 'var(--status-danger-text)' : 'var(--status-success-text)',
                                border: '1px solid ' + (fout ? 'var(--status-danger-border)' : 'var(--status-success-border)'),
                            }}>
                                {inviteMsg}
                            </div>
                        )}
                        <div style={{ marginTop: 16, display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
                            <Button variant="ghost" onClick={function () { setShowInvite(false); setInviteMsg(''); }}>Sluiten</Button>
                            <Button icon={<Mail size={14} />} onClick={handleInvite} disabled={inviting || !inviteEmail}>
                                {inviting ? 'Versturen...' : 'Uitnodiging versturen'}
                            </Button>
                        </div>
                    </Blok>
                </div>
            )}

            <Lijst>
                {members.length === 0 && (
                    <Leeg
                        icoon={<Users size={20} />}
                        titel="Nog geen teamleden"
                        tekst="Nodig je team uit om samen te werken in BBQ Architect."
                        actie={isAdmin && !showInvite ? (
                            <Button icon={<UserPlus size={14} />} onClick={function () { setShowInvite(true); }}>Teamlid uitnodigen</Button>
                        ) : undefined}
                    />
                )}
                {members.map(function (m) {
                    const isCurrentUser = m.user_id === user?.id;
                    return (
                        <Rij
                            key={m.id}
                            voor={(m.naam || '?').charAt(0).toUpperCase()}
                            titel={<>
                                {m.naam || 'Onbekend'}
                                {isCurrentUser && <span style={{ color: 'var(--muted)', fontWeight: 400 }}> (jij)</span>}
                            </>}
                            sub={m.email}
                            rechts={<>
                                <Label toon={m.role === 'Admin' ? 'merk' : 'stil'}>{rolIcon[m.role]}{m.role}</Label>
                                <Label toon={statusToon[m.status] || 'stil'}>{statusLabel[m.status] || m.status}</Label>
                            </>}
                        />
                    );
                })}
            </Lijst>
        </Werkblad>
    );
}
