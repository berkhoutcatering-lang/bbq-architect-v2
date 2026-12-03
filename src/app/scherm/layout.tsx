import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

/** Keukenscherm (souschef): buiten de app-schil, donker, zonder inloggen — het scherm heeft een eigen sleutel. */
export const metadata: Metadata = { title: 'Keukenscherm', robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: '#111214', width: 'device-width', initialScale: 1 };

export default function SchermLayout({ children }: { children: ReactNode }) {
    return <div style={{ position: 'fixed', inset: 0, background: '#111214', color: '#ffffff', overflow: 'hidden' }}>{children}</div>;
}
