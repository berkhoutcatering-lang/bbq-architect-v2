'use client';

/** Ophalen van een kantooradres, met `ververs` na een eigen wijziging. Bij een fout blijft de oude stand staan. */
import { useCallback, useEffect, useRef, useState } from 'react';

export function useOphalen<T>(adres: string | null): { data: T | null; fout: boolean; /** Dit is alleen voor de eigenaar; opnieuw proberen helpt dan niet. */ geenToegang: boolean; ververs: () => Promise<void> } {
    const [stand, setStand] = useState<{ data: T | null; fout: boolean; geenToegang: boolean }>({ data: null, fout: false, geenToegang: false });
    const levend = useRef(true);
    const beurt = useRef(0);
    const ververs = useCallback(async () => {
        if (!adres) return;
        /* Een antwoord van een eerdere vraag mag een nieuwer antwoord niet overschrijven. */
        const mijn = ++beurt.current;
        try {
            const r = await fetch(adres);
            if (r.status === 403) { if (levend.current && mijn === beurt.current) setStand({ data: null, fout: false, geenToegang: true }); return; }
            if (!r.ok) throw new Error(String(r.status));
            const data = (await r.json()) as T;
            if (levend.current && mijn === beurt.current) setStand({ data, fout: false, geenToegang: false });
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

export const ALLEEN_EIGENAAR = 'Dit is alleen voor de eigenaar.';
