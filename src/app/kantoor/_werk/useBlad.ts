'use client';

/** Ophalen van een kantooradres, met `ververs` na een eigen wijziging. Bij een fout blijft de oude stand staan. */
import { useCallback, useEffect, useRef, useState } from 'react';

export function useOphalen<T>(adres: string | null): { data: T | null; fout: boolean; ververs: () => Promise<void> } {
    const [stand, setStand] = useState<{ data: T | null; fout: boolean }>({ data: null, fout: false });
    const levend = useRef(true);
    const beurt = useRef(0);
    const ververs = useCallback(async () => {
        if (!adres) return;
        /* Een antwoord van een eerdere vraag mag een nieuwer antwoord niet overschrijven. */
        const mijn = ++beurt.current;
        try {
            const r = await fetch(adres);
            if (!r.ok) throw new Error(String(r.status));
            const data = (await r.json()) as T;
            if (levend.current && mijn === beurt.current) setStand({ data, fout: false });
        } catch {
            if (levend.current && mijn === beurt.current) setStand((s) => ({ ...s, fout: true }));
        }
    }, [adres]);
    useEffect(() => {
        levend.current = true;
        void (async () => { await ververs(); })();
        const terug = () => { void ververs(); };
        window.addEventListener('focus', terug);
        return () => { levend.current = false; window.removeEventListener('focus', terug); };
    }, [ververs]);
    return { ...stand, ververs };
}
