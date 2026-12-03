import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { KEUKEN } from '@/lib/souschef/kleuren';

/** Keukenscherm (souschef): buiten de app-schil, donker, zonder inloggen — het scherm heeft een eigen sleutel. */
export const metadata: Metadata = { title: 'Keukenscherm', robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: KEUKEN.bg, width: 'device-width', initialScale: 1 };

export default function SchermLayout({ children }: { children: ReactNode }) {
    return <div style={{ position: 'fixed', inset: 0, background: KEUKEN.bg, color: KEUKEN.wit, overflow: 'hidden' }}>{children}</div>;
}
