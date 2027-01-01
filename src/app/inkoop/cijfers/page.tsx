import { Leeg, Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import { toonbankLid } from '@/app/verkoop/toonbank/_lib/lid';
import { vandaagAmsterdam } from '@/lib/toonbank/overzicht';
import { artikelenUit, maakVoorstellen } from '@/lib/inkoop/bonregels';
import { maandenTot, marges, perLeverancier, prijswijzigingen } from '@/lib/inkoop/overzicht';
import { laadBronnen } from '@/lib/prijsscan/server';
import { losseLinks, webRijen } from '@/lib/prijsscan/webprijzen';
import { laadInkoop } from './_lib/laden';
import CijfersScherm from './CijfersScherm';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Inkoopcijfers', description: 'Inkoopprijzen uit je bonnen, uitgaven per leverancier en wat je per product overhoudt.' };

/** Alle vier de tabbladen komen in één keer mee; welke er open staat kiest het scherm zelf uit de link. */
export default async function InkoopcijfersPagina() {
    const { supabase, orgId } = await toonbankLid();
    if (!orgId) return <Werkblad><WerkbladKop titel="Inkoopcijfers" /><div className="wb-lijst"><Leeg titel="Je bent geen lid van een organisatie" /></div></Werkblad>;
    const vandaag = vandaagAmsterdam(new Date());
    const [d, bronnen] = await Promise.all([laadInkoop(supabase, orgId), laadBronnen(supabase, orgId, vandaag)]);
    if (d.fout) return <CijfersScherm gegevens={null} />;
    const maanden = maandenTot(vandaag, 6);
    const artikelen = artikelenUit(d.bonnen, d.leveranciers);
    return <CijfersScherm gegevens={{
        ...maakVoorstellen(artikelen, d.producten, d.koppelingen), producten: d.producten, onthouden: d.onthouden, maanden,
        eigenNaam: d.eigenNaam, uitgaven: perLeverancier(d.bonnen, d.leveranciers, maanden), wijzigingen: prijswijzigingen(artikelen, `${maanden[3]}-01`), marges: marges(d.producten),
        web: bronnen.fout ? null : { rijen: webRijen(d.producten, bronnen.rijen, vandaag), los: losseLinks(d.producten, bronnen.rijen), kanStoppen: bronnen.kanStoppen },
    }} />;
}
