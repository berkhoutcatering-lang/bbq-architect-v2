import { describe, expect, it } from 'vitest';
import { blobLink } from './losOpenen';

const data = (soort: string, inhoud: string) => `data:${soort};base64,${Buffer.from(inhoud).toString('base64')}`;

describe('een oude bon los openen', () => {
    it('maakt van een data-link een blob-link met dezelfde inhoud en soort', async () => {
        const link = blobLink(data('image/png', 'foto\u0000\u00ff'))!;
        expect(link).toMatch(/^blob:/);
        const r = await (await fetch(link)).blob();
        expect([r.type, Buffer.from(await r.arrayBuffer()).toString()]).toEqual(['image/png', 'foto\u0000\u00ff']);
        URL.revokeObjectURL(link);
        expect(blobLink(data('application/pdf', '%PDF'))).toMatch(/^blob:/);
    });
    it('nooit voor een webpagina of een kapotte link', () => {
        for (const u of [data('text/html', '<script>1</script>'), data('image/svg+xml', '<svg/>'), 'data:image/png;base64,###', 'data:image/png,AAAA', 'data:image/png', 'https://voorbeeld.test/a,b', '']) expect(blobLink(u), u).toBeNull();
    });
});
