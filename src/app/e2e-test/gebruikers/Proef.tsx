'use client';
import { useState } from 'react';
import Scherm, { type Props } from '@/app/gebruikers/Scherm';
import type { Telrechten } from '@/app/gebruikers/actions';

const LEDEN: Props['members'] = [
    { id: '1', user_id: 'u1', role: 'Admin', status: 'active', naam: 'Eva Eigenaar', email: 'eva@proef.test' },
    { id: '2', user_id: 'u2', role: 'Medewerker', status: 'active', naam: 'Mees Medewerker', email: 'mees@proef.test' },
    { id: '3', user_id: 'u3', role: 'Pitmaster', status: 'active', naam: 'Pim Pitmaster met een erg lange naam erbij', email: 'pim@proef.test' },
    { id: '4', user_id: 'u4', role: 'Medewerker', status: 'inactive', naam: 'Olaf Oudgediende', email: 'olaf@proef.test' },
];

export default function Proef({ tellen, isAdmin }: { tellen: boolean; isAdmin: boolean }) {
    const [stand, setStand] = useState<Extract<Telrechten, { aan: true }>>({
        aan: true,
        tellers: [{ userId: 't1', naam: 'Tess Teller', email: 'tess@proef.test', actief: true }, { userId: 't2', naam: null, email: 'teun.van.het.magazijn@proef.test', actief: false }],
        leden: ['u2'],
    });
    return <Scherm members={LEDEN} userId="u1" isAdmin={isAdmin} tellen={tellen ? stand : { aan: false }}
        onUitnodigen={async (email) => (email.startsWith('fout') ? { error: 'Gebruiker is al lid' } : { link: 'https://proef.test/invite?token=0123456789abcdef0123456789abcdef' })}
        onTelrecht={async (id, actief) => {
            if (id === 'u3') return { error: 'Dit is niet bewaard. Probeer het zo nog eens.' };
            setStand((s) => ({ ...s, tellers: s.tellers.map((t) => (t.userId === id ? { ...t, actief } : t)), leden: actief ? [...s.leden, id] : s.leden.filter((x) => x !== id) }));
            return null;
        }} />;
}
