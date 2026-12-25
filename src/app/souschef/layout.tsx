import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

/** De souschef op de telefoon: een eigen scherm, zonder de zijbalk van BBQ Architect. */
export const metadata: Metadata = {
    title: 'Souschef',
    manifest: '/souschef.webmanifest',
    appleWebApp: { capable: true, title: 'Souschef', statusBarStyle: 'black-translucent' },
    icons: { apple: '/icons/souschef-180.png' },
    robots: { index: false, follow: false },
};
export const viewport: Viewport = {
    width: 'device-width', initialScale: 1, viewportFit: 'cover', interactiveWidget: 'resizes-content',
};

export default function SouschefLayout({ children }: { children: ReactNode }) {
    return children;
}
