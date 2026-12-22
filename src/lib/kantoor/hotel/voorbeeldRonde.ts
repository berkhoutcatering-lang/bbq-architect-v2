/**
 * Een verzonnen levering in stappen, voor de testpagina /e2e-test/gebouw. Zo zie
 * je de poppetjes lopen als een opdracht verandert. Niets hiervan is echt.
 */
import type { Bronnen, OpdrachtRij } from './stand';
import { voorbeeldBronnen } from './voorbeeld';

type S = OpdrachtRij['status'];
const L = 'Voorbeeldlevering bier';

/** [kamer, wie, onderwerp, status, fout?] */
type Regel = [string, string, string, S, string?];
const RONDE: { titel: string; keuzes: number; regels: Regel[] }[] = [
    { titel: 'Leeg bord', keuzes: 0, regels: [] },
    { titel: 'Er komt post binnen', keuzes: 0, regels: [
        ['secretariaat', 'manager', L, 'bezig'], ['secretariaat', 'poortwachter', 'Factuur herkennen', 'bezig'], ['secretariaat', 'twijfelrechter', 'Onbekende mail', 'wacht'],
    ] },
    { titel: 'Verdeeld over de kamers', keuzes: 0, regels: [
        ['secretariaat', 'poortwachter', 'Factuur herkennen', 'klaar'], ['secretariaat', 'twijfelrechter', 'Onbekende mail', 'bezig'], ['secretariaat', 'verdeler', L, 'bezig'],
        ['factuur-prijs', 'manager', L, 'wacht'], ['ontvangst', 'manager', L, 'wacht'],
    ] },
    { titel: 'Factuur wordt gelezen', keuzes: 0, regels: [
        ['secretariaat', 'verdeler', L, 'klaar'], ['secretariaat', 'twijfelrechter', 'Onbekende mail', 'wacht_op_jou', 'Reclame of een echte vraag?'],
        ['factuur-prijs', 'manager', L, 'bezig'], ['factuur-prijs', 'factuurlezer', 'Factuur lezen', 'bezig'], ['factuur-prijs', 'artikelmatcher', '12 regels', 'wacht'], ['factuur-prijs', 'prijsrekenaar', '12 prijzen', 'wacht'], ['factuur-prijs', 'margebewaker', '12 marges', 'wacht'], ['factuur-prijs', 'factuurkeurder', 'Optelling', 'wacht'],
        ['ontvangst', 'uitpaklijst', L, 'bezig'],
    ] },
    { titel: 'Eén artikel zit vast', keuzes: 1, regels: [
        ['factuur-prijs', 'manager', L, 'bezig'], ['factuur-prijs', 'factuurlezer', 'Factuur lezen', 'klaar'], ['factuur-prijs', 'artikelmatcher', '12 regels', 'vast', 'Eén artikel bestaat twee keer'], ['factuur-prijs', 'prijsrekenaar', '12 prijzen', 'bezig'], ['factuur-prijs', 'margebewaker', '12 marges', 'wacht'], ['factuur-prijs', 'factuurkeurder', 'Optelling', 'klaar'], ['factuur-prijs', 'marktprijszoeker', '3 nieuwe bieren', 'wacht'],
        ['ontvangst', 'uitpaklijst', L, 'klaar'], ['ontvangst', 'barcodekoppelaar', '3 nieuwe barcodes', 'wacht_op_jou', 'Wacht tot jij scant'], ['ontvangst', 'medewerker', 'Dozen uitpakken', 'bezig'],
    ] },
    { titel: 'Alles klaar', keuzes: 3, regels: [
        ['secretariaat', 'lijstmaker', 'Ochtendlijst', 'klaar'],
        ['factuur-prijs', 'manager', L, 'klaar'], ['factuur-prijs', 'prijsrekenaar', '12 prijzen', 'klaar'], ['factuur-prijs', 'factuurkeurder', 'Optelling', 'klaar'],
        ['ontvangst', 'ontvangstboeker', L, 'klaar'], ['ontvangst', 'ontvangstkeurder', L, 'klaar'],
    ] },
];

export function rondeBronnen(nu: Date): { titel: string; bronnen: Bronnen }[] {
    const t = nu.toISOString();
    return RONDE.map((r, n) => ({
        titel: r.titel,
        bronnen: {
            ...voorbeeldBronnen(nu),
            opdrachten: r.regels.map(([kamer, wie, onderwerp, status, fout], i) => ({ id: `r${n}-${i}`, keten_id: 'k1', kamer, wie, onderwerp, status, kosten_cents: 0, fout: fout ?? null, created_at: t, updated_at: t })),
            keuzes: Array.from({ length: r.keuzes }, (_, i) => ({ vraag: `Voorbeeldkeuze ${i + 1}: A, B of C?`, gekozen: null })),
        },
    }));
}
