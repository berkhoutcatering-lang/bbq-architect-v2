'use client';

/**
 * De bestellingen achter de bestellijst: een week terug (wat niet afgevinkt is)
 * en alles wat nog komt. Lukt het lezen niet, dan is `fout` waar en zegt het
 * scherm dat; er staat dan nooit "geen bestellingen".
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useOrg } from '@/lib/OrgContext';
import { useBewaard } from '@/lib/useBewaard';
import { soortDag } from '@/lib/kantoor/dagsoort';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';
import { BESTELLIJST_KOLOMMEN, BESTELLING_STATUSSEN, bouwBestellijst, venster, type Bestellijst, type BestelOrderRij } from './bestellijst';

/** Meer geeft de database niet per vraag; zitten we eraan, dan zegt de lijst dat hij niet compleet is. */
const MAX = 1_000;

export interface BestellijstStand { lijst: Bestellijst | null; vandaag: string; fout: boolean; vol: boolean; /** De lijst van de vorige keer: laten zien mag, klaarzetten en meegeven nog niet. */ oud: boolean; verversen: () => Promise<void> }

/** `perDagsoort`: op zondag en maandag vooruitkijken naar de winkelweek, zoals op de voordeur. */
export function useBestellijst(perDagsoort = false): BestellijstStand {
    const { orgId } = useOrg();
    const { begin, oud, vers, mislukt } = useBewaard<BestelOrderRij[]>('bestellijst');
    const [stand, setStand] = useState<Omit<BestellijstStand, 'verversen' | 'oud'>>(() => {
        const vandaag = amsterdamDag(new Date());
        return { lijst: begin ? bouwBestellijst(begin.waarde, vandaag, perDagsoort ? soortDag(vandaag) : 'werk') : null, vandaag, fout: false, vol: false };
    });
    const levend = useRef(true);

    const verversen = useCallback(async () => {
        if (!orgId || !supabase) return;
        const vandaag = amsterdamDag(new Date());
        try {
            const { data, error } = await supabase.from('winkel_orders').select(BESTELLIJST_KOLOMMEN)
                .eq('organization_id', orgId).in('status', [...BESTELLING_STATUSSEN])
                .gte('winkel_order_regels.klaar_op', venster(vandaag).van).limit(MAX);
            if (error) throw error;
            const rijen = (data ?? []) as unknown as BestelOrderRij[];
            vers(rijen);
            if (levend.current) setStand({ lijst: bouwBestellijst(rijen, vandaag, perDagsoort ? soortDag(vandaag) : 'werk'), vandaag, fout: false, vol: rijen.length >= MAX });
        } catch (e) {
            console.error('[bestellijst] lezen mislukt:', e instanceof Error ? e.message : e);
            /* De oude lijst blijft staan, met de melding erbij. */
            mislukt();
            if (levend.current) setStand((s) => ({ ...s, fout: true }));
        }
    }, [orgId, perDagsoort, vers, mislukt]);

    /* Elke minuut en bij terugkomen in het venster: de website en de kassa gaan door. */
    useEffect(() => {
        levend.current = true;
        const ververs = () => { void verversen(); };
        ververs();
        const t = window.setInterval(ververs, 60_000);
        window.addEventListener('focus', ververs);
        return () => { levend.current = false; window.clearInterval(t); window.removeEventListener('focus', ververs); };
    }, [verversen]);

    return { ...stand, oud, verversen };
}
