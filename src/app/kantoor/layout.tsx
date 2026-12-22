import type { ReactNode } from 'react';

/** Alle kantoorschermen: op de pc een donkere grond en balk (werkruimte.css). Op de telefoon verandert er niets. */
export default function KantoorLayout({ children }: { children: ReactNode }) {
    return <div data-kantoor>{children}</div>;
}
