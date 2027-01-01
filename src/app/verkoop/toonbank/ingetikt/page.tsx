import { Leeg, Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import { geldigePeriode, telIngetikt, wekenTot } from '@/lib/toonbank/ingetikt';
import { telErvoor } from '@/lib/toonbank/ingetiktErvoor';
import { laadIngetikt, laadTeScannen } from '@/lib/toonbank/ingetiktLaden';
import { vandaagAmsterdam } from '@/lib/toonbank/overzicht';
import ToonbankTabs from '../_components/ToonbankTabs';
import { toonbankLid } from '../_lib/lid';
import IngetiktScherm from './IngetiktScherm';

export const dynamic = 'force-dynamic';

export const metadata = {
    title: 'Toonbank · Ingetikt',
    description: 'Welke bedragen aan de kassa zijn ingetikt zonder artikel, en welke steeds terugkomen.',
};

/** Verkoop → Toonbank → Ingetikt. Alleen lezen, via RLS. */
export default async function IngetiktPagina({ searchParams }: { searchParams: Promise<{ periode?: string | string[] }> }) {
    const periode = geldigePeriode((await searchParams).periode);
    const { supabase, orgId } = await toonbankLid();
    if (!orgId) {
        return (
            <Werkblad>
                <WerkbladKop titel="Toonbank" />
                <ToonbankTabs actief="ingetikt" />
                <div className="wb-lijst"><Leeg titel="Je bent geen lid van een organisatie" /></div>
            </Werkblad>
        );
    }
    const vandaag = vandaagAmsterdam(new Date());
    const weken = wekenTot(vandaag, periode.weken);
    const [{ regels, artikelen, laatsteBon, wachtend, teControleren, metenAan, meetregels }, scannen] = await Promise.all([laadIngetikt(supabase, orgId, weken[0]), laadTeScannen(supabase, orgId)]);
    return <IngetiktScherm cijfers={regels && telIngetikt(regels, artikelen, weken, vandaag)} periode={periode.id} laatsteBon={laatsteBon} wachtend={wachtend} teControleren={teControleren} scannen={scannen} ervoor={metenAan === null ? null : { aan: metenAan, cijfers: meetregels && telErvoor(meetregels) }} />;
}
