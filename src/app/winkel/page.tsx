import { createServerSupabase } from '@/lib/supabase-server';
import { afdelingTegels, datumGroepen, datumNL, regelsPerProduct, urgentie } from '@/lib/winkel/afdelingen';
import { laadWinkelOverzicht } from '@/lib/winkel/winkelOverzicht';
import { toonbankOmzet, webshopOmzet } from '@/lib/today/vandaagCijfers';
import { krijgtStreepjescode } from '@/lib/winkel/streepjescodes';
import OverzichtClient from './_components/OverzichtClient';

export const dynamic = 'force-dynamic';

export const metadata = {
    title: 'Winkel · Overzicht',
    description: 'Wat er nu moet gebeuren en wat de afdelingen opbrengen.',
};

/**
 * De werkruimte Winkel: bovenaan vier cijfers (toonbank, webshop, datum, tellen),
 * daaronder één regel per afdeling (Vlees, Kazen, Nootjes, Broodbeleg …) met de omzet van de
 * laatste 7 dagen tegen de week ervoor. Tik op een afdeling voor de producten.
 */
export default async function WinkelPage() {
    const supabase = await createServerSupabase();
    const nu = new Date();
    /* Ruimer dan 30 dagen op aanmaakdatum: een bestelling kan later betaald zijn. webshopOmzet telt op betaaldatum. */
    /* De toonbank-omzet telt de afgeronde kassabonnen, net als Vandaag: dan staat overal hetzelfde getal. */
    const [o, ws, tb] = await Promise.all([
        laadWinkelOverzicht(supabase, nu),
        supabase.from('winkel_orders').select('status, totaal_cents, betaald_at, created_at').eq('status', 'betaald')
            .gte('created_at', new Date(nu.getTime() - 60 * 86_400_000).toISOString()).limit(2000),
        supabase.from('toonbank_bonnen').select('status, omzet_incl_cents, gebeurd_at').eq('status', 'afgerond')
            .gte('gebeurd_at', new Date(nu.getTime() - 7 * 86_400_000).toISOString()).limit(5000),
    ]);

    const tegels = afdelingTegels(o.afdelingen, o.plaatsingen, o.producten, o.regels, o.stuks, nu);
    const metPlek = new Set(o.plaatsingen.filter((p) => o.afdelingen.some((a) => a.id === p.locatie_id)).map((p) => p.product_id));
    /* Alleen wat los te koop is (een actief eigen artikel); onderdelen van pakketten en oude artikelen tellen niet. */
    const losTeKoop = new Set(o.artikelen.filter((a) => a.actief && a.product_id).map((a) => a.product_id!));
    const zonderPlek = o.producten.filter((p) => p.actief && losTeKoop.has(p.id) && !metPlek.has(p.id)).length;
    const urgent = datumGroepen(o.stuks, nu, true);
    const { pakketten } = regelsPerProduct(o.regels);
    const pakketOmzet7 = pakketten
        .filter((r) => Date.parse(r.op) > nu.getTime() - 7 * 86_400_000)
        .reduce((som, r) => som + r.bedrag_cents, 0);

    const inAssortiment = o.producten.filter((p) => p.actief);
    const nietGeteld = inAssortiment.filter((p) => p.voorraad == null).length;
    const zonderCode = o.producten.filter((p) => krijgtStreepjescode(p) && !p.ean).length;
    const vandaag = datumNL(nu);
    const metTht = inAssortiment.filter((p) => p.tht != null).map((p) => urgentie(p.tht!, vandaag));

    return (
        <OverzichtClient
            webshop={ws.error ? null : webshopOmzet(ws.data, nu)}
            toonbank={tb.error ? null : toonbankOmzet(tb.data, nu)}
            tegels={tegels}
            heeftWinkel={!!o.ruimteId}
            plekkenOntbreken={o.ontbreekt.plekken}
            zonderPlek={zonderPlek}
            nietGeteld={nietGeteld}
            zonderCode={zonderCode}
            nietsGeteld={nietGeteld === inAssortiment.length}
            urgent={{ over: urgent.filter((g) => g.urgentie === 'over').reduce((n, g) => n + g.stuks.length, 0), bijna: urgent.filter((g) => g.urgentie !== 'over').reduce((n, g) => n + g.stuks.length, 0) }}
            thtProducten={{ over: metTht.filter((u) => u === 'over').length, bijna: metTht.filter((u) => u !== 'over' && u !== 'later').length }}
            pakketOmzet7_cents={pakketOmzet7}
            heeftVerkoop={o.regels.length > 0}
        />
    );
}
