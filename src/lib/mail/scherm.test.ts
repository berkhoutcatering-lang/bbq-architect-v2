import { describe, expect, it } from 'vitest';
import { haalAllesOp, beginVanDag, begroeting, lijstVoor, voortgang, type LijstMail, wanneerKort, laatsteGesprekken, factuurBlok } from './scherm';

describe('voortgang', () => {
    it('rekent afgehandeld vandaag tegen wat nog open staat', () => {
        expect(voortgang(3, 1)).toEqual({ procent: 75, tekst: '3 van 4 afgehandeld', leeg: false });
    });
    it('niets open: inbox leeg', () => {
        expect(voortgang(5, 0)).toEqual({ procent: 100, tekst: 'Inbox leeg. Tijd voor de smoker.', leeg: true });
        expect(voortgang(0, 0)).toEqual({ procent: 100, tekst: 'Inbox leeg. Tijd voor de smoker.', leeg: true });
    });
    it('nog niets gedaan', () => {
        expect(voortgang(0, 4)).toEqual({ procent: 0, tekst: '0 van 4 afgehandeld', leeg: false });
    });
    it('nog nooit mail opgehaald: geen "inbox leeg", want dat weten we niet', () => {
        expect(voortgang(0, 0, true)).toEqual({ procent: 0, tekst: 'Nog geen mail opgehaald', leeg: false });
    });
});

describe('begroeting', () => {
    const open = { aanvragen: 2, offertes: 0, facturen: 1, vragen: 3, overig: 9, verstuurd: 0 };
    const om = (uur: number) => new Date(Date.UTC(2026, 11, 8, uur - 1)); // Amsterdam = UTC+1 in december
    it('past bij het moment van de dag (Amsterdamse tijd)', () => {
        expect(begroeting(om(8), 'Mathijs', open).kop).toBe('Goedemorgen, Mathijs');
        expect(begroeting(om(14), 'Mathijs', open).kop).toBe('Goedemiddag, Mathijs');
        expect(begroeting(om(20), 'Mathijs', open).kop).toBe('Goedenavond, Mathijs');
        expect(begroeting(om(8), null, open).kop).toBe('Goedemorgen');
    });
    it('noemt alleen mapjes waar iets wacht, zonder Overig', () => {
        expect(begroeting(om(8), 'Mathijs', open).zin).toBe('Er wachten 2 aanvragen, 1 factuur en 3 vragen.');
        expect(begroeting(om(8), 'Mathijs', { ...open, aanvragen: 1, facturen: 0, vragen: 0 }).zin).toBe('Er wacht 1 aanvraag.');
    });
    it('niets te doen', () => {
        expect(begroeting(om(8), 'Mathijs', { aanvragen: 0, offertes: 0, facturen: 0, vragen: 0, overig: 4, verstuurd: 0 }).zin).toBe('Er wacht niets op je.');
    });
});

describe('lijstVoor', () => {
    const m = (id: string, map: LijstMail['map'], dag: number, status: LijstMail['status'] = 'open'): LijstMail =>
        ({ id, map, status, ontvangen_at: `2026-12-0${dag}T09:00:00Z`, prio: ({ aanvragen: 1, facturen: 2, vragen: 3, offertes: 4 } as Record<string, number>)[map] ?? 9 });
    const alle = [m('v1', 'vragen', 5), m('a1', 'aanvragen', 3), m('o1', 'overig', 6), m('f1', 'facturen', 4), m('a2', 'aanvragen', 6), m('x', 'vragen', 6, 'afgehandeld'), m('s', 'verstuurd', 6, 'afgehandeld')];
    it('Belangrijk vandaag: aanvragen → facturen → vragen → offertes, nieuwste eerst, zonder Overig', () => {
        expect(lijstVoor(alle, 'belangrijk').map((x) => x.id)).toEqual(['a2', 'a1', 'f1', 'v1']);
    });
    it('een mapje: alleen open, nieuwste eerst', () => {
        expect(lijstVoor(alle, 'vragen').map((x) => x.id)).toEqual(['v1']);
        expect(lijstVoor(alle, 'overig').map((x) => x.id)).toEqual(['o1']);
    });
    it('Verstuurd toont wat verstuurd is', () => {
        expect(lijstVoor(alle, 'verstuurd').map((x) => x.id)).toEqual(['s']);
    });
});

describe('beginVanDag', () => {
    it('middernacht in Amsterdam, winter en zomer', () => {
        expect(beginVanDag(new Date('2026-12-08T08:00:00Z')).toISOString()).toBe('2026-12-07T23:00:00.000Z');
        expect(beginVanDag(new Date('2026-07-08T08:00:00Z')).toISOString()).toBe('2026-07-07T22:00:00.000Z');
    });
    it('net na middernacht hoort bij de nieuwe dag', () => {
        expect(beginVanDag(new Date('2026-12-07T23:30:00Z')).toISOString()).toBe('2026-12-07T23:00:00.000Z');
    });
});

describe('wanneerKort', () => {
    const nu = new Date('2026-12-08T09:00:00+01:00');
    it('toont van vandaag alleen de tijd, in Amsterdamse tijd', () => {
        expect(wanneerKort('2026-12-08T06:05:00Z', nu)).toBe('07:05');
    });
    it('toont van een andere dag de datum', () => {
        expect(wanneerKort('2026-12-07T22:30:00Z', nu)).toBe('7 dec');
    });
    it('rekent de dag in Amsterdam, niet in UTC', () => {
        // 23:30 UTC op 7 dec is in Amsterdam al 8 dec 00:30: vandaag.
        expect(wanneerKort('2026-12-07T23:30:00Z', nu)).toBe('00:30');
    });
});

describe('laatsteGesprekken', () => {
    const rij = (id: string, thread_id: string, ontvangen_at: string) => ({ id, thread_id, ontvangen_at });
    it('toont per gesprek alleen het nieuwste bericht, nieuwste gesprek eerst', () => {
        const uit = laatsteGesprekken([
            rij('a', 't1', '2026-12-01T10:00:00Z'),
            rij('b', 't2', '2026-12-05T10:00:00Z'),
            rij('c', 't1', '2026-12-07T10:00:00Z'),
        ], 5);
        expect(uit.map((r) => r.id)).toEqual(['c', 'b']);
    });
    it('houdt het bij het gevraagde aantal', () => {
        const veel = Array.from({ length: 8 }, (_, i) => rij(`m${i}`, `t${i}`, `2026-12-0${i + 1}T10:00:00Z`));
        expect(laatsteGesprekken(veel, 5)).toHaveLength(5);
    });
});

describe('haalAllesOp: een grote achterstand komt in porties binnen', () => {
    const porties = (...uitslagen: ({ ok: true; nieuw: number; nogTeDoen: number; bezig?: boolean } | { ok: false; fout: string })[]) => {
        let keer = 0;
        return { vernieuw: async () => uitslagen[Math.min(keer++, uitslagen.length - 1)], keren: () => keer };
    };

    it('blijft ophalen tot er niets meer te doen is, en meldt na elke portie de tussenstand', async () => {
        const p = porties({ ok: true, nieuw: 20, nogTeDoen: 40 }, { ok: true, nieuw: 20, nogTeDoen: 20 }, { ok: true, nieuw: 20, nogTeDoen: 0 });
        const tussen: { nieuw: number; nogTeDoen: number }[] = [];
        const r = await haalAllesOp(p.vernieuw, async (t) => { tussen.push(t); });
        expect(r).toEqual({ ok: true, nieuw: 60, nogTeDoen: 0 });
        expect(p.keren()).toBe(3);
        expect(tussen).toEqual([{ nieuw: 20, nogTeDoen: 40 }, { nieuw: 40, nogTeDoen: 20 }, { nieuw: 60, nogTeDoen: 0 }]);
    });
    it('een gewone ronde is één keer vragen', async () => {
        const p = porties({ ok: true, nieuw: 2, nogTeDoen: 0 });
        expect(await haalAllesOp(p.vernieuw, async () => {})).toEqual({ ok: true, nieuw: 2, nogTeDoen: 0 });
        expect(p.keren()).toBe(1);
    });
    it('mislukt het halverwege, dan stopt het en weet het scherm wat er al binnen is', async () => {
        const p = porties({ ok: true, nieuw: 20, nogTeDoen: 40 }, { ok: false, fout: 'Mail ophalen is niet gelukt.' });
        const r = await haalAllesOp(p.vernieuw, async () => {});
        expect(r).toEqual({ ok: false, fout: 'Mail ophalen is niet gelukt.', nieuw: 20, nogTeDoen: 40 });
        expect(p.keren()).toBe(2);
    });
    it('komt er niets meer bij terwijl er nog wel werk ligt, dan stopt het in plaats van eindeloos door te vragen', async () => {
        const p = porties({ ok: true, nieuw: 20, nogTeDoen: 40 }, { ok: true, nieuw: 0, nogTeDoen: 40 });
        const r = await haalAllesOp(p.vernieuw, async () => {});
        expect(r).toEqual({ ok: true, nieuw: 20, nogTeDoen: 40 });
        expect(p.keren()).toBe(2);
    });
    it('houdt op na het afgesproken aantal rondes', async () => {
        let nog = 1000;
        const r = await haalAllesOp(async () => { nog -= 10; return { ok: true as const, nieuw: 10, nogTeDoen: nog }; }, async () => {}, { maxRondes: 5 });
        expect(r).toEqual({ ok: true, nieuw: 50, nogTeDoen: 950 });
    });
    it('loopt er al een ronde (ander tabblad, of de ochtendronde), dan wacht het even en probeert het opnieuw', async () => {
        const bezig = { ok: true as const, nieuw: 0, nogTeDoen: 0, bezig: true };
        const p = porties(bezig, bezig, { ok: true, nieuw: 3, nogTeDoen: 0 });
        let pauzes = 0;
        let ververst = 0;
        const r = await haalAllesOp(p.vernieuw, async () => { ververst++; }, { pauze: async () => { pauzes++; } });
        expect(r).toEqual({ ok: true, nieuw: 3, nogTeDoen: 0 });
        expect(pauzes).toBe(2);
        expect(ververst).toBe(3); // ook tijdens het wachten: wat de andere ronde binnenhaalt, komt in de lijst
    });
    it('blijft de andere ronde bezig, dan houdt het wachten een keer op', async () => {
        const p = porties({ ok: true, nieuw: 0, nogTeDoen: 0, bezig: true });
        const r = await haalAllesOp(p.vernieuw, async () => {}, { pauze: async () => {}, maxWachten: 3 });
        expect(r).toEqual({ ok: true, nieuw: 0, nogTeDoen: 0, bezig: true });
        expect(p.keren()).toBe(4);
    });
    it('is het scherm weg, dan vraagt het niet verder: het nieuwe scherm neemt het over', async () => {
        const p = porties({ ok: true, nieuw: 20, nogTeDoen: 40 });
        let weg = false;
        const r = await haalAllesOp(p.vernieuw, async () => { weg = true; }, { gestopt: () => weg });
        expect(p.keren()).toBe(1);
        expect(r).toEqual({ ok: true, nieuw: 20, nogTeDoen: 40 });
    });
});

describe('factuurBlok', () => {
    it('zonder bijlage valt er niets uit te lezen en niets naar het bonnenkistje te sturen: dat zeggen we eerlijk', () => {
        expect(factuurBlok({ factuur_bedrag_cents: null, factuur_gelezen_at: null }, 0)).toEqual({
            kop: 'Factuur zonder bijlage', melding: 'Geen pdf bij deze mail',
            uitleg: 'De factuur staat bij de afzender zelf. Haal hem daar op en zet hem in het bonnenkistje.', naarKistje: false,
        });
    });
    it('met een pdf: het bedrag, of eerlijk waarom het er niet staat', () => {
        expect(factuurBlok({ factuur_bedrag_cents: 12491, factuur_gelezen_at: '2026-12-08T10:00:00Z' }, 1)).toEqual({ kop: 'Uit de pdf gelezen', melding: null, uitleg: null, naarKistje: true });
        expect(factuurBlok({ factuur_bedrag_cents: null, factuur_gelezen_at: '2026-12-08T10:00:00Z' }, 1).melding).toBe('Bedrag niet gevonden in de pdf');
        expect(factuurBlok({ factuur_bedrag_cents: null, factuur_gelezen_at: null }, 2)).toMatchObject({ melding: 'Bedrag nog niet gelezen', naarKistje: true });
    });
    it('zegt of de ochtendronde hem in het bonnenkistje zette, of waarom niet', () => {
        const m = { factuur_bedrag_cents: 100, factuur_gelezen_at: '2026-12-08T10:00:00Z' };
        const k = { op: '', pogingen: 1, bonIds: [1], reden: null };
        expect(factuurBlok({ ...m, kistje: { ...k, uitslag: 'in_kistje' } }, 1)).toMatchObject({ naarKistje: false, uitleg: expect.stringContaining('Staat in het bonnenkistje') });
        expect(factuurBlok({ ...m, kistje: { ...k, uitslag: 'niet', reden: 'Dit is een herinnering.' } }, 1)).toMatchObject({ naarKistje: true, uitleg: 'Niet vanzelf in het bonnenkistje gezet. Dit is een herinnering.' });
    });
    it('staat de ene factuur erin en wacht de andere op zijn keuze, dan is de knop er nog', () => {
        const k = { op: '', pogingen: 1, bonIds: [1], reden: 'Is dit een andere aankoop?', uitslag: 'in_kistje' as const, keuze: true };
        expect(factuurBlok({ factuur_bedrag_cents: 100, factuur_gelezen_at: '2026-12-08T10:00:00Z', kistje: k }, 2)).toMatchObject({ naarKistje: true });
    });
    it('bij een creditfactuur geen knop: het bonnenkistje zou er een gewone uitgave van maken', () => {
        const k = { op: '', pogingen: 1, bonIds: [], reden: 'Hier staat creditfactuur op.', uitslag: 'niet' as const, credit: true };
        expect(factuurBlok({ factuur_bedrag_cents: null, factuur_gelezen_at: '2026-12-08T10:00:00Z', kistje: k }, 1)).toEqual({
            kop: 'Uit de pdf gelezen', melding: 'Creditfactuur', uitleg: 'Niet vanzelf in het bonnenkistje gezet. Hier staat creditfactuur op.', naarKistje: false,
        });
        /* Wacht er in dezelfde mail ook een gewone factuur op zijn keuze, dan wel: de creditfactuur blijft er bij het bewaren vanzelf uit. */
        expect(factuurBlok({ factuur_bedrag_cents: 100, factuur_gelezen_at: '2026-12-08T10:00:00Z', kistje: { ...k, keuze: true } }, 2)).toMatchObject({ melding: null, naarKistje: true });
    });
});
