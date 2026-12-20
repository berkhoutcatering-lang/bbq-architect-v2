/**
 * Test-levering voor Content: twee bieren van De Meteoor, met de gegevens uit
 * de lijst "Bierkaartjes rail" (15 dec 2026). Alleen voor tests en de proef.
 *
 * LET OP: smaaktekst, combinatie en cijfer zijn TESTWAARDEN. Het echte
 * cijfer zet Mathijs zelf vast; de echte teksten komen van chat 4 (Product).
 * De foto is een testfoto die de proef zelf tekent; de echte komt uit de Studio.
 */
import type { ContentPaspoort, Vak } from './paspoort';

const k = <T>(waarde: T, bron: string | null = null): Vak<T> => ({ waarde, status: 'klaar', bron });
const TEST = 'testwaarde (chat 6)';
const RAIL = 'lijst Bierkaartjes rail, 15-12-2026';
const FACTUUR = 'factuur De Meteoor 2026-0168 (33/44 cl blik, statiegeld 0,15)';

export const TESTLEVERING: ContentPaspoort[] = [
    {
        id: 'test-kessemus',
        naam: k('Kessemus', RAIL),
        brouwerij: k('De Meteoor', RAIL),
        land: k('NL', RAIL),
        stijl: k('Quadrupel', RAIL),
        alcoholPct: k(9.4, RAIL),
        inhoudCl: k(33, RAIL),
        verpakking: k('blik' as const, FACTUUR),
        prijsCents: k(450, RAIL),
        statiegeldCents: k(15, FACTUUR),
        btwPct: k(21, RAIL),
        smaak: k({ bitter: 1, fruitig: 4, zuur: 0, geroosterd: 2, zoet: 4, kruidig: 2 }, RAIL),
        smaaktekst: k('Vol en warm: karamel, rozijn en een vleugje kruid. Zacht in de afdronk.', TEST),
        verhaal: k('Uit Vriezenveen. Jan Reekers brouwt elke maand een nieuw bier, vol ruimtereizen.', RAIL),
        sinds: k(2025, RAIL),
        combinatie: k('Spareribs van de smoker', TEST),
        cijfer: k(8.0, TEST),
        foto: k({ pad: 'test/testfoto-kessemus.png' }, TEST),
    },
    {
        id: 'test-shepards-haze',
        naam: k("Shepard's Haze", RAIL),
        brouwerij: k('De Meteoor', RAIL),
        land: k('NL', RAIL),
        stijl: k('Triple NEIPA', RAIL),
        alcoholPct: k(10.0, RAIL),
        inhoudCl: k(44, RAIL),
        verpakking: k('blik' as const, FACTUUR),
        prijsCents: k(650, RAIL),
        statiegeldCents: k(15, FACTUUR),
        btwPct: k(21, RAIL),
        smaak: k({ bitter: 2, fruitig: 5, zuur: 0, geroosterd: 0, zoet: 3, kruidig: 0 }, RAIL),
        smaaktekst: k('Sappig en zwaar: mango, passievrucht en ananas, romig van mond.', TEST),
        verhaal: k('Uit Vriezenveen. Jan Reekers brouwt elke maand een nieuw bier, vol ruimtereizen.', RAIL),
        sinds: k(2025, RAIL),
        combinatie: k('Piri-piri chicken', TEST),
        cijfer: k(8.5, TEST),
        foto: k({ pad: 'test/testfoto-shepards-haze.png' }, TEST),
    },
];
