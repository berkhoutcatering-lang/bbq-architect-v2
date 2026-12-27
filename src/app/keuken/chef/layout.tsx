import type { ReactNode } from 'react';
import '@/styles/chef.css';

/** Eén klasse om alles heen, zodat de opmaak van de chef nergens anders in de app iets verandert. */
export default function ChefLayout({ children }: { children: ReactNode }) {
    return <div className="ch-blad">{children}</div>;
}
