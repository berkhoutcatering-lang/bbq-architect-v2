/**
 * Proef 1 (H7), onderdeel 1, van begin tot eind op F-TEST-001, in schaduw.
 */
import { describe, expect, it } from 'vitest';
import { Proef1 } from './proef1';

describe('Proef 1: van factuur tot telling (schaduw)', () => {
    it('één dossier, gelezen regels, som klopt, telscherm, voorstel "boek 46, claim 2", tik van Mathijs', () => {
        const p = new Proef1();
        const { dossier, nieuweTaken } = p.biedAan();
        expect(p.post.dossiers).toHaveLength(1);
        expect(dossier.bronIds).toHaveLength(2);
        expect(dossier.status).toBe('open');
        expect(nieuweTaken).toBeGreaterThan(0);
        expect(p.lezing!.regels).toHaveLength(1);
        expect(p.verwacht()).toBe(48);
        expect(p.kist.bonnen.every((b) => b.plek === 'archief')).toBe(true);

        // Telscherm: 1 doos + 22 los = 46 → hertelling → weer 46 → voorstel.
        expect(p.telIn({ dozen: 1, los: 22, inhoud: 24, door: 'Jan' })).toEqual({ totaal: 46, hertellen: true, weetIkNiet: false });
        expect(p.besluiten).toHaveLength(0);
        expect(p.telIn({ dozen: 1, los: 22, inhoud: 24, door: 'Jan' })).toMatchObject({ totaal: 46, hertellen: false });
        expect(p.besluiten.map((b) => b.voorstel)).toEqual(['boek 46', 'claim 2']);
        expect(p.regel()).toMatchObject({ titel: 'Levering Schoonoorder Blond', besluiten: 2, open: 2 });

        // Barcode uit de scan: eerste koppeling = één tik.
        p.scan('8719999990001');
        expect(p.besluiten.map((b) => b.actie)).toEqual(['boek', 'claim', 'barcode']);

        // De tik van Mathijs: alles zoals voorgesteld.
        expect(p.allesZoalsVoorgesteld()).toEqual({ akkoord: 3, tegengehouden: 0 });
        expect(p.besluiten.every((b) => b.status === 'uitgevoerd')).toBe(true);
        expect(p.schaduwvoorraad.get('blond')).toBe(46);
        expect(p.barcode).toBe('8719999990001');

        // Schaduw: geen enkele actie buiten het kantoor.
        expect(p.log.buitenKantoor).toBe(0);
        expect(p.route().find((r) => r.kamer === 'Ontvangst')!.stand).toBe('klaar');
    });

    it('dezelfde factuur twee keer aanbieden = één dossier en één set taken', () => {
        const p = new Proef1();
        const eerste = p.biedAan('mail-1');
        const taken = p.reg.taken.size;
        const tweede = p.biedAan('mail-1');
        const derde = p.biedAan('mail-2-zelfde-factuur-opnieuw');
        expect(p.post.dossiers).toHaveLength(1);
        expect(tweede.dossier.id).toBe(eerste.dossier.id);
        expect(tweede.nieuweTaken + derde.nieuweTaken).toBe(0);
        expect(p.reg.taken.size).toBe(taken);
    });

    it('Weet ik niet: er verandert niets en Mathijs krijgt één melding', () => {
        const p = new Proef1();
        p.biedAan();
        expect(p.telIn({ weetIkNiet: true, door: 'Jan' })).toMatchObject({ weetIkNiet: true });
        expect(p.besluiten).toHaveLength(0);
        expect(p.meldingen).toHaveLength(1);
        expect(p.schaduwvoorraad.size).toBe(0);
    });

    it('een tik op een oude versie telt niet (hertelling maakt een nieuwe versie)', () => {
        const p = new Proef1();
        p.biedAan();
        p.telIn({ dozen: 1, los: 22, inhoud: 24, door: 'Jan' });
        p.telIn({ dozen: 1, los: 22, inhoud: 24, door: 'Jan' });
        const boek = p.besluiten[0];
        expect(p.tik(boek.id, boek.versie - 1)).toBe(false);
        expect(p.schaduwvoorraad.size).toBe(0);
        expect(p.tik(boek.id, boek.versie)).toBe(true);
        expect(p.schaduwvoorraad.get('blond')).toBe(46);
    });
});

describe('Proef 1: besliskaart na de uitvoering', () => {
    it('het gevolg blijft 0 → 46 nadat het besluit is uitgevoerd', () => {
        const p = new Proef1();
        p.biedAan();
        p.telIn({ dozen: 1, los: 22, inhoud: 24, door: 'Jan' });
        p.telIn({ dozen: 1, los: 22, inhoud: 24, door: 'Jan' });
        p.allesZoalsVoorgesteld();
        expect(p.kaarten()[0].gevolg[0]).toMatchObject({ voor: '0', na: '46' });
    });
});
