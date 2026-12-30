/**
 * /kantoor — het hele kantoor in één beeld: het gebouw met al zijn kamers en
 * wat er voor jou ligt. ?voorbeeld=1 toont verzonnen gegevens (de link daarheen
 * staat in de kamer Onderhoud).
 */
import Wissel from './_hotel/pc/Wissel';
import { hotelStand } from './_hotel/toegang';

export const dynamic = 'force-dynamic';

export default async function Kantoor({ searchParams }: { searchParams: Promise<{ voorbeeld?: string }> }) {
    const voorbeeld = (await searchParams).voorbeeld === '1';
    return <Wissel stand={await hotelStand('/kantoor', voorbeeld)} voorbeeld={voorbeeld} />;
}
