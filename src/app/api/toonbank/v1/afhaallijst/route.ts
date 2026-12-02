/**
 * GET /api/toonbank/v1/afhaallijst?datum={jjjj-mm-dd} (BA-8, contract §3.3).
 * Betaalde afhaalorders van die dag met hun dozen: order_id, nummer, naam,
 * afhaalmoment, alcohol, rest_cents, status, apart_gezet. Alleen naam en
 * ordernummer; geen e-mail of telefoon. versie = afhaallijst_versie (ook in
 * GET status).
 *
 * Contract 1.4: een tablet met x-toonbank-contract 1.4.0 of hoger krijgt ook de
 * bestellingen uit de toonbank (betalen bij ophalen), met het veld bestelling. Een
 * open bestelling staat er vanaf de ophaaldag op, ook dagen later, tot ze is
 * opgehaald of geannuleerd. Een oudere tablet ziet ze niet.
 */
import { NextResponse } from 'next/server';
import { versieMinstens } from '@/lib/toonbank/contract';
import { afhaallijstAntwoord, leesDatum } from '@/lib/toonbank/vragen';
import { foutAntwoord, optionsRoute, toonbankRoute } from '../_lib/guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const OPTIONS = optionsRoute;

export const GET = toonbankRoute({ naam: 'afhaallijst' }, async ({ req, store, orgId, contract }) => {
    const datum = leesDatum(req.nextUrl.searchParams.get('datum'));
    if (!datum) return foutAntwoord('ongeldig_verzoek', 'datum is een dag als jjjj-mm-dd.', { punten: [{ pad: 'datum', melding: 'jjjj-mm-dd' }] });
    return NextResponse.json(afhaallijstAntwoord(await store.afhaallijst(orgId!, datum, versieMinstens(contract, '1.4.0'))));
});
