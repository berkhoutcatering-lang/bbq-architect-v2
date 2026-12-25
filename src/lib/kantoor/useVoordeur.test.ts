import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/OrgContext', () => ({ useOrg: () => ({ isAdmin: true, loading: false }) }));
vi.mock('@/lib/useOnderdelen', () => ({ useOnderdelen: () => ({ verborgen: [], loading: false, opties: { verborgen: [], isPlatformAdmin: false } }) }));

import { deurenVan } from './useVoordeur';
import { geefVraag, pakVraag } from './vraagdoos';

const ids = (verborgen: string[]) => deurenVan({ verborgen, isPlatformAdmin: false }).map((d) => d.id);

describe('de vaste deuren', () => {
    it('Toonbank eerst, dan Planning, en Mail als laatste', () => {
        const alle = ids([]).filter((d) => d !== 'kassa');
        expect(alle).toEqual(['toonbank', 'planning', 'mail']);
    });
    it('wat uit staat valt weg; Planning blijft altijd', () => {
        expect(ids(['/verkoop/toonbank', '/mailbox', 'toonbank'])).toEqual(['planning']);
    });
});

describe('de vraagdoos', () => {
    it('geeft een vraag precies één keer door', () => {
        geefVraag({ tekst: 'Vertel me de dag' });
        expect(pakVraag()).toEqual({ tekst: 'Vertel me de dag' });
        expect(pakVraag()).toBeNull();
    });
});
