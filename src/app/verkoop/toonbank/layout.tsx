import type { ReactNode } from 'react';

/**
 * Verkoop → Toonbank (BA-9, BA-10): bonnen, te controleren en dagstaten van de winkelkassa.
 * Elk scherm zet zelf zijn kop en de tabbladen neer (zie _components/ToonbankTabs).
 */
export default function ToonbankLayout({ children }: { children: ReactNode }) {
    return <>{children}</>;
}
