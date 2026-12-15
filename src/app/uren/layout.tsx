import type { ReactNode } from 'react';

/* De werkruimtebalk toont Team & Operatie (Uren · Materieel · Ritten ·
   Logistiek). De rij Klok / Personeel staat sinds het werkblad op de pagina
   zelf, onder de kop (zie UrenTabs). Paginarand om alles: het werkblad zet
   die zelf op nul zodat de rand niet dubbel staat. */
export default function UrenLayout({ children }: { children: ReactNode }) {
  return <div className="pagina-rand">{children}</div>;
}
