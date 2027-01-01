'use client';

/**
 * Een bron met een laatst bekende stand op het toestel (lib/toestel.ts).
 *
 *   const bewaard = useBewaard<Rij[]>('bestellijst');
 *   useState(() => bewaard.begin?.waarde ?? null)
 *   … na een geslaagde vraag: bewaard.vers(rijen)   na een mislukte: bewaard.mislukt()
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useOrg } from './OrgContext';
import { bewaarRustig, bleefOud, isVers, leesStand, toontOud, type Bewaard } from './toestel';

export interface Bewaarder<T> {
    /** Wat er bij openen al bekend was. */
    begin: Bewaard<T> | null;
    /** Staat er nu nog iets ouds? Dan nog niets laten wijzigen. */
    oud: boolean;
    /** `bewaren` uit: wel ververst, maar niet compleet genoeg om de volgende keer mee te beginnen. */
    vers: (waarde: T, bewaren?: boolean) => void;
    /** Waar = er staat nog een bewaarde stand; laat die dan staan. */
    mislukt: () => boolean;
}

export function useBewaard<T>(sleutel: string | null): Bewaarder<T> {
    const { orgId } = useOrg();
    const [begin] = useState(() => (sleutel ? leesStand<T>(orgId, sleutel) : null));
    const [oud, setOud] = useState(begin !== null);
    const oudRef = useRef(oud);
    const bron = `${orgId}:${sleutel}`;
    useEffect(() => {
        if (!oud || !begin) return;
        toontOud(bron, begin.at);
        return () => isVers(bron);
    }, [oud, begin, bron]);
    const vers = useCallback((waarde: T, bewaren = true) => {
        if (sleutel && bewaren) bewaarRustig(orgId, sleutel, waarde);
        oudRef.current = false;
        isVers(bron);
        setOud(false);
    }, [orgId, sleutel, bron]);
    const mislukt = useCallback(() => { bleefOud(bron); return oudRef.current; }, [bron]);
    return { begin, oud, vers, mislukt };
}
