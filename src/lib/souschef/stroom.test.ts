import { describe, expect, it } from 'vitest';
import { knipStroom } from './stroom';

describe('knipStroom', () => {
    it('haalt hele gebeurtenissen eruit en houdt de halve over', () => {
        const r = knipStroom('data: {"type":"tekst","tekst":"Hal"}\n\ndata: {"type":"tekst","tekst":"lo"}\n\ndata: {"type":"kl');
        expect(r.gebeurtenissen).toEqual([{ type: 'tekst', tekst: 'Hal' }, { type: 'tekst', tekst: 'lo' }]);
        expect(r.rest).toBe('data: {"type":"kl');
    });
    it('slaat regels zonder data en kapotte JSON over', () => {
        const r = knipStroom(': ping\n\ndata: {kapot\n\ndata: {"type":"klaar","gesprekId":"g"}\n\n');
        expect(r.gebeurtenissen).toEqual([{ type: 'klaar', gesprekId: 'g' }]);
        expect(r.rest).toBe('');
    });
});
