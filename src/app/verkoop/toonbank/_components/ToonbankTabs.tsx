import { Tabs } from '@/components/werkblad/Werkblad';

export type ToonbankTab = 'bonnen' | 'controleren' | 'afsluiten' | 'dagstaten' | 'ingetikt';

/**
 * De vijf schermen van de Toonbank, onder de kop van elk scherm. Elk tabblad
 * heeft een eigen adres. `teControleren` is het aantal meldingen dat nog
 * openstaat; weet het scherm dat niet, dan staat er geen teller.
 */
export default function ToonbankTabs({ actief, teControleren }: { actief: ToonbankTab; teControleren?: number | null }) {
    return (
        <Tabs
            label="Toonbank"
            actief={actief}
            opties={[
                { id: 'bonnen', label: 'Bonnen', href: '/verkoop/toonbank' },
                { id: 'controleren', label: 'Te controleren', href: '/verkoop/toonbank/te-controleren', aantal: teControleren, let: true },
                { id: 'afsluiten', label: 'Nog af te sluiten', href: '/verkoop/toonbank/afsluiten' },
                { id: 'dagstaten', label: 'Dagstaten', href: '/verkoop/toonbank/dagstaten' },
                { id: 'ingetikt', label: 'Ingetikt', href: '/verkoop/toonbank/ingetikt' },
            ]}
        />
    );
}
