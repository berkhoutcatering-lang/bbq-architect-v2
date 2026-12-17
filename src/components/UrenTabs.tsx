'use client';

import { usePathname } from 'next/navigation';
import { Tabs } from '@/components/werkblad/Werkblad';

/** Klok en Personeel: de twee onderdelen van Uren, elk met een eigen adres.
    Staat op de pagina zelf, direct onder de kop van het werkblad. */
export default function UrenTabs() {
  const pathname = usePathname();
  const actief = pathname?.startsWith('/uren/personeel') ? 'personeel' : 'klok';
  return (
    <Tabs
      label="Uren modules"
      actief={actief}
      opties={[
        { id: 'klok', label: 'Klok', href: '/uren' },
        { id: 'personeel', label: 'Personeel', href: '/uren/personeel' },
      ]}
    />
  );
}
