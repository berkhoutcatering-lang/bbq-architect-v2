import { Leeg, Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import { vandaagAmsterdam } from '@/lib/toonbank/overzicht';
import ToonbankTabs from '../_components/ToonbankTabs';
import { toonbankLid } from '../_lib/lid';
import AfsluitenLive from './AfsluitenLive';
import { laadAfTeSluiten } from './laden';

export const dynamic = 'force-dynamic';

export const metadata = {
    title: 'Toonbank · Nog af te sluiten',
    description: 'Oude afhaalbestellingen afsluiten met de kassabon waarop ze al zijn afgerekend.',
};

export default async function AfsluitenPagina({ searchParams }: { searchParams: Promise<{ zoek?: string | string[] }> }) {
    const { zoek } = await searchParams;
    const { supabase, orgId, isAdmin } = await toonbankLid();
    if (!orgId) {
        return (
            <Werkblad>
                <WerkbladKop titel="Toonbank" />
                <ToonbankTabs actief="afsluiten" />
                <div className="wb-lijst"><Leeg titel="Je bent geen lid van een organisatie" /></div>
            </Werkblad>
        );
    }
    return <AfsluitenLive {...await laadAfTeSluiten(supabase, orgId, vandaagAmsterdam(new Date()))} isAdmin={isAdmin} begin={typeof zoek === 'string' ? zoek.slice(0, 60) : ''} />;
}
