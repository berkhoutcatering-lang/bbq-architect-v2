import { describe, it, expect, vi } from 'vitest';
import { notitiesNaarTaken, type NotitieRij } from './notitie-taken';
import { voegTakenSamen, BRON_LABEL } from './taken-samenvoegen';

/* Notities uit de souschef staan in dezelfde takenlijst als de rest van
   Vandaag. Het hele team ziet ze en kan ze afvinken. */

const NU = new Date('2026-12-02T11:00:00Z'); // 12:00 in Amsterdam

function rij(p: Partial<NotitieRij> & { id: string }): NotitieRij {
    return { tekst: 'Groothandel bestellen', herinner_at: null, herinnerd_at: null, bel_fout: null, ...p };
}

describe('notitiesNaarTaken', () => {
    it('een moment dat voorbij is: nu (rood)', () => {
        const [t] = notitiesNaarTaken([rij({ id: 'a', herinner_at: '2026-12-02T08:00:00Z' })], NU);
        expect(t.urgentie).toBe('nu');
        expect(t.tijd).toBe('09:00');
    });

    it('vandaag om 19:45: vandaag, met de kloktijd in Amsterdam', () => {
        const [t] = notitiesNaarTaken([rij({ id: 'a', herinner_at: '2026-12-02T18:45:00Z' })], NU);
        expect(t).toMatchObject({ urgentie: 'vandaag', tijd: '19:45', titel: 'Groothandel bestellen', bron: 'notitie', actie: 'Afvinken', onderwerp: 'notitie:a' });
    });

    it('zonder moment: vandaag, zonder tijd', () => {
        const [t] = notitiesNaarTaken([rij({ id: 'a' })], NU);
        expect(t).toMatchObject({ urgentie: 'vandaag', tijd: '' });
    });

    it('een andere dag: later, met de datum', () => {
        const [t] = notitiesNaarTaken([rij({ id: 'a', herinner_at: '2026-12-04T07:00:00Z' })], NU);
        expect(t).toMatchObject({ urgentie: 'later', tijd: '4 dec' });
    });

    it('als de bel niet werkt, staat dat erbij', () => {
        const [t] = notitiesNaarTaken([rij({ id: 'a', herinner_at: '2026-12-02T08:00:00Z', bel_fout: 'Forbidden: bot was blocked by the user' })], NU);
        expect(t.detail).toBe('Telegram-bel werkt niet: Forbidden: bot was blocked by the user');
    });

    it('een moment dat 15 minuten voorbij is zonder bel: dat staat erbij, ook zonder foutmelding', () => {
        const [t] = notitiesNaarTaken([rij({ id: 'a', herinner_at: '2026-12-02T10:40:00Z' })], NU);
        expect(t.detail).toBe('Telegram-bel heeft niet gebeld');
        const [binnen] = notitiesNaarTaken([rij({ id: 'b', herinner_at: '2026-12-02T10:50:00Z' })], NU);
        expect(binnen.detail).toBe('');
        const [gebeld] = notitiesNaarTaken([rij({ id: 'c', herinner_at: '2026-12-02T08:00:00Z', herinnerd_at: '2026-12-02T08:01:00Z' })], NU);
        expect(gebeld.detail).toBe('');
    });

    it('de knop vinkt af met de id van de notitie', () => {
        const afvinken = vi.fn();
        const [t] = notitiesNaarTaken([rij({ id: 'a' })], NU, afvinken);
        t.opKlik?.();
        expect(afvinken).toHaveBeenCalledWith('a');
    });

    it('twee notities met dezelfde woorden blijven twee regels na samenvoegen', () => {
        const taken = notitiesNaarTaken([rij({ id: 'a', tekst: '3 facturen nalopen' }), rij({ id: 'b', tekst: '3 facturen nalopen' })], NU);
        const factuur = { id: 'f', urgentie: 'vandaag' as const, tijd: '', titel: '3 facturen vervallen', detail: '', actie: 'Bekijk', href: '/facturen', bron: 'aandacht' as const };
        const uit = voegTakenSamen({ dagbriefing: [], aandacht: [factuur], shift: [], winkel: [], notitie: taken });
        expect(uit.map((t) => t.id).sort()).toEqual(['f', 'notitie-a', 'notitie-b']);
    });

    it('heeft een eigen label', () => {
        expect(BRON_LABEL.notitie).toBe('Notitie');
    });
});
