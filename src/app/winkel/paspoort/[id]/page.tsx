import { notFound } from 'next/navigation';
import PaspoortClient from '../_components/PaspoortClient';

export const dynamic = 'force-dynamic';

export const metadata = {
    title: 'Winkel · Productpaspoort',
};

export default async function PaspoortPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
    return <PaspoortClient productId={id} />;
}
