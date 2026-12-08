// Kaart die uitlegt waarom Gmail (opnieuw) gekoppeld moet worden. Koppelen doet hij zelf, bij Google.
import { Mail } from 'lucide-react';

export type KoppelWaarom = 'niet_ingesteld' | 'niet_gekoppeld' | 'verlopen' | 'oude_toestemming';

const TEKST: Record<KoppelWaarom, { kop: string; uitleg: string; knop: string | null }> = {
    oude_toestemming: {
        kop: 'Koppel je Gmail opnieuw',
        uitleg: 'BBQ Architect mag nu ook versturen en sorteren. Daar vraagt Google één keer opnieuw toestemming voor. Versturen gebeurt alleen als jij op Versturen klikt.',
        knop: 'Gmail opnieuw koppelen',
    },
    verlopen: {
        kop: 'Je Gmail-koppeling is verlopen',
        uitleg: 'Google vraagt elke 7 dagen opnieuw toestemming. Je mail en je concepten staan er nog; na het koppelen komt de nieuwe mail erbij.',
        knop: 'Gmail opnieuw koppelen',
    },
    niet_gekoppeld: {
        kop: 'Koppel je Gmail',
        uitleg: 'Dan lees, sorteer en beantwoord je al je mail hier. Versturen gebeurt alleen als jij op Versturen klikt.',
        knop: 'Gmail koppelen',
    },
    niet_ingesteld: {
        kop: 'Gmail koppelen is nog niet ingesteld',
        uitleg: 'De Google-koppeling staat voor BBQ Architect nog niet aan. Tot die tijd kun je hier geen mail ophalen.',
        knop: null,
    },
};

export default function KoppelKaart({ waarom }: { waarom: KoppelWaarom }) {
    const t = TEKST[waarom];
    return (
        <section className="m-kaart m-koppel" aria-label="Gmail koppelen">
            <h2 style={{ fontSize: 20, fontWeight: 650 }}>{t.kop}</h2>
            <p className="m-zacht" style={{ lineHeight: 1.6 }}>{t.uitleg}</p>
            {t.knop && (
                /* Een gewone link: de route stuurt door naar Google, daar logt hij zelf in. */
                <a className="m-knop hoofd" style={{ alignSelf: 'flex-start' }} href="/api/google/koppel?terug=/mailbox"><Mail size={16} /> {t.knop}</a>
            )}
        </section>
    );
}
