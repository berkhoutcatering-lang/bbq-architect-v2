import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

/** De souschef op de telefoon: een eigen scherm, zonder de zijbalk van BBQ Architect. */
export const metadata: Metadata = {
    title: 'Souschef',
    manifest: '/souschef.webmanifest',
    appleWebApp: { capable: true, title: 'Souschef', statusBarStyle: 'default' },
    robots: { index: false, follow: false },
};
export const viewport: Viewport = {
    themeColor: [{ media: '(prefers-color-scheme: dark)', color: '#111214' }, { color: '#ffffff' }],
    width: 'device-width', initialScale: 1, viewportFit: 'cover', interactiveWidget: 'resizes-content',
};

export default function SouschefLayout({ children }: { children: ReactNode }) {
    return children;
}
