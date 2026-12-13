import { createServerSupabase } from '@/lib/supabase-server';
import { laadSpeedy } from '@/lib/speedy/laden';
import SpeedyClient from './_components/SpeedyClient';

export const dynamic = 'force-dynamic';
/** De souschef denkt soms een halve minuut na; de standaardtijd is daarvoor te krap. */
export const maxDuration = 60;

export const metadata = {
    title: 'Winkel · Speedy System',
    description: 'Vlees uit de vriezer, per stuk opgewaardeerd: kostprijs, marge, dagplan en de souschef die meedenkt.',
};

/** Amsterdamse datum (JJJJ-MM-DD) van nu plus een aantal dagen. */
function dag(plus: number): string {
    const d = new Date(Date.now() + plus * 86_400_000);
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(d);
}

/**
 * Het Speedy System: een paar grondstoffen uit de vriezer, vaste bouwstenen,
 * en daaruit producten per stuk in vier takken. De pagina rekent alles door
 * (kostprijs, marge, wat er uit de vriezer moet) en laat de souschef meedenken.
 */
export default async function SpeedyPage() {
    const supabase = await createServerSupabase();
    const vandaag = dag(0);
    const data = await laadSpeedy(supabase, vandaag, dag(13), dag(-6));
    return <SpeedyClient data={data} vandaag={vandaag} morgen={dag(1)} />;
}
