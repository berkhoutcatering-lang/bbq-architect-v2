/**
 * /kantoor — het hotel: het hele kantoor in één beeld.
 *
 * Bovenin het penthouse: jij, de CEO, met wat er van jou nodig is. Daaronder de
 * kamers: licht aan = open en aan het werk, op slot = komt later. De lobby is
 * het Secretariaat, waar alles binnenkomt; de kelder is Onderhoud, met de
 * meter van de AI-kosten. Tik op een kamer voor de poppetjes en het bord.
 *
 * ?voorbeeld=1 toont verzonnen data, zolang er nog weinig echt werk is.
 */
import HotelScherm from './_hotel/HotelScherm';
import Wissel from './_hotel/pc/Wissel';
import { hotelStand } from './_hotel/toegang';

export const dynamic = 'force-dynamic';

export default async function KantoorHotel({ searchParams }: { searchParams: Promise<{ voorbeeld?: string }> }) {
    const voorbeeld = (await searchParams).voorbeeld === '1';
    const stand = await hotelStand('/kantoor', voorbeeld);
    return <Wissel mobiel={<HotelScherm stand={stand} voorbeeld={voorbeeld} />} voorbeeld={voorbeeld ? stand : undefined} />;
}
