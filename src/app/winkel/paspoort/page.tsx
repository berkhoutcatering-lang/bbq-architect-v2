import LijstClient from './_components/LijstClient';

export const dynamic = 'force-dynamic';

export const metadata = {
    title: 'Winkel · Productpaspoorten',
    description: 'Per bier de feiten met bron, smaak, combinatie en het Hop & Bites-cijfer.',
};

export default function PaspoortenPage() {
    return <LijstClient />;
}
