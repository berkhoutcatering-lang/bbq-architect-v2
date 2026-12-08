import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { TELEFOON_BALK } from '@/lib/souschef/kleuren';

/** De souschef op de telefoon: een eigen scherm, zonder de zijbalk van BBQ Architect. */
export const metadata: Metadata = {
    title: 'Souschef',
    manifest: '/souschef.webmanifest',
    appleWebApp: { capable: true, title: 'Souschef', statusBarStyle: 'default' },
    icons: { apple: '/icons/souschef-180.png' },
    robots: { index: false, follow: false },
};
export const viewport: Viewport = {
    themeColor: [{ media: '(prefers-color-scheme: dark)', color: TELEFOON_BALK.donker }, { color: TELEFOON_BALK.licht }],
    width: 'device-width', initialScale: 1, viewportFit: 'cover', interactiveWidget: 'resizes-content',
};

export default function SouschefLayout({ children }: { children: ReactNode }) {
    return children;
}
