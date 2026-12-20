'use client';

import { useState } from 'react';

declare global { interface Window { __baGeladen?: boolean } }

/**
 * Merkteken voor het eerste openen (zie loading.tsx). Alleen bij een verse
 * pagina: wie binnen de app naar Vandaag klikt, ziet gewoon de balk staan en
 * hoeft niet op een leeg scherm te kijken. AppShell zet `__baGeladen` na de
 * eerste klik naar een andere pagina.
 */
export default function StartWacht() {
    const [vers] = useState(() => typeof window === 'undefined' || !window.__baGeladen);
    return vers ? <span data-start-wacht hidden /> : null;
}
