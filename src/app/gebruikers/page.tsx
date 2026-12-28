'use client';
import { useEffect, useState } from 'react';
import { useOrg } from '@/lib/OrgContext';
import { useAuth } from '@/lib/AuthContext';
import { LoadingState } from '@/components/LoadingState';
import { leesTelrechten, zetTelrecht, type Telrechten } from './actions';
import Scherm from './Scherm';

const leesTellen = (orgId: string) => leesTelrechten({ orgId }).catch(() => ({ error: 'Wie er mag tellen is nu niet te lezen. Ververs de pagina.' }));

export default function Gebruikers() {
    const { members, orgId, isAdmin, refetchMembers } = useOrg();
    const { user } = useAuth();
    const [tel, setTel] = useState<{ data: Telrechten } | { error: string } | null>(null);
    /* Teamleden laadt OrgContext niet meer vanzelf (scheelde twee vragen op
       elke pagina); deze pagina vraagt ze zelf op. */
    const [membersLoaded, setMembersLoaded] = useState(false);
    useEffect(function () {
        if (!orgId) return;
        Promise.resolve(refetchMembers()).finally(function () { setMembersLoaded(true); });
    }, [orgId, refetchMembers]);

    /* Wie er mag tellen gaat alleen de eigenaar aan. Lukt het lezen niet, dan werkt de rest gewoon. */
    useEffect(function () {
        if (orgId && isAdmin) void leesTellen(orgId).then(setTel);
    }, [orgId, isAdmin]);

    async function uitnodigen(email: string, role: string) {
        const res = await fetch('/api/org/invite', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, role, organizationId: orgId }),
        });
        const uit = await res.json().catch(() => ({}));
        if (!res.ok || !uit.invitation?.token) return { error: (uit.error as string | undefined) || 'De uitnodiging is niet gemaakt. Probeer het nog eens.' };
        void refetchMembers();
        return { link: `${window.location.origin}/invite?token=${uit.invitation.token as string}` };
    }

    async function telrecht(userId: string, actief: boolean) {
        if (!orgId) return null;
        const r = await zetTelrecht({ orgId, userId, actief });
        if ('error' in r) return r;
        setTel(await leesTellen(orgId));
        return null;
    }

    if (!orgId || !membersLoaded) return <LoadingState label="Gebruikers laden" />;
    return <Scherm members={members} userId={user?.id ?? null} isAdmin={isAdmin}
        tellen={tel && 'data' in tel ? tel.data : null} telFout={tel && 'error' in tel ? tel.error : null} onUitnodigen={uitnodigen} onTelrecht={telrecht} />;
}
