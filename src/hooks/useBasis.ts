'use client';
import { useEffect, useRef } from 'react';
import { gelijk } from '@/lib/bewerken';

/**
 * Onthoudt met welke rij een formulier openging, om bij Opslaan alleen jouw wijzigingen weg te schrijven
 * (lib/bewerken). Komt er intussen een nieuwere rij binnen en heb je nog niets veranderd, dan gaat het
 * formulier mee. Heb je wel iets veranderd, dan blijft jouw invoer staan.
 */
export function useBasis<T extends { id: number | string }, F>(id: number | string | null, rijen: readonly T[], form: F | null, naarForm: (rij: T) => F, setForm: (f: F) => void) {
    const basis = useRef<T | null>(null);
    const vers = id === null || id === 'new' ? null : rijen.find((r) => r.id === id) ?? null;
    useEffect(() => {
        if (!vers) { if (id === null || id === 'new') basis.current = null; return; }
        if (!basis.current || basis.current.id !== vers.id) { basis.current = vers; return; }
        if (basis.current === vers) return;
        if (form && gelijk(form, naarForm(basis.current))) {
            basis.current = vers;
            setForm(naarForm(vers));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [vers, id]);
    return basis;
}
