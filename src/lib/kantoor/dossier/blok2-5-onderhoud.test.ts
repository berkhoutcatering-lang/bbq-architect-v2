/** Onderdeel 2, blok 5: KENNIS-51 t/m 53, SYNC-51 t/m 54 en VERSCHIL-03 t/m 05. */
import { describe, expect, it } from 'vitest';
import { bewaakKoppelingen, keurReparatie, keurUitleg, legUitMetRegel, opdrachtUitleg, Rechtenboek, zonderGeheimen, type Reparatie } from './beheer';
import { claimstand, kiesAfhandeling, schrijfClaim, verwerkBewijs, type Claim } from './claim';
import { Handboek, type Correctie } from './kennis';
import { hertelling } from './ontvangst';

const c = (id: string, patroon = 'eindigt op ,99'): Correctie => ({ id, onderwerp: 'Winkelprijs', patroon, van: '€ 4,99', naar: '€ 4,95', reden: null, op: '2026-12-21' });
const drie = [c('1'), c('2'), c('3')];
const S = 'winkelprijs|eindigt op ,99';

describe('KENNIS-51 Voorstel voor een regel', () => {
    it('slaagt: 3 gelijke correcties = één voorstel met die 3 als aanleiding, ook bij herhalen', () => {
        const h = new Handboek();
        expect(h.verwerk(drie)[0]).toMatchObject({ status: 'open', aanleiding: { length: 3 } });
        expect(h.verwerk(drie)).toEqual([]);
        expect(h.voorstellen.size).toBe(1);
        expect(h.geldig('Winkelprijs', '2026-12-21')).toBeNull();
    });
    it('faalt: één losse correctie, of drie keer dezelfde, geeft geen voorstel', () => {
        const h = new Handboek();
        expect(h.verwerk([c('1')])).toEqual([]);
        expect(h.verwerk([c('1'), c('1'), c('1')])).toEqual([]);
        expect(h.verwerk([c('1'), c('2'), c('3', 'eindigt op ,49')])).toEqual([]);
    });
});

describe('KENNIS-52 Regel goedkeuren', () => {
    it('slaagt: akkoord = versie 1 vanaf de ingangsdatum', () => {
        const h = new Handboek(); h.verwerk(drie);
        expect(h.besluit(S, { door: 'mathijs', keuze: 'goedkeuren', vanaf: '2026-12-22', tot: '2027-06-30' })).toMatchObject({ versie: 1, actief: true, aanleiding: ['1', '2', '3'] });
        expect([h.geldig('winkelprijs', '2026-12-21'), h.geldig('winkelprijs', '2027-07-01')]).toEqual([null, null]);
        expect(h.geldig('winkelprijs', '2026-12-22')).toMatchObject({ versie: 1 });
    });
    it('faalt: afgewezen = geen regel en niet opnieuw voorgesteld; een ander mag niet', () => {
        const h = new Handboek(); h.verwerk(drie);
        expect(() => h.besluit(S, { door: 'jan', keuze: 'goedkeuren', vanaf: '2026-12-22' })).toThrow();
        expect(h.besluit(S, { door: 'mathijs', keuze: 'afwijzen', vanaf: '2026-12-22' })).toBeNull();
        expect(h.verwerk([...drie, c('4')])).toEqual([]);
        expect(h.versies).toHaveLength(0);
    });
});

describe('KENNIS-53 Regel terugnemen', () => {
    const maak = () => { const h = new Handboek(); h.verwerk(drie); h.besluit(S, { door: 'mathijs', keuze: 'goedkeuren', vanaf: '2026-12-01' }); return h; };
    it('slaagt: versie 1 geldt weer, versie 2 blijft in de historie', () => {
        const h = maak(); h.verwerk([c('5', 'boven € 5'), c('6', 'boven € 5'), c('7', 'boven € 5')]);
        h.besluit('winkelprijs|boven € 5', { door: 'mathijs', keuze: 'aanpassen', tekst: 'Stel € 4,95 voor', vanaf: '2026-12-10' });
        expect(h.geldig('Winkelprijs', '2026-12-21')).toMatchObject({ versie: 2, tekst: 'Stel € 4,95 voor' });
        expect(h.neemTerug('Winkelprijs', { door: 'mathijs', op: '2026-12-21' }).actief).toMatchObject({ versie: 1 });
        expect(h.versies).toHaveLength(2);
        expect(h.versies[1]).toMatchObject({ actief: false, teruggenomenOp: '2026-12-21' });
    });
    it('faalt: maar één versie = de regel gaat uit', () => {
        const h = maak();
        expect(h.neemTerug('Winkelprijs', { door: 'mathijs', op: '2026-12-21' }).actief).toBeNull();
        expect(h.geldig('Winkelprijs', '2026-12-21')).toBeNull();
        expect(h.log.at(-1)).toContain('staat uit');
        expect(() => maak().neemTerug('Winkelprijs', { door: 'jan', op: 'x' })).toThrow();
    });
});

describe('SYNC-51 Koppelingwachter', () => {
    const t = (naam: string, antwoord: 'werkt' | 'geweigerd' | 'geen_antwoord', verlooptOp: string | null) => ({ naam, antwoord, verlooptOp });
    it('slaagt: verloopt over 10 dagen = één melding met de datum', () => {
        const u = bewaakKoppelingen([t('Gmail', 'werkt', '2026-12-31'), t('Elings', 'werkt', '2027-12-31')], '2026-12-21', 14);
        expect(u).toEqual([{ naam: 'Gmail', soort: 'verloopt', datum: '2026-12-31', tekst: 'verloopt over 10 dagen, op 2026-12-31' }, { naam: 'Elings', soort: 'in_orde' }]);
    });
    it('faalt: geen antwoord = storing; geen datum of termijn = niet "in orde"', () => {
        expect(bewaakKoppelingen([t('Gmail', 'geen_antwoord', '2027-12-31')], '2026-12-21', 14)[0].soort).toBe('storing');
        expect(bewaakKoppelingen([t('Gmail', 'werkt', null)], '2026-12-21', 14)[0].soort).toBe('onbekend');
        expect(bewaakKoppelingen([t('Gmail', 'werkt', '2026-12-31')], '2026-12-21', null)[0].soort).toBe('onbekend');
        expect(bewaakKoppelingen([t('Gmail', 'werkt', '2026-12-01')], '2026-12-21', null)[0].soort).toBe('verloopt');
    });
});

describe('SYNC-52 Foutuitlegger', () => {
    const geheim = 'Error 401 token=abc123geheim Bearer eyJhbGciOi.eyJzdWIi.sig postgres://bas:wachtwoord@db.test sk-ant-1234567890';
    it('slaagt: bekende fout = uitleg van hooguit 3 zinnen met één actie, zonder AI', () => {
        expect(legUitMetRegel('invalid_grant: Token has been expired or revoked.')).toMatchObject({ actie: 'Log opnieuw in bij Gmail.', bron: 'regel' });
        expect(keurUitleg(JSON.stringify({ uitleg: 'De prijslijst had een kolom te weinig.', actie: 'Stuur de lijst opnieuw in.', oorzaak_bekend: true }))).toMatchObject({ bron: 'ai', oorzaakBekend: true });
    });
    it('faalt: onbekende oorzaak, te lang of twee acties = eerlijk onbekend', () => {
        expect(legUitMetRegel('iets raars')).toBeNull();
        for (const a of [{ uitleg: 'Misschien het weer.', actie: 'Niets.', oorzaak_bekend: false }, { uitleg: 'A. B. C.', actie: 'Doe iets.', oorzaak_bekend: true }, { uitleg: 'A.', actie: 'Doe dit. Doe dat.', oorzaak_bekend: true }]) expect(keurUitleg(JSON.stringify(a)).tekst).toBe('De oorzaak is onbekend.');
    });
    it('faalt: sleutels en wachtwoorden gaan niet naar AI en niet naar het scherm', () => {
        const uit = opdrachtUitleg(geheim, [geheim]).stukken.join('');
        for (const s of ['abc123geheim', 'eyJzdWIi', 'wachtwoord@', 'sk-ant-1234567890']) expect(uit).not.toContain(s);
        expect(keurUitleg(JSON.stringify({ uitleg: 'De sleutel token=abc123geheim is fout.', actie: 'Vervang hem.', oorzaak_bekend: true })).oorzaakBekend).toBe(false);
        expect(zonderGeheimen('Gewone zin zonder iets.')).toBe('Gewone zin zonder iets.');
    });
});

describe('SYNC-53 Reparatiebouwer', () => {
    const r: Reparatie = { incident: { oorzaak: 'datum in verkeerd formaat' }, tak: 'reparatie/datum', bestanden: [{ pad: 'src/lib/cron/logboek.ts', nieuw: 'const x = 1;' }], tests: { groen: 12, rood: 0 }, link: 'https://test' };
    it('slaagt: duidelijke oorzaak en groene tests = testversie, niets live', () => expect(keurReparatie(r)).toMatchObject({ soort: 'testversie', live: false }));
    it('faalt: databasewijziging stopt en vraagt akkoord, ook als hij in gewone code zit', () => {
        expect(keurReparatie({ ...r, bestanden: [{ pad: 'supabase/migrations/x.sql', nieuw: '' }] })).toMatchObject({ soort: 'stop', vraagAkkoord: true });
        expect(keurReparatie({ ...r, bestanden: [{ pad: 'src/a.ts', nieuw: 'await sql`ALTER TABLE bonnen ADD x int`' }] })).toMatchObject({ soort: 'stop', vraagAkkoord: true });
    });
    it('faalt: bestellingen, main, rode of geen tests en onbekende oorzaak', () => {
        for (const o of [{ bestanden: [{ pad: 'src/lib/winkel/ophalen.ts', nieuw: '' }] }, { bestanden: [{ pad: 'src/app/page.tsx', nieuw: '' }] }, { tak: 'main' }, { tests: { groen: 11, rood: 1 } }, { tests: null }, { incident: { oorzaak: null } }]) expect(keurReparatie({ ...r, ...o }).soort).toBe('stop');
    });
});

describe('SYNC-54 Rechten per medewerker', () => {
    const maak = (rechten: string[]) => { const b = new Rechtenboek(); b.zet('mathijs', 'jan', rechten, '2027-01-01'); return b; };
    it('slaagt: zonder afronden kan hij wel tellen; elke wijziging is een versie', () => {
        const b = maak(['tellen']);
        expect([b.mag('jan', 'tellen'), b.mag('jan', 'afronden'), b.mag('onbekend', 'tellen')]).toEqual([true, false, false]);
        expect(b.zet('mathijs', 'jan', ['tellen', 'afronden'], '2027-02-01').versie).toBe(2);
        expect(b.versies).toHaveLength(2);
    });
    it('faalt: vrijgeven kan alleen Mathijs en is niet uit te delen', () => {
        const b = maak(['tellen', 'afronden', 'blokkeren', 'prijzen_zien']);
        expect([b.mag('jan', 'vrijgeven'), b.mag('mathijs', 'vrijgeven')]).toEqual([false, true]);
        expect(() => b.zet('mathijs', 'jan', ['vrijgeven'], 'x')).toThrow();
        expect(() => b.zet('jan', 'jan', ['tellen'], 'x')).toThrow();
    });
    it('faalt: prijzen zien geeft geen marge, factuur of klant, en niets van een andere organisatie', () => {
        const data = { orgId: 'a', artikel: 'blond', inkoopprijs_cents: 260, marge: 36, klant: 'De Vries' };
        expect(maak(['tellen']).zicht('jan', 'a', data)).toMatchObject({ data: { artikel: 'blond' }, geweigerd: ['inkoopprijs_cents', 'marge', 'klant'] });
        expect(maak(['prijzen_zien']).zicht('jan', 'a', data)).toMatchObject({ data: { inkoopprijs_cents: 260 }, geweigerd: ['marge', 'klant'] });
        expect(maak(['prijzen_zien']).zicht('jan', 'b', data).ok).toBe(false);
    });
});

describe('VERSCHIL-03 Claimschrijver', () => {
    const g = (t: { aantal: number; door: string }[]) => ({ leverancier: 'Brouwerij Test', factuurnummer: 'F-TEST-001', product: 'Schoonoorder Blond', verwacht: 48, hertelling: hertelling(t, 48) });
    it('slaagt: bevestigd verschil van 2 = concept met precies die getallen', () => {
        const u = schrijfClaim(g([{ aantal: 46, door: 'Jan' }, { aantal: 46, door: 'Jan' }]));
        expect(u).toMatchObject({ status: 'concept' });
        expect((u as { tekst: string }).tekst.replace('F-TEST-001', '').match(/\d+/g)).toEqual(['2', '48', '46', '2']);
    });
    it('faalt: niet herteld, of twee verschillende tellingen = geen concept', () => {
        expect(schrijfClaim(g([{ aantal: 46, door: 'Jan' }]))).toHaveProperty('geenConcept');
        expect(schrijfClaim(g([{ aantal: 46, door: 'Jan' }, { aantal: 47, door: 'Jan' }]))).toHaveProperty('geenConcept');
    });
});

const claim: Claim = { id: 'C1', dossierId: 'D-0001', aantal: 2, open: 2, keuze: null, geopendOp: '2026-12-21T10:00:00Z', verwerkt: [] };
describe('VERSCHIL-04 Afhandelaar', () => {
    it('slaagt: nalevering = wacht op een nieuwe ontvangst van 2', () => expect(claimstand(kiesAfhandeling(claim, 'nalevering', 'mathijs'), '2026-12-30T10:00:00Z')).toEqual({ open: true, wachtOp: 'nieuwe ontvangst van 2', bovenaan: false }));
    it('faalt: geen keuze = open, en na een dag bovenaan; een ander kiest niet', () => {
        expect(claimstand(claim, '2026-12-21T20:00:00Z')).toMatchObject({ open: true, bovenaan: false });
        expect(claimstand(claim, '2026-12-22T10:00:00Z')).toMatchObject({ open: true, bovenaan: true });
        expect(() => kiesAfhandeling(claim, 'credit', 'jan')).toThrow();
    });
});
describe('VERSCHIL-05 Restantbewaker', () => {
    it('slaagt: nalevering van 2 = restant 0', () => expect(verwerkBewijs(claim, { id: 'O2', aantal: 2 })).toMatchObject({ claim: { open: 0 }, melding: null }));
    it('faalt: nalevering van 1 = 1 open; hetzelfde bewijs telt één keer; te veel wordt gemeld', () => {
        const een = verwerkBewijs(claim, { id: 'O2', aantal: 1 }).claim;
        expect(een.open).toBe(1);
        expect(verwerkBewijs(een, { id: 'O2', aantal: 1 }).claim.open).toBe(1);
        expect(verwerkBewijs(claim, { id: 'O3', aantal: 3 })).toMatchObject({ claim: { open: 0 }, melding: '1 meer dan er openstond' });
    });
});
