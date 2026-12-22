'use client';

import { useSyncExternalStore } from 'react';

/** Vanaf deze breedte het kantoor voor de pc; daaronder blijft de telefoonversie. */
const VRAAG = '(min-width: 1024px)';

function luister(cb: () => void) {
    const m = window.matchMedia(VRAAG);
    m.addEventListener('change', cb);
    return () => m.removeEventListener('change', cb);
}

/** true = pc, false = telefoon of tablet, null = nog niet bekend (op de server). */
export function usePc(): boolean | null {
    return useSyncExternalStore<boolean | null>(luister, () => window.matchMedia(VRAAG).matches, () => null);
}
