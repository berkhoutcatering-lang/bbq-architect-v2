/**
 * BESLUIT-01 t/m 08, BESLUIT-51 en toetsgeval N22, plus POST-06 los.
 * Per kaart: de test die moet slagen en de test die moet falen. Alles verzonnen.
 */
import { describe, expect, it } from 'vitest';
import {
    allesZoalsVoorgesteld, bewaak, briefing, bundel, dagstart, gevolgen, registreer, sorteer, stelLijstSamen,
    terugsturen, voerBesluitUit, wijzigVoorstel, type Besluit, type Uitvoerder,
} from './besluit';
import { Register, uitvoerbaar } from './register';
import { Postkamer, verdeel } from './post';

let n = 0;
function besluit(p: Partial<Besluit> = {}): Besluit {
    n += 1;
    return {
        id: `B${n}`, dossierId: 'D-0001', actie: 'boek', bestemming: 'voorraad:Schoonoorder Blond', versie: 1,
        gemaaktDoor: { team: 'T04', taakId: 'ONTV-06' }, voorstel: 'boek 46', waarschuwing: null, status: 'open',
        soort: 'vandaag', akkoordVersie: null, reden: null, bewijs: null, uiterlijk: null, ...p,
    };
}

describe('BESLUIT-01 Dossierbundelaar', () => {
    it('BESLUIT-01 slaagt: 6 keuzes bij één levering = 1 regel met 6 besluiten', () => {
        const r = bundel(Array.from({ length: 6 }, () => besluit()));
        expect(r).toHaveLength(1);
        expect(r[0].besluiten).toHaveLength(6);
    });
    it('BESLUIT-01 faalt: keuzes van 2 leveringen = 2 regels', () => {
        expect(bundel([besluit(), besluit({ dossierId: 'D-0002' })])).toHaveLength(2);
    });
});

describe('BESLUIT-02 Prioriteitenbeheerder', () => {
    it('BESLUIT-02 slaagt: een blokkade van de kassa staat bovenaan', () => {
        const { volgorde } = sorteer([besluit({ soort: 'later' }), besluit({ soort: 'vandaag' }), besluit({ soort: 'kassa_plat' })], false);
        expect(volgorde[0].soort).toBe('kassa_plat');
    });
    it('BESLUIT-02 faalt: een prijsvoorstel tijdens winkeluren geeft geen melding', () => {
        expect(sorteer([besluit({ actie: 'prijs', soort: 'vandaag' })], true).melden).toHaveLength(0);
    });
});

describe('BESLUIT-03 Briefingschrijver', () => {
    it('BESLUIT-03 slaagt: een verschil van 2 noemt 48, 46 en 2', () => {
        const t = briefing({ bron: 'telling T-1 en factuur F-TEST-001', verwacht: 48, geteld: 46 })!;
        expect(t).toContain('48');
        expect(t).toContain('46');
        expect(t).toMatch(/\b2 te weinig/);
        expect(t.split('. ').length).toBeLessThanOrEqual(3);
    });
    it('BESLUIT-03 faalt: een uitkomst zonder bron geeft geen voorstel', () => {
        expect(briefing({ bron: null, verwacht: 48, geteld: 46 })).toBeNull();
    });
});

describe('BESLUIT-04 Gevolgencontroleur', () => {
    it('BESLUIT-04 slaagt: een boeking van 46 toont 0 en 46', () => {
        expect(gevolgen({ gegeven: 'voorraad Schoonoorder Blond', voor: 0, na: 46 })[0]).toEqual({ gegeven: 'voorraad Schoonoorder Blond', voor: '0', na: '46' });
    });
    it('BESLUIT-04 faalt: een wijziging die een open order raakt, staat erbij', () => {
        const g = gevolgen({ gegeven: 'voorraad', voor: 0, na: 46, openOrders: [{ id: 'W-TEST-9', aantal: 4 }] });
        expect(g).toHaveLength(2);
        expect(g[1].gegeven).toContain('W-TEST-9');
    });
});

describe('BESLUIT-05 Besluitregistrator', () => {
    it('BESLUIT-05 slaagt: één tik op de juiste versie legt het besluit vast', () => {
        const b = besluit();
        const r = registreer(b, { besluitId: b.id, versie: 1, keuze: 'goedkeuren', door: 'mathijs' });
        expect(r.telt && r.besluit.status).toBe('akkoord');
    });
    it('BESLUIT-05 faalt: een tik op een verouderde versie telt niet', () => {
        const b = wijzigVoorstel(besluit(), 'boek 47');
        const r = registreer(b, { besluitId: b.id, versie: 1, keuze: 'goedkeuren', door: 'mathijs' });
        expect(r.telt).toBe(false);
    });
    it('BESLUIT-05: afwijzen zonder reden telt niet', () => {
        const b = besluit();
        expect(registreer(b, { besluitId: b.id, versie: 1, keuze: 'afwijzen', door: 'mathijs' }).telt).toBe(false);
    });
});

describe('BESLUIT-06 Terugstuurder', () => {
    it('BESLUIT-06 slaagt: een afgewezen prijs geeft één hersteltaak bij Prijs', () => {
        const b = besluit({ actie: 'prijs', gemaaktDoor: { team: 'T03', taakId: 'PRIJS-06' }, status: 'afgewezen', reden: 'te duur' });
        expect(terugsturen(b)).toEqual({ taak: { team: 'T03', taakId: 'PRIJS-06', dossierId: 'D-0001', reden: 'te duur' } });
    });
    it('BESLUIT-06 faalt: een afwijzing zonder reden vraagt om de reden', () => {
        expect(terugsturen(besluit({ status: 'afgewezen', reden: null }))).toEqual({ vraag: 'geef een reden' });
    });
});

describe('BESLUIT-07 Resultaatbewaker', () => {
    it('BESLUIT-07 slaagt: met bewijs is het besluit afgesloten', () => {
        expect(bewaak(besluit({ status: 'uitgevoerd', bewijs: { mutatie: 46 } }), new Date()).besluit.status).toBe('dicht');
    });
    it('BESLUIT-07 faalt: zonder bewijs blijft het open en komt er een melding', () => {
        const r = bewaak(besluit({ status: 'akkoord', akkoordVersie: 1, uiterlijk: '2026-12-21T10:00:00Z' }), new Date('2026-12-21T12:00:00Z'));
        expect(r.besluit.status).toBe('akkoord');
        expect(r.melding).toContain('geen bewijs');
    });
});

describe('BESLUIT-08 Dagrapporteur', () => {
    it('BESLUIT-08 slaagt: 2 open keuzes staan bovenaan', () => {
        const d = dagstart(bundel([besluit(), besluit({ dossierId: 'D-0002' })]), []);
        expect(d.bovenaan).toHaveLength(2);
        expect(d.rest).toBe(0);
    });
    it('BESLUIT-08 faalt: niets open zegt dat en somt op wat geregeld is', () => {
        const d = dagstart([], ['F-TEST-001 geboekt']);
        expect(d.bovenaan).toHaveLength(0);
        expect(d.tekst).toContain('Niets wacht');
        expect(d.tekst).toContain('F-TEST-001 geboekt');
    });
    it('BESLUIT-08: hooguit 3 bovenaan', () => {
        const d = dagstart(bundel(['D1', 'D2', 'D3', 'D4'].map((dossierId) => besluit({ dossierId }))), []);
        expect(d.bovenaan).toHaveLength(3);
        expect(d.rest).toBe(1);
    });
});

const nepUitvoerder = (o: { antwoord?: Record<string, 'gelukt' | 'geen_antwoord'>; terug?: Record<string, 'gebeurd' | 'niet_gebeurd'> } = {}) => {
    const uitgevoerd: string[] = [];
    const teruggelezen: string[] = [];
    const u: Uitvoerder = {
        voerUit: (b) => { uitgevoerd.push(b.id); return o.antwoord?.[b.id] ?? 'gelukt'; },
        leesTerug: (b) => { teruggelezen.push(b.id); return o.terug?.[b.id] ?? 'gebeurd'; },
    };
    return { u, uitgevoerd, teruggelezen };
};

describe('BESLUIT-51 Alles zoals voorgesteld', () => {
    it('BESLUIT-51 slaagt: vier voorstellen, één prijs wijzigt vlak voor de tik = 3 akkoorden, oude prijs tegengehouden', () => {
        const bs = [besluit(), besluit({ actie: 'claim' }), besluit({ actie: 'barcode' }), besluit({ actie: 'prijs' })];
        const getoond = stelLijstSamen({ dossierId: 'D-0001', besluiten: bs });
        const actueel = bs.map((b) => (b.actie === 'prijs' ? wijzigVoorstel(b, 'prijs 5,25') : b));
        const r = allesZoalsVoorgesteld(getoond, actueel);
        expect(r.akkoord).toHaveLength(3);
        expect(r.tegengehouden.map((t) => t.besluit.actie)).toEqual(['prijs']);
    });
    it('BESLUIT-51 faalt: een uitvoering zonder bevestiging wordt eerst teruggelezen; bevestigde acties worden niet herhaald', () => {
        const a = { ...besluit(), status: 'akkoord' as const, akkoordVersie: 1 };
        const { u, uitgevoerd, teruggelezen } = nepUitvoerder({ antwoord: { [a.id]: 'geen_antwoord' } });
        const na1 = voerBesluitUit(a, u);
        expect(na1.status).toBe('onzeker');
        const na2 = voerBesluitUit(na1, u);
        expect(teruggelezen).toEqual([a.id]);
        expect(na2.status).toBe('uitgevoerd');
        expect(uitgevoerd).toEqual([a.id]);
        voerBesluitUit(na2, u);
        expect(uitgevoerd).toEqual([a.id]);
    });
    it('BESLUIT-51: een besluit met een waarschuwing komt niet op de lijst', () => {
        expect(stelLijstSamen({ dossierId: 'D-0001', besluiten: [besluit(), besluit({ waarschuwing: 'boven € 5' })] })).toHaveLength(1);
    });
});

describe('N22 Goedkeuren', () => {
    it('N22: vier voorstellen, één prijs wijzigt vlak voor de tik, één uitvoering geeft geen bevestiging', () => {
        const bs = [besluit(), besluit({ actie: 'claim' }), besluit({ actie: 'barcode' }), besluit({ actie: 'prijs' })];
        const getoond = stelLijstSamen({ dossierId: 'D-0001', besluiten: bs });
        const actueel = bs.map((b) => (b.actie === 'prijs' ? wijzigVoorstel(b, 'nieuwe prijs') : b));
        const { akkoord, tegengehouden } = allesZoalsVoorgesteld(getoond, actueel);
        // De oude prijs wordt tegengehouden.
        expect(tegengehouden.map((t) => t.besluit.actie)).toEqual(['prijs']);
        // De claim geeft geen antwoord.
        const claim = akkoord.find((b) => b.actie === 'claim')!;
        const { u, uitgevoerd, teruggelezen } = nepUitvoerder({ antwoord: { [claim.id]: 'geen_antwoord' } });
        let ronde1 = akkoord.map((b) => voerBesluitUit(b, u));
        expect(ronde1.find((b) => b.id === claim.id)!.status).toBe('onzeker');
        // Tweede ronde: de onzekere actie wordt eerst teruggelezen; bevestigde acties worden niet herhaald.
        ronde1 = ronde1.map((b) => voerBesluitUit(b, u));
        expect(teruggelezen).toEqual([claim.id]);
        expect(uitgevoerd.filter((id) => id === claim.id)).toHaveLength(1);
        expect(uitgevoerd).toHaveLength(3);
        expect(ronde1.every((b) => b.status === 'uitgevoerd')).toBe(true);
    });
});

describe('POST-06 Postverdeler', () => {
    it('POST-06 slaagt: een nieuw dossier van de soort inkoopfactuur zet de eerste taken in de rij van T03', () => {
        const pk = new Postkamer('org-test');
        const reg = new Register();
        const [b] = pk.ontvang({ berichtId: 'm1', kanaal: 'mail', afzender: 'f@brouwerij-test.nl', onderwerp: 'Factuur', aankomst: '2026-12-21T08:12:00Z', bijlagen: [{ naam: 'f.pdf', mime: 'application/pdf', grootte: 80_000, hash: 'h1' }] });
        const p = pk.plaats(b, { leverancierId: 'lev-901', factuurnummer: 'F-TEST-001' }, 'inkoopfactuur');
        expect(verdeel(reg, p.dossier, p.nieuw)).toBeGreaterThan(0);
        const status = (id: string) => [...reg.taken.values()].find((t) => t.taakId === id)?.status;
        const eerste = [...reg.taken.values()].filter((t) => uitvoerbaar(t, status));
        expect(eerste.length).toBeGreaterThan(0);
        expect(eerste.every((t) => t.team === 'T03')).toBe(true);
        expect(eerste.map((t) => t.taakId).sort()).toEqual(['BON-01', 'LEES-02']);
    });
    it('POST-06 faalt: een bron die bij een bestaand dossier hoort, maakt geen nieuwe taken', () => {
        const pk = new Postkamer('org-test');
        const reg = new Register();
        const [a, b] = pk.ontvang({ berichtId: 'm1', kanaal: 'mail', afzender: 'f@brouwerij-test.nl', onderwerp: 'Factuur', aankomst: '2026-12-21T08:12:00Z', bijlagen: [
            { naam: 'f.pdf', mime: 'application/pdf', grootte: 80_000, hash: 'h1' }, { naam: 'f.xml', mime: 'application/xml', grootte: 9_000, hash: 'h2' }] });
        const p1 = pk.plaats(a, { leverancierId: 'lev-901', factuurnummer: 'F-TEST-001' }, 'inkoopfactuur');
        verdeel(reg, p1.dossier, p1.nieuw);
        const voor = reg.taken.size;
        const p2 = pk.plaats(b, { leverancierId: 'lev-901', factuurnummer: 'F-TEST-001' }, 'inkoopfactuur');
        expect(verdeel(reg, p2.dossier, p2.nieuw)).toBe(0);
        expect(reg.taken.size).toBe(voor);
    });
});
