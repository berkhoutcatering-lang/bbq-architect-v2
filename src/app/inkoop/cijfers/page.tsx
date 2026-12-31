import { Leeg, Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import { toonbankLid } from '@/app/verkoop/toonbank/_lib/lid';
import { vandaagAmsterdam } from '@/lib/toonbank/overzicht';
import { artikelenUit, maakVoorstellen } from '@/lib/inkoop/bonregels';
import { maandenTot, marges, perLeverancier, prijswijzigingen } from '@/lib/inkoop/overzicht';
import { laadBronnen } from '@/lib/prijsscan/server';
import { webRijen } from '@/lib/prijsscan/webprijzen';
import { laadInkoop } from './_lib/laden';
import { TABBLADEN, type Tabblad } from './_lib/tabs';
import CijfersScherm from './CijfersScherm';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Inkoopcijfers', description: 'Inkoopprijzen uit je bonnen, uitgaven per leverancier en wat je per product overhoudt.' };

export default async function InkoopcijfersPagina({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
    const q = (await searchParams).tab;
    const tab: Tabblad = TABBLADEN.find((t) => t === q) ?? 'prijzen';
    const { supabase, orgId } = await toonbankLid();
    if (!orgId) return <Werkblad><WerkbladKop titel="Inkoopcijfers" /><div className="wb-lijst"><Leeg titel="Je bent geen lid van een organisatie" /></div></Werkblad>;
    const vandaag = vandaagAmsterdam(new Date());
    const [d, bronnen] = await Promise.all([laadInkoop(supabase, orgId), tab === 'web' ? laadBronnen(supabase, orgId, vandaag) : null]);
    if (d.fout) return <CijfersScherm tab={tab} gegevens={null} />;
    const maanden = maandenTot(vandaag, 6);
    const artikelen = artikelenUit(d.bonnen, d.leveranciers);
    return <CijfersScherm tab={tab} gegevens={{
        ...maakVoorstellen(artikelen, d.producten, d.koppelingen), producten: d.producten, onthouden: d.onthouden, maanden,
        eigenNaam: d.eigenNaam, uitgaven: perLeverancier(d.bonnen, d.leveranciers, maanden), wijzigingen: prijswijzigingen(artikelen, `${maanden[3]}-01`), marges: marges(d.producten),
        web: bronnen && !bronnen.fout ? { rijen: webRijen(d.producten, bronnen.rijen, vandaag), kanStoppen: bronnen.kanStoppen } : null,
    }} />;
}
