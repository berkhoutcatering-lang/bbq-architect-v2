/** Oud adres van een team. De kamer zelf staat op /kantoor/ruimte/[kamer]; het team staat daar onderin. */
import { notFound, redirect } from 'next/navigation';
import { teamHref } from '@/lib/kantoor/gebouw';
import { kamerVan } from '@/lib/kantoor/hotel/register';

export default async function OudeKamer({ params, searchParams }: { params: Promise<{ kamer: string }>; searchParams: Promise<{ voorbeeld?: string }> }) {
    const { kamer } = await params;
    if (!kamerVan(kamer)) notFound();
    redirect(teamHref(kamer, (await searchParams).voorbeeld === '1'));
}
