import { describe, expect, it } from 'vitest';
import { formatEur } from '@/lib/format';
import { cellen, GEBOUW, gebouwzin, kamerVanTeam, kamerbeeld, teamHref, type GebouwBron } from './gebouw';
import type { KantoorTaak } from './hotel/lijst';
import { KAMERS } from './hotel/register';
import { bouwStand, type KamerStand } from './hotel/stand';
import { voorbeeldBronnen } from './hotel/voorbeeld';
import { ruimte, waarBenIk } from './ruimtes';
import { halTaken } from './voordeur';

const DI = '2027-01-05', ZO = '2027-01-03';
const kant = (t: Partial<KantoorTaak>): KantoorTaak => ({ id: 'k', kamer: 'factuur-prijs', soort: 'factuur', titel: 'Factuur', onder: 'Proefleverancier', href: '/kantoor/besluiten', ...t });
const kamer = (slug: string, lampje: KamerStand['lampje'], o: Partial<KamerStand> = {}) => ({ slug, open: true, lampje, agents: [], reviewer: { status: 'vrij', wanneer: null }, bord: [], tel: { bezig: 0, klaar: 0, vast: 0, wacht_op_jou: lampje === 'wacht_op_jou' ? 2 : 0, proef: 0, vrij: 0 }, ...o }) as KamerStand;
const basis: GebouwBron = { soort: 'werk', vandaag: DI, nu: [], rand: [], planning: [], kamers: [kamer('factuur-prijs', 'proef'), kamer('ontvangst', 'klaar'), kamer('keuken', 'vrij', { open: false })], aiVandaagEur: 0.42 };
const zie = (id: string, b: Partial<GebouwBron> = {}) => kamerbeeld(ruimte(id)!, { ...basis, ...b });

describe('het gebouw', () => {
    it('twaalf kamers: penthouse bovenin, Onderhoud onderin, Bibliotheek erbij', () => {
        expect(GEBOUW).toHaveLength(12);
        expect([GEBOUW[0].id, GEBOUW.at(-1)!.id]).toEqual(['penthouse', 'onderhoud']);
        expect(GEBOUW.some((r) => r.id === 'bibliotheek')).toBe(true);
        expect(new Set(GEBOUW.map((r) => r.id)).size).toBe(12);
    });
    it('elk team werkt in precies één kamer, en zijn oude adres wijst daarheen', () => {
        expect(GEBOUW.flatMap((r) => r.agents).sort()).toEqual(KAMERS.map((k) => k.slug).sort());
        expect([kamerVanTeam('studio')?.id, kamerVanTeam('secretariaat')?.id, kamerVanTeam('bestaatniet')]).toEqual(['etalage', 'penthouse', undefined]);
        expect(teamHref('studio')).toBe('/kantoor/ruimte/etalage#team');
    });
});

describe('kamerbeeld: één lampje, drie standen', () => {
    const { nu, rand } = halTaken([kant({}), kant({ id: 'tel', kamer: 'ontvangst', soort: 'tellen' })], []);
    it('op een werkdag brandt hij alleen voor wat vandaag moet, met het aantal erbij', () => {
        expect(zie('ontvangst', { nu, rand })).toEqual({ lamp: 'voor_jou', getal: 1, zin: '1 ding voor vandaag' });
        expect(zie('factuur', { nu, rand })).toEqual({ lamp: 'rustig', getal: 0, zin: '1 voor zondag' });
    });
    it('op zondag brandt hij ook voor randzaken', () => {
        expect(zie('factuur', { soort: 'zondag', vandaag: ZO, nu, rand })).toEqual({ lamp: 'voor_jou', getal: 1, zin: '1 voor jou' });
    });
    it('loopt er iets vast, dan is hij rood; ligt er ook werk voor jou, dan blijft hij goud en zegt de zin allebei', () => {
        const kamers = [kamer('ontvangst', 'vast')];
        expect(zie('ontvangst', { kamers })).toEqual({ lamp: 'vast', getal: 0, zin: 'Loopt vast', vast: true });
        expect(zie('ontvangst', { kamers, nu, rand })).toEqual({ lamp: 'voor_jou', getal: 1, zin: '1 voor jou, loopt vast', vast: true });
        /* Uitgesteld werk verbergt een storing ook niet. */
        expect(zie('factuur', { kamers: [kamer('factuur-prijs', 'vast')], nu, rand }).lamp).toBe('vast');
    });
    it('een oude fout kleurt geen kamer; alleen Onderhoud noemt hem', () => {
        const kamers = [kamer('factuur-prijs', 'klaar', { oudeFout: true }), kamer('onderhoud', 'klaar')];
        /* Niet "Alles klaar": er ligt nog iets. */
        expect(zie('factuur', { kamers })).toEqual({ lamp: 'rustig', getal: 0, zin: 'Rustig' });
        expect(zie('onderhoud', { kamers })).toEqual({ lamp: 'rustig', getal: 0, zin: 'Oude fout bij Factuur & prijs' });
        expect(zie('onderhoud', { kamers: [kamer('factuur-prijs', 'klaar', { oudeFout: true }), kamer('studio', 'klaar', { oudeFout: true })] }).zin).toBe('Oude fouten in 2 kamers');
        expect(zie('onderhoud').zin).toBe(`AI vandaag ${formatEur(0.42)}`);
        expect(zie('onderhoud', { aiVandaagEur: null, kamers: [kamer('onderhoud', 'klaar')] }).zin).toBe('Alles klaar');
    });
    it('staat een team stil of was iets niet te lezen, dan is niet alles klaar', () => {
        expect(zie('ontvangst', { kamers: [kamer('ontvangst', 'klaar', { stil: true })] }).zin).toBe('Staat deels stil');
        expect(zie('ontvangst', { kamers: [kamer('ontvangst', 'klaar', { onbekend: true })] }).zin).toBe('Niet alles was te lezen');
        expect(zie('onderhoud', { kamers: [kamer('onderhoud', 'vrij', { onbekend: true })] }).zin).toBe('Niet alles was te lezen');
        expect(zie('ontvangst', { kamers: [kamer('ontvangst', 'bezig', { stil: true })] }).zin).toBe('Aan het werk');
    });
    it('anders zegt hij wat het team doet, in gewone taal', () => {
        expect(zie('factuur').zin).toBe('Oefende mee');
        expect(zie('ontvangst').zin).toBe('Alles klaar');
        expect(zie('keuken').zin).toBe('Hier werk je zelf');
        expect(zie('bibliotheek').zin).toBe('Jouw regels');
        expect(zie('ontvangst', { kamers: [kamer('ontvangst', 'bezig')] })).toEqual({ lamp: 'rustig', getal: 0, zin: 'Aan het werk', bezig: true });
    });
    it('een vraag van het team telt één keer: als taak in de lijst, niet nog eens in de kamer van het team', () => {
        const kamers = [kamer('secretariaat', 'wacht_op_jou')];
        expect(zie('penthouse', { kamers })).toEqual({ lamp: 'rustig', getal: 0, zin: 'Kan wachten tot zondag' });
        expect(zie('penthouse', { kamers, soort: 'zondag', vandaag: ZO })).toEqual({ lamp: 'rustig', getal: 0, zin: 'Wacht op een antwoord' });
        const leeg = { ...voorbeeldBronnen(new Date('2027-01-03T09:00:00Z')), opdrachten: [], facturen: [], keuzes: [], herinneringen: [], teUitpakken: 0, ketens: [{ id: 'd', soort: 'drank', titel: 'Proefbier', status: 'wacht_op_jou', created_at: '2027-01-02T06:00:00Z' }] };
        const s = bouwStand(leeg), t = halTaken(s.taken, []);
        expect(s.kamers.some((k) => k.lampje === 'wacht_op_jou')).toBe(true);
        expect([...t.nu, ...t.rand]).toHaveLength(1);
        expect(gebouwzin(cellen({ soort: 'zondag', vandaag: ZO, ...t, kamers: s.kamers, planning: [], aiVandaagEur: 0 }), false)).toMatch(/^Er ligt 1 ding voor je klaar/);
    });
    it('verzint niets zolang de stand niet bekend is', () => {
        for (const id of ['factuur', 'onderhoud']) expect(zie(id, { kamers: null, aiVandaagEur: null })).toEqual({ lamp: 'rustig', getal: 0, zin: '' });
        expect(zie('planning', { planning: null }).zin).toBe('');
        for (const r of GEBOUW) expect(zie(r.id, { nu: null, rand: null })).toEqual({ lamp: 'rustig', getal: 0, zin: '' });
        expect(gebouwzin(cellen({ ...basis, nu: null }), false)).toBe('');
        /* Ook niet als er een kamer uit staat: die zegt dat al tijdens het laden. */
        const laadt = cellen({ ...basis, nu: null, rand: null, kamers: null }, { verborgen: ['/winkel/paspoort'], isPlatformAdmin: false });
        expect(laadt.find((c) => c.kamer.id === 'bierkenner')!.beeld.uit).toBe(true);
        expect(gebouwzin(laadt, false)).toBe('');
    });
    it('met de voorbeeldgegevens heeft elke kamer één antwoord, en goud gaat altijd samen met een getal', () => {
        const stand = bouwStand(voorbeeldBronnen(new Date('2027-01-05T07:30:00Z')));
        const t = halTaken(stand.taken, []);
        for (const soort of ['werk', 'zondag', 'maandag'] as const) for (const r of GEBOUW) {
            const b = kamerbeeld(r, { ...basis, soort, ...t, kamers: stand.kamers });
            expect(b.lamp === 'voor_jou', `${r.id} ${soort}`).toBe(b.getal > 0);
            expect(b.zin, r.id).toBeTruthy();
        }
    });
});

describe('het hele gebouw', () => {
    const { nu, rand } = halTaken([kant({}), kant({ id: 'tel', kamer: 'ontvangst', soort: 'tellen' })], []);
    it('een kamer waarvan alle schermen uit staan blijft staan met het licht uit, tenzij er iets ligt', () => {
        const uit = { verborgen: [...ruimte('ontvangst')!.schermen], isPlatformAdmin: false };
        const zoek = (b: Partial<GebouwBron>) => cellen({ ...basis, ...b }, uit).find((c) => c.kamer.id === 'ontvangst')!.beeld;
        expect(zoek({})).toEqual({ lamp: 'rustig', getal: 0, zin: 'Staat uit', uit: true });
        expect(zoek({ nu, rand })).toMatchObject({ lamp: 'voor_jou', getal: 1 });
        expect(cellen(basis, uit)).toHaveLength(12);
        expect(cellen(basis, uit).find((c) => c.kamer.id === 'bibliotheek')!.beeld.uit).toBeUndefined();
    });
    it('de zin telt hetzelfde als de lampjes, en zegt nooit dat er niets is als er iets mist', () => {
        expect(gebouwzin(cellen({ ...basis, nu, rand }), false)).toBe('Er ligt 1 ding voor je klaar, in Ontvangst. Er loopt niets vast.');
        expect(gebouwzin(cellen({ ...basis, kamers: [kamer('ontvangst', 'vast')] }), false)).toBe('Er ligt niets voor je klaar. Ontvangst loopt vast.');
        expect(gebouwzin(cellen(basis), true)).toBe('Niet alles was te lezen.');
        /* Een medewerker krijgt niet te horen dat er niets ligt: dat is hem niet verteld. */
        expect(gebouwzin(cellen(basis), false, true)).toBe('Wat op de eigenaar wacht, staat hier niet. Er loopt niets vast.');
    });
    it('is er iets stuk, dan staat er bij Onderhoud wat; het gebouw zegt dan niet dat er niets vastloopt', () => {
        const met = (storing: string, b: Partial<GebouwBron> = {}) => cellen({ ...basis, kamers: [kamer('onderhoud', 'vast', { storing })], ...b });
        const een = met('Proefkassa werkt niet');
        expect(een.find((c) => c.kamer.id === 'onderhoud')!.beeld).toMatchObject({ lamp: 'vast', zin: 'Proefkassa werkt niet' });
        expect(gebouwzin(een, false)).toBe('Er ligt niets voor je klaar. Onderhoud: Proefkassa werkt niet.');
        const twee = met('Proefkassa werkt niet, 1 vaste taak loopt niet', { kamers: [kamer('ontvangst', 'vast'), kamer('onderhoud', 'vast', { storing: 'Proefkassa werkt niet, 1 vaste taak loopt niet' })] });
        expect(twee.find((c) => c.kamer.id === 'onderhoud')!.beeld.zin).toBe('Loopt vast');
        expect(gebouwzin(twee, false)).toBe('Er ligt niets voor je klaar. Ontvangst loopt vast. Onderhoud: Proefkassa werkt niet, 1 vaste taak loopt niet.');
    });
    it('elk oud adres van een team wijst naar een kamer die bestaat, en houdt het voorbeeld vast', () => {
        for (const k of KAMERS) expect(waarBenIk(teamHref(k.slug).replace('#team', ''))?.ruimte.agents, k.slug).toContain(k.slug);
        expect(teamHref('studio', true)).toBe('/kantoor/ruimte/etalage?voorbeeld=1#team');
    });
    it('het licht brandt alleen waar een team vandaag iets vastlegde', () => {
        const p = (wanneer: string | null, status = 'klaar') => ({ id: 'x', status, zin: null, wanneer, kostenCents: 0 });
        const licht = (wanneer: string | null, status?: string) => zie('ontvangst', { kamers: [kamer('ontvangst', 'klaar', { agents: [p(wanneer, status)] as never, reviewer: p(null, 'vrij') as never, bord: [] })] }).licht;
        expect([licht('2027-01-04T23:30:00Z'), licht('2027-01-04T22:30:00Z'), licht(null), licht('2027-01-05T06:00:00Z', 'vrij')]).toEqual([true, undefined, undefined, undefined]);
    });
});
