import FotostraatClient from './_components/FotostraatClient';

export const dynamic = 'force-dynamic';

export const metadata = {
    title: 'Fotostraat',
    description: 'Foto’s van producten uploaden, voor en na vergelijken en kiezen.',
};

export default function FotostraatPage() {
    return <FotostraatClient />;
}
