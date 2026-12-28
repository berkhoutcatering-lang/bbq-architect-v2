/**
 * Test-only render-page voor het uitpakscherm (agentenkantoor, ontvangst).
 *
 * Een verzonnen levering met vier bieren: één geteld, één met kapot, één nog open en
 * één zonder aantal op de factuur. ?kijk=1: iemand zonder recht om te tellen. Geen auth, geen database (de
 * knoppen doen hier niets nuttigs). ?geteld=1
 * alles afgetikt. ?teller=1: iemand die alleen telt (wel tellen, niet koppelen).
 * ?nieuw=1: regel 3 is al als nieuw product gezet, en bij regel 1 past het product niet bij de factuur.
 * ?terug=1: de telling is teruggedraaid. Gated achter NEXT_PUBLIC_E2E=1.
 */
import { notFound } from 'next/navigation';
import Melding from '@/app/m/uitpakken/Melding';
import { TERUGGEDRAAID } from '@/app/m/uitpakken/toegang';
import Uitpakscherm, { type Kiezen, type UitpakRegel } from '@/app/m/uitpakken/[id]/Uitpakscherm';

export const dynamic = 'force-dynamic';

const id = (i: number) => `00000000-0000-4000-8000-00000000000${i}`;

const leeg = { nieuw: false, foto: null, maat: '', ontvangen: null, afwijking: null, notitie: null, barcode: null, afgetikt: false, dozen: null, telInhoud: null, los: null, kapot: 0, kapotFoto: null, gekoppeld: true };
const REGELS: UitpakRegel[] = [
    { ...leeg, id: id(1), naam: 'Testblond', bron: 'Testblond BLIK 24x33CL', gefactureerd: 48, opFactuur: 2, eenheid: 'Tray', inhoud: 24, ontvangen: 48, dozen: 2, telInhoud: 24, los: 0, barcode: '0850074928430', afgetikt: true },
    { ...leeg, id: id(2), naam: 'Testquadrupel', bron: 'Testquadrupel BLIK 24x33CL', gefactureerd: 24, opFactuur: 1, eenheid: 'Doos', inhoud: 24, ontvangen: 21, dozen: 0, telInhoud: null, los: 22, kapot: 1, afwijking: 'kapot', notitie: 'Doos was open', barcode: '8712345678906', afgetikt: true },
    { ...leeg, id: id(3), naam: 'Test Brewing Co. triple fruited mango sleek BLIK 12x44CL', bron: 'Test Brewing Co. triple fruited mango sleek BLIK 12x44CL', gefactureerd: 12, opFactuur: 1, eenheid: 'Tray', inhoud: 12, gekoppeld: false },
    { ...leeg, id: id(4), naam: 'Testtripel', bron: 'Testtripel', gefactureerd: null, opFactuur: 4, eenheid: 'Krat', inhoud: null, gekoppeld: false },
    { ...leeg, id: id(5), naam: 'Testweizen', bron: 'Testweizen BLIK 24x33CL', gefactureerd: null, opFactuur: 2, eenheid: 'Doos', inhoud: null, andersPer: { factuur: 24, vorige: 12 } },
];

/** Waar de eigenaar uit kiest. Een teller krijgt dit niet. */
const KIEZEN: Kiezen = {
    soorten: [{ type: 'bier', naam: 'Bier' }, { type: 'wijn', naam: 'Wijn' }, { type: 'zuur', naam: 'Zuur' }, { type: 'overig', naam: 'Iets anders' }],
    regels: Object.fromEntries(REGELS.map((r) => [r.id, { naam: r.bron, type: null, alcoholPct: null, botst: null }])),
};
const KIEZEN_NIEUW: Kiezen = { ...KIEZEN, regels: { ...KIEZEN.regels, [id(1)]: { naam: 'Testblond', type: null, alcoholPct: null, botst: 'blik in plaats van fles' }, [id(3)]: { naam: 'Triple fruited mango', type: 'bier', alcoholPct: 5.5, botst: null } } };

export default async function UitpakkenTest({ searchParams }: { searchParams: Promise<{ stand?: string; geteld?: string; kijk?: string; onzeker?: string; teller?: string; terug?: string; nieuw?: string }> }) {
    const { stand, geteld, kijk, onzeker, teller, terug, nieuw } = await searchParams;
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    if (terug) return <Melding tekst={TERUGGEDRAAID} terug />;
    return <Uitpakscherm invoerId={id(9)} leverancier="Groothandel Test" datum="2026-12-20" geboekt={false} schaduw={stand !== 'echt'} kantoor magTellen={!kijk} eigenaar={!kijk && !teller} onzeker={Boolean(onzeker)} kiezen={kijk || teller ? null : nieuw ? KIEZEN_NIEUW : KIEZEN}
        regels={nieuw ? REGELS.map((r) => (r.id === id(3) ? { ...r, naam: 'Triple fruited mango', nieuw: true } : r)) : geteld ? REGELS.map((r) => ({ ...r, afgetikt: true, ontvangen: r.ontvangen ?? r.gefactureerd ?? 96 })) : REGELS} />;
}
