import { describe, expect, it } from 'vitest';
import type { BtwStand } from '@/lib/kantoor/cijfers/btw';
import type { Weekrapport } from '@/lib/kantoor/cijfers/rapport';
import type { OmzetOverzicht } from '@/lib/today/vandaagBlokken';
import { isVers, keurZin, overzichtFeiten, overzichtKnoppen } from './overzicht';

const deel = (cents: number) => ({ cents, bonnen: 1, onlineCents: 0 });
const omzet = (over: Partial<OmzetOverzicht> = {}): OmzetOverzicht => ({ vandaag: deel(0), gisteren: deel(81_250), week: deel(207_160), maand: deel(1_204_010), dagen: [], ...over });
const week = (over: Partial<Weekrapport> = {}): Weekrapport => ({
    van: '2026-12-14', tot: '2026-12-20', voorlopig: false, cents: 307_160, onlineCents: 0, bonnen: 90, vorigeCents: 250_000, perBonCents: 3413,
    dagen: [], beste: { dag: '2026-12-19', cents: 120_000 }, best: [{ naam: 'Proefworst', cents: 40_000 }], facturen: { aantal: 0, cents: 0, bijKassabon: 0 }, ...over,
});
const btw = (over: Partial<BtwStand> = {}): BtwStand => ({
    naam: 'vierde kwartaal 2026', van: '2026-10-01', tot: '2026-12-31', deadline: '2027-01-31', dagenOver: 36, fase: 'loopt', verschuldigdCents: 99_999, voorbelastingCents: 11_111, saldoCents: 88_888,
    punten: [{ id: 'bonnen', titel: '17 bonnen nog bevestigen', zin: '€ 134,00 btw krijg je pas terug als je zegt dat het klopt.', href: '/x' }], ...over,
});

describe('overzichtFeiten', () => {
    it('zegt de omzet van gisteren, deze week, deze maand en vorige week, en wat er nog ligt voor de btw', () => {
        const f = overzichtFeiten({ omzet: omzet(), week: week(), btw: btw() }).join('\n');
        expect(f).toContain('Gisteren: € 812,50');
        expect(f).toContain('Deze week tot nu: € 2.071,60');
        expect(f).toContain('Deze maand tot nu: € 12.040,10');
        expect(f).toContain('Vorige week: € 3.071,60');
        expect(f).toContain('€ 571,60 meer dan de week ervoor');
        expect(f).toContain('Proefworst');
        expect(f).toContain('17 bonnen nog bevestigen');
    });
    it('zegt van een factuur bij een kassabon dat je hem niet bij de omzet optelt', () => {
        const f = (bijKassabon: number) => overzichtFeiten({ omzet: omzet(), week: week({ facturen: { aantal: 2, cents: 21_800, bijKassabon } }), btw: btw() }).join('\n');
        expect(f(1)).toContain('Op 1 daarvan staat een kassabon, dus tel facturen nooit bij de omzet op.');
        expect(f(0)).toContain('Dat staat los van de omzet hierboven.');
    });
    it('geeft nooit een btw-bedrag mee: dat rekent alleen de boekhouding', () => {
        const f = overzichtFeiten({ omzet: omzet(), week: week(), btw: btw() }).join('\n');
        for (const bedrag of ['999,99', '111,11', '888,88', '134,00']) expect(f).not.toContain(bedrag);
    });
    it('een dag zonder omzet noemt hij niet, en zonder iets te melden blijft het leeg', () => {
        const stil = omzet({ gisteren: deel(0), week: deel(0), maand: deel(0) });
        expect(overzichtFeiten({ omzet: stil, week: week({ cents: 0, vorigeCents: 0, beste: null, best: [] }), btw: btw({ punten: [] }) })).toEqual([]);
    });
});

describe('keurZin', () => {
    const feiten = ['Gisteren: € 812,50.', 'Deze week tot nu: € 2.071,60.', '17 bonnen nog bevestigen.'];
    it('getallen die in de feiten staan mogen, ook afgerond op hele euro’s', () => {
        expect(keurZin('Gisteren € 812,50 en deze week al €2.072. Zullen we de 17 bonnen bevestigen?', feiten)).toBeNull();
        expect(keurZin('Er was € 2071,60 omzet.', feiten)).toBeNull();
    });
    it('een getal dat nergens staat gaat niet door', () => {
        expect(keurZin('Je staat op € 22.561 omzet dit jaar.', feiten)).toContain('22.561');
        expect(keurZin('Dat is 40% meer dan vorige week.', feiten)).toContain('40');
        expect(keurZin('Dat is 17% meer.', feiten)).toContain('percentage');
    });
    it('een percentage uit een productnaam mag, een eigen percentage niet', () => {
        const met = [...feiten, 'Best verkocht in die week: Proefchocolade 70% (€ 400,00).'];
        expect(keurZin('Proefchocolade 70% liep het best.', met)).toBeNull();
        expect(keurZin('Dat is 17% meer.', met)).toContain('percentage');
        expect(keurZin('Dat is zeventig procent meer.', met)).toContain('percentage');
    });
    it('een bedrag mag ook naar beneden afgerond, maar een gewicht is geen bedrag', () => {
        expect(keurZin('Gisteren kwam er € 812 binnen.', feiten)).toBeNull();
        expect(keurZin('Gisteren kwam er € 500 binnen.', [...feiten, 'Best verkocht in die week: Proefworst 500 gram (€ 400,00).'])).toContain('500');
    });
    it('meer en minder omdraaien gaat niet door', () => {
        const meer = ['Vorige week: € 3.071,60 omzet. € 571,60 meer dan de week ervoor.'], minder = ['Vorige week: € 3.071,60 omzet. € 571,60 minder dan de week ervoor.'];
        expect(keurZin('Vorige week was het € 571,60 meer dan de week ervoor.', meer)).toBeNull();
        expect(keurZin('Vorige week was het € 571,60 minder dan de week ervoor.', minder)).toBeNull();
        expect(keurZin('Vorige week was het € 571,60 minder dan de week ervoor.', meer)).toContain('andersom');
        expect(keurZin('Vorige week was het € 571,60 meer dan de week ervoor.', minder)).toContain('andersom');
    });
    it('zelf rekenen gaat niet door', () => {
        expect(keurZin('De omzet is verdubbeld.', feiten)).toContain('rekende');
    });
    it('een lege of veel te lange zin gaat niet door', () => {
        expect(keurZin('  ', feiten)).not.toBeNull();
        expect(keurZin('woord '.repeat(80), feiten)).not.toBeNull();
    });
});

describe('overzichtKnoppen', () => {
    it('ligt er iets voor de btw, dan staat de boekhouding vooraan', () => {
        expect(overzichtKnoppen(btw()).map((k) => k.action)).toEqual(['send_bookkeeper', 'chat', 'kia_modal']);
        expect(overzichtKnoppen(btw({ punten: [] })).map((k) => k.action)).toEqual(['chat', 'kia_modal']);
        expect(overzichtKnoppen(null).map((k) => k.action)).toEqual(['chat', 'kia_modal']);
    });
});

describe('isVers', () => {
    it('tot en met twee dagen oud, daarna niet meer', () => {
        expect(isVers('2026-12-26', '2026-12-26')).toBe(true);
        expect(isVers('2026-12-24', '2026-12-26')).toBe(true);
        expect(isVers('2026-12-23', '2026-12-26')).toBe(false);
        expect(isVers('2026-05-27', '2026-12-26')).toBe(false);
    });
});
