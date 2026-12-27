import { expect, it } from 'vitest';
import { schermZichtbaar, uitzetbareSleutels, zichtbareWerkruimtes } from '@/lib/navigation';

it('het tabblad Chef kan uit, en is dan nergens meer te vinden', () => {
    const tabs = (verborgen: string[]) => zichtbareWerkruimtes({ verborgen, isPlatformAdmin: false }).flatMap((w) => w.children ?? []).map((t) => t.href);
    expect(uitzetbareSleutels().has('/keuken/chef')).toBe(true);
    expect(tabs([])).toContain('/keuken/chef');
    expect(tabs(['/keuken/chef'])).not.toContain('/keuken/chef');
    expect(schermZichtbaar('/keuken/chef', { verborgen: ['/keuken/chef'], isPlatformAdmin: false })).toBe(false);
});
